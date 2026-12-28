/* 擲骰特寫與洗風牌近鏡。只算鏡頭目標，不改牌桌座標。 */
import { diceCluster } from './dice-physics.js';

export const DICE_HOLD_MS = 850;
export const DICE_CAM_DIST_LAND = 76;
export const DICE_CAM_DIST_WIDE = 84;
export const STIR_CAM_DIST_DESK = 46;
export const STIR_CAM_DIST_LAND = 42;
export const STIR_BOUND_CM = 8.2;

export function diceCloseupWanted({ ph, dicePh = 11, rolling, settledMs, topView }) {
  if (ph !== dicePh || topView) return false;
  if (rolling) return true;
  return settledMs >= 0 && settledMs < DICE_HOLD_MS + 420;
}

export function diceCloseupShot({ dc, W, H, land, seat = 0, rolling = false, settledMs = -1 }) {
  const c = diceCluster(dc);
  if (!c) return null;
  const fov = land ? 48 : 54;
  let dist = land ? DICE_CAM_DIST_LAND : DICE_CAM_DIST_WIDE;
  if (!rolling && settledMs >= 0) dist *= 1.01;
  const el = land ? 0.80 : 0.74;
  const th = seat * Math.PI / 2;
  const y = Math.sin(el) * dist;
  if (y < 9) dist = 9 / Math.sin(el);
  void W; void H;
  return { el, th, dist, tx: 0, tz: 0, fov, ly: 1.05, ox: 0, oy: land ? 0 : (H || 0) * 0.03, close: 1 };
}

export function diceFramed(shot, dc, W, H) {
  const c = diceCluster(dc); if (!c || !shot) return false;
  const fov = shot.fov * Math.PI / 180, aspect = W / Math.max(1, H);
  const camY = Math.sin(shot.el) * shot.dist;
  if (camY < 8.2) return false;
  const look = [shot.tx, shot.ly || 1, shot.tz];
  const cam = [
    shot.tx + Math.sin(shot.th) * Math.cos(shot.el) * shot.dist,
    camY,
    shot.tz + Math.cos(shot.th) * Math.cos(shot.el) * shot.dist
  ];
  const fwd = [look[0] - cam[0], look[1] - cam[1], look[2] - cam[2]];
  const fl = Math.hypot(...fwd) || 1; fwd[0] /= fl; fwd[1] /= fl; fwd[2] /= fl;
  let rx = fwd[2], ry = 0, rz = -fwd[0];
  const rl = Math.hypot(rx, ry, rz) || 1; rx /= rl; rz /= rl;
  const up = [ry * fwd[2] - rz * fwd[1], rz * fwd[0] - rx * fwd[2], rx * fwd[1] - ry * fwd[0]];
  const tan = Math.tan(fov / 2);
  for (const p of c.dice) {
    const dx = p.x - cam[0], dy = p.y - cam[1], dz = p.z - cam[2];
    const z = dx * fwd[0] + dy * fwd[1] + dz * fwd[2];
    if (z < 6) return false;
    const x = dx * rx + dy * ry + dz * rz, y = dx * up[0] + dy * up[1] + dz * up[2];
    if (Math.abs(x) > z * tan * aspect * 0.92) return false;
    if (Math.abs(y) > z * tan * 0.9) return false;
  }
  return true;
}

export function stirCloseShot({ W, H, land, seat = 0, topView = false }) {
  if (topView) return null;
  const fov = land ? 40 : W < H ? 52 : 44;
  const dist = land ? STIR_CAM_DIST_LAND : (W < 760 ? 50 : STIR_CAM_DIST_DESK);
  const el = land ? 0.98 : 0.9;
  return { el, th: seat * Math.PI / 2, dist, tx: 0, tz: 0, fov, ly: 0.6, ox: 0, oy: land ? 4 : 10, close: 1 };
}

export function washCamUntouched(stirShot, washDist) {
  return !stirShot || washDist > stirShot.dist + 8;
}
