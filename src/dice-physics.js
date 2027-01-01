/* 骰子投擲、手中搖動、桌心圍欄。點數仍只由物理靜止後朝上的面決定。 */
export const DICE_ARENA = 13.8;
export const DICE_THROW_MIN = 52;
export const DICE_THROW_MAX = 96;
export const DICE_POS_LIM = 9.0;
const DICE_WALL_YAW = 12 * Math.PI / 180;
export const DICE_REST = 0.46;
export const DICE_SPIN_DAMP = 0.72;
export const DICE_HOLD_Y = 4.15;
export const DICE_HOLD_SEP = 1.72;

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const hypot2 = (x, z) => Math.hypot(x, z);

export function clampDiceThrow(x, z, vx, vz) {
  x = clamp(Number(x) || 0, -DICE_POS_LIM, DICE_POS_LIM);
  z = clamp(Number(z) || 0, -DICE_POS_LIM, DICE_POS_LIM);
  vx = Number(vx) || 0; vz = Number(vz) || 0;
  const sp = hypot2(vx, vz);
  if (sp < 1e-6) { vx = 0; vz = -DICE_THROW_MIN; }
  else {
    const want = clamp(sp, DICE_THROW_MIN, DICE_THROW_MAX);
    vx *= want / sp; vz *= want / sp;
  }
  return { x, z, vx, vz };
}

export function diceInArena(x, z, pad = 0) {
  const lim = DICE_ARENA + pad;
  for (let s = 0; s < 4; s++) {
    const th = s * Math.PI / 2 + DICE_WALL_YAW, n = Math.sin(th), c = Math.cos(th);
    if (x * n + z * c > lim) return false;
  }
  return true;
}

export function containDiceState(t, v, w) {
  const lim = DICE_ARENA;
  let x = t.x, y = t.y, z = t.z;
  let vx = v.x, vy = v.y, vz = v.z;
  let wx = w.x, wy = w.y, wz = w.z;
  let hit = 0;
  for (let k = 0; k < 3; k++) {
    for (let s = 0; s < 4; s++) {
      const th = s * Math.PI / 2 + DICE_WALL_YAW, n = Math.sin(th), c = Math.cos(th);
      const o = x * n + z * c;
      if (o > lim) {
        const over = o - lim;
        x -= over * n; z -= over * c;
        const vn = vx * n + vz * c;
        if (vn > 0) { vx -= (1 + DICE_REST) * vn * n; vz -= (1 + DICE_REST) * vn * c; }
        hit = 1;
      } else if (o < -lim) {
        const over = -lim - o;
        x += over * n; z += over * c;
        const vn = vx * n + vz * c;
        if (vn < 0) { vx -= (1 + DICE_REST) * vn * n; vz -= (1 + DICE_REST) * vn * c; }
        hit = 1;
      }
    }
  }
  if (y < 0.55) { y = 0.72; if (vy < 0) vy = -vy * 0.28; }
  if (y > 14) { y = 14; if (vy > 0) vy = -Math.abs(vy) * 0.22; }
  if (hit) { wx *= DICE_SPIN_DAMP; wy *= DICE_SPIN_DAMP; wz *= DICE_SPIN_DAMP; }
  const ws = Math.hypot(wx, wy, wz);
  if (ws > 11.5) { const s = 11.5 / ws; wx *= s; wy *= s; wz *= s; }
  const hs = hypot2(vx, vz);
  if (hs > 118) { const s = 118 / hs; vx *= s; vz *= s; }
  if (vy > 42) vy = 42; if (vy < -80) vy = -80;
  return { t: { x, y, z }, v: { x: vx, y: vy, z: vz }, w: { x: wx, y: wy, z: wz }, hit };
}

function qAxis(ax, ay, az, ang) {
  const l = Math.hypot(ax, ay, az) || 1, h = ang / 2, s = Math.sin(h);
  return [ax / l * s, ay / l * s, az / l * s, Math.cos(h)];
}
function qMul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
  ];
}
function qNorm(q) { const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1; return q.map(v => v / l); }

