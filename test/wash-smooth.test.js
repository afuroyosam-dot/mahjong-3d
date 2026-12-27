// 洗牌同步：checksum 只比同一 tick，校正用平滑誤差，堆疊牌會睡著不抖
import assert from 'node:assert';
import { createRequire } from 'node:module';
import {
  makeWashSim, makeWashLockstep, emptyFrame, WASH_N
} from '../shared/wash-physics.js';

const require = createRequire(import.meta.url);
const S = require('./load.cjs')(['washsync.js'], 'makeWashSumHist,washChecksumMatch,washBlendWeight,captureWashError,applyWashBlend,washMotionJitter');

function layout() {
  const P = new Float32Array(WASH_N * 7);
  for (let i = 0; i < WASH_N; i++) {
    const b = Math.floor(i / 36), n = i % 36, c = n % 4;
    const col = 2 * (n >> 2) + (c & 1), row = 2 * b + (c >> 1);
    P.set([(col - 8.5) * 2.95, 1, (row - 3.5) * 3.95, 0, 0, 1, 0], i * 7);
  }
  return P;
}

{
  const P = layout();
  const server = makeWashSim(), client = makeWashSim();
  server.loadPose(P); client.loadPose(P);
  server.setMeta(4, 1, 1); client.setMeta(4, 1, 1);
  const hist = S.makeWashSumHist();
  hist.record(client.tick, client.checksum());
  const rtt = 6;
  const shown = P.slice();
  const samples = [];
  for (let t = 0; t < 180; t++) {
    const frame = emptyFrame(1, 4, 1);
    server.step(frame);
    client.step(frame);
    hist.record(client.tick, client.checksum());
    if (server.tick >= rtt && server.tick % 45 === 0) {
      const wcTick = server.tick;
      const wcSum = server.checksum();
      const hit = S.washChecksumMatch(hist, wcTick, wcSum);
      assert.equal(hit.known, true, '同一 tick 應找得到客戶端 checksum');
      assert.equal(hit.match, true, '同一輸入下同一 tick checksum 應相同');
      const wrong = S.washChecksumMatch(hist, client.tick, wcSum);
      if (client.tick !== wcTick) assert.equal(wrong.match, false, '不可拿不同 tick 的 checksum 互相比');
    }
    const before = shown[0];
    client.writePose(shown);
    samples.push({ x: shown[0], z: shown[2], dx: shown[0] - before });
  }
  let snapBack = 0;
  for (let i = 1; i < samples.length; i++) {
    if (Math.abs(samples[i].x - samples[i - 1].x) > 1.8) snapBack++;
  }
  assert.equal(snapBack, 0, '同一 tick checksum 比對後畫面不該硬跳');
}

{
  const prev = new Float32Array(7), next = new Float32Array(7), out = new Float32Array(7), err = new Float32Array(3);
  prev.set([1, 1, 2, 0, 0, 1, 0]);
  next.set([1.4, 1, 2.3, 0, 0, 1, 0]);
  S.captureWashError(prev, next, err);
  const w0 = S.washBlendWeight(0);
  const w1 = S.washBlendWeight(60);
  const w2 = S.washBlendWeight(120);
  assert.ok(w0 > 0.9);
  assert.ok(w1 < w0 && w1 > 0);
  assert.equal(w2, 0);
  S.applyWashBlend(next, err, w0, out);
  assert.ok(Math.abs(out[0] - prev[0]) < 0.05, '校正當下畫面應接近校正前，不可硬跳');
  S.applyWashBlend(next, err, 0, out);
  assert.equal(out[0], next[0]);
}

{
  const P = layout();
  const sim = makeWashSim();
  sim.loadPose(P);
  sim.setMeta(2, 1, 0);
  for (let i = 0; i < WASH_N; i++) sim.setTile(i, ((i % 12) - 5.5) * 2.85, (Math.floor(i / 12) - 5.5) * 3.05);
  for (let t = 0; t < 90; t++) sim.step(emptyFrame(0, 2, 1));
  let moving = 0, maxV = 0;
  const before = [];
  for (let i = 0; i < WASH_N; i++) before.push(sim.pos(i));
  for (let t = 0; t < 45; t++) sim.step(emptyFrame(0, 2, 1));
  for (let i = 0; i < WASH_N; i++) {
    const v = Math.hypot(sim.vx[i], sim.vz[i]);
    maxV = Math.max(maxV, v);
    const p = sim.pos(i);
    if (Math.hypot(p[0] - before[i][0], p[2] - before[i][2]) > 0.04) moving++;
  }
  assert.equal(moving, 0, '堆疊靜止後不該原地抖動，移動張數 ' + moving);
  assert.equal(maxV, 0, '靜止牌速度應被睡眠閾值清掉');
}

{
  const P = layout();
  const a = makeWashSim(), b = makeWashSim();
  a.loadPose(P); b.loadPose(P);
  a.setMeta(8, 1, 1); b.setMeta(8, 1, 1);
  const lock = makeWashLockstep(b);
  for (let t = 0; t < 120; t++) {
    const f = emptyFrame(1, 8, 1);
    a.step(f); lock.step(f);
  }
  assert.equal(a.checksum(), b.checksum(), '加入睡眠後 lockstep 仍應一致');
}

console.log('wash smooth ok');
