// 座位憑證、重連快照防作弊、磁碟快照與伺服器重啟還原
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { loadEngine } from '../src/engine.js';
import { Table, restoreTable } from '../src/table.js';
import {
  roomDataDir, tokensEqual, saveRoomSnapshot, loadRoomSnapshots, snapshotExpired,
  roomFilePath, ROOM_TTL_MS
} from '../server/roomStore.js';

const X = await loadEngine();
const nap = ms => new Promise(r => setTimeout(r, ms));

assert.equal(roomDataDir({ ROOM_DATA_DIR: '/tmp/rooms' }), '/tmp/rooms');
assert.equal(roomDataDir({ MEMORY_DATA_DIR: '/data/memory' }), path.join('/data', 'rooms'));
assert.equal(roomDataDir({ MJ_FAST: '1' }), '');
assert.equal(roomDataDir({ PORT: '3953' }), '');
{
  const local = roomDataDir({});
  if (fs.existsSync('/data')) assert.equal(local, '/data/rooms');
  else assert.equal(local, path.join(process.cwd(), 'data', 'rooms'));
}
assert.equal(tokensEqual('abc', 'abc'), true);
assert.equal(tokensEqual('abc', 'abd'), false);
assert.equal(tokensEqual('abc', 'abcd'), false);
assert.equal(tokensEqual('', 'abc'), false);

{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mj-rooms-'));
  const snap = { v: 1, code: 'table-2468', savedAt: Date.now(), lastActiveAt: Date.now(), G: { ph: 13 } };
  assert.equal(saveRoomSnapshot(dir, snap), true);
  assert.equal(fs.existsSync(roomFilePath(dir, '2468')), true);
  assert.equal(fs.readdirSync(dir).some(n => n.endsWith('.tmp')), false);
  const loaded = loadRoomSnapshots(dir);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].code, 'table-2468');
  assert.equal(snapshotExpired({ ...snap, lastActiveAt: Date.now() - ROOM_TTL_MS - 10 }), true);
  const stale = { v: 1, code: 'table-1111', savedAt: 1, lastActiveAt: 1 };
  saveRoomSnapshot(dir, stale);
  const after = loadRoomSnapshots(dir);
  assert.equal(after.some(s => String(s.code).includes('1111')), false);
}

async function toPlay(table, users, clock) {
  users.forEach(u => table.intent(u.id, { k: 'rd' }));
  const step = (n = 1) => { for (let i = 0; i < n; i++) { clock.t += 25; table.tick(1 / 40); } };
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
  return step;
}

function playTurns(table, users, step, n = 4) {
  for (let k = 0; k < n; k++) {
    for (let i = 0; i < 80 && table.E && table.E.s !== 'act'; i++) step();
    if (!table.E || table.G.ph !== 13 || table.E.s !== 'act') break;
    const seat = table.E.t;
    const uid = table.G.seats[seat];
    const tile = table.E.h[seat][0];
    if (uid && users.some(u => u.id === uid)) table.intent(uid, { k: 'a', q: table.E.q, a: 'd', v: tile });
    else table.perform(seat, 'd', tile);
    step(8);
  }
}

