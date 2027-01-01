/* 洗牌固定點物理：伺服器與瀏覽器共用。整數運算、固定 1/60 秒、牌序 0..143。牌的去向只由手勢與碰撞決定。 */
export const WASH_N = 144;
export const WASH_HZ = 60;
export const WASH_Q = 12;
export const WASH_ONE = 1 << WASH_Q;
export const WASH_TW = 2.7, WASH_TL = 3.6, WASH_TH = 2.0, WASH_HALF = 35;
export const WASH_RP = 11.4;
export const WASH_RING = 120;
export const WASH_CHECK_EVERY = 45;
export const WASH_FACE_UP = 420, WASH_FACE_DOWN = -420; // 千分之一，遲滯避免翻面閃爍
export const ACT_NONE = 0, ACT_SLAP = 1, ACT_FLIP = 2, ACT_PINCH = 3;
export const WASH_MAX_STEP = Math.round(1.52 * WASH_ONE); // 單 tick 位移上限，避免擠牆／重疊時瞬移
export const WASH_MAX_SEP = Math.round(0.42 * WASH_ONE);

const N = WASH_N, Q = WASH_Q, ONE = WASH_ONE;
const REST_Y = Math.round((WASH_TH / 2) * ONE);
const HALF_Q = 35 * ONE;
const WALL_Q = Math.round(34.65 * ONE);
const LIM_Q = Math.round(28.5 * ONE);
const RAD = Math.round(1.62 * ONE);
const MIN_D = RAD * 2;
const RP_Q = Math.round(WASH_RP * ONE);
const RP2 = RP_Q * RP_Q;
const VMAX = 86 * ONE;
const PALM_VMAX = 82 * ONE;
const VR_MAX = 48; // 對應約 2.2 rad/s
const ANG = 1024, ANG_MASK = 1023;
const YAW_ONE = ANG; // 1024 = 2π
const DT_NUM = 1, DT_DEN = 60;
const CELL = Math.round(4.4 * ONE), GW = 20, GH = 20, G0 = -44 * ONE;
const DAMP_NUM = 958, DAMP_DEN = 1000; // 降低滑動摩擦，讓搓過的牌繼續散開
const ADAMP_NUM = 869, ADAMP_DEN = 1000; // ~ exp(-8.4/60)
const SLEEP_V = Math.round(0.28 * ONE);
const SLEEP_VR = 2;
const REST_VN = Math.round(1.6 * ONE);
const EDGE_K = 54; // 桌緣回推，避免牌堆黏在木框
const PALM_K = 820; // 掌推係數 /1000
const PALM_K_AUTO = 430;
const PALM_HOLD = 5; // 輸入取樣較疏時，仍保持剛才的掌速
const PALM_MIN_SP = Math.round(0.22 * ONE);
const RESTITUTION = 120; // /1000
const FLIP_TICKS = 22;
const FLIP_AMP = Math.round(2.35 * ONE);

const SIN = new Int32Array(ANG);
const COS = new Int32Array(ANG);
for (let i = 0; i < ANG; i++) {
  const a = (i * Math.PI * 2) / ANG;
  SIN[i] = Math.round(Math.sin(a) * ONE);
  COS[i] = Math.round(Math.cos(a) * ONE);
}

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const qmul = (a, b) => Math.trunc((a * b) / ONE);
const qdiv = (a, b) => b ? Math.trunc((a * ONE) / b) : 0;
const fromQ = v => v / ONE;
const toQ = v => Math.round(Number(v) * ONE) | 0;
const yawToIdx = yaw => ((yaw % ANG) + ANG) & ANG_MASK;
const wrapYaw = yaw => ((yaw % ANG) + ANG) % ANG;

function isqrt(n) {
  n = n | 0;
  if (n <= 0) return 0;
  let x = n, y = Math.trunc((x + 1) / 2);
  while (y < x) { x = y; y = Math.trunc((x + Math.trunc(n / x)) / 2); }
  return x;
}
function hypotQ(x, z) {
  const ax = Math.abs(x), az = Math.abs(z);
  if (ax < az) { const t = ax; x = az; z = t; } else { x = ax; z = az; }
  if (x === 0) return 0;
  // hypot in Q12: sqrt(x^2+z^2) with x,z in Q12 → squares are Q24, need 64-bit-safe split
  const s = x * x + z * z;
  if (s <= 0x1fffffffffffff) return isqrt(s);
  const hi = isqrt(Math.trunc(s / ONE));
  return hi * Math.trunc(Math.sqrt(ONE));
}
function hypotQSafe(x, z) {
  const ax = Math.abs(x | 0), az = Math.abs(z | 0);
  const m = ax > az ? ax : az;
  if (!m) return 0;
  const nx = Math.trunc((ax * 1024) / m), nz = Math.trunc((az * 1024) / m);
  return Math.trunc((m * isqrt(nx * nx + nz * nz)) / 1024);
}

export function washSeed(k, seat, gen) {
  return ((Math.imul((k | 0) + 1, 17) + Math.imul((seat | 0) + 1, 31) + Math.imul((gen | 0) + 1, 13)) >>> 0) || 1;
}

