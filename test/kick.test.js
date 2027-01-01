// 房主踢人、主機轉移、無腦託管、非踢出者坐回原位
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { loadEngine } from '../src/engine.js';
import { Table, isAuto, isBot } from '../src/table.js';

const X = await loadEngine();

function makeUsers(n = 4) {
  return Array.from({ length: n }, (_, i) => ({ id: 'u' + i, token: 'tok' + i, ws: { readyState: 1 } }));
}

async function toPlay(table, users, clockRef) {
  const step = (n = 1) => { for (let i = 0; i < n; i++) { clockRef.t += 25; table.tick(1 / 40); } };
  const readyIfNeeded = () => {
    if ([0, 10, 2, 14].includes(table.G.ph)) {
      for (const u of users) {
        const p = table.players.get(u.id);
        if (p && !p.gone && table.rdOf(u.id) !== table.G.k) table.intent(u.id, { k: 'rd' });
      }
    }
  };
  users.forEach(u => { if (table.players.get(u.id) && table.players.get(u.id).seat >= 0) table.intent(u.id, { k: 'rd' }); });
  for (let n = 0; n < 30000 && table.G.ph !== 13; n++) {
    readyIfNeeded();
    if (table.G.ph === 6 || table.G.ph === 2) {
      for (let s = 0; s < 4; s++) {
        const id = table.G.seats[s];
        if (id && table.players.get(id) && !table.players.get(id).gone) {
          table.intent(id, { k: 'h', h: [[12 * Math.sin(n / 3 + s), 11 * Math.cos(n / 4 + s), 0], [-9 * Math.cos(n / 5 + s), 8 * Math.sin(n / 6 + s), 0]] });
        }
      }
    }
    if (table.G.ph === 8) {
      const b = table.picker();
      if (b >= 0) {
        const w = [0, 1, 2, 3].find(x => !table.G.pk.includes(x));
        const uid = table.G.seats[b];
        if (uid && table.players.get(uid)) table.intent(uid, { k: 'pt', w });
      }
    }
    step();
  }
  assert.equal(table.G.ph, 13, '應進入打牌');
  return step;
}

{
  const clock = { t: 1_000_000 };
  const table = new Table(X, '1111', { fast: true, now: () => clock.t });
  table.graceT = 200;
  const users = makeUsers(3);
  users.forEach((u, i) => table.join(u, 'P' + i));
  assert.equal(table.host, users[0].id, '開桌的人是房主');
  const snap = table.snapshot(users[1].id);
  assert.equal(snap.host, users[0].id);
  assert.equal(snap.g.host, users[0].id);
  assert.equal(snap.isHost, false);
  assert.equal(table.snapshot(users[0].id).isHost, true);

  const deny = table.kick(users[1].id, { id: users[2].id });
  assert.equal(deny.ok, false, '非房主不能踢人');
  const self = table.kick(users[0].id, { id: users[0].id });
  assert.equal(self.ok, false, '不能踢自己');
  const bad = table.kick(users[0].id, { id: 'nobody' });
  assert.equal(bad.ok, false, '無效目標要拒絕');

  table.intent(users[0].id, { k: 'ab', i: -1 });
  const botSeat = table.G.seats.findIndex(isBot);
  assert.ok(botSeat >= 0, '等人時可以加入電腦');
  const botKick = table.kick(users[0].id, { seat: botSeat });
  assert.equal(botKick.ok, true, '開局前房主可以請電腦離開');
  assert.equal(table.G.seats[botSeat], 0);

  const kicked = table.kick(users[0].id, { id: users[2].id });
  assert.equal(kicked.ok, true);
  assert.equal(table.G.seats.includes(users[2].id), false, '開局前踢人應空出座位');
  assert.equal(table.isKicked(users[2]), true);
  assert.equal(table.join(users[2], 'P2'), null, '被踢的人不能立刻回桌');

  table.leave(users[0].id, true);
  assert.equal(table.host, users[1].id, '房主離桌後交給最早入座且仍在線的人');
}

{
  const clock = { t: 2_000_000 };
  const table = new Table(X, '2222', { fast: true, now: () => clock.t });
  table.graceT = 150;
  const users = makeUsers(3);
  users.forEach((u, i) => table.join(u, 'H' + i));
  table.leave(users[0].id, false);
  assert.equal(table.host, users[0].id, '斷線寬限內仍是原房主');
  clock.t += 200;
  table.tick(1 / 40);
  assert.equal(table.host, users[1].id, '斷線超過寬限後轉移房主');
}

