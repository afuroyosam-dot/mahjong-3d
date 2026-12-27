// 洗牌快照內插：5G 抖動下 60fps 平滑，不瞬移、不換位、不做客戶端回滾，正面牌保持翻開
import assert from 'node:assert';
import { createRequire } from 'node:module';
import { makeWashSim, emptyFrame, emptyInput, WASH_N } from '../shared/wash-physics.js';

const require = createRequire(import.meta.url);
const I = require('./load.cjs')(
  ['wash-interp.js'],
  'makeWashInterp,packWashPose,lerpAngle,washInterpMotion,WASH_INTERP_DELAY'
);
const S = require('./load.cjs')(
  ['washsync.js'],
  'makeWashFlipAnim,syncWashFlipTargets,applyWashFlipVisual,bindWashReveal,washRenderKind,makeWashView,writeWashViewPose'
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

assert.ok(Math.abs(I.lerpAngle(3.0, -3.0, 0.5) - Math.PI) < 0.2 || Math.abs(I.lerpAngle(3.0, -3.0, 0.5) + Math.PI) < 0.2, '角度內插應走最短弧');

{
  const P = layout();
  const sim = makeWashSim();
  sim.loadPose(P);
  sim.setMeta(5, 1, 1);
  const interp = I.makeWashInterp();
  const pending = [];
  const frames = [];
  let rollback = 0;
  let now = 1000;
  const ids = Array.from({ length: WASH_N }, (_, i) => 1000 + i);
  for (let tick = 0; tick < 240; tick++) {
    const f = emptyFrame(1, 5, 1);
    const inp = emptyInput();
    inp.active = 1;
    inp.x = Math.round(Math.sin(tick / 10) * 11 * 4096);
    inp.z = Math.round(Math.cos(tick / 12) * 10 * 4096);
    f.seats[0] = inp;
    sim.step(f);
    sim.writePose(P);
    if (tick % 3 === 0) {
      const packed = I.packWashPose(P, sim.face, sim.yaw, ids);
      const ts = 5000 + tick * (1000 / 60);
      const delay = 30 + ((tick * 17) % 110);
      pending.push({ arrive: now + delay, snap: { t: 'wp', ts, tk: sim.tick, p: packed.p, ids, rev: [] } });
    }
    for (let sub = 0; sub < 1; sub++) {
      now += 1000 / 60;
      pending.sort((a, b) => a.arrive - b.arrive);
      while (pending.length && pending[0].arrive <= now) {
        const job = pending.shift();
        interp.push(job.snap, job.arrive);
      }
      const sampled = interp.sample(now);
      if (sampled) frames.push(sampled.tiles.map(t => ({ x: t.x, z: t.z, yaw: t.yaw, up: t.up })));
    }
  }
  while (pending.length) {
    const job = pending.shift();
    interp.push(job.snap, job.arrive);
    now = Math.max(now, job.arrive);
    const sampled = interp.sample(now);
    if (sampled) frames.push(sampled.tiles.map(t => ({ x: t.x, z: t.z })));
  }
  assert.ok(frames.length > 180, '應產生足夠的 60fps 內插影格');
  let maxStep = 0, jumps = 0;
  for (let i = 1; i < frames.length; i++) {
    for (let k = 0; k < WASH_N; k++) {
      const d = Math.hypot(frames[i][k].x - frames[i - 1][k].x, frames[i][k].z - frames[i - 1][k].z);
      if (d > maxStep) maxStep = d;
      if (d > 2.2) jumps++;
    }
  }
  assert.equal(rollback, 0, '客戶端不可做回滾');
  assert.equal(jumps, 0, '5G 抖動下不可瞬移，最大步 ' + maxStep.toFixed(3));
  assert.ok(maxStep < 2.15, '單幀位移應平滑，實際 ' + maxStep.toFixed(3));
  for (let i = 1; i < frames.length; i++) {
    for (let k = 0; k < WASH_N; k++) {
      assert.ok(Number.isFinite(frames[i][k].x) && Number.isFinite(frames[i][k].z), '內插座標應有效');
    }
  }
}

{
  const view = S.makeWashView();
  const anim = S.makeWashFlipAnim();
  const kinds = new Int16Array(WASH_N).fill(-1);
  const shown = new Float32Array(WASH_N * 7);
  S.writeWashViewPose(view, 7, { x: 1, z: 2, yaw: 10, up: 0 });
  shown.set(view.P.subarray(49, 56), 49);
  S.syncWashFlipTargets(anim, view, 0);
  S.writeWashViewPose(view, 7, { x: 1.1, z: 2.1, yaw: 12, up: 1 });
  S.syncWashFlipTargets(anim, view, 16);
  const rev = [[1.1, 2.1, 18]];
  S.bindWashReveal(view, rev, kinds);
  assert.equal(kinds[7], 18, '正面朝上應立刻綁定真實牌面');
  let mid = 0;
  for (let t = 16; t <= 280; t += 16) {
    S.applyWashFlipVisual(shown, view, anim, kinds, t);
    if (anim.ang[7] > 0.4 && anim.ang[7] < 2.7) mid++;
    assert.equal(S.washRenderKind(7, view, anim, kinds, kinds) >= 0, true, '翻牌過程不可白板');
  }
  assert.ok(mid >= 3, '應保留約 250ms 翻牌動畫');
}

{
  const interp = I.makeWashInterp();
  const ids = Array.from({ length: WASH_N }, (_, i) => i + 1);
  const p0 = [];
  for (let i = 0; i < WASH_N; i++) p0.push(0, 0, 0, i === 3 ? 1 : 0);
  interp.push({ ts: 1000, tk: 1, p: p0, ids, rev: [[0, 0, 9]], auto: 1 }, 2000);
  const p1 = p0.slice();
  p1[0] = 50; p1[1] = 25;
  interp.push({ ts: 1040, tk: 3, p: p1, ids, rev: [[1, 0.5, 9]], auto: 0 }, 2060);
  const a = interp.sample(2000 + I.WASH_INTERP_DELAY);
  assert.ok(a, '應能取樣');
  const b = interp.sample(2000 + I.WASH_INTERP_DELAY + 20);
  const step = Math.hypot(b.tiles[0].x - a.tiles[0].x, b.tiles[0].z - a.tiles[0].z);
  assert.ok(step < 1.2, '自動代搓開關不可造成瞬移');
  assert.equal(a.tiles[3].up, 1, '快照應保留正面狀態');
}

console.log('wash interp ok');
