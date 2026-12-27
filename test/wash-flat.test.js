// 平洗時未翻牌的牌必須貼桌，翻牌走平滑弧線且落地不回彈
import assert from 'node:assert';
import { makeWashSim, makeStirSim, emptyFrame, emptyInput, WASH_TH } from '../shared/wash-physics.js';

const REST = WASH_TH / 2;

function layout() {
  const P = new Float32Array(144 * 7);
  for (let i = 0; i < 144; i++) {
    const b = Math.floor(i / 36), n = i % 36, c = n % 4;
    const col = 2 * (n >> 2) + (c & 1), row = 2 * b + (c >> 1);
    P.set([(col - 8.5) * 2.95, 1.18, (row - 3.5) * 3.95, 0, 0, 1, 0], i * 7);
  }
  return P;
}

{
  const P = layout();
  const sim = makeWashSim();
  sim.loadPose(P);
  sim.setMeta(9, 1, 1);
  sim.writePose(P);
  for (let i = 0; i < 144; i++) assert.equal(P[i * 7 + 1], REST, '載入後應立刻貼桌');
  let hops = 0, maxY = REST;
  for (let t = 0; t < 180; t++) {
    sim.step(emptyFrame(1, 9, 1));
    sim.writePose(P);
    for (let i = 0; i < 144; i++) {
      if (sim.flipT[i] || sim.air[i]) continue;
      const y = P[i * 7 + 1];
      maxY = Math.max(maxY, y);
      if (Math.abs(y - REST) > 1e-6) hops++;
    }
  }
  assert.equal(hops, 0, '平洗未翻牌不可離桌');
  assert.equal(maxY, REST);

  const inp = emptyInput();
  inp.action = 2; inp.aid = 7;
  const frame = emptyFrame(0, 9, 1);
  frame.seats[0] = inp;
  sim.step(frame);
  const ys = [];
  for (let t = 0; t < 30; t++) {
    sim.step(emptyFrame(0, 9, 1));
    sim.writePose(P);
    ys.push(P[7 * 7 + 1]);
  }
  assert.ok(Math.max(...ys) > REST + 0.8, '翻牌應有平滑抬起');
  assert.equal(ys.at(-1), REST, '翻牌結束應回到桌面');
  const land = ys.findIndex((y, i) => i > 4 && y === REST);
  assert.ok(land > 0, '翻牌應落地');
  for (let i = land; i < ys.length; i++) assert.equal(ys[i], REST, '落地後不可回彈');
  for (let i = 1; i < land; i++) {
    const dy = Math.abs(ys[i] - ys[i - 1]);
    assert.ok(dy < 0.7, `翻牌弧線應平滑，相鄰高度差 ${dy}`);
  }
}

{
  const P = layout();
  const stir = makeStirSim();
  stir.loadPose(P);
  for (let t = 0; t < 90; t++) {
    const seats = [0, 1, 2, 3].map(() => ({ active: 0 }));
    seats[0] = { active: 1, x: Math.round(Math.sin(t / 6) * 6 * 4096), z: Math.round(Math.cos(t / 6) * 6 * 4096), vx: Math.round(Math.cos(t / 6) * 40 * 4096), vz: Math.round(-Math.sin(t / 6) * 40 * 4096) };
    stir.step({ autoMask: 1, seed: 3, seats });
    stir.writePose(P);
    for (let i = 0; i < 144; i++) assert.equal(P[i * 7 + 1], REST, '搓風時牌應貼桌');
    for (const i of [108, 112, 116, 120]) {
      const up = 1 - 2 * (P[i * 7 + 3] ** 2 + P[i * 7 + 5] ** 2);
      assert.ok(up <= -0.25, '搓風時風牌應保持蓋牌');
    }
  }
}

console.log('wash flat ok');