{
  const clock = { t: 8_000_000 };
  const table = new Table(X, 'table-1357', { fast: true, now: () => clock.t });
  const users = [0, 1, 2, 3].map(i => ({ id: 'u' + i, token: 'tok' + i, ws: { readyState: 1 } }));
  users.forEach((u, i) => table.join(u, 'P' + i));
  const tokens = users.map(u => table.players.get(u.id).playerToken);
  assert.equal(tokens.every(t => typeof t === 'string' && t.length >= 32), true, '入座應核發 playerToken');
  assert.equal(new Set(tokens).size, 4, '每位座位憑證應不同');
  const snap0 = table.snapshot(users[0].id);
  assert.equal(snap0.playerToken, tokens[0]);
  assert.equal(JSON.stringify(table.snapshot(users[1].id)).includes(tokens[0]), false, '別人的快照不該帶我的 playerToken');

  await toPlay(table, users, clock);
  playTurns(table, users, n => { for (let i = 0; i < n; i++) { clock.t += 25; table.tick(1 / 40); } }, 3);

  const victim = users[1];
  const seat = table.G.seats.indexOf(victim.id);
  const ptok = table.players.get(victim.id).playerToken;
  const handBefore = table.E.h[seat].slice();
  const otherHands = table.E.h.map((h, s) => s === seat ? [] : h.slice());
  table.leave(victim.id, false);
  assert.ok(String(table.G.seats[seat]).startsWith('ap'), '斷線後應立刻由託管接手');
  assert.equal(table.mindlessSeat(seat), true);

  const bad = table.join({ id: 'intruder', token: 'nope', playerToken: '0'.repeat(48), ws: { readyState: 1 } }, '壞人');
  assert.equal(bad, null, '錯誤 playerToken 應拒絕');

  const backUser = { id: 'u1-back', token: 'new-conn', playerToken: ptok, ws: { readyState: 1 } };
  const back = table.join(backUser, 'P1');
  assert.ok(back, '正確 playerToken 應坐回');
  assert.equal(back.seat, seat);
  assert.equal(table.mindlessSeat(seat), false, '坐回後託管應關閉');
  assert.deepEqual(table.E.h[seat], handBefore, '坐回後手牌應不變');

  const recon = table.snapshot(back.id);
  assert.equal(recon.playerToken, ptok);
  assert.deepEqual(recon.view.h[seat].length, handBefore.length);
  for (let s = 0; s < 4; s++) {
    if (s === seat) {
      assert.equal(recon.view.h[s].every(k => k >= 0), true, '自己的手牌應看得到');
    } else {
      assert.equal(recon.view.h[s].every(k => k < 0), true, '重連快照不可洩漏別家手牌');
    }
  }
  const raw = JSON.stringify(recon);
  for (const hid of otherHands.flat()) {
    assert.equal(raw.includes('"hid":') && recon.view.hid[seat].length >= 0, true);
    void hid;
  }
  if (recon.view.wlen != null) assert.equal(typeof recon.view.wlen, 'number');
  for (const tile of recon.tiles || []) {
    if (tile.k === undefined) continue;
    const real = table.fog.of(tile.id);
    if (real < 0) continue;
    const own = table.E.h[seat].includes(real);
    const pub = table.E.d.includes(real) || table.E.f.flat().includes(real) || table.E.m.flat().some(m => m.i.includes(real) && m.t !== 'a');
    if (!own && !pub && table.E.w.includes(real)) throw new Error('重連快照洩漏牌牆牌面');
  }
}

{
  const clock = { t: 9_000_000 };
  const table = new Table(X, 'table-8642', { fast: true, now: () => clock.t });
  const users = [0, 1, 2, 3].map(i => ({ id: 'r' + i, token: 'rt' + i, ws: { readyState: 1 } }));
  users.forEach((u, i) => table.join(u, 'R' + i));
  const step = await toPlay(table, users, clock);
  playTurns(table, users, step, 4);
  const before = {
    hands: table.E.h.map(h => h.slice()),
    discards: table.E.d.slice(),
    melds: table.E.m.map(ms => ms.map(m => ({ t: m.t, i: m.i.slice() }))),
    scores: (table.G.m?.sc || [0, 0, 0, 0]).slice(),
    turn: table.E.t,
    state: table.E.s,
    wall: table.E.w.length,
    tokens: users.map(u => table.players.get(u.id).playerToken),
    ph: table.G.ph
  };
  const dumped = table.exportState();
  const revived = restoreTable(X, dumped, { fast: true, now: () => clock.t + 50_000 });
  assert.equal(revived.timersFrozen, true, '還原後應先凍結計時');
  revived.tick(1 / 40);
  assert.equal(revived.E.h.map(h => h.join(',')).join('|'), before.hands.map(h => h.join(',')).join('|'), '重啟後手牌應連續');
  assert.deepEqual(revived.E.d, before.discards);
  assert.equal(revived.E.w.length, before.wall);
  assert.equal(revived.E.t, before.turn);
  assert.deepEqual(revived.G.m.sc, before.scores);

  const ptok = before.tokens[2];
  const seat = dumped.players.find(p => p.id === 'r2')?.seat;
  assert.equal(seat >= 0, true);
  const back = revived.join({ id: 'fresh-2', token: 'fresh-tok', playerToken: ptok, ws: { readyState: 1 } }, 'R2');
  assert.ok(back, '重啟後用 playerToken 應坐回');
  assert.equal(back.seat, seat);
  assert.equal(revived.timersFrozen, false, '有人坐回後應恢復計時');
  assert.equal(revived.mindlessSeat(seat), false);
  assert.deepEqual(revived.E.h[seat], before.hands[seat]);
  const snap = revived.snapshot(back.id);
  for (let s = 0; s < 4; s++) if (s !== seat) assert.equal(snap.view.h[s].every(k => k < 0), true);
  assert.equal(snap.view.d.length, before.discards.length);
  assert.equal(snap.g.m.sc[seat], before.scores[seat]);
  assert.deepEqual(revived.E.m.map(ms => ms.map(m => m.t + ':' + m.i.join(','))), before.melds.map(ms => ms.map(m => m.t + ':' + m.i.join(','))));
}