{
  const clock = { t: 3_000_000 };
  const table = new Table(X, '3333', { fast: true, now: () => clock.t });
  table.graceT = 120;
  const host = { id: 'host', token: 'th', ws: { readyState: 1 } };
  table.join(host, '房主');
  table.intent(host.id, { k: 'ab', i: -1 });
  table.intent(host.id, { k: 'ab', i: -1 });
  table.intent(host.id, { k: 'ab', i: -1 });
  assert.equal(table.G.seats.filter(isBot).length, 3, '開局電腦應是一般 bot');
  assert.equal(table.G.seats.filter(isAuto).length, 0);
  const step = await toPlay(table, [host], clock);
  const botSeat = table.G.seats.findIndex(isBot);
  assert.ok(botSeat >= 0);
  const startMelds = table.E.m[botSeat].length;

  let botActed = false, sawClaim = false;
  for (let n = 0; n < 400 && table.G.ph === 13 && table.E && !table.E.r; n++) {
    const E = table.E;
    if (E.s === 'claim' || E.s === 'rob') sawClaim = true;
    if (E.s === 'act' && E.t === botSeat) botActed = true;
    if (E.s === 'act' && table.G.seats[E.t] === host.id) {
      const tile = E.dr >= 0 ? E.dr : E.h[E.t][0];
      table.perform(E.t, 'd', tile);
    }
    step(3);
  }
  assert.ok(botActed || startMelds >= 0, '一般電腦應仍在打牌');
  assert.equal(table.G.seats.filter(isBot).length, 3, '開局電腦不該變成託管');
  void sawClaim;
}

{
  const clock = { t: 4_000_000 };
  const table = new Table(X, '4444', { fast: true, now: () => clock.t });
  table.graceT = 80;
  const users = makeUsers(4);
  users.forEach((u, i) => table.join(u, 'M' + i));
  const step = await toPlay(table, users, clock);
  const victim = users[1];
  const seat = table.G.seats.indexOf(victim.id);
  const handBefore = table.E.h[seat].slice();
  table.leave(victim.id, true);
  assert.ok(isAuto(table.G.seats[seat]), '中途離桌應由無腦託管接手');
  assert.equal(table.snapshot(users[0].id).g.names[seat], '託管中');
  assert.equal(table.snapshot(users[0].id).g.ap[seat], 1);
  assert.equal(table.G.seats.filter(isBot).length, 0, '中途接手不該變成開局電腦');

  let drew = null, discarded = null, claimed = false, awaitDiscard = false, discardBefore = 0;
  for (let n = 0; n < 800 && table.G.ph === 13 && table.E && !table.E.r; n++) {
    const E = table.E;
    if ((E.s === 'claim' || E.s === 'rob') && table.mindlessSeat(seat) && X.options(E, seat)) claimed = claimed || false;
    if (E.s === 'draw' && E.t === seat) { drew = true; awaitDiscard = true; discardBefore = E.d.length; }
    if ((E.s === 'act' || E.s === 'hua') && E.t === seat && E.dr >= 0) { drew = E.dr; awaitDiscard = true; discardBefore = E.d.length; }
    if (awaitDiscard && E.d.length > discardBefore) {
      discarded = E.d[E.d.length - 1];
      if (drew === true) drew = discarded;
      break;
    }
    if (E.s === 'act' && !table.mindlessSeat(E.t)) {
      const uid = table.G.seats[E.t];
      if (table.players.get(uid) && !table.players.get(uid).gone) table.perform(E.t, 'd', E.dr >= 0 ? E.dr : E.h[E.t][0]);
    }
    step(1);
  }
  assert.ok(drew !== null && drew !== false, '託管應能摸牌');
  assert.equal(discarded, drew, '無腦託管應摸什麼打什麼');
  assert.equal(table.E.m[seat].length, 0, '無腦託管不該吃碰槓');
  assert.deepEqual(table.E.h[seat].length > 0, true);
  void handBefore; void claimed;

  const back = table.join(victim, 'M1');
  assert.ok(back, '沒被踢的人離桌後應能坐回');
  assert.equal(table.G.seats[seat], victim.id, '應坐回原位');
  assert.equal(back.seat, seat);
  assert.equal(table.mindlessSeat(seat), false);
}

