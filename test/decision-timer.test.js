// 決策倒數：進度條數學、伺服器逾時代打、出手後立刻清掉計時
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';
import { barFillRatio, decisionBarView, remainingMs } from '../shared/decisionTimer.js';

const totalMs = 12000;
const timerAt = elapsed => ({
  seats: [0],
  startedAt: 1_000_000,
  deadlineAt: 1_000_000 + totalMs,
  totalMs
});
const nowAt = elapsed => 1_000_000 + elapsed;

assert.equal(barFillRatio(totalMs, totalMs), null, '0% elapsed 應隱藏');
assert.equal(barFillRatio(totalMs * 0.75, totalMs), null, '25% elapsed 應隱藏');
assert.equal(barFillRatio(totalMs * 0.5, totalMs), null, '50% elapsed 應隱藏');
assert.ok(Math.abs(barFillRatio(totalMs * 0.5 - 1, totalMs) - 1) < 0.001, '剛過 50% 應接近滿格');
assert.equal(barFillRatio(totalMs * 0.25, totalMs), 0.5, '75% elapsed 應剩一半');
assert.equal(barFillRatio(0, totalMs), 0, '100% elapsed 應為 0');

for (const [elapsed, hidden, fill] of [
  [0, true, 1],
  [totalMs * 0.25, true, 1],
  [totalMs * 0.5, true, 1],
  [totalMs * 0.5 + 1, false, 1],
  [totalMs * 0.75, false, 0.5],
  [totalMs, false, 0]
]) {
  const view = decisionBarView(timerAt(elapsed), nowAt(elapsed));
  assert.equal(view.visible, !hidden, `elapsed ${elapsed} visible`);
  if (!hidden) assert.ok(Math.abs(view.fill - fill) < 0.001, `elapsed ${elapsed} fill ${view.fill}`);
}

assert.equal(remainingMs(timerAt(0), nowAt(3000)), 9000);

const X = await loadEngine();
let clock = 5_000_000;
const table = new Table(X, '8642', { now: () => clock });
const users = [0, 1, 2, 3].map(i => ({ id: 'd' + i, token: 'dt' + i, ws: { readyState: 1 } }));
users.forEach((u, i) => table.join(u, 'T' + i));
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
  if (table.G.ph === 11 && !table.rollT && !table.G.dv) {
    const seat = table.G.ds, uid = table.G.seats[seat];
    if (uid && table.players.get(uid)) table.intent(uid, { k: 'dice', v: [0, 0, 80, 80, clock] });
  }
  step();
}
assert.equal(table.G.ph, 13, '應進入打牌');
assert.equal(table.E.s, 'act', '開局應輪到莊家出牌');

const actor = table.E.t;
const actorId = table.G.seats[actor];
const snap0 = table.snapshot(actorId);
assert.ok(Number.isFinite(snap0.serverNow), '快照應帶 serverNow');
assert.ok(snap0.decisionTimer, '出牌回合應廣播 decisionTimer');
assert.deepEqual(snap0.decisionTimer.seats, [actor]);
assert.equal(snap0.decisionTimer.totalMs, (table.G.rule.s || 12) * 1000);
assert.equal(snap0.decisionTimer.deadlineAt, snap0.decisionTimer.startedAt + snap0.decisionTimer.totalMs);

const tile = table.E.dr >= 0 && table.E.h[actor].includes(table.E.dr) ? table.E.dr : table.E.h[actor][0];
assert.equal(table.perform(actor, 'd', tile), true);
const snapAct = table.snapshot(actorId);
assert.ok(!snapAct.decisionTimer || !snapAct.decisionTimer.seats.includes(actor) || table.E.s !== 'act', '出手後應清掉該座位的出牌計時');

for (let n = 0; n < 80 && table.E && (table.E.s === 'claim' || table.E.s === 'rob'); n++) {
  for (let p = 0; p < 4; p++) if (X.options(table.E, p)) table.perform(p, 'pass');
  step(2);
}
for (let n = 0; n < 120 && table.E && table.E.s !== 'act' && !table.E.r; n++) {
  if (table.E.s === 'draw' || table.E.s === 'hua' || table.E.s === 'flower') step(4);
  else if (table.E.s === 'claim' || table.E.s === 'rob') {
    for (let p = 0; p < 4; p++) if (X.options(table.E, p)) table.perform(p, 'pass');
    step(2);
  } else step(2);
}
assert.equal(table.E.s, 'act', '應再輪到下一家出牌');

const waiter = table.E.t;
const waitId = table.G.seats[waiter];
const beforeDiscard = table.E.d.length;
const waitSnap = table.snapshot(waitId);
assert.ok(waitSnap.decisionTimer, '等待出牌時應有 decisionTimer');
assert.deepEqual(waitSnap.decisionTimer.seats, [waiter]);
clock = waitSnap.decisionTimer.deadlineAt + 5;
table.tick(1 / 40);
assert.ok(table.E.d.length > beforeDiscard || table.E.s !== 'act' || table.E.t !== waiter, '逾時後應自動出牌並換人');
const afterTimeout = table.snapshot(waitId);
if (table.E.s === 'act') assert.notEqual(table.E.t, waiter, '逾時後應換下一家');
assert.ok(!afterTimeout.decisionTimer || !afterTimeout.decisionTimer.seats.includes(waiter) || table.E.t !== waiter, '逾時換人之後不應再顯示原座位出牌條');

if (table.E.s === 'claim' || table.E.s === 'rob') {
  const claimSnap = table.snapshot(waitId);
  if (claimSnap.decisionTimer) {
    clock = claimSnap.decisionTimer.deadlineAt + 5;
    table.tick(1 / 40);
    assert.ok(table.E.s !== 'claim' && table.E.s !== 'rob' || table.E.r, '喊牌逾時應自動過並推進');
  } else {
    clock += table.claimLimitMs() + 20;
    table.tick(1 / 40);
    assert.ok(table.E.s !== 'claim' && table.E.s !== 'rob' || table.E.r, '無人思考時喊牌窗仍應在時限後結束');
  }
}

console.log('decision timer ok');
