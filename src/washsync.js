/* 洗牌畫面同步：只在同一 tick 比對 checksum，校正時用視覺誤差衰減，不把牌硬拉回去。 */
const WASH_SUM_RING = 180;
const WASH_BLEND_MS = 120;
const WASH_BLEND_MAX_MS = 280;
const WASH_VIS_STEP = 1.55;

function makeWashSumHist() {
  const tick = new Int32Array(WASH_SUM_RING);
  const sum = new Uint32Array(WASH_SUM_RING);
  tick.fill(-1);
  return {
    clear() { tick.fill(-1); sum.fill(0); },
    record(t, s) {
      t = t | 0;
      const i = ((t % WASH_SUM_RING) + WASH_SUM_RING) % WASH_SUM_RING;
      tick[i] = t; sum[i] = s >>> 0;
    },
    at(t) {
      t = t | 0;
      const i = ((t % WASH_SUM_RING) + WASH_SUM_RING) % WASH_SUM_RING;
      return tick[i] === t ? sum[i] : null;
    },
    invalidateFrom(t0) {
      t0 = t0 | 0;
      for (let i = 0; i < WASH_SUM_RING; i++) if (tick[i] >= t0) tick[i] = -1;
    }
  };
}

function washChecksumMatch(hist, serverTick, serverSum) {
  if (!hist || serverSum == null) return { known: false, match: false };
  const local = hist.at(serverTick | 0);
  if (local == null) return { known: false, match: false };
  return { known: true, match: local === (serverSum >>> 0), local };
}

function washBlendWeight(ageMs, spanMs) {
  const span = spanMs == null ? WASH_BLEND_MS : spanMs;
  if (!(ageMs >= 0) || ageMs >= span) return 0;
  return Math.exp(-ageMs / (span / 3));
}

function washBlendSpan(err) {
  if (!err || !err.length) return WASH_BLEND_MS;
  let mag = 0;
  for (let i = 0; i < err.length; i += 3) {
    const d = Math.hypot(err[i], err[i + 1]);
    if (d > mag) mag = d;
  }
  return Math.max(WASH_BLEND_MS, Math.min(WASH_BLEND_MAX_MS, WASH_BLEND_MS + mag * 36));
}

function followWashShown(shown, target, maxStep) {
  const cap = maxStep == null ? WASH_VIS_STEP : maxStep;
  const n = Math.min(shown.length, target.length) / 7 | 0;
  let maxD = 0;
  for (let i = 0; i < n; i++) {
    const o = i * 7;
    const dx = target[o] - shown[o], dz = target[o + 2] - shown[o + 2];
    const d = Math.hypot(dx, dz);
    if (d > maxD) maxD = d;
    if (d > cap && d > 1e-6) {
      shown[o] += dx * cap / d;
      shown[o + 2] += dz * cap / d;
    } else {
      shown[o] = target[o];
      shown[o + 2] = target[o + 2];
    }
    shown[o + 1] = target[o + 1];
    shown[o + 3] = target[o + 3];
    shown[o + 4] = target[o + 4];
    shown[o + 5] = target[o + 5];
    shown[o + 6] = target[o + 6];
  }
  return maxD;
}

function captureWashError(prev, next, err) {
  const n = Math.min(prev.length, next.length) / 7 | 0;
  for (let i = 0; i < n; i++) {
    const o = i * 7, e = i * 3;
    err[e] = prev[o] - next[o];
    err[e + 1] = prev[o + 2] - next[o + 2];
    const yawA = Math.atan2(2 * (prev[o + 6] * prev[o + 4] + prev[o + 3] * prev[o + 5]), 1 - 2 * (prev[o + 3] * prev[o + 3] + prev[o + 4] * prev[o + 4]));
    const yawB = Math.atan2(2 * (next[o + 6] * next[o + 4] + next[o + 3] * next[o + 5]), 1 - 2 * (next[o + 3] * next[o + 3] + next[o + 4] * next[o + 4]));
    let dy = yawA - yawB;
    if (dy > Math.PI) dy -= Math.PI * 2;
    if (dy < -Math.PI) dy += Math.PI * 2;
    err[e + 2] = dy;
  }
  return err;
}