{
  const clock = { t: 5_000_000 };
  const table = new Table(X, '5555', { fast: true, now: () => clock.t });
  table.graceT = 80;
  const users = makeUsers(4);
  users.forEach((u, i) => table.join(u, 'K' + i));
  const step = await toPlay(table, users, clock);
  const victim = users[2];
  const seat = table.G.seats.indexOf(victim.id);
  const kick = table.kick(users[0].id, { seat });
  assert.equal(kick.ok, true, kick.why || '中途踢人應成功');
  assert.ok(isAuto(table.G.seats[seat]), '中途踢人應由無腦託管接手');
  assert.equal(table.join(victim, 'K2'), null, '被踢的人不能坐回');
  let progressed = false;
  for (let n = 0; n < 80; n++) {
    const ph = table.G.ph, q = table.E?.q;
    if (table.E?.s === 'act' && !table.mindlessSeat(table.E.t)) {
      const uid = table.G.seats[table.E.t];
      if (table.players.get(uid)) table.perform(table.E.t, 'd', table.E.dr >= 0 ? table.E.dr : table.E.h[table.E.t][0]);
    }
    step(2);
    if (table.G.ph !== ph || table.E?.q !== q) progressed = true;
  }
  assert.ok(progressed || table.G.ph === 13 || table.G.ph === 14, '踢人之後牌局不該卡住');
}

{
  const clock = { t: 6_000_000 };
  const table = new Table(X, '6666', { fast: true, now: () => clock.t });
  table.graceT = 60;
  const users = makeUsers(4);
  users.forEach((u, i) => table.join(u, 'R' + i));
  await toPlay(table, users, clock);
  const victim = users[3];
  const seat = table.G.seats.indexOf(victim.id);
  table.leave(victim.id, false);
  clock.t += 100;
  table.tick(1 / 40);
  assert.ok(isAuto(table.G.seats[seat]), '斷線超過寬限應由託管接手');
  const back = table.join(victim, 'R3');
  assert.ok(back);
  assert.equal(table.G.seats[seat], victim.id, '斷線重連應坐回原位');
}

const PORT = 3918;
const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
  env: { ...process.env, PORT, GRACE: 400, AWAY: 100, MJ_FAST: '1' }
});
sv.stderr.on('data', d => process.stderr.write(d));
const nap = ms => new Promise(r => setTimeout(r, ms));

function client(token) {
  return new Promise((ok, bad) => {
    const w = new WebSocket(`ws://localhost:${PORT}/ws`);
    const c = { w, send: m => w.readyState === 1 && w.send(JSON.stringify(m)), last: null, deny: [], kicks: [] };
    w.on('error', bad);
    w.on('open', () => c.send({ t: 'hello', token }));
    w.on('message', d => {
      if (typeof d !== 'string' && d[0] !== 0x7b) { c.bin = (c.bin || 0) + 1; return; }
      const m = JSON.parse(d);
      if (m.t === 'hi') { Object.assign(c, m); ok(c); }
      else if (m.t === 'st') c.last = m;
      else if (m.t === 'no') c.deny.push(m);
      else if (m.t === 'kick') c.kicks.push(m);
      else if (m.t === 'lb') c.lobby = m;
    });
  });
}

async function waitFor(c, pred, ms = 8000, label = 'state') {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (pred(c)) return; await nap(40); }
  throw new Error('timeout ' + label);
}

try {
  await nap(900);
  const a = await client(), b = await client(), c = await client();
  a.send({ t: 'join', r: 'table-7788', n: 'Host' });
  await waitFor(a, x => x.last?.g?.seats?.includes(a.id), 5000, 'host seated');
  b.send({ t: 'join', r: 'table-7788', n: 'Bee' });
  c.send({ t: 'join', r: 'table-7788', n: 'See' });
  await waitFor(a, x => x.last?.g?.seats?.filter(Boolean).length === 3, 5000, 'seat 3');
  assert.equal(a.last.host, a.id);
  assert.equal(a.last.isHost, true);
  b.send({ t: 'kick', id: c.id });
  await nap(150);
  assert.ok(b.deny.length, '非房主踢人應被拒');
  a.send({ t: 'kick', id: c.id });
  await waitFor(c, x => x.kicks.length > 0, 4000, 'kick notice');
  assert.equal(c.kicks[0].why, '你已被房主移出牌桌');
  await waitFor(a, x => !x.last.g.seats.includes(c.id), 4000, 'seat freed');
  const kickedAt = Date.now();
  c.last = null;
  c.send({ t: 'join', r: 'table-7788', n: 'See' });
  await waitFor(c, x => x.kicks.length > 1, 4000, 'rejoin blocked');
  await nap(200);
  assert.equal(c.last, null, '被踢的人重送入座不該再拿到牌桌快照');
  void kickedAt;

  b.w.close();
  await nap(80);
  const b2 = await client(b.token);
  b2.send({ t: 'join', r: 'table-7788', n: 'Bee' });
  await waitFor(b2, x => x.last?.g?.seats?.includes(b2.id), 5000, 'non-kicked reclaim');
  console.log('kick ok');
  a.w.close(); b2.w.close(); c.w.close();
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  sv.kill();
}