const u01 = n => {
  n = Math.imul((n >>> 0) ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  n ^= n >>> 13;
  return n >>> 0;
};

const RIM = 32.2, MID = 31.4, COR = 30.4, INN = 4.2;
const PATH_N = 16, PATH_T = 30; // 16 段 × 30 tick ＝ 8 秒一輪

function lerp(a, b, t, den) { return a + (b - a) * t / den; }
function smooth01(t, den) {
  const u = t / den;
  return u * u * (3 - 2 * u);
}
function pathPoint(kind, f) {
  const s = smooth01(f, PATH_T);
  if (kind === 0) return [lerp(-RIM, RIM, s, 1), RIM - 0.6];      // 刮上緣，略離木框往內
  if (kind === 1) return [lerp(-8, 8, s, 1) * 0.15, lerp(MID, INN, s, 1)]; // 上緣往內舀
  if (kind === 2) return [RIM - 0.6, lerp(RIM, -RIM, s, 1)];
  if (kind === 3) return [lerp(MID, INN, s, 1), lerp(-8, 8, s, 1) * 0.15];
  if (kind === 4) return [lerp(RIM, -RIM, s, 1), -RIM + 0.6];
  if (kind === 5) return [lerp(-8, 8, s, 1) * 0.15, lerp(-MID, -INN, s, 1)];
  if (kind === 6) return [-RIM + 0.6, lerp(-RIM, RIM, s, 1)];
  if (kind === 7) return [lerp(-MID, -INN, s, 1), lerp(-8, 8, s, 1) * 0.15];
  if (kind === 8) return [lerp(COR, 5, s, 1), lerp(COR, 5, s, 1)];
  if (kind === 9) return [lerp(COR, 5, s, 1), lerp(-COR, -5, s, 1)];
  if (kind === 10) return [lerp(-COR, -5, s, 1), lerp(-COR, -5, s, 1)];
  if (kind === 11) return [lerp(-COR, -5, s, 1), lerp(COR, 5, s, 1)];
  if (kind === 12) {
    const a = (f / PATH_T) * Math.PI * 2;
    const r = 8 + 6 * Math.sin(s * Math.PI);
    return [Math.cos(a) * r, Math.sin(a) * r];
  }
  if (kind === 13) return [lerp(-16, 16, s, 1), lerp(-16, 16, s, 1)];
  if (kind === 14) return [lerp(-16, 16, s, 1), lerp(16, -16, s, 1)];
  // 收尾：沿外圈把殘留邊牌往內帶
  const a = (f / PATH_T) * Math.PI * 2;
  const r = lerp(28, 9, s, 1);
  return [Math.cos(a) * r, Math.sin(a) * r];
}

const HAND0 = [0, 1, 2, 3, 8, 4, 5, 9, 12, 6, 7, 10, 11, 13, 15, 1];
const HAND1 = [6, 7, 4, 5, 10, 2, 3, 11, 14, 0, 1, 8, 9, 12, 15, 5];

function clampHand(x, z) {
  const lim = 33.2;
  return [Math.round(clamp(x, -lim, lim) * 50) / 50, Math.round(clamp(z, -lim, lim) * 50) / 50];
}

export function washAutoHandsTick(seat, seed, tick) {
  tick = Math.max(0, tick | 0);
  const cycle = PATH_N * PATH_T;
  const off = (u01(seed + seat * 13) + seat * 11) % 24;
  const t = tick % cycle;
  // 每輪最後 2 秒沿方框四邊四角往內收，避免牌堆停在木框
  if (t >= cycle - 150) {
    const u = t - (cycle - 150);
    const side = Math.trunc(u / 30) % 5;
    const f = u % 30;
    const s = smooth01(f, 30);
    let hx, hz, cx, cz;
    if (side === 0) { hx = lerp(-RIM, RIM, s, 1); hz = lerp(RIM, INN, s, 1); cx = lerp(COR, 5, s, 1); cz = lerp(COR, 5, s, 1); }
    else if (side === 1) { hx = lerp(RIM, INN, s, 1); hz = lerp(RIM, -RIM, s, 1); cx = lerp(COR, 5, s, 1); cz = lerp(-COR, -5, s, 1); }
    else if (side === 2) { hx = lerp(RIM, -RIM, s, 1); hz = lerp(-RIM, -INN, s, 1); cx = lerp(-COR, -5, s, 1); cz = lerp(-COR, -5, s, 1); }
    else if (side === 3) { hx = lerp(-RIM, -INN, s, 1); hz = lerp(-RIM, RIM, s, 1); cx = lerp(-COR, -5, s, 1); cz = lerp(COR, 5, s, 1); }
    else { hx = lerp(MID, INN, s, 1); hz = 0; cx = 0; cz = lerp(-MID, -INN, s, 1); }
    return seat & 1 ? [clampHand(cx, cz), clampHand(hx, hz)] : [clampHand(hx, hz), clampHand(cx, cz)];
  }
  const tm = (t + off) % (cycle - 150);
  const seg = Math.trunc(tm / PATH_T), f = tm % PATH_T;
  const a = pathPoint(HAND0[seg], f);
  const b = pathPoint(HAND1[seg], f);
  return [clampHand(a[0], a[1]), clampHand(b[0], b[1])];
}

export function washAutoHands(seat, seed, el) {
  const tick = Math.max(0, Math.round((Number(el) || 0) * WASH_HZ));
  return washAutoHandsTick(seat, seed, tick);
}

export function stirAutoHandTick(seat, seed, tick) {
  const ph = (u01(seed + seat * 9) % 1024);
  const a = ((tick * 15 + ph) & ANG_MASK);
  const r = 3.1 + 2.3 * (SIN[(tick * 5 + ph) & ANG_MASK] / ONE);
  return clampHand(fromQ(qmul(COS[a], Math.round(r * ONE))), fromQ(qmul(SIN[a], Math.round(r * ONE * 0.92))));
}

export function handSlotActive(h) {
  return Array.isArray(h) && h.length >= 2 && Number.isFinite(+h[0]) && Number.isFinite(+h[1]);
}

export function emptyInput() {
  return { active: 0, x: 0, z: 0, vx: 0, vz: 0, x2: 0, z2: 0, vx2: 0, vz2: 0, active2: 0, action: 0, ax: 0, az: 0, aid: 0, pinch: 0, pid: 0 };
}

export function cloneInput(s) {
  const o = emptyInput();
  if (!s) return o;
  o.active = s.active ? 1 : 0; o.x = s.x | 0; o.z = s.z | 0; o.vx = s.vx | 0; o.vz = s.vz | 0;
  o.active2 = s.active2 ? 1 : 0; o.x2 = s.x2 | 0; o.z2 = s.z2 | 0; o.vx2 = s.vx2 | 0; o.vz2 = s.vz2 | 0;
  o.action = s.action | 0; o.ax = s.ax | 0; o.az = s.az | 0; o.aid = s.aid | 0;
  o.pinch = s.pinch ? 1 : 0; o.pid = s.pid | 0;
  return o;
}

export function inputsEqual(a, b) {
  if (!a || !b) return a === b;
  return a.active === b.active && a.x === b.x && a.z === b.z && a.vx === b.vx && a.vz === b.vz
    && a.active2 === b.active2 && a.x2 === b.x2 && a.z2 === b.z2 && a.vx2 === b.vx2 && a.vz2 === b.vz2
    && a.action === b.action && a.ax === b.ax && a.az === b.az && a.aid === b.aid
    && a.pinch === b.pinch && a.pid === b.pid;
}

export function framesEqual(a, b) {
  if (!a || !b) return a === b;
  if ((a.autoMask | 0) !== (b.autoMask | 0) || (a.seed >>> 0) !== (b.seed >>> 0) || (a.gen | 0) !== (b.gen | 0)) return false;
  for (let s = 0; s < 4; s++) if (!inputsEqual(a.seats?.[s], b.seats?.[s])) return false;
  return true;
}

export function quantizeHand(x, z, vx, vz) {
  return {
    x: clamp(toQ(x), -34 * ONE, 34 * ONE),
    z: clamp(toQ(z), -34 * ONE, 34 * ONE),
    vx: clamp(toQ(vx || 0), -120 * ONE, 120 * ONE),
    vz: clamp(toQ(vz || 0), -120 * ONE, 120 * ONE)
  };
}

function yawFromQuat(qx, qy, qz, qw) {
  return Math.atan2(2 * (qw * qy + qx * qz), 1 - 2 * (qx * qx + qy * qy));
}
function upFromQuat(qx, qz) {
  return 1 - 2 * (qx * qx + qz * qz);
}
function yawFloatToIdx(yaw) {
  return wrapYaw(Math.round((yaw / (Math.PI * 2)) * ANG));
}

export function makeWashSim() {
  const x = new Int32Array(N), y = new Int32Array(N), z = new Int32Array(N);
  const vx = new Int32Array(N), vy = new Int32Array(N), vz = new Int32Array(N);
  const yaw = new Int32Array(N), vr = new Int32Array(N);
  const face = new Int8Array(N), live = new Uint8Array(N), air = new Uint8Array(N);
  const pinchBy = new Int8Array(N);
  const flipT = new Uint8Array(N);
  const head = new Int16Array(GW * GH), next = new Int16Array(N);
  const stepX = new Int32Array(N), stepZ = new Int32Array(N);
  const palms = Array.from({ length: 16 }, () => ({ on: 0, x: 0, z: 0, vx: 0, vz: 0, sp: 0, pinch: 0, pid: 0, cd: 0, auto: 0, hold: 0 }));
  let tick = 0, hits = 0, flips = 0, seed = 1, gen = 0, autoMask = 0, flipUpAt = -999;
  const holdUp = new Uint8Array(N);

  const cellOf = (px, pz) => {
    const cx = clamp(Math.trunc((px - G0) / CELL), 0, GW - 1);
    const cz = clamp(Math.trunc((pz - G0) / CELL), 0, GH - 1);
    return cz * GW + cx;
  };
  const rebuildGrid = () => {
    head.fill(-1);
    for (let i = 0; i < N; i++) {
      if (!live[i]) { next[i] = -1; continue; }
      const c = cellOf(x[i], z[i]);
      next[i] = head[c]; head[c] = i;
    }
  };

  function setFaceFromUp(i, up) {
    const u = Math.round(up * 1000);
    if (face[i] >= 0) face[i] = u < WASH_FACE_DOWN ? -1 : 1;
    else face[i] = u > WASH_FACE_UP ? 1 : -1;
  }

  function loadPose(P) {
    for (let i = 0; i < N; i++) {
      const o = i * 7;
      x[i] = toQ(P[o]); y[i] = toQ(P[o + 1]); z[i] = toQ(P[o + 2]);
      vx[i] = 0; vy[i] = 0; vz[i] = 0; vr[i] = 0;
      yaw[i] = yawFloatToIdx(yawFromQuat(P[o + 3], P[o + 4], P[o + 5], P[o + 6]));
      live[i] = P[o + 1] > 0.2 ? 1 : 0;
      air[i] = 0; pinchBy[i] = -1; flipT[i] = 0;
      const up = upFromQuat(P[o + 3], P[o + 5]);
      face[i] = up >= 0 ? 1 : -1;
      if (live[i]) { y[i] = REST_Y; vy[i] = 0; }
    }
    tick = 0; hits = 0; flips = 0; flipUpAt = -999; holdUp.fill(0);
    for (const p of palms) { p.on = 0; p.cd = 0; p.pinch = 0; }
  }

  function writePose(P) {
    for (let i = 0; i < N; i++) {
      const o = i * 7;
      const glued = !air[i] && pinchBy[i] < 0 && !flipT[i];
      P[o] = fromQ(x[i]); P[o + 1] = glued ? WASH_TH / 2 : fromQ(y[i]); P[o + 2] = fromQ(z[i]);
      const half = yawToIdx(Math.trunc(yaw[i] / 2));
      const s = SIN[half] / ONE, c = COS[half] / ONE;
      if (face[i] >= 0) { P[o + 3] = 0; P[o + 4] = s; P[o + 5] = 0; P[o + 6] = c; }
      else {
        // qy(yaw) * DOWN(0,0,1,0) = (c*0 + s*1, c*0 - s*0, c*1 - s*0, c*0 - s*0) wait
        // qmul(qy, DOWN): DOWN=[0,0,1,0]
        // qx = aw*bx + ax*bw + ay*bz - az*by = c*0 + 0*0 + s*1 - 0*0 = s
        // qy = aw*by - ax*bz + ay*bw + az*bx = 0
        // qz = aw*bz + ax*by - ay*bx + az*bw = c*1 = c
        // qw = aw*bw - ax*bx - ay*by - az*bz = 0
        P[o + 3] = s; P[o + 4] = 0; P[o + 5] = c; P[o + 6] = 0;
      }
    }
    return P;
  }

  function save() {
    return {
      tick, hits, flips, seed, gen, autoMask, flipUpAt, holdUp: holdUp.slice(),
      x: x.slice(), y: y.slice(), z: z.slice(),
      vx: vx.slice(), vy: vy.slice(), vz: vz.slice(),
      yaw: yaw.slice(), vr: vr.slice(),
      face: face.slice(), live: live.slice(), air: air.slice(), pinchBy: pinchBy.slice(),
      flipT: flipT.slice(),
      palms: palms.map(p => ({ ...p }))
    };
  }
  function restore(s) {
    tick = s.tick; hits = s.hits; flips = s.flips; seed = s.seed; gen = s.gen; autoMask = s.autoMask;
    flipUpAt = s.flipUpAt | 0; if (s.holdUp) holdUp.set(s.holdUp);
    x.set(s.x); y.set(s.y); z.set(s.z);
    vx.set(s.vx); vy.set(s.vy); vz.set(s.vz);
    yaw.set(s.yaw); vr.set(s.vr);
    face.set(s.face); live.set(s.live); air.set(s.air); pinchBy.set(s.pinchBy);
    if (s.flipT) flipT.set(s.flipT); else flipT.fill(0);
    for (let i = 0; i < palms.length; i++) {
      Object.assign(palms[i], s.palms[i]);
      if (palms[i].hold == null) palms[i].hold = 0;
    }
  }

  function checksum() {
    let h = 2166136261 >>> 0;
    const mix = v => { h ^= (v >>> 0); h = Math.imul(h, 16777619) >>> 0; };
    mix(tick); mix(flipUpAt);
    for (let i = 0; i < N; i++) {
      mix(x[i]); mix(z[i]); mix(vx[i]); mix(vz[i]); mix(yaw[i]); mix(face[i] + 2); mix(y[i]); mix(holdUp[i]); mix(flipT[i]);
    }
    return h >>> 0;
  }

  function packSnapshot() {
    const tiles = new Int32Array(N * 8);
    for (let i = 0; i < N; i++) {
      const o = i * 8;
      tiles[o] = x[i]; tiles[o + 1] = z[i]; tiles[o + 2] = vx[i]; tiles[o + 3] = vz[i];
      tiles[o + 4] = yaw[i]; tiles[o + 5] = face[i]; tiles[o + 6] = y[i]; tiles[o + 7] = (vy[i] & ~255) | flipT[i];
    }
    return { tick, seed, gen, autoMask, tiles, checksum: checksum() };
  }
  function loadSnapshot(snap) {
    tick = snap.tick | 0; seed = snap.seed >>> 0; gen = snap.gen | 0; autoMask = snap.autoMask | 0;
    const t = snap.tiles;
    for (let i = 0; i < N; i++) {
      const o = i * 8;
      x[i] = t[o] | 0; z[i] = t[o + 1] | 0; vx[i] = t[o + 2] | 0; vz[i] = t[o + 3] | 0;
      yaw[i] = t[o + 4] | 0; face[i] = t[o + 5] | 0; y[i] = t[o + 6] | 0;
      flipT[i] = (t[o + 7] | 0) & 255; vy[i] = (t[o + 7] | 0) & ~255;
      live[i] = 1; air[i] = flipT[i] || y[i] > REST_Y + Math.round(0.35 * ONE) ? 1 : 0; pinchBy[i] = -1;
      if (!air[i]) { y[i] = REST_Y; vy[i] = 0; }
    }
  }

  function underMovingHuman(i) {
    for (let p = 0; p < 8; p++) {
      const h = palms[p];
      if (!h.on) continue;
      if (hypotQSafe(h.vx, h.vz) < Math.round(0.8 * ONE)) continue;
      const dx = x[i] - h.x, dz = z[i] - h.z;
      if (dx * dx + dz * dz <= RP2) return 1;
    }
    return 0;
  }

  function applyPalm(p) {
    if (!p.on) return;
    const sp = hypotQSafe(p.vx, p.vz);
    p.sp = sp;
    if (p.pinch && p.pid >= 0 && p.pid < N && live[p.pid]) {
      const i = p.pid;
      x[i] = p.x; z[i] = p.z; y[i] = Math.round(7.5 * ONE);
      vx[i] = p.vx; vz[i] = p.vz; vy[i] = 0; vr[i] = 0; air[i] = 1; pinchBy[i] = 1;
      return;
    }
    const moving = sp >= PALM_MIN_SP;
    if (!moving && p.auto) return;
    const kBase = p.auto ? PALM_K_AUTO : PALM_K;
    for (let i = 0; i < N; i++) {
      if (!live[i] || pinchBy[i] >= 0) continue;
      if (y[i] > Math.round(7 * ONE)) continue;
      if (p.auto && underMovingHuman(i)) continue;
      const dx = x[i] - p.x, dz = z[i] - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > RP2) continue;
      const w = ONE - Math.trunc(d2 * ONE / RP2);
      if (!moving) {
        // 手指按住牌堆時仍把掌下的牌輕輕擠開，避免按著卻搓不動
        const l = hypotQSafe(dx, dz) || 1;
        const shove = Math.trunc((18 + Math.trunc(w * 22 / ONE)) * ONE / 60);
        vx[i] += Math.trunc(dx * shove / l);
        vz[i] += Math.trunc(dz * shove / l);
        continue;
      }
      const k = Math.min(1000, Math.trunc(kBase * (420 + Math.trunc(w * 580 / ONE)) / 1000));
      let ix = Math.trunc(((p.vx - vx[i]) * k) / 1000);
      let iz = Math.trunc(((p.vz - vz[i]) * k) / 1000);
      const nx = vx[i] + ix, nz = vz[i] + iz, hs = hypotQSafe(nx, nz);
      if (hs > PALM_VMAX) { const s = Math.trunc(PALM_VMAX * ONE / hs); ix = Math.trunc(nx * s / ONE) - vx[i]; iz = Math.trunc(nz * s / ONE) - vz[i]; }
      vx[i] += ix; vz[i] += iz;
      if (!p.auto) {
        const l = hypotQSafe(dx, dz) || 1;
        const sweep = Math.trunc(sp * (180 + Math.trunc(w * 220 / ONE)) / 1000);
        vx[i] += Math.trunc(dx * sweep / l);
        vz[i] += Math.trunc(dz * sweep / l);
      }
      const torque = Math.trunc((dx * p.vz - dz * p.vx) / (ONE * 80));
      vr[i] = clamp(vr[i] + torque, -VR_MAX, VR_MAX);
      // 代搓往桌心移動時，把靠緣的牌一起帶回來
      if (p.auto) {
        const r = hypotQSafe(x[i], z[i]);
        if (r > Math.round(16 * ONE)) {
          vx[i] -= Math.trunc(x[i] * 52 / 60);
          vz[i] -= Math.trunc(z[i] * 52 / 60);
        }
      }
      // 掌下正面朝上的牌順手蓋過去；剛翻開的牌先留一會兒再蓋回
      const minSp = p.auto ? Math.round(2.4 * ONE) : Math.round(8 * ONE);
      if (face[i] > 0 && !holdUp[i] && sp > minSp && p.cd <= 0 && y[i] < Math.round(4 * ONE)) {
        face[i] = -1; flips++; p.cd = p.auto ? 3 : 9;
      }
    }
  }

  function slapAt(ax, az) {
    const R = Math.round(15 * ONE);
    for (let i = 0; i < N; i++) {
      if (!live[i]) continue;
      const dx = x[i] - ax, dz = z[i] - az, d = hypotQSafe(dx, dz);
      if (d > R) continue;
      const k = ONE - Math.trunc(d * ONE / R);
      const l = d || 1;
      vx[i] += Math.trunc(dx * 26 * k / l);
      vz[i] += Math.trunc(dz * 26 * k / l);
      vr[i] = clamp(vr[i] + ((i * 13 + tick) & 7) - 3, -VR_MAX, VR_MAX);
      y[i] = REST_Y; vy[i] = 0; air[i] = 0;
      if (k > Math.round(0.45 * ONE)) { face[i] = -face[i]; flips++; }
    }
    hits += 3;
  }

  function flipTile(id) {
    const i = id | 0;
    if (i < 0 || i >= N || !live[i] || y[i] > Math.round(7 * ONE)) return;
    flipT[i] = 1;
    air[i] = 1;
    vy[i] = 0;
    y[i] = REST_Y;
    face[i] = -face[i];
    flips++;
  }

  function collide() {
    rebuildGrid();
    const minD2 = MIN_D * MIN_D;
    for (let i = 0; i < N; i++) {
      if (!live[i]) continue;
      const cx = clamp(Math.trunc((x[i] - G0) / CELL), 0, GW - 1);
      const cz = clamp(Math.trunc((z[i] - G0) / CELL), 0, GH - 1);
      for (let oz = -1; oz <= 1; oz++) {
        const gz = cz + oz; if (gz < 0 || gz >= GH) continue;
        for (let ox = -1; ox <= 1; ox++) {
          const gx = cx + ox; if (gx < 0 || gx >= GW) continue;
          for (let j = head[gz * GW + gx]; j >= 0; j = next[j]) {
            if (j <= i || !live[j]) continue;
            let dx = x[j] - x[i], dz = z[j] - z[i];
            let d2 = dx * dx + dz * dz;
            if (d2 >= minD2) continue;
            let d = hypotQSafe(dx, dz);
            if (d < 8) { dx = 40; dz = 0; d = 40; }
            const nx = Math.trunc(dx * ONE / d), nz = Math.trunc(dz * ONE / d);
            const pen = MIN_D - d;
            let sep = Math.trunc(pen / 2);
            if (sep > WASH_MAX_SEP) sep = WASH_MAX_SEP;
            x[i] -= Math.trunc(nx * sep / ONE); z[i] -= Math.trunc(nz * sep / ONE);
            x[j] += Math.trunc(nx * sep / ONE); z[j] += Math.trunc(nz * sep / ONE);
            const rvx = vx[j] - vx[i], rvz = vz[j] - vz[i];
            const vn = Math.trunc((rvx * nx + rvz * nz) / ONE);
            if (vn < 0) {
              const bounce = (-vn < REST_VN) ? 0 : RESTITUTION;
              const imp = Math.trunc((-(1000 + bounce) * vn) / 2000);
              vx[i] -= Math.trunc(imp * nx / ONE); vz[i] -= Math.trunc(imp * nz / ONE);
              vx[j] += Math.trunc(imp * nx / ONE); vz[j] += Math.trunc(imp * nz / ONE);
              const tx = -nz, tz = nx;
              const vt = Math.trunc((rvx * tx + rvz * tz) / ONE);
              const fr = clamp(Math.trunc(vt * 180 / 1000), -Math.round(2.4 * ONE), Math.round(2.4 * ONE));
              vx[i] += Math.trunc(fr * tx / ONE); vz[i] += Math.trunc(fr * tz / ONE);
              vx[j] -= Math.trunc(fr * tx / ONE); vz[j] -= Math.trunc(fr * tz / ONE);
              vr[i] = clamp(vr[i] - Math.trunc(vt / (ONE * 4)), -VR_MAX, VR_MAX);
              vr[j] = clamp(vr[j] + Math.trunc(vt / (ONE * 4)), -VR_MAX, VR_MAX);
              if (-vn > 9 * ONE) hits++;
            }
          }
        }
      }
    }
  }

  function integrate() {
    for (let i = 0; i < N; i++) {
      if (!live[i]) continue;
      if (pinchBy[i] >= 0) continue;
      if (x[i] > LIM_Q) vx[i] -= Math.trunc((x[i] - LIM_Q) * EDGE_K / 60);
      else if (x[i] < -LIM_Q) vx[i] += Math.trunc((-LIM_Q - x[i]) * EDGE_K / 60);
      if (z[i] > LIM_Q) vz[i] -= Math.trunc((z[i] - LIM_Q) * EDGE_K / 60);
      else if (z[i] < -LIM_Q) vz[i] += Math.trunc((-LIM_Q - z[i]) * EDGE_K / 60);
      if (autoMask) {
        if (x[i] > Math.round(24 * ONE)) vx[i] -= Math.round(38 * ONE / 60);
        else if (x[i] < -Math.round(24 * ONE)) vx[i] += Math.round(38 * ONE / 60);
        if (z[i] > Math.round(24 * ONE)) vz[i] -= Math.round(38 * ONE / 60);
        else if (z[i] < -Math.round(24 * ONE)) vz[i] += Math.round(38 * ONE / 60);
      }
      vx[i] = Math.trunc(vx[i] * DAMP_NUM / DAMP_DEN);
      vz[i] = Math.trunc(vz[i] * DAMP_NUM / DAMP_DEN);
      vr[i] = Math.trunc(vr[i] * ADAMP_NUM / ADAMP_DEN);
      vr[i] = clamp(vr[i], -VR_MAX, VR_MAX);
      if (Math.abs(vr[i]) < SLEEP_VR) vr[i] = 0;
      const hs = hypotQSafe(vx[i], vz[i]);
      if (hs > VMAX) { vx[i] = Math.trunc(vx[i] * VMAX / hs); vz[i] = Math.trunc(vz[i] * VMAX / hs); }
      x[i] += Math.trunc(vx[i] / DT_DEN);
      z[i] += Math.trunc(vz[i] / DT_DEN);
      yaw[i] = wrapYaw(yaw[i] + Math.trunc(vr[i] / 8));
      if (flipT[i]) {
        const k = flipT[i] / FLIP_TICKS;
        y[i] = REST_Y + Math.round(Math.sin(Math.PI * k) * FLIP_AMP);
        vy[i] = 0; air[i] = 1;
        flipT[i]++;
        if (flipT[i] > FLIP_TICKS) {
          flipT[i] = 0; y[i] = REST_Y; vy[i] = 0; air[i] = 0;
          setFaceFromUp(i, face[i] >= 0 ? 1 : -1);
        }
      } else if (air[i]) {
        vy[i] -= Math.round(981 * ONE / 60);
        y[i] += Math.trunc(vy[i] / 60);
        if (y[i] <= REST_Y) {
          y[i] = REST_Y; vy[i] = 0; air[i] = 0;
          setFaceFromUp(i, face[i] >= 0 ? 1 : -1);
        }
      } else {
        y[i] = REST_Y; vy[i] = 0;
      }
      if (x[i] > WALL_Q) {
        x[i] = WALL_Q;
        if (vx[i] > 0) vx[i] = -Math.trunc(vx[i] * 28 / 100);
      } else if (x[i] < -WALL_Q) {
        x[i] = -WALL_Q;
        if (vx[i] < 0) vx[i] = -Math.trunc(vx[i] * 28 / 100);
      }
      if (z[i] > WALL_Q) {
        z[i] = WALL_Q;
        if (vz[i] > 0) vz[i] = -Math.trunc(vz[i] * 28 / 100);
      } else if (z[i] < -WALL_Q) {
        z[i] = -WALL_Q;
        if (vz[i] < 0) vz[i] = -Math.trunc(vz[i] * 28 / 100);
      }
      if (x[i] > HALF_Q + ONE) { x[i] -= Math.min(x[i] - 32 * ONE, WASH_MAX_STEP); vx[i] = Math.min(vx[i], 0); }
      else if (x[i] < -HALF_Q - ONE) { x[i] += Math.min(-32 * ONE - x[i], WASH_MAX_STEP); vx[i] = Math.max(vx[i], 0); }
      if (z[i] > HALF_Q + ONE) { z[i] -= Math.min(z[i] - 32 * ONE, WASH_MAX_STEP); vz[i] = Math.min(vz[i], 0); }
      else if (z[i] < -HALF_Q - ONE) { z[i] += Math.min(-32 * ONE - z[i], WASH_MAX_STEP); vz[i] = Math.max(vz[i], 0); }
    }
  }

  function drivePalm(p, on, x, z, vx, vz) {
    if (!on) { p.on = 0; p.pinch = 0; p.hold = 0; p.vx = 0; p.vz = 0; p.sp = 0; return; }
    let nvx = vx | 0, nvz = vz | 0;
    if (p.on) {
      const dx = (x | 0) - p.x, dz = (z | 0) - p.z;
      if (!nvx && !nvz && (dx || dz)) { nvx = Math.trunc(dx * 60); nvz = Math.trunc(dz * 60); }
      if (!nvx && !nvz && !dx && !dz && (p.hold | 0) > 0) {
        nvx = p.vx; nvz = p.vz; p.hold = (p.hold | 0) - 1;
      } else if (nvx || nvz || dx || dz) p.hold = PALM_HOLD;
      else p.hold = 0;
    } else p.hold = (nvx || nvz) ? PALM_HOLD : 0;
    p.on = 1; p.x = x | 0; p.z = z | 0; p.vx = nvx; p.vz = nvz;
  }

  function applySeat(seat, inp) {
    const base = seat * 2;
    const h0 = palms[base], h1 = palms[base + 1];
    if (inp && inp.active) {
      drivePalm(h0, 1, inp.x, inp.z, inp.vx, inp.vz);
      h0.pinch = inp.pinch ? 1 : 0; h0.pid = inp.pid | 0;
    } else drivePalm(h0, 0);
    if (inp && inp.active2) {
      drivePalm(h1, 1, inp.x2, inp.z2, inp.vx2, inp.vz2);
      h1.pinch = 0;
    } else drivePalm(h1, 0);
    if (inp && inp.action === ACT_SLAP) slapAt(inp.ax, inp.az);
    if (inp && inp.action === ACT_FLIP) flipTile(inp.aid);
  }

  function applyTableAuto() {
    const a0 = palms[8], a1 = palms[9];
    for (let p = 10; p < 16; p++) { palms[p].on = 0; palms[p].auto = 0; }
    if (autoMask) {
      const hs = washAutoHandsTick(0, washSeed(seed, 0, gen), tick);
      const nxt = washAutoHandsTick(0, washSeed(seed, 0, gen), tick + 1);
      const p0 = quantizeHand(hs[0][0], hs[0][1], 0, 0);
      const p1 = quantizeHand(hs[1][0], hs[1][1], 0, 0);
      const n0 = quantizeHand(nxt[0][0], nxt[0][1], 0, 0);
      const n1 = quantizeHand(nxt[1][0], nxt[1][1], 0, 0);
      a0.vx = Math.trunc((n0.x - p0.x) * 60); a0.vz = Math.trunc((n0.z - p0.z) * 60);
      a1.vx = Math.trunc((n1.x - p1.x) * 60); a1.vz = Math.trunc((n1.z - p1.z) * 60);
      a0.on = 1; a0.x = p0.x; a0.z = p0.z; a0.auto = 1;
      a1.on = 1; a1.x = p1.x; a1.z = p1.z; a1.auto = 1;
    } else { a0.on = 0; a1.on = 0; a0.auto = 0; a1.auto = 0; }
  }

  function underAutoPalm(i) {
    for (let p = 8; p < 16; p++) {
      const h = palms[p]; if (!h.on) continue;
      const dx = x[i] - h.x, dz = z[i] - h.z;
      if (dx * dx + dz * dz <= RP2) return 1;
    }
    return 0;
  }
  function maybeFlipUp() {
    for (let i = 0; i < N; i++) if (holdUp[i]) holdUp[i]--;
    if (!autoMask) return;
    const period = 90 + (u01(seed + gen * 5 + 17) % 91); // 1.5–3.0 秒翻開一張
    if (tick < period || tick - flipUpAt < period) return;
    let best = -1, bestScore = 0xffffffff;
    for (let i = 0; i < N; i++) {
      if (!live[i] || face[i] > 0 || holdUp[i] || y[i] > Math.round(4 * ONE)) continue;
      if (!underAutoPalm(i)) continue;
      const score = u01((tick + 1) * 131 + i * 17 + seed + x[i] + z[i]);
      if (score < bestScore) { bestScore = score; best = i; }
    }
    if (best < 0) return;
    face[best] = 1; holdUp[best] = 48; flipUpAt = tick; flips++;
  }

  function capTickMotion(px, pz) {
    for (let i = 0; i < N; i++) {
      if (!live[i] || pinchBy[i] >= 0) continue;
      const dx = x[i] - px[i], dz = z[i] - pz[i];
      const d = hypotQSafe(dx, dz);
      if (d <= WASH_MAX_STEP) continue;
      x[i] = px[i] + Math.trunc(dx * WASH_MAX_STEP / d);
      z[i] = pz[i] + Math.trunc(dz * WASH_MAX_STEP / d);
      const hs = hypotQSafe(vx[i], vz[i]);
      if (hs > VMAX) { vx[i] = Math.trunc(vx[i] * VMAX / hs); vz[i] = Math.trunc(vz[i] * VMAX / hs); }
    }
  }

  function containWalls() {
    for (let i = 0; i < N; i++) {
      if (!live[i] || pinchBy[i] >= 0) continue;
      if (x[i] > WALL_Q) { x[i] = WALL_Q; if (vx[i] > 0) vx[i] = -Math.trunc(vx[i] * 28 / 100); }
      else if (x[i] < -WALL_Q) { x[i] = -WALL_Q; if (vx[i] < 0) vx[i] = -Math.trunc(vx[i] * 28 / 100); }
      if (z[i] > WALL_Q) { z[i] = WALL_Q; if (vz[i] > 0) vz[i] = -Math.trunc(vz[i] * 28 / 100); }
      else if (z[i] < -WALL_Q) { z[i] = -WALL_Q; if (vz[i] < 0) vz[i] = -Math.trunc(vz[i] * 28 / 100); }
    }
  }

  function step(frame) {
    const seats = frame && frame.seats ? frame.seats : frame;
    autoMask = (frame && frame.autoMask != null) ? frame.autoMask | 0 : autoMask;
    if (frame && frame.seed != null) seed = frame.seed >>> 0;
    if (frame && frame.gen != null) gen = frame.gen | 0;
    stepX.set(x); stepZ.set(z);
    for (let p = 0; p < palms.length; p++) palms[p].cd = Math.max(0, palms[p].cd - 1);
    for (let s = 0; s < 4; s++) applySeat(s, seats ? seats[s] : null);
    applyTableAuto();
    for (let p = 0; p < palms.length; p++) applyPalm(palms[p]);
    maybeFlipUp();
    integrate();
    collide();
    collide();
    capTickMotion(stepX, stepZ);
    containWalls();
    settle();
    pinchBy.fill(-1);
    tick++;
    return tick;
  }

  function underAnyPalm(i) {
    for (let p = 0; p < palms.length; p++) {
      const h = palms[p]; if (!h.on) continue;
      const dx = x[i] - h.x, dz = z[i] - h.z;
      if (dx * dx + dz * dz <= RP2) return 1;
    }
    return 0;
  }
  function settle() {
    for (let i = 0; i < N; i++) {
      if (!live[i] || pinchBy[i] >= 0 || flipT[i] || air[i]) continue;
      if (underAnyPalm(i)) continue;
      const hs = hypotQSafe(vx[i], vz[i]);
      if (hs < SLEEP_V && Math.abs(vr[i]) <= SLEEP_VR) {
        vx[i] = 0; vz[i] = 0; vr[i] = 0;
      }
    }
  }

  function setTile(i, px, pz, extra) {
    x[i] = toQ(px); z[i] = toQ(pz); vx[i] = 0; vz[i] = 0; vr[i] = 0;
    y[i] = REST_Y; vy[i] = 0; air[i] = 0; live[i] = 1; flipT[i] = 0;
    if (extra && extra.face != null) face[i] = extra.face;
  }

  const api = {
    x, y, z, vx, vz, yaw, vr, face, live, air, flipT, palms,
    get tick() { return tick; },
    get hits() { return hits; },
    set hits(v) { hits = v | 0; },
    get flips() { return flips; },
    get seed() { return seed; },
    get gen() { return gen; },
    get autoMask() { return autoMask; },
    setMeta(s, g, mask) { seed = s >>> 0; gen = g | 0; autoMask = mask | 0; },
    loadPose, writePose, save, restore, checksum, packSnapshot, loadSnapshot, step, setTile,
    faceUp(i) { return face[i] > 0; },
    upY(i) { return face[i] > 0 ? 1 : -1; },
    pos(i) { return [fromQ(x[i]), fromQ(y[i]), fromQ(z[i])]; }
  };
  return api;
}