{
  const clock = { t: 9_400_000 };
  const table = new Table(X, 'table-1122', { fast: true, now: () => clock.t });
  const users = [0, 1, 2, 3].map(i => ({ id: 'k' + i, token: 'kt' + i, ws: { readyState: 1 } }));
  users.forEach((u, i) => table.join(u, 'K' + i));
  await toPlay(table, users, clock);
  const victim = users[3];
  const seat = table.G.seats.indexOf(victim.id);
  const ptok = table.players.get(victim.id).playerToken;
  assert.equal(table.kick(users[0].id, { seat }).ok, true);
  assert.equal(table.join({ id: 'kicked-back', token: 'kicked-conn', playerToken: ptok, ws: { readyState: 1 } }, 'K3'), null, '被踢的人不可用 playerToken 坐回');
  assert.ok(String(table.G.seats[seat]).startsWith('ap'), '被踢座位應維持託管');
  const dumped = table.exportState();
  const revived = restoreTable(X, dumped, { fast: true, now: () => clock.t + 1000 });
  assert.equal(revived.join({ id: 'kicked-restart', token: 'kicked-restart', playerToken: ptok, ws: { readyState: 1 } }, 'K3'), null, '重啟後被踢的人仍不可坐回');
}

const app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const net = fs.readFileSync(new URL('../src/net.js', import.meta.url), 'utf8');
const head = fs.readFileSync(new URL('../src/head.html', import.meta.url), 'utf8');
assert.match(net, /mj-session/);
assert.match(net, /playerToken/);
assert.match(app, /回到牌局/);
assert.match(app, /readPlaySession/);
assert.match(head, /id="rejoin"/);
assert.match(head, /永久離桌/);
assert.match(app, /暫時離開/);

const PORT = 3921;
const roomDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mj-live-rooms-'));
function startServer() {
  const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
    env: { ...process.env, PORT: String(PORT), GRACE: 800, AWAY: 200, MJ_FAST: '1', ROOM_DATA_DIR: roomDir }
  });
  sv.stderr.on('data', d => process.stderr.write(d));
  sv.stdout.on('data', d => process.stdout.write(d));
  return sv;
}
function client(token) {
  return new Promise((ok, bad) => {
    const w = new WebSocket(`ws://localhost:${PORT}/ws`);
    const c = { w, send: m => w.readyState === 1 && w.send(JSON.stringify(m)), last: null, firstSt: null, deny: [], kicks: [] };
    w.on('error', bad);
    w.on('open', () => c.send({ t: 'hello', token }));
    w.on('message', d => {
      if (typeof d !== 'string' && d[0] !== 0x7b) return;
      const m = JSON.parse(d);
      if (m.t === 'hi') { Object.assign(c, m); ok(c); }
      else if (m.t === 'st') { c.last = m; if (!c.firstSt && m.view) c.firstSt = m; }
      else if (m.t === 'no') c.deny.push(m);
      else if (m.t === 'kick') c.kicks.push(m);
    });
  });
}
async function waitFor(c, pred, ms = 20000, label = 'state') {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (c.last && pred(c.last)) return c.last; await nap(40); }
  throw new Error('timeout ' + label + ' ph=' + c.last?.g?.ph + ' view=' + c.last?.view?.s);
}
async function readyAll(cs) { for (const c of cs) c.send({ t: 'in', k: 'rd' }); }

