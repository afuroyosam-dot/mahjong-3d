/* 洗牌代搓軌跡：只決定手怎麼走。牌序仍只由物理碰撞決定，相位由局況推得。 */
const LIM = 33.2;
const CX = 30.4;
const CORNERS = [[CX, CX], [CX, -CX], [-CX, -CX], [-CX, CX]];

const u01 = n => {
  n = Math.imul((n >>> 0) ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  n ^= n >>> 13;
  return (n >>> 0) / 4294967296;
};
const clampHandAxis = (v, a, b) => v < a ? a : v > b ? b : v;
const clampHand = (x, z) => [Math.round(clampHandAxis(x, -LIM, LIM) * 50) / 50, Math.round(clampHandAxis(z, -LIM, LIM) * 50) / 50];
const smooth = t => t * t * (3 - 2 * t);

export function washSeed(t0, k, seat) {
  return ((Math.floor(Number(t0) || 1) + (k | 0) * 17 + (seat | 0) * 31) >>> 0) || 1;
}

function cornerRake(t, ph, spin) {
  const cycle = 3.8;
  const u = ((t * spin) / cycle + ph) % 1;
  const p = u < 0 ? u + 1 : u;
  const seg = p * 8, i = Math.floor(seg), f = smooth(seg - i);
  const order = spin >= 0 ? i >> 1 : (4 - (i >> 1)) & 3;
  const c = CORNERS[order & 3];
  if ((i & 1) === 0) return [c[0] * f, c[1] * f];
  return [c[0] * (1 - f), c[1] * (1 - f)];
}

export function washAutoHands(seat, seed, el) {
  el = Math.max(0, el);
  const ph0 = u01(seed + seat * 13) * Math.PI * 2;
  const ph1 = u01(seed + seat * 29 + 7) * Math.PI * 2;
  const spin0 = u01(seed + 3) > 0.5 ? 1 : -1;
  const h0 = cornerRake(el, ph0 / (Math.PI * 2), spin0);
  const h1 = cornerRake(el + 1.9, ph1 / (Math.PI * 2), -spin0);
  return [clampHand(h0[0], h0[1]), clampHand(h1[0], h1[1])];
}

export function stirAutoHand(seat, seed, el) {
  el = Math.max(0, el);
  const ph = u01(seed + seat * 9) * Math.PI * 2;
  const a = el * 5.6 + ph, r = 4.2 + 3.4 * Math.sin(el * 1.85 + ph);
  return clampHand(Math.cos(a) * r, Math.sin(a * 1.12) * r * 0.92);
}

export function autoHandsFor(wash, seat, seed, el) {
  return wash ? washAutoHands(seat, seed, el) : [stirAutoHand(seat, seed, el)];
}

export function bhHands(h) {
  if (!Array.isArray(h) || !h.length) return [];
  if (Array.isArray(h[0])) return h.filter(p => Array.isArray(p) && p.length >= 2);
  return h.length >= 2 && Number.isFinite(h[0]) ? [h] : [];
}

export function visibleWashHands(localHands, remoteHuman) {
  const out = [];
  for (const h of Array.isArray(localHands) ? localHands : []) {
    if (Array.isArray(h) && h.length >= 2 && Number.isFinite(h[0]) && Number.isFinite(h[1])) out.push(h);
  }
  if (remoteHuman && typeof remoteHuman === 'object') {
    for (const q of Object.keys(remoteHuman)) {
      for (const h of bhHands(remoteHuman[q])) out.push(h);
    }
  }
  return out;
}