function applyWashBlend(simPose, err, weight, out) {
  const n = simPose.length / 7 | 0;
  const w = weight > 0 ? weight : 0;
  for (let i = 0; i < n; i++) {
    const o = i * 7, e = i * 3;
    out[o] = simPose[o] + err[e] * w;
    out[o + 1] = simPose[o + 1];
    out[o + 2] = simPose[o + 2] + err[e + 1] * w;
    const yaw = err[e + 2] * w;
    if (Math.abs(yaw) < 1e-6) {
      out[o + 3] = simPose[o + 3]; out[o + 4] = simPose[o + 4]; out[o + 5] = simPose[o + 5]; out[o + 6] = simPose[o + 6];
    } else {
      const hy = yaw / 2, s = Math.sin(hy), c = Math.cos(hy);
      const qx = simPose[o + 3], qy = simPose[o + 4], qz = simPose[o + 5], qw = simPose[o + 6];
      out[o + 3] = c * qx + s * qz;
      out[o + 4] = c * qy + s * qw;
      out[o + 5] = c * qz - s * qx;
      out[o + 6] = c * qw - s * qy;
    }
  }
  return out;
}

function washMotionJitter(samples) {
  let back = 0, shake = 0;
  for (let i = 2; i < samples.length; i++) {
    const a = samples[i - 2], b = samples[i - 1], c = samples[i];
    const d1x = b.x - a.x, d1z = b.z - a.z, d2x = c.x - b.x, d2z = c.z - b.z;
    const dot = d1x * d2x + d1z * d2z;
    const m1 = Math.hypot(d1x, d1z), m2 = Math.hypot(d2x, d2z);
    if (m1 > 0.08 && m2 > 0.08 && dot < 0) back++;
    if (m1 > 0.35 && m2 > 0.35 && dot < -0.02) shake++;
  }
  return { back, shake };
}

/* 洗牌翻牌只做畫面插值：不改固定點物理，也不進 checksum。 */
const WASH_FLIP_MS = 250;
const WASH_FLIP_LIFT = 2.25;
const WASH_FLIP_HOLD = Math.PI / 2 + 0.14;
const WASH_N_FLIP = 144;
const WASH_YAW_ANG = 1024;

function washFlipEase(t) {
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function washQy(a) { return [0, Math.sin(a / 2), 0, Math.cos(a / 2)]; }
function washQz(a) { return [0, 0, Math.sin(a / 2), Math.cos(a / 2)]; }
function washQmul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
  ];
}

function makeWashFlipAnim() {
  const ang = new Float32Array(WASH_N_FLIP);
  const from = new Float32Array(WASH_N_FLIP);
  const to = new Float32Array(WASH_N_FLIP);
  const t0 = new Float64Array(WASH_N_FLIP);
  const face = new Int8Array(WASH_N_FLIP);
  const hold = new Uint8Array(WASH_N_FLIP);
  ang.fill(Math.PI); to.fill(Math.PI); face.fill(-1); t0.fill(-1);
  return { ang, from, to, t0, face, hold };
}

function washFlipTarget(face) { return face > 0 ? 0 : Math.PI; }

function syncWashFlipTargets(anim, sim, now) {
  if (!anim || !sim) return;
  for (let i = 0; i < WASH_N_FLIP; i++) {
    const f = sim.face[i] > 0 ? 1 : -1;
    if (anim.face[i] === 0) {
      anim.face[i] = f;
      anim.ang[i] = washFlipTarget(f);
      anim.to[i] = anim.ang[i];
      anim.t0[i] = -1;
      continue;
    }
    if (f === anim.face[i]) continue;
    anim.from[i] = anim.ang[i];
    anim.to[i] = washFlipTarget(f);
    anim.t0[i] = now;
    anim.face[i] = f;
  }
}

