// 模擬 5G 抖動：延遲輸入、回滾與畫面跟隨不可單幀瞬移，也不可一次補跑過多物理步
import assert from 'node:assert';
import { createRequire } from 'node:module';
import {
  makeWashSim, makeWashLockstep, emptyFrame, emptyInput, framesEqual, WASH_N, WASH_MAX_STEP, quantizeHand
} from '../shared/wash-physics.js';

const require = createRequire(import.meta.url);
const S = require('./load.cjs')(
  ['washsync.js'],
  'makeWashSumHist,washChecksumMatch,washBlendWeight,washBlendSpan,captureWashError,applyWashBlend,followWashShown'
);

function layout() {
  const P = new Float32Array(WASH_N * 7);
  for (let i = 0; i < WASH_N; i++) {
    const b = Math.floor(i / 36), n = i % 36, c = n % 4;
    const col = 2 * (n >> 2) + (c & 1), row = 2 * b + (c >> 1);
    P.set([(col - 8.5) * 2.95, 1, (row - 3.5) * 3.95, 0, 0, 1, 0], i * 7);
  }
  return P;
}

function poseDelta(a, b) {
  let max = 0;
  for (let i = 0; i < WASH_N; i++) {
    const d = Math.hypot(a[i * 7] - b[i * 7], a[i * 7 + 2] - b[i * 7 + 2]);
    if (d > max) max = d;
  }
  return max;
}

{
  const P = layout();
  const sim = makeWashSim();
  sim.loadPose(P);
  sim.setMeta(4, 1, 0);
  for (let i = 0; i < 20; i++) sim.setTile(i, 33.5, (i - 10) * 0.4);
  let maxD = 0;
  let prev = Array.from({ length: WASH_N }, (_, i) => sim.pos(i));
  for (let t = 0; t < 240; t++) {
    const f = emptyFrame(0, 4, 1);
    const inp = emptyInput();
    const q = quantizeHand(32.8, Math.sin(t / 8) * 4, 40, Math.cos(t / 8) * 20);
    inp.active = 1; inp.x = q.x; inp.z = q.z; inp.vx = q.vx; inp.vz = q.vz;
    f.seats[0] = inp;
    sim.step(f);
    for (let i = 0; i < WASH_N; i++) {
      const p = sim.pos(i);
      maxD = Math.max(maxD, Math.hypot(p[0] - prev[i][0], p[2] - prev[i][2]));
      prev[i] = p;
    }
  }
  const cap = WASH_MAX_STEP / 4096 + 0.02;
  assert.ok(maxD <= cap, '擠牆時單 tick 位移應被上限夾住，實際 ' + maxD.toFixed(3) + ' 上限 ' + cap.toFixed(3));
}

{
  const P = layout();
  const server = makeWashSim(), client = makeWashSim();
  server.loadPose(P); client.loadPose(P);
  server.setMeta(9, 1, 1); client.setMeta(9, 1, 1);
  const lock = makeWashLockstep(client);
  const hist = S.makeWashSumHist();
  const shown = P.slice();
  const target = P.slice();
  const err = new Float32Array(WASH_N * 3);
  const prevShown = P.slice();
  let maxFrame = 0, maxCatch = 0, blends = 0;
  const delayed = [];
  for (let t = 0; t < 240; t++) {
    const truth = emptyFrame(1, 9, 1);
    const remote = emptyInput();
    remote.active = 1;
    remote.x = Math.round(Math.sin(t / 9) * 10 * 4096);
    remote.z = Math.round(Math.cos(t / 11) * 9 * 4096);
    remote.vx = Math.round(Math.cos(t / 9) * 16 * 4096);
    remote.vz = Math.round(-Math.sin(t / 11) * 14 * 4096);
    truth.seats[1] = remote;
    server.step(truth);
    const predicted = emptyFrame(1, 9, 1);
    lock.step(predicted);
    hist.record(client.tick, client.checksum());
    delayed.push({ tick: t, frame: truth });
    let catchUp = 0;
    if (t >= 7 && (t % 5 === 0 || t % 11 === 0)) {
      const late = delayed.shift();
      lock.canon[late.tick % 120] = late.frame;
      const used = lock.used[late.tick % 120];
      if (!used || !framesEqual(used, late.frame)) {
        const from = lock.oldestMismatch();
        if (from >= 0) {
          prevShown.set(shown);
          const n = lock.applyCanonical(from, lock.canon[from % 120]);
          catchUp += Math.max(0, n);
          client.writePose(target);
          S.captureWashError(prevShown, target, err);
          S.applyWashBlend(target, err, S.washBlendWeight(0, S.washBlendSpan(err)), shown);
          blends++;
        }
      }
    } else if (delayed.length > 10) delayed.shift();
    let accSteps = 0;
    const maxN = 3;
    while (accSteps < maxN && client.tick < server.tick + 1) {
      lock.step(emptyFrame(1, 9, 1));
      hist.record(client.tick, client.checksum());
      accSteps++;
    }
    catchUp += accSteps;
    maxCatch = Math.max(maxCatch, catchUp);
    client.writePose(target);
    const before = shown.slice();
    S.followWashShown(shown, target);
    maxFrame = Math.max(maxFrame, poseDelta(before, shown));
  }
  for (const late of delayed) {
    lock.canon[late.tick % 120] = late.frame;
    const from = lock.oldestMismatch();
    if (from >= 0) lock.applyCanonical(from, lock.canon[from % 120]);
  }
  assert.ok(maxCatch <= 16, '單次回滾／補幀不可一次跑太多物理步，實際 ' + maxCatch);
  assert.ok(maxFrame <= 1.58, '畫面單幀位移應被跟隨上限夾住，實際 ' + maxFrame.toFixed(3));
  assert.ok(blends >= 1, '延遲校正應走過平滑誤差，而不是硬跳');
}

{
  const prev = new Float32Array(7), next = new Float32Array(7), out = new Float32Array(7), err = new Float32Array(3);
  prev.set([1, 1, 2, 0, 0, 1, 0]);
  next.set([4.2, 1, 2.3, 0, 0, 1, 0]);
  S.captureWashError(prev, next, err);
  const span = S.washBlendSpan(err);
  assert.ok(span > 120, '大誤差應拉長平滑時間');
  S.followWashShown(prev, next, 1.55);
  assert.ok(Math.abs(prev[0] - 1) <= 1.56, '畫面跟隨不可一次跳到校正後位置');
}

console.log('wash jitter ok');
