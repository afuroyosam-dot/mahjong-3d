// 骰完抓牌：先蓋著飛到門前，再站起來；過程不可瞬移，也不可在半空翻成正面或整圈打轉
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

const qOf = (P, i) => [P[i * 7 + 3], P[i * 7 + 4], P[i * 7 + 5], P[i * 7 + 6]];
const qAng = (a, b) => {
  const d = Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]));
  return 2 * Math.acos(d);
};

const dealt = new Set(table.E.h.flat());
const startQ = new Map([...dealt].map(i => [i, qOf(table.P, i)]));
const accRot = new Map([...dealt].map(i => [i, 0]));
let jumps = 0, faceFlips = 0, samples = 0, maxStep = 0, maxAcc = 0, spinOver = 0;
let prev = table.P.slice();
let sawBusy = false;
for (let n = 0; n < 180 && table.G.ph === 12; n++) {
  step();
  samples++;
  if (table.sim.busy?.()) sawBusy = true;
  for (const i of dealt) {
    const o = i * 7;
    const d = Math.hypot(table.P[o] - prev[o], table.P[o + 1] - prev[o + 1], table.P[o + 2] - prev[o + 2]);
    if (d > maxStep) maxStep = d;
    if (d > 10.5) jumps++;
    const up = X.upY(table.P, i);
    const moved = Math.hypot(table.P[o] - prev[o], table.P[o + 2] - prev[o + 2]);
    if (moved > 0.45 && up > -0.45) faceFlips++;
    accRot.set(i, accRot.get(i) + qAng(qOf(prev, i), qOf(table.P, i)));
  }
  prev = table.P.slice();
  if (sawBusy && !table.sim.busy?.() && samples >= 20) break; // 只檢查抓牌飛行，補花亮牌與到位站起另計
}

assert.ok(samples >= 20, '應能觀察抓牌過程');
assert.equal(jumps, 0, '抓牌不可瞬移 max=' + maxStep.toFixed(3));
assert.equal(faceFlips, 0, '抓牌飛行途中應保持蓋牌，不可半空翻面');

for (const i of dealt) {
  const acc = accRot.get(i), net = qAng(startQ.get(i), qOf(table.P, i));
  if (acc > maxAcc) maxAcc = acc;
  if (acc > Math.PI * 1.12 || acc - net > 0.55) spinOver++;
}
assert.equal(spinOver, 0, '抓牌不可整圈打轉 maxAccDeg=' + (maxAcc * 180 / Math.PI).toFixed(1));

for (let n = 0; n < 400 && table.G.ph === 12; n++) step();
assert.ok(table.G.ph === 12 || table.G.ph === 13, '抓牌後應進入補花或打牌');

for (let n = 0; n < 800 && table.G.ph !== 13; n++) { readyIfNeeded(); step(); }
assert.equal(table.G.ph, 13, '應進入打牌才能觀察進牌');

function waitDrawReady(max = 220) {
  for (let n = 0; n < max && table.E && !table.E.r; n++) {
    if (table.E.s === 'draw') return;
    if (table.E.s === 'hua' || table.E.s === 'flower') { step(30); continue; }
    if (table.E.s === 'claim' || table.E.s === 'rob') {
      for (let p = 0; p < 4; p++) if (X.options(table.E, p)) X.act(table.E, p, 'pass');
      X.resolve(table.E, true);
      table.changed();
      step(2);
      continue;
    }
    if (table.E.s === 'act') {
      const choice = X.bot(table.E, table.E.t);
      if (choice && choice[0] !== 'hu') table.perform(table.E.t, ...choice);
      else table.perform(table.E.t, 'd', table.E.dr >= 0 ? table.E.dr : table.E.h[table.E.t][0]);
      step(8);
    } else step(4);
  }
}

if (table.E.s !== 'draw') waitDrawReady();
assert.equal(table.E.s, 'draw', '應輪到摸牌');
step(30);
assert.ok(table.E.dr >= 0, '自動摸牌後應有進牌');
const drawn = table.E.dr;
const drawStart = qOf(table.P, drawn);
let drawAcc = 0, drawFlip = 0, drawPrev = table.P.slice();
for (let n = 0; n < 36; n++) {
  step();
  const o = drawn * 7;
  const moved = Math.hypot(table.P[o] - drawPrev[o], table.P[o + 2] - drawPrev[o + 2]);
  if (moved > 0.45 && X.upY(table.P, drawn) > -0.45) drawFlip++;
  drawAcc += qAng(qOf(drawPrev, drawn), qOf(table.P, drawn));
  drawPrev = table.P.slice();
}
const drawNet = qAng(drawStart, qOf(table.P, drawn));
assert.equal(drawFlip, 0, '進牌飛行途中應保持蓋牌，到位再站起');
assert.ok(drawAcc < Math.PI * 1.12, '進牌不可整圈打轉 accDeg=' + (drawAcc * 180 / Math.PI).toFixed(1));
assert.ok(drawAcc - drawNet < 0.55, '進牌應走最短路徑，不可來回多轉');

console.log('deal anim ok', { samples, maxStep: +maxStep.toFixed(3), maxAccDeg: +(maxAcc * 180 / Math.PI).toFixed(1), drawAccDeg: +(drawAcc * 180 / Math.PI).toFixed(1) });