export function diceHoldPose(x, z, vx, vz, ms) {
  x = clamp(Number(x) || 0, -DICE_POS_LIM, DICE_POS_LIM);
  z = clamp(Number(z) || 0, -DICE_POS_LIM, DICE_POS_LIM);
  vx = Number(vx) || 0; vz = Number(vz) || 0;
  const sp = hypot2(vx, vz), t = (Number(ms) || 0) / 1000;
  const shake = Math.min(1.05, 0.22 + sp / 120);
  const out = [];
  for (let k = 0; k < 3; k++) {
    const a = t * (0.62 + k * 0.12) + k * 2.15;
    const ox = Math.cos(a) * (DICE_HOLD_SEP * 0.52) + Math.sin(t * 1.05 + k) * 0.05 * shake;
    const oz = Math.sin(a * 1.13) * (DICE_HOLD_SEP * 0.52) + Math.cos(t * 0.92 + k) * 0.05 * shake;
    const oy = DICE_HOLD_Y + Math.abs(Math.sin(t * (1.15 + k * 0.18) + k)) * (0.08 + 0.08 * shake);
    const spin = t * (0.58 + sp * 0.0045 + k * 0.11);
    const q = qNorm(qMul(
      qAxis(0.35 + vz * 0.01, 1, 0.25 - vx * 0.01, spin + k),
      qAxis(1, 0.2, 0.4, spin * 0.55 + k * 1.4)
    ));
    out.push({ p: [x + ox, oy, z + oz], q });
  }
  return out;
}

export function unpackDice(dc) {
  if (!Array.isArray(dc) || dc.length < 21) return null;
  return [0, 1, 2].map(k => ({
    x: dc[k * 7] / 50, y: dc[k * 7 + 1] / 50, z: dc[k * 7 + 2] / 50,
    q: [dc[k * 7 + 3] / 999, dc[k * 7 + 4] / 999, dc[k * 7 + 5] / 999, dc[k * 7 + 6] / 999]
  }));
}

export function diceFaceUpAmount(q) {
  const up = [2 * (q[0] * q[1] + q[3] * q[2]), 1 - 2 * (q[0] * q[0] + q[2] * q[2]), 2 * (q[1] * q[2] - q[3] * q[0])];
  return Math.max(Math.abs(up[0]), Math.abs(up[1]), Math.abs(up[2]));
}

export function diceFlatQuat(q) {
  const up = [2 * (q[0] * q[1] + q[3] * q[2]), 1 - 2 * (q[0] * q[0] + q[2] * q[2]), 2 * (q[1] * q[2] - q[3] * q[0])];
  const ax = Math.abs(up[0]), ay = Math.abs(up[1]), az = Math.abs(up[2]);
  let tx = 0, ty = 1, tz = 0;
  if (ax >= ay && ax >= az) { tx = up[0] >= 0 ? 1 : -1; ty = 0; }
  else if (az >= ay) { tz = up[2] >= 0 ? 1 : -1; ty = 0; }
  else ty = up[1] >= 0 ? 1 : -1;
  const cx = up[1] * tz - up[2] * ty, cy = up[2] * tx - up[0] * tz, cz = up[0] * ty - up[1] * tx;
  const dot = Math.max(-1, Math.min(1, up[0] * tx + up[1] * ty + up[2] * tz));
  const cl = Math.hypot(cx, cy, cz);
  if (cl < 1e-5) return qNorm(q);
  const ang = Math.acos(dot), s = Math.sin(ang / 2);
  return qNorm(qMul([cx / cl * s, cy / cl * s, cz / cl * s, Math.cos(ang / 2)], q));
}

export function diceCluster(dc) {
  const d = unpackDice(dc); if (!d) return null;
  const cx = (d[0].x + d[1].x + d[2].x) / 3, cy = (d[0].y + d[1].y + d[2].y) / 3, cz = (d[0].z + d[1].z + d[2].z) / 3;
  let spread = 0;
  for (const p of d) spread = Math.max(spread, Math.hypot(p.x - cx, p.z - cz));
  return { cx, cy, cz, spread, dice: d };
}

