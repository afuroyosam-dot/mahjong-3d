// 輪到摸牌時伺服器自動從牌頭拿牌，不必按摸牌；喊牌窗與補花過程仍完整保留
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';

const X = await loadEngine();
let clock = 4_000_000;
const table = new Table(X, '2468', { now: () => clock });
const users = [0, 1, 2, 3].map(i => ({ id: 'u' + i, token: 'tok' + i, ws: { readyState: 1 } }));
users.forEach((u, i) => table.join(u, 'A' + i));
users.forEach(u => table.intent(u.id, { k: 'rd' }));

const step = (n = 1) => { for (let i = 0; i < n; i++) { clock += 25; table.tick(1 / 40); } };
const readyIfNeeded = () => {
  if ([0, 10, 2, 14].includes(table.G.ph)) users.forEach(u => { if (table.rdOf(u.id) !== table.G.k) table.intent(u.id, { k: 'rd' }); });
};

for (let n = 0; n < 30000 && table.G.ph !== 13; n++) {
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
  step();
}
assert.equal(table.G.ph, 13, '應進入打牌');
assert.ok(table.E, '應有牌局');
assert.equal(table.E.s, 'act', '開局補花後由莊家先打，不必摸牌');

function waitDrawReady(max = 80) {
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
      step(4);
    } else step(4);
  }
}

function discardSafe() {
  const E = table.E;
  const tile = E.dr >= 0 && E.h[E.t].includes(E.dr) ? E.dr : E.h[E.t].slice().sort(X.byKind).reverse().find(i => X.kOf(i) !== E.nd);
  assert.equal(table.perform(E.t, 'd', tile), true);
}

// 莊家打出後，先進入喊牌窗，不能立刻跳到下一家摸牌
discardSafe();
assert.equal(table.E.s, 'claim', '打出後應先進入喊牌窗');
const claimAge0 = clock;
step(8);
assert.equal(table.E.s, 'claim', '喊牌窗未結束前不可自動摸牌');
assert.ok(clock - claimAge0 < 650);

if ([0, 1, 2, 3].some(p => X.options(table.E, p))) {
  for (let p = 0; p < 4; p++) if (X.options(table.E, p)) X.act(table.E, p, 'pass');
}
for (let n = 0; n < 80 && table.E.s === 'claim'; n++) step();
assert.ok(table.E.s === 'draw' || table.E.s === 'act' || table.E.s === 'hua' || table.E.r, '喊牌窗結束後應進入摸牌或有人喊牌');

if (table.E.s !== 'draw') waitDrawReady();
assert.equal(table.E.s, 'draw', '無人喊牌後應輪到下一家摸牌');

const drawer = table.E.t;
const wallBefore = table.E.w.length;
const handBefore = table.E.h[drawer].length;
const head = table.E.w[0];
const drawSeatUser = users.find(u => table.G.seats[drawer] === u.id);
assert.ok(drawSeatUser, '摸牌座位應是真人');

step(8);
assert.equal(table.E.s, 'draw', '剛輪到摸牌時應先停一小拍，讓人看到牌頭');
assert.equal(table.E.w.length, wallBefore, '停拍期間牌牆還不能少一張');

const snap = table.snapshot(drawSeatUser.id);
assert.equal(snap.view.s, 'draw');
const view = { ...snap.view, rule: table.G.rule, w: Array(snap.view.wlen || 0).fill(0) };
assert.deepEqual(X.options(view, snap.seat), { draw: 1 }, '客戶端仍知道輪到摸牌，但畫面不再需要按鈕');

for (let n = 0; n < 80 && table.E.s === 'draw'; n++) step();
assert.notEqual(table.E.s, 'draw', '停拍結束後應自動摸牌');
assert.equal(table.E.w.length, wallBefore - 1, '自動摸牌應從牌頭拿走原來那張');
assert.ok(!table.E.w.includes(head));
assert.ok(table.E.s === 'act' || table.E.s === 'hua', '摸到一般牌進入出牌，摸到花進入補花');
if (table.E.s === 'act') {
  assert.equal(table.E.h[drawer].length, handBefore + 1);
  assert.equal(table.E.dr, head);
  assert.ok(table.sim.busy(), '摸牌後應播放牌離牆入手的動作');
  const opt = X.options(table.E, drawer);
  assert.ok(opt?.d, '摸完應能直接打牌');
}

let sawHua = table.E.s === 'hua';
let sawAuto = 1;
let huaBeat = false;
for (let n = 0; n < 800 && table.E && !table.E.r && (sawAuto < 8 || !huaBeat); n++) {
  const E = table.E;
  if (E.s === 'draw') {
    const before = E.w.length, tile = E.w[0];
    for (let k = 0; k < 80 && table.E.s === 'draw'; k++) step();
    assert.notEqual(table.E.s, 'draw', '後續每一輪也應自動摸牌');
    assert.equal(table.E.w[0] === tile, false);
    assert.ok(table.E.w.length === before - 1 || table.E.s === 'hua' || table.E.r);
    if (table.E.s === 'hua') sawHua = true;
    sawAuto++;
    continue;
  }
  if (E.s === 'hua') {
    sawHua = true;
    const flowers = E.f[E.t].length, wall = E.w.length, q = E.q;
    step(8);
    assert.equal(table.E.s, 'hua', '摸到花應先停住，讓人看到補花');
    assert.equal(table.E.q, q, '補花停拍期間不可立刻從牌尾補牌');
    for (let k = 0; k < 40 && table.E.s === 'hua'; k++) step();
    assert.ok(table.E.f.flat().length >= flowers, '補花應先亮出花牌');
    assert.ok(table.E.w.length <= wall, '補花應從牌尾拿牌');
    huaBeat = true;
    continue;
  }
  if (E.s === 'claim' || E.s === 'rob') {
    const pending = [0, 1, 2, 3].some(p => X.options(E, p));
    if (pending) {
      step(8);
      assert.ok(table.E.s === 'claim' || table.E.s === 'rob' || table.E.r, '有人能喊時不可立刻跳過喊牌窗');
    }
    for (let p = 0; p < 4; p++) if (X.options(table.E, p)) X.act(table.E, p, 'pass');
    X.resolve(table.E, true);
    table.changed();
    step(3);
    continue;
  }
  if (E.s === 'act') {
    const opt = X.options(E, E.t);
    if (opt?.hu || opt?.kong) {
      assert.ok(opt.d, '自摸或槓的按鈕出現時仍可直接打牌');
    }
    const choice = X.bot(E, E.t);
    if (choice && choice[0] === 'hu') table.perform(E.t, 'd', E.dr >= 0 ? E.dr : E.h[E.t][0]);
    else if (choice) table.perform(E.t, ...choice);
    step(6);
  } else step(4);
}

assert.ok(sawAuto >= 4, '應連續自動摸過多輪');
const dealtFlowers = table.E?.f?.flat?.().length || 0;
if (!(sawHua && huaBeat) && dealtFlowers === 8 && (table.E?.w || []).every(i => !X.isFl(i))) {
  sawHua = true; huaBeat = true; // 開局已把八張花補完，牌牆裡不再有花可摸
}
assert.ok(sawHua && huaBeat, '應看過一次摸到花並完成補花停拍');
console.log('auto-draw ok', 'draws', sawAuto, 'hua', sawHua, 'state', table.E?.s);
