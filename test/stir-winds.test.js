// 搓東南西北：其餘 140 張完全不動，四張風牌容易被搓開互換
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';
import { makeStirSim, STIR_WINDS } from '../shared/wash-physics.js';

const X = await loadEngine();
const PH = { stir: 6, seated: 10 };

{
  const sim = makeStirSim();
  const P = X.freshLayout();
  // 模擬清桌後：風牌在桌心，其餘在外圈
  for (let i = 0; i < 144; i++) {
    if (STIR_WINDS.includes(i)) P.set([(STIR_WINDS.indexOf(i) - 1.5) * 5, 1, 0, 0, 0, 1, 0], i * 7);
    else {
      const a = i * 0.37, r = 28;
      P.set([Math.cos(a) * r, 1, Math.sin(a) * r, 0, 0, 1, 0], i * 7);
    }
  }
  sim.loadPose(P);
  const before = STIR_WINDS.map(i => sim.pos(i));
  const outer0 = [];
  for (let i = 0; i < 144; i++) if (!STIR_WINDS.includes(i)) outer0[i] = sim.pos(i);
  for (let t = 0; t < 90; t++) {
    const seats = [0, 1, 2, 3].map(() => ({ active: 0 }));
    seats[0] = {
      active: 1,
      x: Math.round(Math.sin(t / 6) * 6 * 4096),
      z: Math.round(Math.cos(t / 6) * 6 * 4096),
      vx: Math.round(Math.cos(t / 6) * 40 * 4096),
      vz: Math.round(-Math.sin(t / 6) * 40 * 4096)
    };
    sim.step({ autoMask: 0, seed: 3, seats });
  }
  let movedOther = 0, maxOther = 0, movedWind = 0;
  for (let i = 0; i < 144; i++) {
    const p = sim.pos(i);
    if (STIR_WINDS.includes(i)) {
      const b = before[STIR_WINDS.indexOf(i)];
      if (Math.hypot(p[0] - b[0], p[2] - b[2]) > 1.2) movedWind++;
      assert.ok(Math.hypot(p[0], p[2]) <= 12.4, '風牌應留在桌心搓牌區');
    } else {
      const d = Math.hypot(p[0] - outer0[i][0], p[2] - outer0[i][2]);
      if (d > 1e-9) movedOther++;
      maxOther = Math.max(maxOther, d);
    }
  }
  assert.equal(movedOther, 0, '固定點搓風時非風牌位移必須是 0，最大 ' + maxOther);
  assert.equal(movedWind, 4, '四張風牌都應被搓動');
  const order0 = STIR_WINDS.slice().sort((a, b) => before[STIR_WINDS.indexOf(a)][0] - before[STIR_WINDS.indexOf(b)][0]);
  const order1 = STIR_WINDS.slice().sort((a, b) => sim.pos(a)[0] - sim.pos(b)[0]);
  assert.notDeepEqual(order0, order1, '搓動後風牌左右順序應能互換');
}

let clock = 3_000_000;
const table = new Table(X, '7788', { fast: true, now: () => clock });
const human = { id: 's0', token: 'stok', ws: { readyState: 1 } };
table.join(human, '阿風');
table.intent(human.id, { k: 'ab', i: -1 });
table.intent(human.id, { k: 'ab', i: -1 });
table.intent(human.id, { k: 'ab', i: -1 });
const step = (n = 1) => { for (let i = 0; i < n; i++) { clock += 50; table.tick(1 / 20); } };
table.intent(human.id, { k: 'rd' });
for (let n = 0; n < 500 && table.G.ph !== PH.stir; n++) step();
assert.equal(table.G.ph, PH.stir, '應進入搓風牌');
step(1);
assert.ok(table.stir, '搓風應使用固定點引擎');
const before = table.P.slice();
const winds = new Set(X.WINDS);
for (let f = 0; f < 24 && table.G.ph === PH.stir; f++) {
  table.intent(human.id, { k: 'h', h: [[7 * Math.sin(f / 3), 7 * Math.cos(f / 3), 0], [-6 * Math.cos(f / 4), 6 * Math.sin(f / 4), 0]] });
  step();
}
let movedOther = 0, maxOther = 0, movedWind = 0;
for (let i = 0; i < 144; i++) {
  const d = Math.hypot(table.P[i * 7] - before[i * 7], table.P[i * 7 + 1] - before[i * 7 + 1], table.P[i * 7 + 2] - before[i * 7 + 2]);
  if (winds.has(i)) { if (d > 0.8) movedWind++; }
  else { if (d > 1e-6) movedOther++; maxOther = Math.max(maxOther, d); }
}
assert.equal(movedOther, 0, '牌桌上搓風不可推動其他牌，最大位移 ' + maxOther);
assert.ok(movedWind >= 3, '風牌應容易被搓動，移動張數 ' + movedWind);

console.log('stir winds ok', { movedWind, movedOther, maxOther });
