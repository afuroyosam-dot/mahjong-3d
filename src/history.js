/* 牌桌紀錄與洗牌回放：只在該局／房間結束後才交出牌面與軌跡。 */
export const HIST_N = 144;
export const HIST_HZ = 15;
export const HIST_MAX_FRAMES = 720;
export const HIST_MAX_ROUNDS = 64;
export const HIST_POS = 100;
export const HIST_QUAT = 32767;
export const ARCHIVE_TTL_MS = 45 * 60 * 1000;

const clampi = (v, a, b) => v < a ? a : v > b ? b : v;
const qPos = v => clampi(Math.round(v * HIST_POS), -32767, 32767);
const qQuat = v => clampi(Math.round(v * HIST_QUAT), -32767, 32767);
export const uHistPos = v => v / HIST_POS;
export const uHistQuat = v => v / HIST_QUAT;

export function quantizePose(P, out) {
  const q = out || new Int16Array(HIST_N * 7);
  for (let i = 0; i < HIST_N; i++) {
    const o = i * 7;
    q[o] = qPos(P[o]); q[o + 1] = qPos(P[o + 1]); q[o + 2] = qPos(P[o + 2]);
    q[o + 3] = qQuat(P[o + 3]); q[o + 4] = qQuat(P[o + 4]); q[o + 5] = qQuat(P[o + 5]); q[o + 6] = qQuat(P[o + 6]);
  }
  return q;
}

export function poseMovedEnough(a, b) {
  if (!a || !b) return true;
  for (let i = 0; i < HIST_N * 7; i++) {
    const d = Math.abs(a[i] - b[i]);
    if (i % 7 < 3) { if (d > 4) return true; }
    else if (d > 180) return true;
  }
  return false;
}

export function packFrames(frames) {
  const n = frames.length;
  const meta = new Array(n);
  const buf = new Int16Array(n * HIST_N * 7);
  for (let i = 0; i < n; i++) {
    meta[i] = [frames[i].t | 0, frames[i].ph | 0];
    buf.set(frames[i].q, i * HIST_N * 7);
  }
  const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  let blob;
  if (typeof Buffer !== 'undefined') blob = Buffer.from(bytes).toString('base64');
  else {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    blob = btoa(bin);
  }
  return { n, meta, blob };
}

export function unpackFrames(packed) {
  if (!packed || !packed.blob) return [];
  let bytes;
  if (typeof Buffer !== 'undefined') bytes = new Uint8Array(Buffer.from(packed.blob, 'base64'));
  else {
    const bin = atob(packed.blob);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  }
  const q = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
  const n = packed.n | 0, out = [];
  for (let i = 0; i < n; i++) {
    const slice = q.subarray(i * HIST_N * 7, (i + 1) * HIST_N * 7);
    out.push({ t: packed.meta[i][0], ph: packed.meta[i][1], q: slice });
  }
  return out;
}

export function makeHistory() {
  return {
    live: null,
    rounds: [],
    ended: false,
    why: '',
    endedAt: 0,
    names: ['', '', '', ''],
    scores: [0, 0, 0, 0],
    stats: [0, 1, 2, 3].map(() => ({ win: 0, zimo: 0, fang: 0 }))
  };
}

export function startRoundCapture(hist, info) {
  if (hist.rounds.length >= HIST_MAX_ROUNDS) return hist.live;
  hist.live = {
    i: (info.i | 0) || (hist.rounds.length + 1),
    t0: info.now || 0,
    lastCap: -1e9,
    lastQ: null,
    frames: [],
    marks: { wash: 0, gather: -1, deal: -1 },
    kinds: null,
    dealt: [[], [], [], []],
    hands: [[], [], [], []],
    names: (info.names || hist.names).slice(),
    wind: info.wind | 0,
    dealer: info.dealer | 0,
    lian: info.lian | 0,
    hash: info.hash || '',
    done: false
  };
  return hist.live;
}

