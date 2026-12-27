// 疊牌結束到擲骰開始：牌墩必須停在標準牆位，不得抽動
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';
import { wallSlots } from '../src/fog.js';

const X = await loadEngine();
let clock = 4_000_000;
const table = new Table(X, '8640', { fast: true, now: () => clock });
const users = [0, 1, 2, 3].map(i => ({ id: 'g' + i, token: 'gt' + i, ws: { readyState: 1 } }));
users.forEach((u, i) => table.join(u, 'G' + i));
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
for (let f = 0; f < 20; f++) {
  for (let s = 0; s < 4; s++) table.intent(users[s].id, { k: 'h', h: [[9 * Math.sin(f / 3 + s), 8 * Math.cos(f / 4 + s), 0]] });
  step();
}
users.forEach(u => table.intent(u.id, { k: 'rd' }));
for (let n = 0; n < 800 && table.G.ph !== 3; n++) step();
assert.equal(table.G.ph, 3, '應進入疊牌');
for (let n = 0; n < 800 && table.G.ph === 3; n++) step();
assert.equal(table.G.ph, 11, '疊完應進入擲骰');
const afterGather = table.P.slice();
const { order } = wallSlots(X, table.P);
assert.equal(order.filter(i => i == null).length, 0, '牌牆槽位不可缺牌');
assert.equal(new Set(order).size, 144);

let maxDelta = 0;
for (let n = 0; n < 12; n++) {
  step();
  for (let i = 0; i < 144; i++) {
    const d = Math.hypot(
      table.P[i * 7] - afterGather[i * 7],
      table.P[i * 7 + 1] - afterGather[i * 7 + 1],
      table.P[i * 7 + 2] - afterGather[i * 7 + 2]
    );
    maxDelta = Math.max(maxDelta, d);
  }
}
assert.ok(maxDelta < 1e-6, `疊牌結束到擲骰前牌墩不可抽動，最大位移 ${maxDelta}`);
assert.equal(table.G.ph, 11);

console.log('gather dice ok', { maxDelta });