function lerpDiceDc(A, B, t) {
  const out = new Array(21);
  for (let k = 0; k < 3; k++) {
    const o = k * 7;
    out[o] = A[o] + (B[o] - A[o]) * t;
    out[o + 1] = A[o + 1] + (B[o + 1] - A[o + 1]) * t;
    out[o + 2] = A[o + 2] + (B[o + 2] - A[o + 2]) * t;
    let ax = A[o + 3] / 999, ay = A[o + 4] / 999, az = A[o + 5] / 999, aw = A[o + 6] / 999;
    let bx = B[o + 3] / 999, by = B[o + 4] / 999, bz = B[o + 5] / 999, bw = B[o + 6] / 999;
    let d = ax * bx + ay * by + az * bz + aw * bw, s = 1;
    if (d < 0) { d = -d; s = -1; }
    let u = 1 - t, v = t;
    if (d < 0.9995) { const ang = Math.acos(Math.min(1, d)), k0 = Math.sin(ang) || 1; u = Math.sin((1 - t) * ang) / k0; v = Math.sin(t * ang) / k0; }
    let x = ax * u + bx * v * s, y = ay * u + by * v * s, z = az * u + bz * v * s, w = aw * u + bw * v * s;
    const l = Math.hypot(x, y, z, w) || 1;
    out[o + 3] = x / l * 999; out[o + 4] = y / l * 999; out[o + 5] = z / l * 999; out[o + 6] = w / l * 999;
  }
  return out;
}

export function makeDiceInterp() {
  const snaps = [];
  let delay = 76;
  let lastLocal = 0;
  const gaps = [];
  return {
    get delay() { return delay; },
    get count() { return snaps.length; },
    clear() { snaps.length = 0; lastLocal = 0; gaps.length = 0; delay = 76; },
    push(dc, localNow) {
      if (!Array.isArray(dc) || dc.length < 21) { snaps.length = 0; return false; }
      const ts = Number(localNow) || 0;
      if (snaps.length && ts + 0.01 < snaps[snaps.length - 1].ts) return false;
      if (snaps.length && Math.abs(ts - snaps[snaps.length - 1].ts) < 3) snaps.pop();
      snaps.push({ ts, dc: dc.slice(0, 21) });
      while (snaps.length > 14) snaps.shift();
      if (lastLocal) {
        gaps.push(Math.max(0, ts - lastLocal));
        if (gaps.length > 12) gaps.shift();
        const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
        let mx = 0; for (const g of gaps) if (g > mx) mx = g;
        delay = Math.max(64, Math.min(118, 74 + Math.max(0, mx - avg) * 0.55));
      }
      lastLocal = ts;
      return true;
    },
    sample(localNow) {
      if (!snaps.length) return null;
      const newest = snaps[snaps.length - 1], oldest = snaps[0];
      const renderT = (Number(localNow) || 0) - delay;
      if (snaps.length === 1 || renderT <= oldest.ts) return oldest.dc.slice();
      if (renderT >= newest.ts) {
        if (snaps.length >= 2) {
          const A = snaps[snaps.length - 2], B = newest;
          const extra = Math.min(40, renderT - B.ts);
          const span = Math.max(8, B.ts - A.ts);
          return lerpDiceDc(A.dc, B.dc, 1 + extra / span);
        }
        return newest.dc.slice();
      }
      for (let i = 0; i < snaps.length - 1; i++) {
        if (renderT >= snaps[i].ts && renderT <= snaps[i + 1].ts) {
          const span = Math.max(1, snaps[i + 1].ts - snaps[i].ts);
          return lerpDiceDc(snaps[i].dc, snaps[i + 1].dc, (renderT - snaps[i].ts) / span);
        }
      }
      return newest.dc.slice();
    }
  };
}
