/* 洗牌代搓軌跡：只決定手怎麼走。牌序仍只由物理碰撞決定，相位由局況推得。 */
const LIM = 32.4;
const CORNERS = [[-26.5, -26.5], [26.5, -26.5], [26.5, 26.5], [-26.5, 26.5]];

const u01 = n => {
  n = Math.imul((n >>> 0) ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  n ^= n >>> 13;
  return (n >>> 0) / 4294967296;
};
const clampHand = (x, z) => {
  const m = Math.hypot(x, z);
  if (m > LIM) { x *= LIM / m; z *= LIM / m; }
  return [Math.round(x * 50) / 50, Math.round(z * 50) / 50];
};

export function washSeed(t0, k, seat) {
  return ((Math.floor(Number(t0) || 1) + (k | 0) * 17 + (seat | 0) * 31) >>> 0) || 1;
}

function track(kind, t, ph, spin) {
  const a = t * (2.35 + (kind % 3) * 0.42) * spin + ph;
  if (kind === 0) {
    const r = 12 + 14 * (0.5 + 0.5 * Math.sin(t * 0.81 + ph));
    return [Math.cos(a) * r, Math.sin(a) * r * 0.88];
  }
  if (kind === 1) return [Math.sin(a) * 24.5, Math.sin(a * 2 + ph * 0.7) * 17.5];
  if (kind === 2) {
    const u = (t * 0.62 + ph) % 4, i = u | 0, f = u - i;
    const c0 = CORNERS[i], c1 = CORNERS[(i + 1) & 3];
    const inward = 0.42 + 0.5 * (0.5 + 0.5 * Math.sin(t * 3.05 + ph));
    const x = c0[0] + (c1[0] - c0[0]) * f, z = c0[1] + (c1[1] - c0[1]) * f;
    return [x * (1 - inward * 0.78), z * (1 - inward * 0.78)];
  }
  const side = ((t * 0.48 + ph) | 0) & 3;
  const along = Math.sin(t * 2.55 + ph) * 25;
  const depth = 16 + 12 * Math.sin(t * 1.65 + ph * 1.27);
  if (side === 0) return [along, depth];
  if (side === 1) return [depth, -along];
  if (side === 2) return [-along, -depth];
  return [-depth, along];
}

export function washAutoHands(seat, seed, el) {
  el = Math.max(0, el);
  const ph0 = u01(seed + seat * 13) * Math.PI * 2;
  const ph1 = u01(seed + seat * 29 + 7) * Math.PI * 2;
  const spin0 = u01(seed + 3) > 0.5 ? 1 : -1;
  const cycle = 3.4;
  const k0 = Math.floor((el + u01(seed + 11) * cycle) / cycle) & 3;
  const k1 = (k0 + 2) & 3;
  const h0 = track(k0, el, ph0, spin0);
  const h1 = track(k1, el + 1.18, ph1, -spin0);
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
