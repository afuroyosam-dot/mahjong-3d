// 洗牌開始自動代搓；軌跡覆蓋全桌；玩家仍可隨時插手；關掉就停
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';
import { washAutoHands, washSeed, stirAutoHand, bhHands, visibleWashHands } from '../src/autoshuffle.js';

const X = await loadEngine();
const PH = { look: 0, turn: 1, wash: 2, clear: 5, stir: 6, seated: 10 };

{
  const seed = washSeed(123456, 3, 1);
  const a = washAutoHands(1, seed, 1.25), b = washAutoHands(1, seed, 1.25);
  assert.deepEqual(a, b, '同一局同一時刻的代搓軌跡應可重現');
  const c = washAutoHands(1, washSeed(123456, 4, 1), 1.25);
  assert.ok(Math.hypot(a[0][0] - c[0][0], a[0][1] - c[0][1]) > 0.4, '不同局相位應錯開');
  let minC = [99, 99, 99, 99], maxR = 0, minR = 99, maxX = 0, maxZ = 0;
  const corners = [[-30.4, -30.4], [30.4, -30.4], [30.4, 30.4], [-30.4, 30.4]];
  for (let t = 0; t < 16; t += 0.05) {
    for (const h of washAutoHands(0, seed, t)) {
      maxR = Math.max(maxR, Math.hypot(h[0], h[1]));
      minR = Math.min(minR, Math.hypot(h[0], h[1]));
      maxX = Math.max(maxX, Math.abs(h[0])); maxZ = Math.max(maxZ, Math.abs(h[1]));
      corners.forEach((c0, i) => { minC[i] = Math.min(minC[i], Math.hypot(h[0] - c0[0], h[1] - c0[1])); });
    }
  }
  assert.ok(maxR > 24, '代搓應掃到桌緣，最遠 ' + maxR);
  assert.ok(minR < 8, '代搓應回到桌心，最近 ' + minR);
  assert.ok(maxX > 29 && maxZ > 29, `代搓應進入方桌四角，|x|=${maxX} |z|=${maxZ}`);
  assert.ok(minC.every(d => d < 4.2), '代搓應耙過四角，最近距離 ' + minC.map(d => d.toFixed(1)).join(','));
  assert.deepEqual(visibleWashHands([0, 0], {}), [], '只有代搓時不該顯示手');
  assert.equal(visibleWashHands([[3, 4, 0], 0], {}).length, 1, '真人按在桌上才顯示手');
  const stir = stirAutoHand(0, seed, 0.8);
  assert.ok(Math.hypot(stir[0], stir[1]) < 12, '搓風代搓應留在桌心');
}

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
const bh0 = () => bhHands(table.bh?.[table.G.seats.indexOf(human.id)])[0];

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
assert.ok(bh0(), '代搓手位置應送給客戶端');
const stir0 = table.P.slice();
const hand0 = bh0().slice();
let stir1 = { n: 0, max: 0 }, hand1 = hand0;
for (let i = 0; i < 6 && table.G.ph === PH.stir; i++) {
  step();
  stir1 = moved(stir0, table.P);
  if (bh0()) hand1 = bh0();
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

step(2);
assert.equal(table.players.get(human.id).autoStir, true, '進入洗牌應自動開始代搓');
assert.ok(autoHands().length >= 2, '洗牌代搓應同時出兩隻手');
assert.equal(table.snapshot(human.id).g.as[table.G.seats.indexOf(human.id)], 1);
assert.equal(table.rdOf('bot1') === table.G.k || table.G.seats.filter(id => String(id).startsWith('bot')).every(id => table.rdOf(id) === table.G.k), true, '電腦應自動準備，不擋住流程');

const wash0 = table.P.slice();
const nb = X.neighbours(wash0);
const mix0 = X.mixed(wash0, nb);
step(80);
const wash1 = moved(wash0, table.P);
const mix1 = X.mixed(table.P, nb);
assert.ok(wash1.n >= 40 && wash1.max > 1.2, '自動洗牌應推動大部分牌，移動張數 ' + wash1.n);
assert.ok(mix1 > mix0 + 0.08, `自動洗牌應提高洗勻度，${mix0.toFixed(3)} -> ${mix1.toFixed(3)}`);
let outer = 0; for (let i = 0; i < 144; i++) if (Math.hypot(table.P[i * 7], table.P[i * 7 + 2]) > 16) outer++;
assert.ok(outer >= 8, '自動洗牌應把牌帶到外圈，外圈張數 ' + outer);

table.intent(human.id, { k: 'h', h: [[9, 7, 0]] });
step(2);
assert.ok(autoHands().length >= 2, '玩家插手時自動代搓應繼續');
assert.ok([...table.sim.hands.keys()].some(k => String(k).startsWith(human.id)), '玩家自己的手也應同時在桌上');

assert.equal(table.intent(human.id, { k: 'au', on: 0 }).ok, true);
table.intent(human.id, { k: 'h', h: 0 });
step(3);
assert.deepEqual(autoHands(), [], '洗牌關掉代搓後應停手');
assert.equal(table.snapshot(human.id).g.as[table.G.seats.indexOf(human.id)], 0);

assert.equal(table.intent(human.id, { k: 'au', on: 1 }).ok, true);
step(4);
assert.ok(autoHands().length >= 2, '重新打開代搓應再出手');
table.intent(human.id, { k: 'rd' });
for (let n = 0; n < 400 && table.G.ph === PH.wash; n++) step();
assert.notEqual(table.G.ph, PH.wash, '準備後應離開洗牌');
assert.equal(table.players.get(human.id).autoStir, false, '離開洗牌後代搓應自動關閉');
assert.deepEqual(autoHands(), [], '離開洗牌後不該留下自動手');

console.log('auto stir ok', { stirMove: +stir1.max.toFixed(2), washMoved: wash1.n, washMax: +wash1.max.toFixed(2), mix0: +mix0.toFixed(3), mix1: +mix1.toFixed(3), outer });