export function makeWashLockstep(sim) {
  const RING = WASH_RING;
  const snaps = new Array(RING);
  const used = new Array(RING);
  const canon = new Array(RING);
  let localTick = 0, onStep = null;
  const predicted = [emptyInput(), emptyInput(), emptyInput(), emptyInput()];

  const slot = t => ((t % RING) + RING) % RING;

  function remember(t, frame) {
    snaps[slot(t)] = sim.save();
    used[slot(t)] = cloneFrame(frame);
  }
  function cloneFrame(frame) {
    return {
      autoMask: frame.autoMask | 0, seed: frame.seed >>> 0, gen: frame.gen | 0,
      seats: [0, 1, 2, 3].map(s => cloneInput(frame.seats[s]))
    };
  }

  function step(frame) {
    remember(localTick, frame);
    sim.step(frame);
    localTick++;
    if (onStep) onStep();
    return localTick;
  }

  function applyCanonical(t, frame, maxReplay) {
    t = t | 0;
    canon[slot(t)] = cloneFrame(frame);
    if (t >= localTick) return 0;
    const usedFrame = used[slot(t)];
    if (usedFrame && framesEqual(usedFrame, canon[slot(t)])) return 0;
    if (localTick - t > RING - 2) return -1; // 過期封包不硬還原舊快照，避免牌位瞬移
    const now = localTick;
    const snap = snaps[slot(t)];
    if (!snap) return -1;
    sim.restore(snap);
    localTick = t;
    let auto = frame.autoMask | 0;
    const limit = maxReplay > 0 ? Math.min(now, t + (maxReplay | 0)) : now;
    for (let k = t; k < limit; k++) {
      const src = canon[slot(k)] || used[slot(k)] || frame;
      const inp = cloneFrame(src);
      if (canon[slot(k)]) auto = canon[slot(k)].autoMask | 0;
      else inp.autoMask = auto; // 代搓開關只改旗標，回滾後不可沿用舊的預測遮罩
      remember(k, inp);
      sim.step(inp);
      localTick++;
      if (onStep) onStep();
    }
    return localTick - t;
  }

  function oldestMismatch() {
    for (let k = Math.max(0, localTick - (RING - 2)); k < localTick; k++) {
      const c = canon[slot(k)], u = used[slot(k)];
      if (c && u && !framesEqual(c, u)) return k;
    }
    return -1;
  }

  return {
    get tick() { return localTick; },
    set tick(v) { localTick = v | 0; },
    set onStep(f) { onStep = f; },
    predicted, snaps, used, canon,
    step, applyCanonical, remember, oldestMismatch,
    reset(t) { localTick = t | 0; snaps.fill(null); used.fill(null); canon.fill(null); }
  };
}

