// 洗風牌範圍縮小：四張風牌與代搓軌跡都留在更緊的桌心
import assert from 'node:assert';
import { makeStirSim, STIR_WINDS, STIR_BOUND_CM, stirAutoHandTick } from '../shared/wash-physics.js';
import { stirAutoHand } from '../src/autoshuffle.js';
import { loadEngine } from '../src/engine.js';

assert.ok(STIR_BOUND_CM <= 8.3, '搓風邊界應明顯小於舊的 12.2');

const X = await loadEngine();
const sim = makeStirSim();
const P = X.freshLayout();
for (let i = 0; i < 144; i++) {
  if (STIR_WINDS.includes(i)) P.set([(STIR_WINDS.indexOf(i) - 1.5) * 4.2, 1, 0, 0, 0, 0, 1], i * 7);
  else P.set([Math.cos(i) * 28, 1, Math.sin(i) * 28, 0, 0, 1, 0], i * 7);
}
sim.loadPose(P);
let maxR = 0;
for (let t = 0; t < 180; t++) {
  const seats = [0, 1, 2, 3].map(() => ({ active: 0 }));
  seats[0] = {
    active: 1,
    x: Math.round(Math.sin(t / 5) * 14 * 4096),
    z: Math.round(Math.cos(t / 5) * 14 * 4096),
    vx: Math.round(Math.cos(t / 5) * 70 * 4096),
    vz: Math.round(-Math.sin(t / 5) * 70 * 4096)
  };
  sim.step({ autoMask: 1, seed: 5, seats });
  sim.writePose(P);
  for (const i of STIR_WINDS) {
    const r = Math.hypot(P[i * 7], P[i * 7 + 2]);
    maxR = Math.max(maxR, r);
    assert.ok(r <= STIR_BOUND_CM + 0.15, '風牌超出縮小搓牌區 r=' + r);
    assert.ok(X.upY(P, i) <= -0.25, '搓風仍須蓋牌');
  }
}
assert.ok(maxR > 2.2, '風牌仍應能在較小範圍內被搓開');

for (let t = 0; t < 240; t++) {
  const h = stirAutoHandTick(0, 11, t);
  const g = stirAutoHand(0, 11, t / 60);
  assert.ok(Math.hypot(h[0], h[1]) < STIR_BOUND_CM - 1.2);
  assert.ok(Math.hypot(g[0], g[1]) < STIR_BOUND_CM - 1.2);
}

console.log('stir bounds ok', { maxR: +maxR.toFixed(2), bound: STIR_BOUND_CM });
