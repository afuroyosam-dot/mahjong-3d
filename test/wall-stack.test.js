// 砌牌完成後四面牆都必須是同一 (x,z) 的兩層疊牌，不可並排、不可 T 字交叉
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';
import { wallSlots } from '../src/fog.js';

const X = await loadEngine();
let clock = 4_200_000;
const table = new Table(X, '8641', { fast: true, now: () => clock });
const users = [0, 1, 2, 3].map(i => ({ id: 's' + i, token: 'st' + i, ws: { readyState: 1 } }));
users.forEach((u, i) => table.join(u, 'S' + i));
const step = (n = 1) => { for (let i = 0; i < n; i++) { clock += 50; table.tick(1 / 20); } };

users.forEach(u => table.intent(u.id, { k: 'rd' }));
for (let n = 0; n < 900 && table.G.ph !== 10; n++) {
  if (table.G.ph === 8) {
    const b = table.picker();
    if (b >= 0) {
      const w = [0, 1, 2, 3].find(x => !table.G.pk.includes(x));
      table.intent(table.G.seats[b], { k: 'pt', w });
    }
  }
  step();
}
users.forEach(u => table.intent(u.id, { k: 'rd' }));
for (let n = 0; n < 500 && table.G.ph !== 2; n++) step();
assert.equal(table.G.ph, 2);
for (let f = 0; f < 16; f++) {
  for (let s = 0; s < 4; s++) table.intent(users[s].id, { k: 'h', h: [[9 * Math.sin(f / 3 + s), 8 * Math.cos(f / 4 + s), 0]] });
  step();
}
users.forEach(u => table.intent(u.id, { k: 'rd' }));
for (let n = 0; n < 800 && table.G.ph !== 3; n++) step();
assert.equal(table.G.ph, 3, '應進入疊牌');
for (let n = 0; n < 800 && table.G.ph === 3; n++) step();
assert.ok(table.G.ph === 11 || table.G.ph === 12 || table.G.ph === 13, '疊完應進入擲骰或後續階段');

function assertStacked(P, label) {
  const { slot, order } = wallSlots(X, P);
  assert.equal(order.filter(i => i == null).length, 0, label + ' 牌牆槽位不可缺牌');
  assert.equal(new Set(order).size, 144, label + ' 144 張都要入牆');
  const stacks = [];
  for (let s = 0; s < 4; s++) {
    const c = Math.cos(s * Math.PI / 2), n = Math.sin(s * Math.PI / 2);
    for (let j = 0; j < 18; j++) {
      const bot = order[s * 36 + j * 2], top = order[s * 36 + j * 2 + 1];
      assert.ok(bot != null && top != null, `${label} 第 ${s} 牆第 ${j} 墩缺牌`);
      const bx = P[bot * 7], by = P[bot * 7 + 1], bz = P[bot * 7 + 2];
      const tx = P[top * 7], ty = P[top * 7 + 1], tz = P[top * 7 + 2];
      assert.ok(Math.hypot(bx - tx, bz - tz) < 0.05, `${label} 第 ${s} 牆第 ${j} 墩上下層必須同一 (x,z)，偏差 ${Math.hypot(bx - tx, bz - tz)}`);
      assert.ok(Math.abs(by - X.TH / 2) < 0.05, `${label} 下層高度應為 TH/2，實際 ${by}`);
      assert.ok(Math.abs(ty - X.TH * 1.5) < 0.05, `${label} 上層高度應為 TH*1.5，實際 ${ty}`);
      assert.ok(Math.abs((ty - by) - X.TH) < 0.08, `${label} 上下層高度差應約 TH，實際 ${ty - by}`);
      const o = bx * n + bz * c;
      assert.ok(Math.abs(o - X.WD) < 0.2, `${label} 第 ${s} 牆應貼在 WD，實際 o=${o}`);
      stacks.push({ s, j, x: bx, z: bz });
    }
  }
  for (let a = 0; a < stacks.length; a++) {
    for (let b = a + 1; b < stacks.length; b++) {
      const d = Math.hypot(stacks[a].x - stacks[b].x, stacks[a].z - stacks[b].z);
      assert.ok(d > 2.4, `${label} 不同墩不可重疊或 T 字交叉，距離 ${d} (${stacks[a].s}:${stacks[a].j} vs ${stacks[b].s}:${stacks[b].j})`);
    }
    assert.ok(Math.abs(stacks[a].x) < X.HALF - 1 && Math.abs(stacks[a].z) < X.HALF - 1, `${label} 牌牆應在桌內`);
  }
  const sides = [0, 0, 0, 0];
  for (const sl of slot) sides[sl.side]++;
  assert.deepEqual(sides, [36, 36, 36, 36], label + ' 每面牆 36 張');
}

assertStacked(table.P, '疊牌完成');
for (let n = 0; n < 2500 && table.G.ph !== 13; n++) {
  if (table.G.ph === 11 && !table.rollT) {
    const uid = table.G.seats[table.G.ds];
    if (uid && table.players.get(uid)) table.intent(uid, { k: 'dice', v: [0, 12, 0, -90, clock] });
  }
  step();
}
assert.equal(table.G.ph, 13, '應進入打牌');
const wallLeft = [];
for (let i = 0; i < 144; i++) {
  if (table.E.h.flat().includes(i) || table.E.f.flat().includes(i) || table.E.d.includes(i)) continue;
  wallLeft.push(i);
}
assert.ok(wallLeft.length > 0, '打牌開始時牌牆應仍有牌');
for (const i of wallLeft) {
  const y = table.P[i * 7 + 1];
  assert.ok(Math.abs(y - X.TH / 2) < 0.08 || Math.abs(y - X.TH * 1.5) < 0.08, `打牌中牌牆高度異常 ${y}`);
  let best = 99;
  for (let s = 0; s < 4; s++) {
    const o = table.P[i * 7] * Math.sin(s * Math.PI / 2) + table.P[i * 7 + 2] * Math.cos(s * Math.PI / 2);
    best = Math.min(best, Math.abs(o - X.WD));
  }
  assert.ok(best < 0.35, `打牌中牌牆不可並排到 WD+3.7，偏差 ${best}`);
}

console.log('wall stack ok', { phase: table.G.ph, wallLeft: wallLeft.length });
