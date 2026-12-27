/* 藏牌：臨時代號、打散順序、只把該看的牌面給該看的人。雜湊只用來證明局中沒換牌。 */
import { createHash, randomBytes } from 'node:crypto';

export const sha256 = s => createHash('sha256').update(String(s)).digest('hex');

export function commitWall(order, salt = randomBytes(16).toString('hex')) {
  return { hash: sha256(JSON.stringify(order) + '|' + salt), salt };
}

export function verifyWall(order, salt, hash) {
  return sha256(JSON.stringify(order) + '|' + salt) === hash;
}

export function synthId(kind) {
  if (kind < 0) return -1;
  return kind < 34 ? kind * 4 : 136 + (kind - 34);
}

const rnd = () => randomBytes(4).readUInt32LE(0);

export class Fog {
  constructor() {
    this.eph = new Array(144);
    this.real = new Map();
    this.occ = new Uint8Array(144);
    this.used = new Set();
    this.remapAll();
  }
  nextId() {
    if (this.used.size > 50000) this.used = new Set(this.eph.filter(Boolean));
    let id; do { id = 1 + (rnd() % 60000); } while (this.used.has(id) || this.real.has(id));
    this.used.add(id);
    return id;
  }
  remapAll() {
    this.real.clear();
    for (let i = 0; i < 144; i++) {
      const id = this.nextId();
      this.eph[i] = id; this.real.set(id, i);
    }
  }
  remap(i) {
    this.real.delete(this.eph[i]);
    const id = this.nextId();
    this.eph[i] = id; this.real.set(id, i);
  }
  of(eph) { return this.real.has(eph) ? this.real.get(eph) : -1; }
}

let shuffleSeed = (randomBytes(4).readUInt32LE(0) || 1) >>> 0;
const shuffleRnd = () => {
  shuffleSeed = (Math.imul(shuffleSeed, 1664525) + 1013904223) >>> 0;
  return shuffleSeed;
};

