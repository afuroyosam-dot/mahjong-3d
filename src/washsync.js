/* 洗牌畫面同步：只在同一 tick 比對 checksum，校正時用視覺誤差衰減，不把牌硬拉回去。 */
const WASH_SUM_RING = 180;
const WASH_BLEND_MS = 120;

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