function washFlipSample(anim, i, now, kindKnown) {
  if (!anim) return { ang: Math.PI, lift: 0, busy: 0, hold: 0 };
  if (anim.t0[i] < 0) return { ang: anim.ang[i], lift: 0, busy: 0, hold: 0 };
  const goingUp = anim.to[i] < anim.from[i];
  if (anim.hold && anim.hold[i] && kindKnown) {
    anim.from[i] = anim.ang[i];
    anim.to[i] = 0;
    anim.t0[i] = now;
    anim.hold[i] = 0;
  }
  const u = (now - anim.t0[i]) / WASH_FLIP_MS;
  if (u >= 1 && !(goingUp && !kindKnown)) {
    anim.ang[i] = anim.to[i];
    anim.t0[i] = -1;
    if (anim.hold) anim.hold[i] = 0;
    return { ang: anim.ang[i], lift: 0, busy: 0, hold: 0 };
  }
  const e = washFlipEase(Math.min(1, Math.max(0, u)));
  let a = anim.from[i] + (anim.to[i] - anim.from[i]) * e;
  let hold = 0;
  if (goingUp && !kindKnown && a < WASH_FLIP_HOLD) {
    a = WASH_FLIP_HOLD;
    hold = 1;
  }
  if (anim.hold) anim.hold[i] = hold;
  anim.ang[i] = a;
  const liftU = hold ? 0.5 : Math.min(1, Math.max(0, u));
  const lift = Math.sin(liftU * Math.PI) * WASH_FLIP_LIFT;
  return { ang: a, lift, busy: 1, hold };
}

function applyWashFlipVisual(shown, sim, anim, kinds, now) {
  if (!shown || !sim || !anim) return 0;
  let busy = 0;
  for (let i = 0; i < WASH_N_FLIP; i++) {
    const kindKnown = kinds && kinds[i] >= 0;
    const s = washFlipSample(anim, i, now, kindKnown);
    const yaw = ((sim.yaw[i] % WASH_YAW_ANG) + WASH_YAW_ANG) % WASH_YAW_ANG;
    const q = washQmul(washQy(yaw / WASH_YAW_ANG * Math.PI * 2), washQz(s.busy ? s.ang : anim.ang[i]));
    const o = i * 7;
    shown[o + 3] = q[0]; shown[o + 4] = q[1]; shown[o + 5] = q[2]; shown[o + 6] = q[3];
    if (s.busy) {
      busy++;
      if (!sim.flipT[i] && !sim.air[i]) shown[o + 1] = 1 + s.lift;
      else shown[o + 1] = Math.max(shown[o + 1], 1 + s.lift * 0.35);
    }
  }
  return busy;
}

function bindWashReveal(sim, rev, kinds) {
  if (!sim || !kinds || !Array.isArray(rev)) return 0;
  const used = new Uint8Array(WASH_N_FLIP);
  let n = 0;
  const match = (needUp, radius) => {
    for (const item of rev) {
      if (!item || item.length < 3) continue;
      const x = +item[0], z = +item[1], k = item[2] | 0;
      if (!(k >= 0) || !Number.isFinite(x) || !Number.isFinite(z)) continue;
      let best = -1, bd = radius;
      for (let i = 0; i < WASH_N_FLIP; i++) {
        if (used[i]) continue;
        if (needUp && sim.face[i] <= 0) continue;
        const p = sim.pos(i);
        const d = Math.hypot(p[0] - x, p[2] - z);
        if (d < bd) { bd = d; best = i; }
      }
      if (best >= 0) { kinds[best] = k; used[best] = 1; n++; }
    }
  };
  match(true, 9.5);
  const leftRev = [];
  for (const item of rev) {
    if (!item || item.length < 3) continue;
    const x = +item[0], z = +item[1], k = item[2] | 0;
    if (!(k >= 0)) continue;
    let taken = false;
    for (let i = 0; i < WASH_N_FLIP; i++) if (used[i] && kinds[i] === k) { taken = true; break; }
    if (!taken) leftRev.push(item);
  }
  for (const item of leftRev) {
    const x = +item[0], z = +item[1], k = item[2] | 0;
    let best = -1, bd = 12;
    for (let i = 0; i < WASH_N_FLIP; i++) {
      if (used[i] || sim.face[i] <= 0) continue;
      const p = sim.pos(i);
      const d = Math.hypot(p[0] - x, p[2] - z);
      if (d < bd) { bd = d; best = i; }
    }
    if (best >= 0) { kinds[best] = k; used[best] = 1; n++; }
  }
  match(false, 2.4);
  for (let i = 0; i < WASH_N_FLIP; i++) {
    if (sim.face[i] <= 0 || kinds[i] >= 0) continue;
    const p = sim.pos(i);
    let best = -1, bd = 14;
    for (const item of rev) {
      if (!item || item.length < 3) continue;
      const d = Math.hypot(p[0] - item[0], p[2] - item[1]);
      if (d < bd) { bd = d; best = item[2] | 0; }
    }
    if (best >= 0) { kinds[i] = best; n++; }
  }
  return n;
}