export function shuffleOrder() {
  const a = [...Array(144).keys()];
  for (let i = 143; i > 0; i--) {
    const j = shuffleRnd() % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const qpos = v => Math.round(v * 50) / 50;
const qrot = v => Math.round(v * 1000) / 1000;

/* 誰看得到哪張牌的牌面。回傳 realId → kind，看不到的不放進去。 */
export function visibleKinds(X, G, E, P, seat) {
  const vis = new Map();
  const show = i => { if (i >= 0 && i < 144) vis.set(i, X.kindOf(i)); };
  const ph = G.ph;
  if (ph === 0) { for (let i = 0; i < 144; i++) show(i); return vis; } // 等人時的驗牌陣，牌面朝上
  if (ph >= 1 && ph <= 11 && !E && P) {
    const faces = ph === 2 ? X.washFace : null;
    for (let i = 0; i < 144; i++) {
      if ((ph === 6 || ph === 7 || ph === 8) && X.WINDS.includes(i)) continue; // 抽位前不露東南西北
      if (faces && faces.length === 144) { if (faces[i] > 0) show(i); }
      else if (X.upY(P, i) > -0.25) show(i); // 側立或翻開的牌看得到牌面，平放蓋住的仍藏著
    }
  }
  if (ph === 9 || ph === 10) { // 掀開風牌
    for (const w of G.pk || []) if (w >= 0) show(X.WINDS[w]);
  }
  if (!E) return vis;
  if (seat >= 0) for (const i of E.h[seat]) show(i);
  for (let s = 0; s < 4; s++) {
    for (const i of E.f[s]) show(i);
    for (const m of E.m[s]) if (m.t !== 'a' || s === seat) for (const i of m.i) show(i);
  }
  for (const i of E.d) show(i);
  if (E.l >= 0) show(E.l);
  if (E.r) {
    for (const w of E.r.w) {
      show(w.id);
      for (const i of E.h[w.s]) show(i);
    }
    if (G.sh) for (let s = 0; s < 4; s++) if (G.sh[s]) for (const i of E.h[s]) show(i);
  }
  return vis;
}

export function tileUpY(P, i) {
  return 1 - 2 * (P[i * 7 + 3] ** 2 + P[i * 7 + 5] ** 2);
}

export function isFaceUpTile(P, i, faces, held) {
  if (faces && faces.length === 144) return faces[i] > 0;
  const up = tileUpY(P, i);
  if (held && held[i]) return up > -0.42;
  return up > -0.25;
}

export function occluded(P, hands, radius = 8.2, faces, held) {
  const hide = new Uint8Array(144);
  if (!P || !hands?.length) return hide;
  for (let i = 0; i < 144; i++) {
    if (isFaceUpTile(P, i, faces, held)) continue; // 正面朝上的牌永不因手掌遮住而藏牌面
    const x = P[i * 7], z = P[i * 7 + 2];
    for (const h of hands) {
      if (!h) continue;
      const dx = x - h[0], dz = z - h[1];
      if (dx * dx + dz * dz < radius * radius) { hide[i] = 1; break; }
    }
  }
  return hide;
}

export function wallSlots(X, P) {
  const slot = [];
  for (let i = 0; i < 144; i++) {
    let b = 0, bo = -9;
    for (let s = 0; s < 4; s++) {
      const o = P[i * 7] * Math.sin(s * Math.PI / 2) + P[i * 7 + 2] * Math.cos(s * Math.PI / 2);
      const u = P[i * 7] * Math.cos(s * Math.PI / 2) - P[i * 7 + 2] * Math.sin(s * Math.PI / 2);
      const wallO = Math.abs(o - X.WD) < 1.6;
      if (wallO && Math.abs(u - X.WS) < 23.6 && o > bo) { b = s; bo = o; }
    }
    const u = P[i * 7] * Math.cos(b * Math.PI / 2) - P[i * 7 + 2] * Math.sin(b * Math.PI / 2);
    slot[i] = { side: b, j: Math.round((u - X.WS) / 2.72 + 8.5), up: P[i * 7 + 1] > 2 ? 1 : 0 };
  }
  const order = Array(144);
  const taken = new Set();
  const claim = (i, side, j, up) => {
    j = Math.max(0, Math.min(17, j | 0));
    up = up ? 1 : 0;
    let key = side * 36 + j * 2 + up;
    if (!taken.has(key)) { taken.add(key); slot[i] = { side, j, up }; order[key] = i; return; }
    for (let d = 1; d < 18; d++) {
      for (const jj of [j - d, j + d]) {
        if (jj < 0 || jj > 17) continue;
        for (const uu of [up, up ^ 1]) {
          key = side * 36 + jj * 2 + uu;
          if (!taken.has(key)) { taken.add(key); slot[i] = { side, j: jj, up: uu }; order[key] = i; return; }
        }
      }
    }
    for (let s = 0; s < 4; s++) for (let jj = 0; jj < 18; jj++) for (const uu of [0, 1]) {
      key = s * 36 + jj * 2 + uu;
      if (!taken.has(key)) { taken.add(key); slot[i] = { side: s, j: jj, up: uu }; order[key] = i; return; }
    }
  };
  for (let i = 0; i < 144; i++) {
    const s = slot[i];
    claim(i, s.side, s.j, s.up);
  }
  return { slot, order };
}

export function filterGame(X, G, E, seat, fog) {
  const g = { ...G };
  delete g.e;
  if (!E) { g.view = null; return g; }
  const syn = i => synthId(X.kindOf(i));
  const own = seat >= 0 ? E.h[seat].map(syn) : [];
  const view = {
    q: E.q, s: E.s, t: E.t, dl: E.dl, lian: E.lian, wind: E.wind,
    h: [0, 1, 2, 3].map(s => s === seat ? own : Array(E.h[s].length).fill(-1)),
    hid: [0, 1, 2, 3].map(s => s === seat ? E.h[s].map(i => fog.eph[i]) : Array(E.h[s].length).fill(0)),
    hn: E.h.map(h => h.length),
    f: E.f.map(a => a.map(syn)),
    m: E.m.map((ms, s) => ms.map(m => ({ t: m.t, i: m.i.map(i => (m.t === 'a' && s !== seat && !E.r) ? -1 : syn(i)) }))),
    d: E.d.map(syn),
    wlen: E.w.length,
    head: E.w.length ? fog.eph[E.w[0]] : -1,
    dr: seat >= 0 && E.dr >= 0 && E.h[seat].includes(E.dr) ? syn(E.dr) : (E.dr >= 0 ? 0 : -1),
    l: E.l >= 0 ? syn(E.l) : -1,
    lf: E.lf, tt: E.tt, kc: E.kc, nd: E.nd, nz: E.nz, ak: E.ak,
    ms: Array.isArray(E.ms) ? E.ms.slice() : [0, 0, 0, 0],
    sraw: E.s, rs: E.rs, r: null
  };
  if (E.r) {
    view.r = {
      k: E.r.k,
      w: E.r.w.map(x => ({ s: x.s, f: x.f, id: syn(x.id), l: x.l, n: x.n, p: x.p, dt: x.dt }))
    };
  }
  g.view = view;
  return g;
}

export function packTiles(fog, P, vis, hide, gather) {
  const order = shuffleOrder();
  const tiles = [];
  for (const i of order) {
    const rec = { id: fog.eph[i] };
    if (vis.has(i)) rec.k = vis.get(i);
    if (gather) { rec.g = 1; tiles.push(rec); continue; }
    const faceUp = vis.has(i);
    if (hide[i] && !faceUp) { rec.o = 1; tiles.push(rec); continue; }
    const o = i * 7;
    rec.p = [qpos(P[o]), qpos(P[o + 1]), qpos(P[o + 2]), qrot(P[o + 3]), qrot(P[o + 4]), qrot(P[o + 5]), qrot(P[o + 6])];
    tiles.push(rec);
  }
  return tiles;
}
