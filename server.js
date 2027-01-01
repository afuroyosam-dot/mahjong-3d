/* 第二階段：伺服器自己算物理與規則。瀏覽器只送意圖，只收該看的牌。 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { loadEngine } from './src/engine.js';
import { Table, nick, restoreTable } from './src/table.js';
import {
  roomDataDir, loadRoomSnapshots, saveRoomSnapshot, deleteRoomSnapshot, pruneRoomSnapshots, ROOM_TTL_MS
} from './server/roomStore.js';
import { iceServersFromEnv, resolveIceServers, hasTurnServer, relayRtc, micSnapshot, dropSeat, humanSeatOf } from './server/rtc.js';
import { makeDirector, warmupLlm, aiPublicStatus, requestAiWarmup, setAiChatDemand } from './server/aiChat.js';
import { transcribeScribe } from './server/tts.js';
import {
  sanitizeMemoryId, deleteMemory, loadProfile, saveRoster, deleteMemoryEntry, publicMemoryView
} from './server/memoryStore.js';
import { publicTemplateCatalog, defaultRoster, BANTER_LEVELS, validateRoster } from './shared/aiTemplates.js';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const PORT = process.env.PORT || 3000;
const ORIGIN = (process.env.ORIGIN || '').split(',').filter(Boolean);
const TYPE = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.mp3': 'audio/mpeg', '.ico': 'image/png' };
const MAX_MSG = 64 * 1024, ROOM = /^(lobby|table-\d{4})$/;
const FAST = process.env.MJ_FAST === '1';
const director = makeDirector();
const STT_MAX = 1500 * 1024;

let X = null;
let resolveEngine;
const engineReady = new Promise(r => { resolveEngine = r; });
const tables = new Map();
const ROOM_DIR = roomDataDir();
const archives = new Map();
const ARCHIVE_TTL = 45 * 60 * 1000;
const users = new Map();
const byId = new Map();
const lobby = new Set();
const rid = n => randomBytes(n).toString('hex');

function readBody(q, limit) {
  return new Promise((ok, bad) => {
    const chunks = []; let n = 0;
    q.on('data', c => { n += c.length; if (n > limit) { q.destroy(); bad(new Error('too big')); } else chunks.push(c); });
    q.on('end', () => ok(Buffer.concat(chunks)));
    q.on('error', bad);
  });
}

const server = http.createServer(async (q, s) => {
  let p, voiceV = ''; try { const u = new URL(q.url, 'http://x'); p = decodeURIComponent(u.pathname); voiceV = u.searchParams.get('v') || ''; } catch { s.writeHead(400).end(); return; }
  if (p === '/healthz') { s.end('ok'); return; }
  const archRoute = /^\/api\/archive\/(?:table-)?(\d{4})(?:\/replay\/(\d+))?$/.exec(p);
  if (archRoute) {
    const code = 'table-' + archRoute[1], roundNo = archRoute[2] ? +archRoute[2] : 0;
    const json = (codeN, obj) => s.writeHead(codeN, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache' }).end(JSON.stringify(obj));
    const tb = tables.get(code);
    const stored = archives.get(code);
    if (tb) {
      if (!roundNo) { json(200, tb.archivePayload()); return; }
      const r = tb.replayPayload(roundNo);
      json(r.ok ? 200 : 403, r);
      return;
    }
    if (stored && Date.now() - stored.at < ARCHIVE_TTL) {
      if (!roundNo) { json(200, stored.archive); return; }
      const replay = stored.replays[roundNo];
      if (!replay) { json(404, { ok: false, why: '沒有這一局的回放' }); return; }
      json(200, { ok: true, replay, record: stored.records[roundNo] || null });
      return;
    }
    json(404, { ok: false, why: '找不到這間房間的紀錄' });
    return;
  }
  if (p === '/api/rtc-config') {
    const iceServers = await resolveIceServers();
    s.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache' }).end(JSON.stringify({ iceServers, hasTurn: hasTurnServer(iceServers) }));
    return;
  }
  if (p === '/api/ai-status') {
    s.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache' }).end(JSON.stringify(aiPublicStatus()));
    return;
  }
  if (p === '/api/ai-warmup') {
    if (q.method !== 'POST') { s.writeHead(405).end(); return; }
    try {
      const body = await requestAiWarmup();
      s.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache' }).end(JSON.stringify(body));
    } catch {
      s.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache' }).end(JSON.stringify({ ok: false, ...aiPublicStatus() }));
    }
    return;
  }
  const json = (code, obj) => s.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache' }).end(JSON.stringify(obj));
  if (p === '/api/ai-templates') {
    json(200, { templates: publicTemplateCatalog(), defaultRoster: defaultRoster(), banter: BANTER_LEVELS });
    return;
  }
  const rawUrl = String(q.url || '');
  if (rawUrl.includes('/api/ai-memory')) {
    let decodedRaw = rawUrl.split('?')[0];
    try { decodedRaw = decodeURIComponent(decodedRaw); } catch { json(400, { ok: false, why: '記憶碼格式不對' }); return; }
    if (decodedRaw.includes('..') || decodedRaw.includes('\\') || /%2e/i.test(rawUrl) || /%2f/i.test(rawUrl) || /%5c/i.test(rawUrl)) {
      json(400, { ok: false, why: '記憶碼格式不對' });
      return;
    }
  }
  const memRoute = /^\/api\/ai-memory\/([^/]+)(?:\/(roster|entry))?$/.exec(p);
  if (p.startsWith('/api/ai-memory') && !memRoute) { json(400, { ok: false, why: '記憶碼格式不對' }); return; }
  if (memRoute) {
    const id = sanitizeMemoryId(memRoute[1]);
    const leaf = memRoute[2] || '';
    if (!id) { json(400, { ok: false, why: '記憶碼格式不對' }); return; }
    try {
      if (q.method === 'GET' && !leaf) {
        json(200, { ok: true, ...publicMemoryView(loadProfile(id)) });
        return;
      }
      if ((q.method === 'PUT' && !leaf) || (q.method === 'PUT' && leaf === 'roster')) {
        const buf = await readBody(q, 4096);
        const body = JSON.parse(buf.toString('utf8') || '{}');
        const checked = validateRoster(body.roster || body);
        if (!checked.ok) { json(400, { ok: false, why: checked.why }); return; }
        const roster = saveRoster(id, checked.roster);
        json(200, { ok: true, roster, ...publicMemoryView(loadProfile(id)) });
        return;
      }
      if (q.method === 'DELETE' && leaf === 'entry') {
        const buf = await readBody(q, 2048);
        const body = JSON.parse(buf.toString('utf8') || '{}');
        const next = deleteMemoryEntry(id, body);
        if (!next) { json(400, { ok: false }); return; }
        json(200, { ok: true, ...publicMemoryView(next) });
        return;
      }
      json(405, { ok: false });
    } catch {
      json(400, { ok: false });
    }
    return;
  }
  if (p === '/api/memory-wipe') {
    if (q.method !== 'POST') { s.writeHead(405).end(); return; }
    try {
      const buf = await readBody(q, 2048);
      const body = JSON.parse(buf.toString('utf8') || '{}');
      const id = sanitizeMemoryId(body.playerMemoryId || body.mem);
      if (!id) { s.writeHead(400, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify({ ok: false })); return; }
      deleteMemory(id);
      s.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache' }).end(JSON.stringify({ ok: true }));
    } catch {
      s.writeHead(400, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify({ ok: false }));
    }
    return;
  }
  if (p === '/api/stt') {
    if (q.method !== 'POST') { s.writeHead(405).end(); return; }
    try {
      if (!process.env.ELEVENLABS_API_KEY) {
        s.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache' }).end(JSON.stringify({ text: '', ok: false, why: '語音辨識尚未設定' }));
        return;
      }
      const buf = await readBody(q, STT_MAX);
      const mime = q.headers['content-type'] || 'audio/webm';
      console.log('[aiChat] stt recv', { mime, bytes: buf.length });
      const text = await transcribeScribe(buf, mime);
      s.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-cache' }).end(JSON.stringify({ text: text || '', ok: true }));
    } catch {
      s.writeHead(400, { 'content-type': 'application/json; charset=utf-8' }).end(JSON.stringify({ text: '', ok: false, why: '語音辨識失敗' }));
    }
    return;
  }
  const f = path.join(DIR, p === '/' ? 'index.html' : p);
  if (!f.startsWith(DIR + path.sep)) { s.writeHead(403).end(); return; }
  fs.readFile(f, (e, b) => {
    if (e) { s.writeHead(404).end('Not found'); return; }
    const ext = path.extname(f), voice = p === '/voices' || p.startsWith('/voices/');
    const cache = p === '/sw.js' || p === '/manifest.webmanifest' ? 'no-cache' : voice ? (voiceV ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate') : 'no-cache';
    const headers = { 'content-type': TYPE[ext] || (ext === '.mp3' ? 'audio/mpeg' : 'application/octet-stream'), 'cache-control': cache, 'x-content-type-options': 'nosniff' };
    if (p === '/sw.js') headers['service-worker-allowed'] = '/';
    s.writeHead(200, headers).end(b);
  });
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_MSG, verifyClient: ({ origin }) => !ORIGIN.length || ORIGIN.includes(origin) });
const earlySockets = [];
let attachSocket = null;
wss.on('connection', ws => { if (attachSocket) attachSocket(ws); else earlySockets.push(ws); });
server.listen(PORT, '0.0.0.0', () => console.log(`手洗麻將：http://localhost:${PORT}`));
X = await loadEngine();

function send(u, obj) { if (u?.ws?.readyState === 1) try { if (u.ws.bufferedAmount > 512000 && obj?.t === 'st') return; u.ws.send(JSON.stringify(obj)); } catch {} }
function sendBin(u, buf) { if (u?.ws?.readyState === 1 && buf) try { if (u.ws.bufferedAmount > 512000) return; u.ws.send(buf); } catch {} }
function lobbyState() { return { t: 'lb', tables: [...tables.values()].map(tb => tb.lobbyInfo()).slice(0, 12) }; }
function castLobby() { const m = lobbyState(); for (const id of lobby) send(byId.get(id), m); }
function tableOf(u) { return u?.table ? tables.get(u.table) : null; }
function castTable(tb, obj, exceptId) {
  if (!tb || !obj) return;
  for (const p of tb.players.values()) {
    if (p.gone || !p.ws || (exceptId && p.id === exceptId)) continue;
    send(byId.get(p.id), obj);
  }
}
function dropVoice(tb, userId) {
  if (!tb || !userId) return;
  const seat = tb.G.seats.indexOf(userId);
  if (seat >= 0) castTable(tb, dropSeat(tb, seat));
}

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
    if (tb.G.ph === 2 && tb.wash) {
      const wpGap = FAST ? 40 : 45;
      if (now - (tb.lastWp || 0) >= wpGap || tb.washNeedSnap) {
        const wp = tb.washPoseSnap();
        if (wp) {
          for (const p of tb.players.values()) {
            if (p.gone || !p.ws) continue;
            send(byId.get(p.id), wp);
          }
        }
        tb.lastWp = now;
      }
      const wi = { t: 'wi', tick: tb.washTick, auto: tb.washAuto, seed: tb.washSeed0, gen: tb.washGen, rev: tb.washReveal() };
      for (const p of tb.players.values()) {
        if (p.gone || !p.ws) continue;
        send(byId.get(p.id), wi);
      }
    }
    const jsonGap = FAST ? 80 : (tb.G.ph === 11 ? 33 : 110);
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

function stashArchive(tb) {
  if (!tb?.roomEnded) return;
  const archive = tb.archivePayload();
  const replays = {}, records = {};
  for (const n of archive.ready || []) {
    const r = tb.replayPayload(n);
    if (r.ok) { replays[n] = r.replay; records[n] = r.record; }
  }
  archives.set(tb.code, { at: Date.now(), archive, replays, records });
}
function sweepArchives() {
  const now = Date.now();
  for (const [code, a] of archives) if (now - a.at > ARCHIVE_TTL) archives.delete(code);
}
function persistTable(tb, force = false) {
  if (!ROOM_DIR || !tb) return;
  if (tb.roomEnded) { deleteRoomSnapshot(ROOM_DIR, tb.code); tb.persistKey = false; tb.persistSoft = false; return; }
  const now = Date.now();
  if (!force && !tb.persistKey && !(tb.persistSoft && now - (tb.lastPersist || 0) >= 600)) return;
  if (!force && tb.persistKey && now - (tb.lastPersist || 0) < 40 && tb.lastPersist) {
    tb.persistSoft = true;
    return;
  }
  try {
    saveRoomSnapshot(ROOM_DIR, tb.exportState());
    tb.lastPersist = now; tb.persistKey = false; tb.persistSoft = false;
  } catch (e) { console.error('[rooms] persist failed', e?.message || e); }
}
function persistAll() { for (const tb of tables.values()) persistTable(tb, true); }
function restoreRooms() {
  if (!ROOM_DIR) return;
  pruneRoomSnapshots(ROOM_DIR);
  for (const snap of loadRoomSnapshots(ROOM_DIR)) {
    try {
      const tb = restoreTable(X, snap, { fast: FAST });
      const code = String(tb.code).startsWith('table-') ? tb.code : ('table-' + String(tb.code).replace(/^table-/, ''));
      tb.code = code;
      tables.set(code, tb);
    } catch (e) { console.error('[rooms] restore failed', snap?.code, e?.message || e); }
  }
}
function ensureTable(code) {
  let tb = tables.get(code);
  if (!tb) { tb = new Table(X, code, { fast: FAST }); tables.set(code, tb); persistTable(tb, true); }
  return tb;
}
restoreRooms();
resolveEngine();

attachSocket = ws => {
  let u = null, bucket = 120, last = Date.now();
  ws.alive = true; ws.on('pong', () => ws.alive = true); ws.on('error', () => {});
  const early = setTimeout(() => u || ws.terminate(), 5000);
  ws.on('message', async raw => {
    await engineReady;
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
          if (u.playerToken && !tb.hasPlayerToken(u.playerToken)) send(u, { t: 'no', why: '重連憑證無效' });
          else send(u, { t: 'kick', why: '你已被房主移出牌桌' });
          send(u, lobbyState());
        } else { send(u, tb.snapshot(u.id)); send(u, micSnapshot(tb)); bumpTable(tb); persistTable(tb, true); }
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
      if (u.table && u.table !== code) { const prev = tables.get(u.table); dropVoice(prev, u.id); prev?.leave(u.id, true); }
      const tb = ensureTable(code);
      u.name = nick(m.n || u.name);
      if (m.v || m.voice) u.voice = m.v || m.voice;
      const memId = sanitizeMemoryId(m.mem || m.playerMemoryId);
      if (memId) u.memoryId = memId;
      if (m.memOn !== undefined) u.memoryEnabled = !(m.memOn === false || m.memOn === 0 || m.memOn === '0');
      else if (u.memoryEnabled == null) u.memoryEnabled = true;
      const ptok = typeof m.playerToken === 'string' ? m.playerToken : (typeof m.ptok === 'string' ? m.ptok : '');
      if (ptok) u.playerToken = ptok;
      if (tb.isKicked(u)) {
        u.table = null; lobby.add(u.id);
        send(u, { t: 'kick', why: '你已被房主移出牌桌', code });
        send(u, lobbyState());
        return;
      }
      u.table = code;
      if (!tb.join(u, u.name, m.v || m.voice || u.voice)) {
        u.table = null; lobby.add(u.id);
        if (u.playerToken && !tb.hasPlayerToken(u.playerToken)) send(u, { t: 'no', why: '重連憑證無效', code });
        else send(u, { t: 'kick', why: '你已被房主移出牌桌', code });
        send(u, lobbyState());
        return;
      }
      const seated = tb.players.get(u.id);
      if (seated?.playerToken) u.playerToken = seated.playerToken;
      lobby.delete(u.id);
      send(u, tb.snapshot(u.id));
      send(u, micSnapshot(tb));
      bumpTable(tb);
      persistTable(tb, true);
      castLobby();
      if (u.aiChatOn && !u.aiChatCounted) { setAiChatDemand(true); u.aiChatCounted = true; }
      if (u.aiChatOn) warmupLlm().catch(() => {});
      return;
    }
    if (m.t === 'leave') {
      if (u.table) {
        const tb = tables.get(u.table);
        dropVoice(tb, u.id);
        tb?.leave(u.id, true, { abandon: !!m.abandon });
        bumpTable(tb);
        persistTable(tb, true);
        u.table = null; castLobby();
      }
      if (u.aiChatCounted) { setAiChatDemand(false); u.aiChatCounted = false; }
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
          if (r.seat >= 0) castTable(tb, dropSeat(tb, r.seat));
        }
        bumpTable(tb); persistTable(tb, true); castLobby();
        if (u.table) send(u, tb.snapshot(u.id));
      }
      return;
    }
    if ((m.t === 'rtc_mic_state' || m.t === 'rtc_offer' || m.t === 'rtc_answer' || m.t === 'rtc_ice') && u.table) {
      const tb = tables.get(u.table); if (!tb) return;
      const r = relayRtc(tb, u, m);
      if (!r.ok) { send(u, { t: 'no', why: r.why || '不行' }); return; }
      if (r.broadcast) castTable(tb, r.broadcast);
      else if (r.toId) send(byId.get(r.toId), r.relay);
      if (m.t === 'rtc_mic_state' && m.on && u.aiChatOn) warmupLlm().catch(() => {});
      return;
    }
    if ((m.t === 'memory_pref' || m.t === 'memory_wipe') && u) {
      const memId = sanitizeMemoryId(m.mem || m.playerMemoryId || u.memoryId);
      if (memId) u.memoryId = memId;
      if (m.t === 'memory_pref') {
        u.memoryEnabled = !(m.memOn === false || m.memOn === 0 || m.memOn === '0');
        const tb = tableOf(u);
        const p = tb?.players.get(u.id);
        if (p) { p.memoryId = u.memoryId || p.memoryId; p.memoryEnabled = u.memoryEnabled; }
      } else if (memId) {
        deleteMemory(memId);
      }
      return;
    }
    if ((m.t === 'ai_chat' || m.t === 'ai_warmup') && u) {
      const on = m.t === 'ai_warmup' ? true : !(m.on === false || m.on === 0 || m.on === '0');
      u.aiChatOn = on;
      if (on && u.table && !u.aiChatCounted) { setAiChatDemand(true); u.aiChatCounted = true; }
      if (!on && u.aiChatCounted) { setAiChatDemand(false); u.aiChatCounted = false; }
      if (on) {
        requestAiWarmup().then(st => send(u, { t: 'ai_ready', ...st })).catch(() => send(u, { t: 'ai_ready', ok: false, readyState: 'error' }));
      } else {
        send(u, { t: 'ai_ready', ok: true, readyState: 'idle', readyAt: 0 });
      }
      return;
    }
    if (m.t === 'ai_barge_in' && u.table) {
      const tb = tables.get(u.table); if (!tb) return;
      if (!u.aiChatOn) return;
      if (humanSeatOf(tb, u.id) < 0) return;
      u.speechAt = 0;
      director.bargeIn(tb.code, payload => castTable(tb, payload));
      return;
    }
    if (m.t === 'player_speech' && u.table) {
      const tb = tables.get(u.table); if (!tb) return;
      if (!u.aiChatOn) return;
      if (humanSeatOf(tb, u.id) < 0) return;
      const now = Date.now();
      if (u.speechAt && now - u.speechAt < 900) return;
      u.speechAt = now;
      const p = tb.players.get(u.id);
      director.onPlayerSpeech(tb, m.text, payload => castTable(tb, payload), {
        memoryId: u.memoryId || p?.memoryId || '',
        memoryEnabled: u.memoryEnabled !== false && p?.memoryEnabled !== false,
        nickname: u.name || p?.name || '',
        name: u.name || p?.name || ''
      }).catch(() => {});
      return;
    }
    if (m.t === 'in' && u.table) {
      const tb = tables.get(u.table); if (!tb) return;
      const r = tb.intent(u.id, m);
      if (!r.ok) send(u, { t: 'no', why: r.why || '不行' });
      else {
        if (m.k === 'arch') send(u, { t: 'arch', ...(r.archive || tb.archivePayload()) });
        if (m.k === 'replay') send(u, { t: 'replay', round: m.r | 0, replay: r.replay, record: r.record });
        tb.dirty = true;
        if (m.k !== 'h' && m.k !== 'wi') {
          tb.forcePush = true; tb.forceJson = true;
          tb.prepareFog();
          send(u, tb.snapshot(u.id, tb._hide, tb.poseStreaming()));
          bumpTable(tb);
          persistTable(tb, m.k !== 'h' && m.k !== 'wi');
        }
      }
    }
  });
  ws.on('close', () => {
    clearTimeout(early);
    if (!u || u.ws !== ws) return;
    u.ws = null; lobby.delete(u.id);
    if (u.aiChatCounted) { setAiChatDemand(false); u.aiChatCounted = false; }
    u.aiChatOn = false;
    if (u.table) { const tb = tables.get(u.table); dropVoice(tb, u.id); tb?.leave(u.id, false); bumpTable(tb); persistTable(tb, true); }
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
};
for (const ws of earlySockets) attachSocket(ws);
earlySockets.length = 0;

setInterval(() => {
  const dt = FAST ? 1 / 20 : 1 / 40;
  const now = Date.now();
  for (const [code, tb] of tables) {
    tb.tick(dt);
    const evs = tb.drainChatEvents?.() || [];
    const aiOn = [...tb.players.values()].some(p => {
      const u = byId.get(p.id);
      return u?.aiChatOn;
    });
    if (aiOn) for (const ev of evs) director.onGameEvent(tb, ev, payload => castTable(tb, payload)).catch(() => {});
    if (tb.archiveExpired?.()) { archives.delete(code); }
    persistTable(tb);
    if (tb.closeIfDeserted()) {
      if (tb.roomEnded) stashArchive(tb);
      persistTable(tb, true);
      if (ROOM_DIR && (tb.roomEnded || tb.G.ph === 0)) deleteRoomSnapshot(ROOM_DIR, tb.code);
      director.drop(code); tables.delete(code); castLobby(); continue;
    }
    const sim = tb.needsSim();
    const simGap = FAST ? 33 : (tb.G.ph === 11 || tb.G.ph === 12 ? 25 : 33);
    if (!tb.dirty && !sim) continue;
    if (sim && now - (tb.lastPush || 0) < simGap && !tb.forcePush) continue;
    tb.forcePush = false;
    pushTable(tb);
  }
}, FAST ? 20 : 25);

setInterval(() => { for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); } }, 10000);
setInterval(sweepArchives, 60 * 1000);
setInterval(() => { if (ROOM_DIR) pruneRoomSnapshots(ROOM_DIR, Date.now(), ROOM_TTL_MS); persistAll(); }, 15 * 1000);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { persistAll(); process.exit(0); });

export { tables, users, archives };