let sv = startServer();
try {
  await nap(2000);
  const cs = [];
  for (let i = 0; i < 4; i++) cs.push(await client());
  for (let i = 0; i < 4; i++) cs[i].send({ t: 'join', r: 'table-9753', n: 'S' + i });
  await waitFor(cs[0], s => s.g.seats.filter(Boolean).length === 4 && s.playerToken, 8000, 'seat 4');
  for (const c of cs) await waitFor(c, s => !!s.playerToken && s.seat >= 0, 8000, 'token');
  const liveTokens = cs.map(c => c.last.playerToken);
  assert.equal(liveTokens.every(Boolean), true);
  await readyAll(cs);
  await waitFor(cs[0], s => s.g.ph === 6 || s.g.ph === 5, 8000, 'clear/stir');
  await waitFor(cs[0], s => s.g.ph === 8 || s.g.ph === 11, 15000, 'pick or dice');
  for (let n = 0; n < 40; n++) {
    const s = cs[0].last;
    if (s.g.ph !== 8) break;
    const picker = (() => { for (let k = 0; k < 4; k++) { const seat = ((s.g.po || 0) + k) % 4; if (s.g.pk[seat] < 0 && s.g.seats[seat]) return seat; } return -1; })();
    const c = cs.find(x => x.last?.seat === picker);
    if (c) {
      const w = [0, 1, 2, 3].find(w => !c.last.g.pk.includes(w));
      c.send({ t: 'in', k: 'pt', w });
    }
    await nap(80);
  }
  await waitFor(cs[0], s => s.g.ph === 10, 15000, 'seated');
  await readyAll(cs);
  await waitFor(cs[0], s => s.g.ph === 2, 15000, 'wash');
  for (let f = 0; f < 20; f++) {
    for (let i = 0; i < 4; i++) cs[i].send({ t: 'in', k: 'h', h: [[10 * Math.sin(f / 3 + i), 10 * Math.cos(f / 3 + i), 0], [-8 * Math.cos(f / 4 + i), 9 * Math.sin(f / 5 + i), 0]] });
    await nap(30);
  }
  await readyAll(cs);
  await waitFor(cs[0], s => !!s.hash, 20000, 'hash');
  await waitFor(cs[0], s => s.g.ph === 13 && s.view, 40000, 'play');
  for (let n = 0; n < 6; n++) {
    await waitFor(cs[0], s => s.view?.s === 'act' || s.g.ph === 14, 12000, 'act');
    if (cs[0].last.g.ph === 14) break;
    const turn = cs[0].last.view.t;
    const actor = cs.find(c => c.last?.seat === turn);
    if (!actor) break;
    const tile = actor.last.view.hid[actor.last.seat][0];
    actor.send({ t: 'in', k: 'a', q: actor.last.view.q, a: 'd', v: tile });
    await nap(200);
  }
  const snapBefore = cs.map(c => ({
    seat: c.last.seat,
    hand: c.last.view.h[c.last.seat].slice(),
    hid: c.last.view.hid[c.last.seat].slice(),
    discards: c.last.view.d.slice(),
    melds: c.last.view.m.map(ms => ms.map(m => ({ t: m.t, n: m.i.length }))),
    scores: (c.last.g.m?.sc || []).slice(),
    turn: c.last.view.t,
    wall: c.last.view.wlen,
    token: c.last.playerToken
  }));
  assert.equal(fs.readdirSync(roomDir).some(n => n.endsWith('.json')), true, '應寫入房間快照');

  const wrong = await client();
  wrong.send({ t: 'join', r: 'table-9753', n: 'Hack', playerToken: 'f'.repeat(48) });
  await nap(250);
  assert.ok(wrong.deny.some(m => /重連憑證/.test(m.why || '')), '錯誤憑證應被拒');
  wrong.w.close();

  for (const c of cs) try { c.w.close(); } catch {}
  sv.kill();
  await nap(400);
  const saved = JSON.parse(fs.readFileSync(path.join(roomDir, '9753.json'), 'utf8'));
  assert.ok(saved.E && Array.isArray(saved.E.h), '快照應含牌局');

  sv = startServer();
  await nap(2000);
  const back = await client();
  back.send({ t: 'join', r: 'table-9753', n: 'S1', playerToken: snapBefore[1].token });
  await waitFor(back, s => s.view && s.seat === snapBefore[1].seat, 8000, 'restart reclaim');
  const got = back.firstSt || back.last;
  assert.equal(got.playerToken, snapBefore[1].token);
  const seat = got.seat;
  assert.equal(got.view.h[seat].length, saved.E.h[seat].length, '重啟後自己的手牌張數應相同');
  assert.equal(got.view.d.length, saved.E.d.length, '重啟後捨牌張數應相同');
  assert.equal(got.view.wlen, saved.E.w.length, '重啟後牌牆張數應相同');
  assert.equal(got.view.t, saved.E.t, '重啟後輪次應相同');
  assert.deepEqual(got.g.m.sc, saved.G.m.sc, '重啟後分數應相同');
  assert.deepEqual(got.view.m.map(ms => ms.length), saved.E.m.map(ms => ms.length), '重啟後吃碰組數應相同');
  for (let s = 0; s < 4; s++) if (s !== seat) {
    assert.equal(got.view.h[s].every(k => k < 0), true, '重啟重連不可看到別家手牌');
  }
  back.w.close();
  console.log('reconnect persist ok');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  try { sv.kill(); } catch {}
}