export function captureKeyframe(hist, P, ph, now) {
  const live = hist.live;
  if (!live || live.done || !P) return false;
  if (live.frames.length >= HIST_MAX_FRAMES) return false;
  const t = Math.max(0, (now || 0) - live.t0);
  const gap = 1000 / HIST_HZ;
  const phaseChanged = !live.frames.length || live.frames[live.frames.length - 1].ph !== ph;
  if (!phaseChanged && t - live.lastCap < gap) return false;
  const q = quantizePose(P);
  if (!phaseChanged && live.lastQ && !poseMovedEnough(live.lastQ, q) && t - live.lastCap < gap * 3) return false;
  live.frames.push({ t, ph: ph | 0, q });
  live.lastQ = q;
  live.lastCap = t;
  if (ph === 3 && live.marks.gather < 0) live.marks.gather = t;
  if ((ph === 11 || ph === 12) && live.marks.deal < 0) live.marks.deal = t;
  return true;
}

export function noteDeal(hist, E, kindOf) {
  const live = hist.live;
  if (!live || !E) return;
  live.dealt = E.h.map(h => h.slice());
  live.kinds = Array.from({ length: HIST_N }, (_, i) => kindOf(i));
}

export function noteHands(hist, E) {
  const live = hist.live;
  if (!live || !E) return;
  live.hands = E.h.map(h => h.slice());
  live.flowers = E.f.map(h => h.slice());
}

export function noteWall(hist, hash) {
  if (hist.live) hist.live.hash = hash || hist.live.hash;
}

function kindsOf(ids, kindOf) {
  return (ids || []).map(i => kindOf(i));
}

export function finishRound(hist, payload) {
  const live = hist.live;
  if (!live) return null;
  const { E, G, names, kindOf, now } = payload;
  live.done = true;
  live.names = (names || live.names).slice();
  if (E) {
    live.hands = E.h.map(h => h.slice());
    live.flowers = E.f.map(f => f.slice());
    live.melds = E.m.map(ms => ms.map(m => ({ t: m.t, i: m.i.slice() })));
    if (!live.kinds) live.kinds = Array.from({ length: HIST_N }, (_, i) => kindOf(i));
  }
  const r = E?.r;
  const winners = [];
  let outcome = 'draw', discarder = null;
  if (r?.k === 'hu') {
    const multi = r.w.length > 1;
    outcome = r.w.every(x => x.f < 0) ? 'zimo' : (multi ? 'multi' : 'hu');
    for (const x of r.w) {
      const self = x.f < 0;
      winners.push({
        seat: x.s,
        name: live.names[x.s] || '',
        from: self ? -1 : x.f,
        fromName: self ? '' : (live.names[x.f] || ''),
        tile: kindOf(x.id),
        tileId: x.id,
        tai: (x.l || []).map(([n, c]) => [n, c]),
        n: x.n | 0,
        dt: x.dt | 0,
        pay: (x.p || [0, 0, 0, 0]).slice(),
        hand: kindsOf(self ? E.h[x.s] : [...E.h[x.s], x.id], kindOf),
        handIds: (self ? E.h[x.s] : [...E.h[x.s], x.id]).slice(),
        melds: (E.m[x.s] || []).map(m => ({ t: m.t, k: kindsOf(m.i, kindOf) })),
        flowers: kindsOf(E.f[x.s], kindOf)
      });
      hist.stats[x.s].win++;
      if (self) hist.stats[x.s].zimo++;
      else if (x.f >= 0) hist.stats[x.f].fang++;
      if (!self && x.f >= 0) discarder = { seat: x.f, name: live.names[x.f] || '' };
    }
  }
  const scores = (G?.m?.sc || hist.scores).slice();
  const prev = hist.scores.slice();
  const deltas = scores.map((v, i) => v - prev[i]);
  hist.scores = scores;
  hist.names = live.names.slice();
  const rec = {
    i: live.i,
    wind: live.wind,
    dealer: live.dealer,
    lian: live.lian,
    outcome,
    winners,
    discarder,
    deltas,
    scores: scores.slice(),
    names: live.names.slice(),
    hash: live.hash || '',
    kinds: live.kinds,
    dealt: live.dealt,
    hands: live.hands,
    flowers: live.flowers,
    melds: live.melds,
    marks: { ...live.marks },
    frames: live.frames,
    packed: packFrames(live.frames),
    done: true,
    endedAt: now || 0
  };
  hist.rounds.push(rec);
  hist.live = null;
  return rec;
}