export function emptyFrame(autoMask, seed, gen) {
  return { autoMask: autoMask | 0, seed: seed >>> 0, gen: gen | 0, seats: [emptyInput(), emptyInput(), emptyInput(), emptyInput()] };
}

export function frameFromHands(handsBySeat, actionsBySeat) {
  const seats = [];
  for (let s = 0; s < 4; s++) {
    const inp = emptyInput();
    const hs = handsBySeat && handsBySeat[s];
    if (Array.isArray(hs)) {
      const slotted = hs.length <= 2 && (hs[0] == null || hs[0] === 0 || Array.isArray(hs[0]) || hs[1] == null || hs[1] === 0 || Array.isArray(hs[1]));
      const a = slotted ? (handSlotActive(hs[0]) ? hs[0] : null) : (handSlotActive(hs) && !Array.isArray(hs[0]) ? hs : null);
      const b = slotted && handSlotActive(hs[1]) ? hs[1] : null;
      if (a) {
        const q = quantizeHand(a[0], a[1], a[4] || 0, a[5] || 0);
        inp.active = 1; inp.x = q.x; inp.z = q.z; inp.vx = q.vx; inp.vz = q.vz;
        if (a[2] === 1) { inp.pinch = 1; inp.pid = a[3] | 0; }
      }
      if (b) {
        const q = quantizeHand(b[0], b[1], b[4] || 0, b[5] || 0);
        inp.active2 = 1; inp.x2 = q.x; inp.z2 = q.z; inp.vx2 = q.vx; inp.vz2 = q.vz;
      }
    }
    const act = actionsBySeat && actionsBySeat[s];
    if (act) {
      inp.action = act.action | 0;
      inp.ax = act.ax | 0; inp.az = act.az | 0; inp.aid = act.aid | 0;
    }
    seats.push(inp);
  }
  return seats;
}

