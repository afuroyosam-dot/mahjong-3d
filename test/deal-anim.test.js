// 骰完抓牌：先蓋著飛到門前，再站起來；過程不可瞬移，也不可在半空翻成正面
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';

const X = await loadEngine();
let clock = 6_000_000;
const table = new Table(X, '1357', { now: () => clock });
const users = [0, 1, 2, 3].map(i => ({ id: 'd' + i, token: 'dl' + i, ws: { readyState: 1 } }));
users.forEach((u, i) => table.join(u, 'D' + i));
users.forEach(u => table.intent(u.id, { k: 'rd' }));

const step = (n = 1) => { for (let i = 0; i < n; i++) { clock += 25; table.tick(1 / 40); } };
const readyIfNeeded = () => {
  if ([0, 10, 2, 14].includes(table.G.ph)) users.forEach(u => { if (table.rdOf(u.id) !== table.G.k) table.intent(u.id, { k: 'rd' }); });
};

for (let n = 0; n < 30000 && table.G.ph !== 12; n++) {
  readyIfNeeded();
  if (table.G.ph === 6 || table.G.ph === 2) {
    for (let s = 0; s < 4; s++) table.intent(users[s].id, { k: 'h', h: [[12 * Math.sin(n / 3 + s), 11 * Math.cos(n / 4 + s), 0], [-9 * Math.cos(n / 5 + s), 8 * Math.sin(n / 6 + s), 0]] });
  }
  if (table.G.ph === 8) {
    const b = table.picker();
    if (b >= 0) {
      const w = [0, 1, 2, 3].find(x => !table.G.pk.includes(x));
      const uid = table.G.seats[b];
      if (uid && !String(uid).startsWith('bot')) table.intent(uid, { k: 'pt', w });
    }
  }
  if (table.G.ph === 11 && table.G.dv) step(80);
  step();
}
assert.equal(table.G.ph, 12, '應進入抓牌，實際 ' + table.G.ph);

const dealt = new Set(table.E.h.flat());
let jumps = 0, faceFlips = 0, samples = 0, maxStep = 0;
let prev = table.P.slice();
for (let n = 0; n < 180 && table.G.ph === 12; n++) {
  step();
  samples++;
  for (const i of dealt) {
    const o = i * 7;
    const d = Math.hypot(table.P[o] - prev[o], table.P[o + 1] - prev[o + 1], table.P[o + 2] - prev[o + 2]);
    if (d > maxStep) maxStep = d;
    if (d > 10.5) jumps++;
    const up = X.upY(table.P, i);
    const moved = Math.hypot(table.P[o] - prev[o], table.P[o + 2] - prev[o + 2]);
    if (moved > 0.45 && up > -0.45) faceFlips++;
  }
  prev = table.P.slice();
}

assert.ok(samples >= 20, '應能觀察抓牌過程');
assert.equal(jumps, 0, '抓牌不可瞬移 max=' + maxStep.toFixed(3));
assert.equal(faceFlips, 0, '抓牌飛行途中應保持蓋牌，不可半空翻面');

for (let n = 0; n < 400 && table.G.ph === 12; n++) step();
assert.ok(table.G.ph === 12 || table.G.ph === 13, '抓牌後應進入補花或打牌');

console.log('deal anim ok', { samples, maxStep: +maxStep.toFixed(3) });