function bindWashPoseKinds(sim, tiles, kinds) {
  if (!sim || !kinds || !Array.isArray(tiles)) return 0;
  const rev = [];
  for (const tile of tiles) {
    if (!tile || tile.k === undefined || tile.k === null || tile.k < 0 || !tile.p) continue;
    rev.push([tile.p[0], tile.p[2], tile.k]);
  }
  return bindWashReveal(sim, rev, kinds);
}

function settleWashKinds(sim, anim, kinds, rev) {
  if (!sim || !kinds) return;
  for (let i = 0; i < WASH_N_FLIP; i++) {
    if (sim.face[i] > 0) continue;
    if (anim && anim.t0[i] >= 0) continue;
    if (anim && anim.ang[i] < Math.PI / 2) continue;
    if (Array.isArray(rev) && rev.length) {
      const p = sim.pos(i);
      let near = false;
      for (const item of rev) {
        if (!item || item.length < 3) continue;
        if (Math.hypot(p[0] - item[0], p[2] - item[1]) < 2.4) { near = true; break; }
      }
      if (near) continue;
    }
    kinds[i] = -1;
  }
}

function washRenderKind(i, sim, anim, kinds, kindAt) {
  if (kinds && kinds[i] >= 0) return kinds[i];
  const showingFront = (sim && sim.face[i] > 0) || (anim && anim.ang[i] < Math.PI / 2);
  if (showingFront && kindAt && kindAt[i] >= 0) return kindAt[i];
  return -1;
}

function makeWashView() {
  const face = new Int8Array(WASH_N_FLIP);
  const yaw = new Int32Array(WASH_N_FLIP);
  const flipT = new Uint8Array(WASH_N_FLIP);
  const air = new Uint8Array(WASH_N_FLIP);
  const P = new Float32Array(WASH_N_FLIP * 7);
  face.fill(-1);
  return {
    face, yaw, flipT, air, P,
    pos(i) { return [P[i * 7], P[i * 7 + 1], P[i * 7 + 2]]; }
  };
}

function writeWashViewPose(view, i, tile) {
  if (!view || !tile) return;
  const o = i * 7;
  const yaw = ((tile.yaw % WASH_YAW_ANG) + WASH_YAW_ANG) % WASH_YAW_ANG;
  const rad = yaw / WASH_YAW_ANG * Math.PI * 2;
  const s = Math.sin(rad / 2), c = Math.cos(rad / 2);
  view.P[o] = tile.x; view.P[o + 1] = 1; view.P[o + 2] = tile.z;
  if (tile.up) { view.P[o + 3] = 0; view.P[o + 4] = s; view.P[o + 5] = 0; view.P[o + 6] = c; }
  else { view.P[o + 3] = s; view.P[o + 4] = 0; view.P[o + 5] = c; view.P[o + 6] = 0; }
  view.yaw[i] = yaw;
  view.face[i] = tile.up ? 1 : -1;
}
