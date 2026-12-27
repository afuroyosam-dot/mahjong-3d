/* 第二階段：伺服器自己算物理與規則。瀏覽器只送意圖，只收該看的牌。 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { loadEngine } from './src/engine.js';
import { Table, nick } from './src/table.js';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const PORT = process.env.PORT || 3000;
const ORIGIN = (process.env.ORIGIN || '').split(',').filter(Boolean);
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.mp3': 'audio/mpeg' };
const MAX_MSG = 16 * 1024, ROOM = /^(lobby|table-\d{4})$/;
const FAST = process.env.MJ_FAST === '1';

const X = await loadEngine();
const tables = new Map();
const users = new Map();
const byId = new Map();
const lobby = new Set();
const rid = n => randomBytes(n).toString('hex');

const server = http.createServer((q, s) => {
  let p, voiceV = ''; try { const u = new URL(q.url, 'http://x'); p = decodeURIComponent(u.pathname); voiceV = u.searchParams.get('v') || ''; } catch { s.writeHead(400).end(); return; }
  if (p === '/healthz') { s.end('ok'); return; }
  const f = path.join(DIR, p === '/' ? 'index.html' : p);
  if (!f.startsWith(DIR + path.sep)) { s.writeHead(403).end(); return; }
  fs.readFile(f, (e, b) => {
    if (e) { s.writeHead(404).end('Not found'); return; }
    const ext = path.extname(f), voice = p === '/voices' || p.startsWith('/voices/');
    const cache = voice ? (voiceV ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate') : 'no-cache';
    s.writeHead(200, { 'content-type': TYPE[ext] || (ext === '.mp3' ? 'audio/mpeg' : 'application/octet-stream'), 'cache-control': cache, 'x-content-type-options': 'nosniff' }).end(b);
  });
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_MSG, verifyClient: ({ origin }) => !ORIGIN.length || ORIGIN.includes(origin) });

function send(u, obj) { if (u?.ws?.readyState === 1) try { if (u.ws.bufferedAmount > 512000 && obj?.t === 'st') return; u.ws.send(JSON.stringify(obj)); } catch {} }
function sendBin(u, buf) { if (u?.ws?.readyState === 1 && buf) try { if (u.ws.bufferedAmount > 512000) return; u.ws.send(buf); } catch {} }
function lobbyState() { return { t: 'lb', tables: [...tables.values()].map(tb => tb.lobbyInfo()).slice(0, 12) }; }
function castLobby() { const m = lobbyState(); for (const id of lobby) send(byId.get(id), m); }
function tableOf(u) { return u?.table ? tables.get(u.table) : null; }

function bumpTable(tb) {
  if (!tb) return;
  tb.dirty = true; tb.forcePush = true; tb.forceJson = true;
  pushTable(tb);
}

function pushTable(tb) {
  const now = Date.now();
  tb.prepareFog();
  const stream = tb.poseStreaming();
  if (stream) {
    const bins = tb.binaryPoses();
    for (const p of tb.players.values()) {
      if (p.gone || !p.ws) continue;
      const u = byId.get(p.id); if (!u) continue;
      sendBin(u, bins.get(p.id));
    }
    if (tb.G.ph === 2 && tb.washCanon) {
      const wi = { t: 'wi', tick: tb.washTick, auto: tb.washAuto, seed: tb.washSeed0, gen: tb.washGen, seats: tb.washCanon.seats, sum: tb.washSum, rev: tb.washReveal() };
      for (const p of tb.players.values()) {
        if (p.gone || !p.ws) continue;
        send(byId.get(p.id), wi);
      }
      if (tb.washTick > 0 && tb.washTick % 45 === 0) {
        const snap = tb.wash ? tb.wash.packSnapshot() : null;
        if (snap) snap.tiles = Array.from(snap.tiles);
        const wc = { t: 'wc', tick: tb.washTick, sum: tb.washSum, snap };
        for (const p of tb.players.values()) {
          if (p.gone || !p.ws) continue;
          send(byId.get(p.id), wc);
        }
      }
    }
    const jsonGap = FAST ? 80 : 110;
    if (tb.dirty || tb.forceJson || now - (tb.lastJson || 0) >= jsonGap) {
      const snaps = tb.snapshots(true);
      for (const p of tb.players.values()) {
        if (p.gone || !p.ws) continue;
        const u = byId.get(p.id); if (!u) continue;
        send(u, snaps.get(p.id) || tb.snapshot(p.id, tb._hide, true));
      }
      tb.lastJson = now;
      tb.forceJson = false;
    }
  } else {
    const snaps = tb.snapshots();
    for (const p of tb.players.values()) {
      if (p.gone || !p.ws) continue;
      const u = byId.get(p.id); if (!u) continue;
      send(u, snaps.get(p.id) || tb.snapshot(p.id));
    }
    tb.lastJson = now;
  }
  tb._hide = null;
  tb.dirty = false;
  tb.lastPush = now;
  if (tb.G.ph === 2) tb.washNeedSnap = false;
}

function ensureTable(code) {
  let tb = tables.get(code);
  if (!tb) { tb = new Table(X, code, { fast: FAST }); tables.set(code, tb); }
  return tb;
}

wss.on('connection', ws => {
  let u = null, bucket = 120, last = Date.now();
  ws.alive = true; ws.on('pong', () => ws.alive = true); ws.on('error', () => {});
  const early = setTimeout(() => u || ws.terminate(), 5000);
  ws.on('message', raw => {
    const now = Date.now(); bucket = Math.min(120, bucket + (now - last) * .08); last = now;
    let m; try { m = JSON.parse(raw); } catch { return; } if (!m || typeof m !== 'object') return;
    const flood = m.t === 'in' && (m.k === 'h' || m.k === 'wi');
    if (--bucket < 0 && flood) return;
    if (m.t === 'hello' && !u) {
      clearTimeout(early);
      u = typeof m.token === 'string' && users.get(m.token);
      if (u) { clearTimeout(u.bye); if (u.ws !== ws) u.ws?.close(4000); }
      else { u = { id: rid(6), token: rid(24), rooms: new Set(), table: null }; users.set(u.token, u); byId.set(u.id, u); }
      u.ws = ws; u.id = u.id;
      send(u, { t: 'hi', id: u.id, token: u.token });
      if (u.table && tables.has(u.table)) {
        const tb = tables.get(u.table);
        if (tb.isKicked(u)) {
          u.table = null; lobby.add(u.id);
          send(u, { t: 'kick', why: '你已被房主移出牌桌' });
          send(u, lobbyState());
        } else {
          if (!tb.join(u, u.name, u.voice)) {
            u.table = null; lobby.add(u.id);
            send(u, { t: 'kick', why: '你已被房主移出牌桌' });
            send(u, lobbyState());
          } else { send(u, tb.snapshot(u.id)); bumpTable(tb); }
        }
      }
      return;
    }
    if (!u || u.ws !== ws) return;
    ws.alive = true;
    if (m.t === 'ping') { send(u, { t: 'pong' }); return; }
    if (m.t === 'join' && typeof m.r === 'string' && ROOM.test(m.r)) {
      if (m.r === 'lobby') { lobby.add(u.id); send(u, lobbyState()); return; }
      const code = m.r;
      if (u.table && u.table !== code) { tables.get(u.table)?.leave(u.id, true); }
      const tb = ensureTable(code);
      u.name = nick(m.n || u.name);
      if (m.v || m.voice) u.voice = m.v || m.voice;
      if (tb.isKicked(u)) {
        u.table = null; lobby.add(u.id);
        send(u, { t: 'kick', why: '你已被房主移出牌桌', code });
        send(u, lobbyState());
        return;
      }
      u.table = code;
      if (!tb.join(u, u.name, m.v || m.voice || u.voice)) {
        u.table = null; lobby.add(u.id);
        send(u, { t: 'kick', why: '你已被房主移出牌桌', code });
        send(u, lobbyState());
        return;
      }
      lobby.delete(u.id);
      send(u, tb.snapshot(u.id));
      bumpTable(tb);
      castLobby();
      return;
    }
    if (m.t === 'leave') {
      if (u.table) {
        const tb = tables.get(u.table);
        tb?.leave(u.id, true);
        bumpTable(tb);
        u.table = null; castLobby();
      }
      lobby.add(u.id); send(u, lobbyState());
      return;
    }
    if ((m.t === 'kick' || (m.t === 'in' && m.k === 'kick')) && u.table) {
      const tb = tables.get(u.table); if (!tb) return;
      const r = tb.kick(u.id, m);
      if (!r.ok) send(u, { t: 'no', why: r.why || '不行' });
      else {
        if (r.id && !r.bot) {
          const victim = byId.get(r.id);
          if (victim) {
            send(victim, { t: 'kick', why: '你已被房主移出牌桌', code: tb.code });
            victim.table = null;
            lobby.add(victim.id);
            send(victim, lobbyState());
          }
        }
        bumpTable(tb); castLobby();
        if (u.table) send(u, tb.snapshot(u.id));
      }
      return;
    }
    if (m.t === 'in' && u.table) {
      const tb = tables.get(u.table); if (!tb) return;
      const r = tb.intent(u.id, m);
      if (!r.ok) send(u, { t: 'no', why: r.why || '不行' });
      else {
        tb.dirty = true;
        if (m.k !== 'h' && m.k !== 'wi') {
          tb.forcePush = true; tb.forceJson = true;
          tb.prepareFog();
          send(u, tb.snapshot(u.id, tb._hide, tb.poseStreaming()));
          bumpTable(tb);
        }
      }
    }
  });
  ws.on('close', () => {
    clearTimeout(early);
    if (!u || u.ws !== ws) return;
    u.ws = null; lobby.delete(u.id);
    if (u.table) { const tb = tables.get(u.table); tb?.leave(u.id, false); bumpTable(tb); }
    u.bye = setTimeout(() => {
      const tb = u.table && tables.get(u.table);
      if (tb) {
        const p = tb.players.get(u.id);
        if (p?.gone && tb.t() - (p.disc || 0) > (tb.graceT || 60000) + 120000) {
          /* 座位仍可由 token 坐回，直到桌子關閉 */
        }
      }
    }, 1000);
  });
});

setInterval(() => {
  const dt = FAST ? 1 / 20 : 1 / 40;
  const now = Date.now();
  const simGap = FAST ? 33 : 33;
  for (const [code, tb] of tables) {
    tb.tick(dt);
    if (tb.closeIfDeserted()) { tables.delete(code); castLobby(); continue; }
    const sim = tb.needsSim();
    if (!tb.dirty && !sim) continue;
    if (sim && now - (tb.lastPush || 0) < simGap && !tb.forcePush) continue;
    tb.forcePush = false;
    pushTable(tb);
  }
}, FAST ? 20 : 25);

setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, 10000);

server.listen(PORT, '0.0.0.0', () => console.log(`手洗麻將：http://localhost:${PORT}`));

export { tables, users };
