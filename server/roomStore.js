/* 進行中牌桌的磁碟快照：原子寫入、啟動還原、過期清理。不含金鑰。 */
import fs from 'node:fs';
import path from 'node:path';
import { timingSafeEqual } from 'node:crypto';

export const ROOM_TTL_MS = 24 * 60 * 60 * 1000;
export const SNAP_VERSION = 1;

export function roomDataDir(env = process.env) {
  if (env.ROOM_DATA_DIR) return String(env.ROOM_DATA_DIR);
  if (env.MEMORY_DATA_DIR) return path.join(path.dirname(String(env.MEMORY_DATA_DIR)), 'rooms');
  try {
    if (fs.existsSync('/data') && fs.statSync('/data').isDirectory()) return '/data/rooms';
  } catch {}
  // 測試行程預設不寫本機快照，避免還原到上一輪殘局；正式啟動才落到 data/rooms。
  if (env.MJ_FAST === '1' || env.npm_lifecycle_event === 'test') return '';
  if (/^39\d{2}$/.test(String(env.PORT || ''))) return '';
  return path.join(process.cwd(), 'data', 'rooms');
}

export function tokensEqual(a, b) {
  const A = Buffer.from(String(a || ''), 'utf8');
  const B = Buffer.from(String(b || ''), 'utf8');
  if (!A.length || A.length !== B.length) {
    const dummy = Buffer.alloc(32, 7);
    timingSafeEqual(dummy, dummy);
    return false;
  }
  return timingSafeEqual(A, B);
}

export function roomCodeOf(code) {
  const c = String(code || '').replace(/^table-/, '');
  return /^\d{4}$/.test(c) ? c : '';
}

export function roomFilePath(dir, code) {
  const c = roomCodeOf(code);
  if (!dir || !c) return '';
  const root = path.resolve(dir);
  const file = path.resolve(root, c + '.json');
  if (!file.startsWith(root + path.sep)) return '';
  return file;
}

export function atomicWriteJson(file, obj) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = file + '.' + process.pid + '.' + Date.now() + '.' + Math.random().toString(16).slice(2) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, file);
}

export function saveRoomSnapshot(dir, snap) {
  const file = roomFilePath(dir, snap?.code);
  if (!file || !snap) return false;
  atomicWriteJson(file, snap);
  return true;
}

export function deleteRoomSnapshot(dir, code) {
  const file = roomFilePath(dir, code);
  if (!file) return false;
  try { fs.unlinkSync(file); return true; } catch { return false; }
}

export function snapshotExpired(snap, now = Date.now(), ttl = ROOM_TTL_MS) {
  if (!snap || typeof snap !== 'object') return true;
  if (snap.ended || snap.roomEnded) return true;
  const at = Number(snap.lastActiveAt || snap.savedAt || 0);
  if (!at) return true;
  return now - at > ttl;
}

export function loadRoomSnapshots(dir, now = Date.now(), ttl = ROOM_TTL_MS) {
  if (!dir) return [];
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return []; }
  const out = [];
  for (const name of names) {
    if (!name.endsWith('.json')) continue;
    const file = path.join(dir, name);
    let snap = null;
    try { snap = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { snap = null; }
    if (!snap || snapshotExpired(snap, now, ttl) || !roomCodeOf(snap.code || name.replace(/\.json$/, ''))) {
      try { fs.unlinkSync(file); } catch {}
      continue;
    }
    out.push(snap);
  }
  return out;
}

export function pruneRoomSnapshots(dir, now = Date.now(), ttl = ROOM_TTL_MS) {
  return loadRoomSnapshots(dir, now, ttl).length;
}

function typedToArr(v) {
  if (!v) return v;
  if (ArrayBuffer.isView(v)) return Array.from(v);
  return v;
}

export function serializeHistory(hist) {
  if (!hist) return null;
  const live = hist.live ? {
    ...hist.live,
    frames: undefined,
    lastQ: typedToArr(hist.live.lastQ),
    packed: hist.live.packed || undefined
  } : null;
  const rounds = (hist.rounds || []).map(r => ({
    ...r,
    frames: undefined,
    packed: r.packed || undefined
  }));
  return { ...hist, live, rounds };
}

export function restoreHistory(raw, makeHistory) {
  const hist = makeHistory();
  if (!raw || typeof raw !== 'object') return hist;
  hist.ended = !!raw.ended;
  hist.why = raw.why || '';
  hist.endedAt = raw.endedAt || 0;
  hist.names = Array.isArray(raw.names) ? raw.names.slice() : hist.names;
  hist.scores = Array.isArray(raw.scores) ? raw.scores.slice() : hist.scores;
  hist.stats = Array.isArray(raw.stats) ? raw.stats : hist.stats;
  hist.rounds = Array.isArray(raw.rounds) ? raw.rounds.map(r => ({ ...r, frames: r.frames || [] })) : [];
  hist.live = raw.live ? { ...raw.live, frames: raw.live.frames || [], lastQ: raw.live.lastQ || null } : null;
  return hist;
}