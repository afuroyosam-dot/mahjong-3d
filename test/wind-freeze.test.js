// 洗風牌：周圍 140 張完全不動，只有四張風牌會被推動
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';

const X = await loadEngine();
const sim = X.makeSim(X.R);
const P = X.freshLayout();
sim.load(P);
sim.clearTable();
while (!sim.step(1 / 40));
sim.release(X.WINDS);
sim.read(P);
const before = P.slice();
const winds = new Set(X.WINDS);

for (let f = 0; f < 90; f++) {
  for (let h = 0; h < 4; h++) {
    const o = sim.hands.get('h' + h) || { m: 0, id: 0 };
    o.tx = 22 * Math.sin(f / 5 + h) + (h - 1.5) * 4;
    o.tz = 20 * Math.cos(f / 6 + h);
    sim.hands.set('h' + h, o);
  }
  sim.step(1 / 40);
}
sim.read(P);

let movedOther = 0, maxOther = 0, movedWind = 0;
for (let i = 0; i < 144; i++) {
  const d = Math.hypot(P[i * 7] - before[i * 7], P[i * 7 + 1] - before[i * 7 + 1], P[i * 7 + 2] - before[i * 7 + 2]);
  if (winds.has(i)) { if (d > 0.2) movedWind++; }
  else { if (d > 1e-4) movedOther++; maxOther = Math.max(maxOther, d); }
}
assert.equal(movedOther, 0, '非風牌位移必須是 0，實際最大 ' + maxOther);
assert.equal(movedWind, 4, '四張風牌都應被搓動');
for (const i of X.WINDS) assert.equal(sim.B[i].isDynamic(), true);
for (let i = 0; i < 144; i++) if (!winds.has(i)) assert.equal(sim.B[i].isFixed(), true);
console.log('wind freeze ok', { movedOther, movedWind, maxOther });
