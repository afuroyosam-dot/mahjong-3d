// 骰子快照內插：延遲抖動下位置連續，不可一格一格跳
import assert from 'node:assert';
import { makeDiceInterp, diceHoldPose } from '../src/dice-physics.js';

function packPose(pose) {
  return pose.map(d => [d.p[0] * 50, d.p[1] * 50, d.p[2] * 50, d.q[0] * 999, d.q[1] * 999, d.q[2] * 999, d.q[3] * 999].map(Math.round)).flat();
}

{
  const interp = makeDiceInterp();
  const samples = [];
  let now = 1000;
  for (let i = 0; i < 24; i++) {
    const jitter = (i % 5 === 0) ? 28 : (i % 3 === 0) ? 9 : 0;
    now += 33 + jitter;
    interp.push(packPose(diceHoldPose(0, 12, 20, -18, now)), now);
    for (let f = 0; f < 2; f++) {
      const dc = interp.sample(now + f * 16);
      assert.ok(dc && dc.length === 21, '應內插出三顆骰子');
      samples.push(dc.slice());
    }
  }
  let maxStep = 0, jumps = 0;
  for (let i = 1; i < samples.length; i++) {
    for (let k = 0; k < 3; k++) {
      const o = k * 7;
      const d = Math.hypot(samples[i][o] - samples[i - 1][o], samples[i][o + 1] - samples[i - 1][o + 1], samples[i][o + 2] - samples[i - 1][o + 2]) / 50;
      if (d > maxStep) maxStep = d;
      if (d > 1.15) jumps++;
    }
  }
  assert.equal(jumps, 0, '骰子內插不可瞬移 max=' + maxStep.toFixed(3));
  assert.ok(maxStep < 0.85, '骰子畫面步距應平滑，實際 ' + maxStep.toFixed(3));
}

{
  const a = diceHoldPose(1, 10, 0, 0, 0);
  const b = diceHoldPose(1, 10, 0, 0, 400);
  const qdot = Math.abs(a[0].q[0] * b[0].q[0] + a[0].q[1] * b[0].q[1] + a[0].q[2] * b[0].q[2] + a[0].q[3] * b[0].q[3]);
  const ang = 2 * Math.acos(Math.min(1, qdot));
  const degPerSec = ang / 0.4 * 180 / Math.PI;
  assert.ok(degPerSec < 160, '靜止持骰轉速應能看清牌面，實際 ' + degPerSec.toFixed(1) + ' deg/s');
  assert.ok(degPerSec > 35, '靜止持骰仍應緩慢轉動，實際 ' + degPerSec.toFixed(1) + ' deg/s');
}

console.log('dice interp ok');