export function benchWash(steps = 180) {
  const sim = makeWashSim();
  const P = new Float32Array(N * 7);
  for (let i = 0; i < N; i++) {
    const b = Math.floor(i / 36), n = i % 36, c = n % 4;
    const col = 2 * (n >> 2) + (c & 1), row = 2 * b + (c >> 1);
    P.set([(col - 8.5) * 2.95, WASH_TH / 2, (row - 3.5) * 3.95, 0, 0, 1, 0], i * 7);
  }
  sim.loadPose(P);
  sim.setMeta(1, 1, 0b1111);
  const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  for (let i = 0; i < steps; i++) sim.step(emptyFrame(0b1111, 1, 1));
  const t1 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  return { ms: (t1 - t0) / steps, total: t1 - t0, steps, checksum: sim.checksum() };
}

export const STIR_WINDS = [108, 112, 116, 120];
export const STIR_BOUND_CM = 8.2;
export const STIR_RP_CM = 11.6;
const STIR_RP = Math.round(STIR_RP_CM * ONE);
const STIR_RP2 = STIR_RP * STIR_RP;
const STIR_BOUND = Math.round(STIR_BOUND_CM * ONE);

function stirWindList(ids) {
  const src = Array.isArray(ids) && ids.length === 4 ? ids : STIR_WINDS;
  const out = [];
  for (const raw of src) {
    const i = raw | 0;
    if (i >= 0 && i < N && !out.includes(i)) out.push(i);
  }
  return out.length === 4 ? out : STIR_WINDS.slice();
}

