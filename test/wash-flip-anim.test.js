// 洗牌翻牌畫面：約 250ms 平滑滾轉＋抬起，不改物理 checksum，未知牌面不可先露出正面
import assert from 'node:assert';
import { createRequire } from 'node:module';
import { makeWashSim, emptyFrame, emptyInput } from '../shared/wash-physics.js';

const require = createRequire(import.meta.url);
const S = require('./load.cjs')(
  ['washsync.js'],
  'makeWashFlipAnim,syncWashFlipTargets,washFlipSample,applyWashFlipVisual,bindWashReveal,settleWashKinds,washRenderKind,WASH_FLIP_MS'
);

function layout() {
  const P = new Float32Array(144 * 7);
  for (let i = 0; i < 144; i++) {
    const b = Math.floor(i / 36), n = i % 36, c = n % 4;
    const col = 2 * (n >> 2) + (c & 1), row = 2 * b + (c >> 1);
    P.set([(col - 8.5) * 2.95, 1, (row - 3.5) * 3.95, 0, 0, 1, 0], i * 7);
  }
  return P;
}

function upOf(P, i) {
  return 1 - 2 * (P[i * 7 + 3] ** 2 + P[i * 7 + 5] ** 2);
}

assert.ok(S.WASH_FLIP_MS >= 220 && S.WASH_FLIP_MS <= 280, '翻牌動畫應約 220–280ms');

{
  const P = layout();
  const sim = makeWashSim();
  sim.loadPose(P);
  sim.setMeta(3, 1, 0);
  const anim = S.makeWashFlipAnim();
  const kinds = new Int16Array(144).fill(-1);
  kinds[4] = 2;
  const shown = P.slice();
  S.syncWashFlipTargets(anim, sim, 0);
  const sum0 = sim.checksum();
  const inp = emptyInput(); inp.action = 2; inp.aid = 4;
  const frame = emptyFrame(0, 3, 1); frame.seats[0] = inp;
  sim.step(frame);
  assert.equal(sim.face[4] > 0, true);
  const sum1 = sim.checksum();
  S.syncWashFlipTargets(anim, sim, 1000);
  const samples = [];
  for (let ms = 0; ms <= 260; ms += 20) {
    shown.set(P);
    sim.writePose(shown);
    const snap = shown.slice();
    S.applyWashFlipVisual(shown, sim, anim, kinds, 1000 + ms);
    samples.push({ ms, up: upOf(shown, 4), y: shown[4 * 7 + 1], ang: anim.ang[4] });
    assert.equal(sim.checksum(), sum1, '畫面翻牌不可改物理 checksum');
    if (ms === 0) {
      assert.ok(Math.abs(upOf(snap, 4) - 1) < 0.02, '物理姿勢仍是瞬間翻面，畫面層才做插值');
    }
  }
  assert.ok(samples[0].up < -0.2, '動畫開始時仍應接近蓋牌，不可一幀翻過去 up=' + samples[0].up);
  const mid = samples.find(s => s.ms === 120);
  assert.ok(mid.up > samples[0].up && mid.up < 0.85, '中段應在滾轉途中 up=' + mid.up);
  assert.ok(mid.y > 1.4, '翻牌中應抬起避免切到桌布 y=' + mid.y);
  const end = samples.at(-1);
  assert.ok(end.up > 0.85, '結束應正面朝上 up=' + end.up);
  assert.ok(Math.abs(end.y - 1) < 0.05 || end.y >= 1, '結束應回到桌面');
  let jumps = 0;
  for (let i = 1; i < samples.length; i++) {
    if (Math.abs(samples[i].up - samples[i - 1].up) > 0.8) jumps++;
  }
  assert.equal(jumps, 0, '翻牌角度不可大幅跳動');
  void sum0;
}

{
  const P = layout();
  const sim = makeWashSim();
  sim.loadPose(P);
  const anim = S.makeWashFlipAnim();
  const kinds = new Int16Array(144).fill(-1);
  S.syncWashFlipTargets(anim, sim, 0);
  sim.face[2] = 1;
  S.syncWashFlipTargets(anim, sim, 0);
  const held = S.washFlipSample(anim, 2, 200, false);
  assert.ok(held.ang >= Math.PI / 2, '牌種未知時不可轉過 90 度露出正面 ang=' + held.ang);
  assert.equal(held.hold, 1);
  kinds[2] = 7;
  const shown = P.slice();
  sim.writePose(shown);
  S.applyWashFlipVisual(shown, sim, anim, kinds, 200);
  const midUp = upOf(shown, 2);
  S.applyWashFlipVisual(shown, sim, anim, kinds, 460);
  assert.ok(midUp < 0.85, '牌種晚到時應從卡住的角度繼續翻，不可瞬間翻正 mid=' + midUp);
  assert.ok(upOf(shown, 2) > 0.7, '牌種到達後應完成翻正');
  assert.equal(S.washRenderKind(2, sim, anim, kinds, kinds), 7);
}

{
  const P = layout();
  const sim = makeWashSim();
  sim.loadPose(P);
  const anim = S.makeWashFlipAnim();
  const kinds = new Int16Array(144).fill(-1);
  kinds[8] = 3;
  S.syncWashFlipTargets(anim, sim, 0);
  sim.face[8] = 1;
  S.syncWashFlipTargets(anim, sim, 0);
  S.washFlipSample(anim, 8, 80, true);
  const midAng = anim.ang[8];
  sim.face[8] = -1;
  S.syncWashFlipTargets(anim, sim, 80);
  assert.ok(Math.abs(anim.from[8] - midAng) < 1e-5, '快速回翻應從目前角度接著轉');
  S.washFlipSample(anim, 8, 120, true);
  assert.ok(anim.ang[8] > midAng - 0.02, '回翻應往蓋牌方向，不可瞬間跳回');
}

{
  const P = layout();
  const sim = makeWashSim();
  sim.loadPose(P);
  sim.face[9] = 1;
  sim.writePose(P);
  const kinds = new Int16Array(144).fill(-1);
  const n = S.bindWashReveal(sim, [[P[9 * 7], P[9 * 7 + 2], 11]], kinds);
  assert.equal(n, 1);
  assert.equal(kinds[9], 11);
  sim.face[9] = -1;
  S.settleWashKinds(sim, null, kinds);
  assert.equal(kinds[9], -1, '蓋回後才清掉畫面牌種');
}

{
  const P = layout();
  const sim = makeWashSim();
  sim.loadPose(P);
  const anim = S.makeWashFlipAnim();
  S.syncWashFlipTargets(anim, sim, 0);
  sim.face[1] = 1;
  const sum = sim.checksum();
  S.syncWashFlipTargets(anim, sim, 10);
  const shown = P.slice();
  S.applyWashFlipVisual(shown, sim, anim, new Int16Array(144).fill(4), 80);
  assert.equal(sim.checksum(), sum, '只改畫面，checksum 維持呼叫前的值');
}

console.log('wash flip anim ok');
