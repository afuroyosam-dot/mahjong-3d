/* 洗牌代搓軌跡：只決定手怎麼走。牌序仍只由物理碰撞決定，相位由局況推得。 */
import { washAutoHands as washAutoHandsPhys, washSeed as washSeedPhys, stirAutoHandTick } from '../shared/wash-physics.js';

const clampHandAxis = (v, a, b) => v < a ? a : v > b ? b : v;
const clampHand = (x, z) => [Math.round(clampHandAxis(x, -33.2, 33.2) * 50) / 50, Math.round(clampHandAxis(z, -33.2, 33.2) * 50) / 50];

const u01 = n => {
  n = Math.imul((n >>> 0) ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  n ^= n >>> 13;
  return (n >>> 0) / 4294967296;
};

export function washSeed(t0, k, seat) {
  return ((Math.floor(Number(t0) || 1) + (k | 0) * 17 + (seat | 0) * 31) >>> 0) || 1;
}

export function washAutoHands(seat, seed, el) {
  return washAutoHandsPhys(seat, seed, el);
}

export function stirAutoHand(seat, seed, el) {
  el = Math.max(0, el);
  const tick = Math.round(el * 60);
  const h = stirAutoHandTick(seat, seed, tick);
  if (h) return h;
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

export { washSeedPhys };