export function makeStirSim(windIds) {
  const WINDS = stirWindList(windIds);
  const STIR_SET = new Set(WINDS);
  const x = new Int32Array(N), y = new Int32Array(N), z = new Int32Array(N);
  const vx = new Int32Array(N), vz = new Int32Array(N);
  const yaw = new Int32Array(N), face = new Int8Array(N);
  const frozenX = new Int32Array(N), frozenZ = new Int32Array(N), frozenY = new Int32Array(N), frozenYaw = new Int32Array(N);
  const palms = Array.from({ length: 16 }, () => ({ on: 0, x: 0, z: 0, vx: 0, vz: 0, hold: 0 }));
  let tick = 0, poseFull = true;

  function pinFrozen() {
    for (let i = 0; i < N; i++) {
      if (STIR_SET.has(i)) { face[i] = -1; continue; }
      x[i] = frozenX[i]; z[i] = frozenZ[i]; y[i] = frozenY[i]; yaw[i] = frozenYaw[i];
      vx[i] = 0; vz[i] = 0;
    }
  }
  function loadPose(P) {
    for (let i = 0; i < N; i++) {
      const o = i * 7;
      x[i] = frozenX[i] = toQ(P[o]);
      y[i] = frozenY[i] = REST_Y;
      z[i] = frozenZ[i] = toQ(P[o + 2]);
      yaw[i] = frozenYaw[i] = yawFloatToIdx(yawFromQuat(P[o + 3], P[o + 4], P[o + 5], P[o + 6]));
      face[i] = STIR_SET.has(i) ? -1 : (upFromQuat(P[o + 3], P[o + 5]) >= 0 ? 1 : -1);
      vx[i] = 0; vz[i] = 0;
    }
    tick = 0; poseFull = true;
  }
  function writeTile(P, i) {
    const o = i * 7;
    P[o] = fromQ(x[i]); P[o + 1] = WASH_TH / 2; P[o + 2] = fromQ(z[i]);
    const half = yawToIdx(Math.trunc(yaw[i] / 2));
    const s = SIN[half] / ONE, c = COS[half] / ONE;
    if (face[i] >= 0) { P[o + 3] = 0; P[o + 4] = s; P[o + 5] = 0; P[o + 6] = c; }
    else { P[o + 3] = s; P[o + 4] = 0; P[o + 5] = c; P[o + 6] = 0; }
  }
  function writePose(P) {
    pinFrozen();
    if (poseFull) {
      for (let i = 0; i < N; i++) writeTile(P, i);
      poseFull = false;
    } else {
      for (let k = 0; k < WINDS.length; k++) writeTile(P, WINDS[k]);
    }
    return P;
  }
  function drivePalm(p, on, x, z, vx, vz) {
    if (!on) { p.on = 0; p.hold = 0; p.vx = 0; p.vz = 0; return; }
    let nvx = vx | 0, nvz = vz | 0;
    if (p.on) {
      const dx = (x | 0) - p.x, dz = (z | 0) - p.z;
      if (!nvx && !nvz && (dx || dz)) { nvx = Math.trunc(dx * 60); nvz = Math.trunc(dz * 60); }
      if (!nvx && !nvz && !dx && !dz && (p.hold | 0) > 0) {
        nvx = p.vx; nvz = p.vz; p.hold = (p.hold | 0) - 1;
      } else if (nvx || nvz || dx || dz) p.hold = 5;
      else p.hold = 0;
    } else p.hold = (nvx || nvz) ? 5 : 0;
    p.on = 1; p.x = x | 0; p.z = z | 0; p.vx = nvx; p.vz = nvz;
  }
  function applySeat(seat, inp) {
    const base = seat * 2;
    const h0 = palms[base], h1 = palms[base + 1];
    if (inp && inp.active) drivePalm(h0, 1, inp.x, inp.z, inp.vx, inp.vz);
    else drivePalm(h0, 0);
    if (inp && inp.active2) drivePalm(h1, 1, inp.x2, inp.z2, inp.vx2, inp.vz2);
    else drivePalm(h1, 0);
  }
  function applyTableAuto() {
    const a0 = palms[8];
    for (let p = 9; p < 16; p++) palms[p].on = 0;
    if (autoMask) {
      const hs = stirAutoHandTick(0, washSeed(seed0, 0, 1), tick);
      const nxt = stirAutoHandTick(0, washSeed(seed0, 0, 1), tick + 1);
      const p0 = quantizeHand(hs[0], hs[1], 0, 0);
      const n0 = quantizeHand(nxt[0], nxt[1], 0, 0);
      a0.vx = Math.trunc((n0.x - p0.x) * 60); a0.vz = Math.trunc((n0.z - p0.z) * 60);
      a0.on = 1; a0.x = p0.x; a0.z = p0.z;
    } else a0.on = 0;
  }
  let seed0 = 1, autoMask = 0;
  function underMovingHuman(i) {
    for (let p = 0; p < 8; p++) {
      const h = palms[p];
      if (!h.on) continue;
      if (hypotQSafe(h.vx, h.vz) < Math.round(0.6 * ONE)) continue;
      const dx = x[i] - h.x, dz = z[i] - h.z;
      if (dx * dx + dz * dz <= STIR_RP2) return 1;
    }
    return 0;
  }
  function applyPalm(p, auto) {
    if (!p.on) return;
    const sp = hypotQSafe(p.vx, p.vz);
    const moving = sp >= Math.round(0.18 * ONE);
    if (!moving && auto) return;
    for (const i of WINDS) {
      if (auto && underMovingHuman(i)) continue;
      const dx = x[i] - p.x, dz = z[i] - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > STIR_RP2) continue;
      const w = ONE - Math.trunc(d2 * ONE / STIR_RP2);
      if (!moving) {
        const l = hypotQSafe(dx, dz) || 1;
        const shove = Math.trunc((16 + Math.trunc(w * 18 / ONE)) * ONE / 60);
        vx[i] += Math.trunc(dx * shove / l);
        vz[i] += Math.trunc(dz * shove / l);
        continue;
      }
      const k = Math.min(1000, 900 + Math.trunc(w * 100 / ONE));
      vx[i] += Math.trunc(((p.vx - vx[i]) * k) / 1000);
      vz[i] += Math.trunc(((p.vz - vz[i]) * k) / 1000);
      const l = hypotQSafe(dx, dz) || 1;
      const sweep = Math.trunc(sp * (220 + Math.trunc(w * 180 / ONE)) / 1000);
      vx[i] += Math.trunc(dx * sweep / l);
      vz[i] += Math.trunc(dz * sweep / l);
      const swirl = Math.trunc(sp * 88 / 100);
      vx[i] += Math.trunc((-dz * swirl) / l);
      vz[i] += Math.trunc((dx * swirl) / l);
    }
  }
  function collideWinds() {
    const minD = Math.round(3.15 * ONE);
    for (let a = 0; a < 4; a++) {
      for (let b = a + 1; b < 4; b++) {
        const i = WINDS[a], j = WINDS[b];
        let dx = x[j] - x[i], dz = z[j] - z[i];
        let d = hypotQSafe(dx, dz);
        if (d >= minD) continue;
        if (d < 8) { dx = 40; dz = 0; d = 40; }
        const nx = Math.trunc(dx * ONE / d), nz = Math.trunc(dz * ONE / d);
        const pen = minD - d;
        x[i] -= Math.trunc(nx * pen / (2 * ONE)); z[i] -= Math.trunc(nz * pen / (2 * ONE));
        x[j] += Math.trunc(nx * pen / (2 * ONE)); z[j] += Math.trunc(nz * pen / (2 * ONE));
        const rvx = vx[j] - vx[i], rvz = vz[j] - vz[i];
        const vn = Math.trunc((rvx * nx + rvz * nz) / ONE);
        if (vn < 0) {
          vx[i] -= Math.trunc(vn * nx / ONE); vz[i] -= Math.trunc(vn * nz / ONE);
          vx[j] += Math.trunc(vn * nx / ONE); vz[j] += Math.trunc(vn * nz / ONE);
        }
      }
    }
  }
  function integrate() {
    for (let i = 0; i < N; i++) {
      if (!STIR_SET.has(i)) {
        x[i] = frozenX[i]; z[i] = frozenZ[i]; y[i] = frozenY[i]; yaw[i] = frozenYaw[i];
        vx[i] = 0; vz[i] = 0;
        continue;
      }
      vx[i] = Math.trunc(vx[i] * 962 / 1000);
      vz[i] = Math.trunc(vz[i] * 962 / 1000);
      const hs = hypotQSafe(vx[i], vz[i]);
      const vmax = 108 * ONE;
      if (hs > vmax) { vx[i] = Math.trunc(vx[i] * vmax / hs); vz[i] = Math.trunc(vz[i] * vmax / hs); }
      x[i] += Math.trunc(vx[i] / 60);
      z[i] += Math.trunc(vz[i] / 60);
      pinStirBound(i);
      y[i] = REST_Y;
    }
  }
  function pinStirBound(i) {
    const r = hypotQSafe(x[i], z[i]);
    if (r > STIR_BOUND) {
      x[i] = Math.trunc(x[i] * STIR_BOUND / r);
      z[i] = Math.trunc(z[i] * STIR_BOUND / r);
      vx[i] = Math.trunc(vx[i] * 40 / 100);
      vz[i] = Math.trunc(vz[i] * 40 / 100);
    }
  }
  function step(frame) {
    const seats = frame && frame.seats ? frame.seats : frame;
    autoMask = frame && frame.autoMask != null ? frame.autoMask | 0 : 0;
    if (frame && frame.seed != null) seed0 = frame.seed >>> 0;
    for (let s = 0; s < 4; s++) applySeat(s, seats ? seats[s] : null);
    applyTableAuto();
    for (let p = 0; p < 8; p++) applyPalm(palms[p], 0);
    for (let p = 8; p < palms.length; p++) applyPalm(palms[p], 1);
    integrate();
    collideWinds();
    collideWinds();
    for (const i of WINDS) pinStirBound(i);
    pinFrozen();
    tick++;
    return tick;
  }
  return {
    x, z, vx, vz, face,
    winds: WINDS,
    get tick() { return tick; },
    loadPose, writePose, step,
    pos(i) { return [fromQ(x[i]), fromQ(y[i]), fromQ(z[i])]; },
    isWind(i) { return STIR_SET.has(i); }
  };
}

export { toQ, fromQ };
