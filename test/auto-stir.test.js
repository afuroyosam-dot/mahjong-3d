// 電腦不再自動搓牌；玩家按下自動代搓後，伺服器用物理手推動牌，關掉就停
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';

const X = await loadEngine();
const PH = { look: 0, turn: 1, wash: 2, clear: 5, stir: 6, seated: 10 };

let clock = 4_000_000;
const table = new Table(X, '9753', { fast: true, now: () => clock });

{
  let live = Date.now();
  const liveTable = new Table(X, '9754', { fast: true, now: () => live });
  const u = { id: 'live0', token: 'livetok', ws: { readyState: 1 } };
  liveTable.join(u, '實時');
  liveTable.intent(u.id, { k: 'ab', i: -1 });
  liveTable.intent(u.id, { k: 'ab', i: -1 });
  liveTable.intent(u.id, { k: 'ab', i: -1 });
  liveTable.intent(u.id, { k: 'rd' });
  for (let n = 0; n < 400 && liveTable.G.ph !== 6; n++) { live += 50; liveTable.tick(1 / 20); }
  assert.equal(liveTable.G.ph, 6, '實時鐘也應進入搓風');
  assert.equal(liveTable.intent(u.id, { k: 'au', on: 1 }).ok, true);
  live += 50; liveTable.tick(1 / 20);
  assert.equal(liveTable.G.ph, 6, '實時鐘代搓時應仍在搓風');
  assert.ok([...liveTable.sim.hands.keys()].some(k => String(k).startsWith('auto')), '實時鐘代搓不該讓伺服器中斷');
}
const human = { id: 'u0', token: 'tok0', ws: { readyState: 1 } };
table.join(human, '阿明');
table.intent(human.id, { k: 'ab', i: -1 });
table.intent(human.id, { k: 'ab', i: -1 });
table.intent(human.id, { k: 'ab', i: -1 });
assert.equal(table.G.seats.filter(id => String(id).startsWith('bot')).length, 3, '應坐滿三個電腦');

const step = (n = 1) => { for (let i = 0; i < n; i++) { clock += 50; table.tick(1 / 20); } };
const autoHands = () => [...table.sim.hands.keys()].filter(k => String(k).startsWith('auto'));
const moved = (A, B) => {
  let n = 0, max = 0;
  for (let i = 0; i < 144; i++) {
    const d = Math.hypot(A[i * 7] - B[i * 7], A[i * 7 + 1] - B[i * 7 + 1], A[i * 7 + 2] - B[i * 7 + 2]);
    if (d > 0.15) n++;
    max = Math.max(max, d);
  }
  return { n, max };
};

table.intent(human.id, { k: 'rd' });
for (let n = 0; n < 400 && table.G.ph !== PH.stir; n++) step();
assert.equal(table.G.ph, PH.stir, '應進入搓風牌');

step(1);
assert.equal(table.G.ph, PH.stir, '檢查時仍應在搓風');
assert.deepEqual(autoHands(), [], '搓風時電腦不該自己出手');
assert.ok(!table.bh || !Object.keys(table.bh).length, '沒人按代搓時不該有自動手');
const auOn = table.intent(human.id, { k: 'au', on: 1 });
assert.equal(auOn.ok, true, auOn.why || '現在不能代搓');
step(1);
assert.equal(table.G.ph, PH.stir, '代搓期間仍應在搓風');
assert.ok(autoHands().length >= 1, '按下自動代搓後應出現伺服器手');
assert.ok(table.bh && table.bh[table.G.seats.indexOf(human.id)], '代搓手位置應送給客戶端');
const stir0 = table.P.slice();
const hand0 = table.bh[table.G.seats.indexOf(human.id)].slice();
let stir1 = { n: 0, max: 0 }, hand1 = hand0;
for (let i = 0; i < 6 && table.G.ph === PH.stir; i++) {
  step();
  stir1 = moved(stir0, table.P);
  if (table.bh?.[table.G.seats.indexOf(human.id)]) hand1 = table.bh[table.G.seats.indexOf(human.id)];
  if (stir1.max > 0.2) break;
}
assert.ok(stir1.n >= 1 && stir1.max > 0.2, '代搓應以物理推動風牌，位移 ' + stir1.max);
assert.ok(hand1 && Math.hypot(hand1[0], hand1[1]) < 22, '搓風代搓手應留在桌心附近');
assert.ok(Math.hypot(hand1[0] - hand0[0], hand1[1] - hand0[1]) > 0.2, '代搓手應在桌心移動');
if (table.G.ph === PH.stir) {
  assert.equal(table.intent(human.id, { k: 'au', on: 0 }).ok, true);
  step(1);
  assert.deepEqual(autoHands(), [], '關掉代搓後自動手應消失');
}

for (let n = 0; n < 800 && table.G.ph !== PH.seated; n++) {
  if (table.G.ph === 8) {
    const b = table.picker();
    if (b >= 0) {
      const w = [0, 1, 2, 3].find(x => !table.G.pk.includes(x));
      const uid = table.G.seats[b];
      if (uid === human.id) table.intent(uid, { k: 'pt', w });
    }
  }
  step();
}
assert.equal(table.G.ph, PH.seated, '應完成抽位');
table.intent(human.id, { k: 'rd' });
for (let n = 0; n < 400 && table.G.ph !== PH.wash; n++) step();
assert.equal(table.G.ph, PH.wash, '應進入洗牌');

step(30);
assert.deepEqual(autoHands(), [], '洗牌時電腦不該自己出手');
assert.equal(table.rdOf('bot1') === table.G.k || table.G.seats.filter(id => String(id).startsWith('bot')).every(id => table.rdOf(id) === table.G.k), true, '電腦應自動準備，不擋住流程');

const wash0 = table.P.slice();
assert.equal(table.intent(human.id, { k: 'au', on: 1 }).ok, true);
step(36);
assert.ok(autoHands().length >= 1, '洗牌代搓應出手');
const wash1 = moved(wash0, table.P);
assert.ok(wash1.n >= 3 && wash1.max > 0.4, '洗牌代搓應推動桌上的牌，移動張數 ' + wash1.n);
assert.equal(table.snapshot(human.id).g.as[table.G.seats.indexOf(human.id)], 1);

assert.equal(table.intent(human.id, { k: 'au', on: 0 }).ok, true);
step(3);
assert.deepEqual(autoHands(), [], '洗牌關掉代搓後應停手');
assert.equal(table.snapshot(human.id).g.as[table.G.seats.indexOf(human.id)], 0);

assert.equal(table.intent(human.id, { k: 'au', on: 1 }).ok, true);
step(4);
table.intent(human.id, { k: 'rd' });
for (let n = 0; n < 400 && table.G.ph === PH.wash; n++) step();
assert.notEqual(table.G.ph, PH.wash, '準備後應離開洗牌');
assert.equal(table.players.get(human.id).autoStir, false, '離開洗牌後代搓應自動關閉');
assert.deepEqual(autoHands(), [], '離開洗牌後不該留下自動手');

console.log('auto stir ok', { stirMove: +stir1.max.toFixed(2), washMoved: wash1.n, washMax: +wash1.max.toFixed(2) });