export function abortLive(hist, now) {
  const live = hist.live;
  if (!live) return null;
  live.done = true;
  const rec = {
    i: live.i,
    wind: live.wind,
    dealer: live.dealer,
    lian: live.lian,
    outcome: 'abort',
    winners: [],
    discarder: null,
    deltas: [0, 0, 0, 0],
    scores: hist.scores.slice(),
    names: live.names.slice(),
    hash: live.hash || '',
    kinds: live.kinds,
    dealt: live.dealt,
    hands: live.hands,
    flowers: live.flowers || [[], [], [], []],
    melds: live.melds,
    marks: { ...live.marks },
    frames: live.frames,
    packed: packFrames(live.frames),
    done: true,
    aborted: true,
    endedAt: now || 0
  };
  hist.rounds.push(rec);
  hist.live = null;
  return rec;
}

export function endRoomHistory(hist, why, now, names, scores) {
  if (hist.live) abortLive(hist, now);
  hist.ended = true;
  hist.why = why || 'end';
  hist.endedAt = now || 0;
  if (names) hist.names = names.slice();
  if (scores) hist.scores = scores.slice();
  return hist;
}

export function canRevealRound(hist, roundNo, roomEnded) {
  const rec = hist.rounds.find(r => r.i === roundNo);
  if (!rec || !rec.done) return false;
  if (rec.aborted) return !!(roomEnded || hist.ended);
  return true;
}

export function publicHistMeta(hist, roomEnded) {
  const ended = !!(roomEnded || hist.ended);
  const ready = hist.rounds.filter(r => canRevealRound(hist, r.i, ended)).map(r => r.i);
  const rounds = hist.rounds.filter(r => canRevealRound(hist, r.i, ended)).map(r => ({
    i: r.i,
    deltas: (r.deltas || [0, 0, 0, 0]).slice(),
    scores: (r.scores || hist.scores).slice(),
    outcome: r.outcome || '',
    names: (r.names || hist.names).slice(),
    done: true,
    aborted: !!r.aborted
  }));
  return {
    n: hist.rounds.length,
    live: hist.live ? hist.live.i : 0,
    ended: ended ? 1 : 0,
    why: ended ? hist.why : '',
    ready,
    names: hist.names.slice(),
    scores: hist.scores.slice(),
    stats: hist.stats.map(s => ({ win: s.win | 0, zimo: s.zimo | 0, fang: s.fang | 0 })),
    rounds
  };
}

export function publicRoundRecord(rec) {
  if (!rec) return null;
  return {
    i: rec.i, wind: rec.wind, dealer: rec.dealer, lian: rec.lian,
    outcome: rec.outcome, winners: rec.winners, discarder: rec.discarder,
    deltas: rec.deltas, scores: rec.scores, names: rec.names, hash: rec.hash,
    aborted: !!rec.aborted
  };
}

export function publicReplay(rec) {
  if (!rec) return null;
  return {
    i: rec.i,
    kinds: rec.kinds,
    dealt: rec.dealt,
    hands: rec.hands,
    names: rec.names,
    marks: rec.marks,
    packed: rec.packed,
    frames: rec.packed?.n || rec.frames?.length || 0
  };
}

export function publicArchive(hist, roomEnded) {
  const ended = !!(roomEnded || hist.ended);
  const rounds = hist.rounds.filter(r => canRevealRound(hist, r.i, ended)).map(publicRoundRecord);
  const standings = [0, 1, 2, 3].map(s => ({
    seat: s,
    name: hist.names[s] || '',
    score: hist.scores[s] || 0,
    win: hist.stats[s].win,
    zimo: hist.stats[s].zimo,
    fang: hist.stats[s].fang
  })).sort((a, b) => b.score - a.score || a.seat - b.seat)
    .map((x, i) => ({ ...x, rank: i + 1 }));
  return {
    ok: true,
    ended: ended ? 1 : 0,
    why: hist.why || '',
    names: hist.names.slice(),
    scores: hist.scores.slice(),
    standings,
    rounds,
    ready: rounds.map(r => r.i)
  };
}

export function leakScan(obj) {
  const s = JSON.stringify(obj);
  return {
    hasKinds: /"kinds"\s*:/.test(s),
    hasBlob: /"blob"\s*:/.test(s),
    hasFrames: /"frames"\s*:/.test(s) && /"blob"/.test(s)
  };
}
