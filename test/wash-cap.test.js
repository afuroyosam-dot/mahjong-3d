// 洗牌最長 30 秒：逾時必進砌牌；全員準備仍可提前結束；砌牌只從當下牌位收牌
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table, PH, WASH_LIMIT_MS } from '../src/table.js';

const X = await loadEngine();

function makeUsers(n, prefix) {
  return Array.from({ length: n }, (_, i) => ({ id: prefix + i, token: prefix + 't' + i, ws: { readyState: 1 } }));
}

function pickIfNeeded(table) {
  if (table.G.ph !== PH.pick) return;
  const b = table.picker();
  if (b < 0) return;
  const w = [0, 1, 2, 3].find(x => !table.G.pk.includes(x));
  table.intent(table.G.seats[b], { k: 'pt', w });
}

async function enterWash(prefix, clock0) {
  let clock = clock0;
  const table = new Table(X, prefix, { fast: true, now: () => clock });
  const users = makeUsers(4, prefix);
  users.forEach((u, i) => table.join(u, prefix + i));
  const step = (n = 1, dt = 50) => { for (let i = 0; i < n; i++) { clock += dt; table.tick(1 / 20); } };
  const readyAll = () => users.forEach(u => {
    const r = table.intent(u.id, { k: 'rd', on: 1 });
    assert.equal(r.ok, true, r.why || prefix + ' 準備失敗');
  });
  readyAll();
  step(2);
  for (let n = 0; n < 1200 && table.G.ph !== PH.seated; n++) { pickIfNeeded(table); step(); }
  assert.equal(table.G.ph, PH.seated, prefix + ' 應完成抽位');
  readyAll();
  step(2);
  for (let n = 0; n < 500 && table.G.ph !== PH.wash; n++) step();
  assert.equal(table.G.ph, PH.wash, prefix + ' 應進入洗牌');
  step(2);
  return { table, users, step, readyAll, get clock() { return clock; }, set clock(v) { clock = v; } };
}

assert.equal(WASH_LIMIT_MS, 30000, '洗牌上限應為 30 秒');

{
  const ctx = await enterWash('wc1', 4_100_000);
  const { table, users } = ctx;
  const snap0 = table.snapshot(users[0].id);
  assert.ok(snap0.washTimer, '洗牌開始應廣播 washTimer');
  assert.equal(snap0.washTimer.totalMs, 30000);
  assert.equal(snap0.washTimer.deadlineAt, snap0.washTimer.startedAt + 30000);
  assert.ok(snap0.washTimer.remainingMs > 29000 && snap0.washTimer.remainingMs <= 30000, '剛開始剩餘應接近 30 秒');

  ctx.step(20, 50);
  const snap1 = table.snapshot(users[0].id);
  assert.equal(table.G.ph, PH.wash, '未滿 30 秒且未全員準備時應繼續洗牌');
  assert.ok(snap1.washTimer.remainingMs < snap0.washTimer.remainingMs, '剩餘毫秒應隨伺服器時間下降');
  assert.equal(snap1.washTimer.deadlineAt, snap0.washTimer.deadlineAt, '截止時間不可被中途重設');

  const deadline = snap0.washTimer.deadlineAt;
  ctx.clock = deadline - 1;
  table.tick(1 / 20);
  assert.equal(table.G.ph, PH.wash, '截止前 1ms 仍應留在洗牌');

  const washP = table.P.slice();
  ctx.clock = deadline;
  table.tick(1 / 20);
  assert.equal(table.G.ph, PH.build, '滿 30 秒應強制進入砌牌');
  assert.equal(table.gathering, true, '逾時後應開始收牌');
  assert.equal(table.snapshot(users[0].id).washTimer, null, '離開洗牌後不應再廣播 washTimer');

  let maxJump = 0;
  for (let i = 0; i < 144; i++) {
    const d = Math.hypot(table.P[i * 7] - washP[i * 7], table.P[i * 7 + 2] - washP[i * 7 + 2]);
    if (d > maxJump) maxJump = d;
  }
  assert.ok(maxJump < 12, `砌牌必須從當下牌位收牌，不可重洗，最大位移 ${maxJump}`);
}

{
  const ctx = await enterWash('wc2', 4_200_000);
  const { table, users, readyAll } = ctx;
  const started = table.washTimer().startedAt;
  ctx.step(40, 50);
  assert.equal(table.G.ph, PH.wash, '提前準備前應仍在洗牌');
  assert.ok(table.t() - started < 30000, '提前結束測試不可先撞上 30 秒上限');
  readyAll();
  ctx.step(2);
  assert.notEqual(table.G.ph, PH.wash, '全員準備後應立刻離開洗牌');
  assert.equal(table.G.ph, PH.build, '提前結束也應進入砌牌');
}

{
  const ctx = await enterWash('wc3', 4_300_000);
  const { table, users } = ctx;
  const before = table.snapshot(users[0].id).washTimer;
  ctx.step(80, 50);
  const mid = table.snapshot(users[1].id).washTimer;
  assert.equal(mid.deadlineAt, before.deadlineAt);
  assert.ok(mid.remainingMs < before.remainingMs);

  table.leave(users[0].id, false);
  ctx.step(10, 50);
  const back = table.join(users[0], 'wc30');
  assert.ok(back, '斷線後應能重連回桌');
  const after = table.snapshot(users[0].id);
  assert.equal(after.g.ph, PH.wash, '重連時若尚未滿 30 秒應仍在洗牌');
  assert.ok(after.washTimer, '重連快照應帶回 washTimer');
  assert.equal(after.washTimer.deadlineAt, before.deadlineAt, '重連不可重設洗牌截止時間');
  assert.equal(after.washTimer.startedAt, before.startedAt);
  assert.ok(after.washTimer.remainingMs <= mid.remainingMs, '重連剩餘時間應接續伺服器截止時間');
  assert.equal(after.washTimer.remainingMs, Math.max(0, after.washTimer.deadlineAt - after.serverNow));
}

console.log('wash cap ok');
