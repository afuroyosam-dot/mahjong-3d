/* 洗牌客戶端預測：60 FPS 平面物理，規則對齊伺服器掌推／桌緣／摩擦。伺服器仍是權威。 */
export const PRED_N = 144, PRED_HZ = 60, PRED_DT = 1 / 60;
export const PRED_TW = 2.7, PRED_TL = 3.6, PRED_TH = 2.0, PRED_HALF = 35;
export const PRED_RP = 7.2, PRED_RP_STIR = 13.2;
const WINDS_PRED = [108, 112, 116, 120];
export const PRED_PUSH_MS = 250;
export const PRED_RATE_PALM = 1.55, PRED_RATE_REMOTE = 9.2, PRED_RATE_UP = 16, PRED_RATE_END = 22;

const CELL = 4.4, GW = 20, GH = 20, G0 = -44;
const RAD = 1.62, REST = 0.12, DAMP = 3.55, ADAMP = 8.4;
const VR_MAX = 2.4, REST_Y = PRED_TH / 2;
const DOWNX = 0, DOWNY = 0, DOWNZ = 1, DOWNW = 0;

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const hypot2 = (x, z) => Math.hypot(x, z);

export function yawFromQuat(qx, qy, qz, qw) {
  return Math.atan2(2 * (qw * qy + qx * qz), 1 - 2 * (qx * qx + qy * qy));
}
export function wrapPi(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
export function upFromQuat(qx, qz) {
  return 1 - 2 * (qx * qx + qz * qz);
}
export function quatFromYaw(yaw, up, out) {
  const hy = Math.sin(yaw / 2), hw = Math.cos(yaw / 2);
  if (up >= 0) { out[0] = 0; out[1] = hy; out[2] = 0; out[3] = hw; return out; }
  out[0] = hw * DOWNX + hy * DOWNZ;
  out[1] = hw * DOWNY + hy * DOWNW;
  out[2] = hw * DOWNZ - hy * DOWNX;
  out[3] = hw * DOWNW - hy * DOWNY;
  return out;
}

export function makePredict() {
  const N = PRED_N;
  const x = new Float32Array(N), y = new Float32Array(N), z = new Float32Array(N);
  const vx = new Float32Array(N), vz = new Float32Array(N);
  const ry = new Float32Array(N), vr = new Float32Array(N);
  const up = new Float32Array(N);
  const ax = new Float32Array(N), ay = new Float32Array(N), az = new Float32Array(N);
  const ary = new Float32Array(N), aup = new Float32Array(N);
  const aqx = new Float32Array(N), aqy = new Float32Array(N), aqz = new Float32Array(N), aqw = new Float32Array(N);
  const hasAuth = new Uint8Array(N), hidden = new Uint8Array(N), frozen = new Uint8Array(N), live = new Uint8Array(N);
  const pushedAt = new Float64Array(N);
  const qtmp = [0, 0, 0, 1];
  const head = new Int16Array(GW * GH), next = new Int16Array(N);
  const palms = Array.from({ length: 18 }, () => ({ on: 0, x: 0, z: 0, tx: 0, tz: 0, sp: 0, placed: 0 }));
  let acc = 0, finger = 0, stir = 0, converge = 0, seeded = 0, nowMs = 0, hits = 0;
  let stirKeep = WINDS_PRED.slice();

  const cellOf = (px, pz) => {
    const cx = clamp(((px - G0) / CELL) | 0, 0, GW - 1);
    const cz = clamp(((pz - G0) / CELL) | 0, 0, GH - 1);
    return cz * GW + cx;
  };
  const rebuildGrid = () => {
    head.fill(-1);
    for (let i = 0; i < N; i++) {
      if (!live[i] || frozen[i]) { next[i] = -1; continue; }
      const c = cellOf(x[i], z[i]);
      next[i] = head[c]; head[c] = i;
    }
  };

  const loadPose = (P, i) => {
    const o = i * 7;
    x[i] = P[o]; y[i] = P[o + 1]; z[i] = P[o + 2];
    ry[i] = yawFromQuat(P[o + 3], P[o + 4], P[o + 5], P[o + 6]);
    up[i] = upFromQuat(P[o + 3], P[o + 5]) >= -0.15 ? 1 : -1;
    live[i] = P[o + 1] > 0.2 ? 1 : 0;
  };
  const writePose = (P, i) => {
    const o = i * 7;
    P[o] = x[i]; P[o + 1] = (hasAuth[i] && Math.abs(ay[i] - REST_Y) < 0.42 && Math.abs(aup[i]) >= 0.5) || Math.abs(y[i] - REST_Y) < 0.28 ? REST_Y : y[i]; P[o + 2] = z[i];
    quatFromYaw(ry[i], up[i], qtmp);
    P[o + 3] = qtmp[0]; P[o + 4] = qtmp[1]; P[o + 5] = qtmp[2]; P[o + 6] = qtmp[3];
  };

  const underPalm = i => {
    const RP = stir ? PRED_RP_STIR : PRED_RP, R2 = RP * RP;
    for (let p = 0; p < palms.length; p++) {
      const h = palms[p]; if (!h.on) continue;
      const dx = x[i] - h.x, dz = z[i] - h.z;
      if (dx * dx + dz * dz <= R2) return 1;
    }
    return 0;
  };
  const recentlyPushed = i => finger && (nowMs - pushedAt[i]) <= PRED_PUSH_MS;

  function applyPalms(h) {
    const RP = stir ? PRED_RP_STIR : PRED_RP, R2 = RP * RP;
    for (let p = 0; p < palms.length; p++) {
      const o = palms[p];
      if (!o.on) { o.placed = 0; o.sp = 0; continue; }
      if (!o.placed) { o.x = o.tx; o.z = o.tz; o.placed = 1; o.sp = 0; }
      const f = 1 - Math.exp(-28 * h);
      let dx = (o.tx - o.x) * f, dz = (o.tz - o.z) * f;
      const m = hypot2(dx, dz), cap = 128 * h;
      if (m > cap) { dx *= cap / m; dz *= cap / m; }
      o.x += dx; o.z += dz;
      const pvx = dx / h, pvz = dz / h, sp = hypot2(pvx, pvz);
      o.sp = sp;
      if (sp < 1.5) continue;
      for (let i = 0; i < N; i++) {
        if (!live[i] || frozen[i] || y[i] > 7) continue;
        const ddx = x[i] - o.x, ddz = z[i] - o.z, d2 = (ddx * ddx + ddz * ddz) / R2;
        if (d2 > 1) continue;
        const w = 1 - d2, k = Math.min(1, 19.5 * h * (0.35 + w));
        let ix = (pvx - vx[i]) * k, iz = (pvz - vz[i]) * k;
        const nx = vx[i] + ix, nz = vz[i] + iz, hs = hypot2(nx, nz), vmax = 68;
        if (hs > vmax) { const s = vmax / hs; ix = nx * s - vx[i]; iz = nz * s - vz[i]; }
        vx[i] += ix; vz[i] += iz;
        if (stir) {
          const l = hypot2(ddx, ddz) || 1, swirl = sp * 0.42;
          vx[i] += (-ddz / l) * swirl; vz[i] += (ddx / l) * swirl;
        }
        vr[i] += (ddx * pvz - ddz * pvx) * 0.00018;
        if (vr[i] > VR_MAX) vr[i] = VR_MAX; else if (vr[i] < -VR_MAX) vr[i] = -VR_MAX;
        pushedAt[i] = nowMs;
      }
    }
  }

  function collide() {
    rebuildGrid();
    const minD = RAD * 2, minD2 = minD * minD;
    for (let i = 0; i < N; i++) {
      if (!live[i] || frozen[i]) continue;
      const cx = clamp(((x[i] - G0) / CELL) | 0, 0, GW - 1);
      const cz = clamp(((z[i] - G0) / CELL) | 0, 0, GH - 1);
      for (let oz = -1; oz <= 1; oz++) {
        const gz = cz + oz; if (gz < 0 || gz >= GH) continue;
        for (let ox = -1; ox <= 1; ox++) {
          const gx = cx + ox; if (gx < 0 || gx >= GW) continue;
          for (let j = head[gz * GW + gx]; j >= 0; j = next[j]) {
            if (j <= i || frozen[j] || !live[j]) continue;
            let dx = x[j] - x[i], dz = z[j] - z[i], d2 = dx * dx + dz * dz;
            if (d2 >= minD2) continue;
            let d = Math.sqrt(d2);
            if (d < 1e-5) { dx = 0.01; dz = 0; d = 0.01; }
            const nx = dx / d, nz = dz / d, pen = minD - d;
            const wi = frozen[i] ? 0 : 1, wj = frozen[j] ? 0 : 1, ws = wi + wj || 1;
            x[i] -= nx * pen * (wi / ws); z[i] -= nz * pen * (wi / ws);
            x[j] += nx * pen * (wj / ws); z[j] += nz * pen * (wj / ws);
            const rvx = vx[j] - vx[i], rvz = vz[j] - vz[i], vn = rvx * nx + rvz * nz;
            if (vn < 0) {
              const imp = -(1 + REST) * vn / ws;
              vx[i] -= imp * nx * wi; vz[i] -= imp * nz * wi;
              vx[j] += imp * nx * wj; vz[j] += imp * nz * wj;
              const tx = -nz, tz = nx, vt = rvx * tx + rvz * tz, fr = clamp(vt * 0.18, -2.4, 2.4);
              vx[i] += fr * tx * wi; vz[i] += fr * tz * wi;
              vx[j] -= fr * tx * wj; vz[j] -= fr * tz * wj;
              vr[i] -= vt * 0.012; vr[j] += vt * 0.012;
              if (vr[i] > VR_MAX) vr[i] = VR_MAX; else if (vr[i] < -VR_MAX) vr[i] = -VR_MAX;
              if (vr[j] > VR_MAX) vr[j] = VR_MAX; else if (vr[j] < -VR_MAX) vr[j] = -VR_MAX;
              if (-vn > 9) hits++;
            }
          }
        }
      }
    }
  }

  function integrate(h) {
    const damp = Math.exp(-DAMP * h), adamp = Math.exp(-ADAMP * h);
    const lim = PRED_HALF - 4, ek = 420 * h;
    for (let i = 0; i < N; i++) {
      if (!live[i]) continue;
      if (frozen[i]) { vx[i] = 0; vz[i] = 0; vr[i] = 0; continue; }
      if (x[i] > lim) vx[i] -= (x[i] - lim) * ek;
      else if (x[i] < -lim) vx[i] += (-lim - x[i]) * ek;
      if (z[i] > lim) vz[i] -= (z[i] - lim) * ek;
      else if (z[i] < -lim) vz[i] += (-lim - z[i]) * ek;
      vx[i] *= damp; vz[i] *= damp; vr[i] *= adamp;
      if (vr[i] > VR_MAX) vr[i] = VR_MAX; else if (vr[i] < -VR_MAX) vr[i] = -VR_MAX;
      if (Math.abs(vr[i]) < 0.04 && !underPalm(i)) vr[i] = 0;
      const hs = hypot2(vx[i], vz[i]);
      if (hs > 78) { const s = 78 / hs; vx[i] *= s; vz[i] *= s; }
      x[i] += vx[i] * h; z[i] += vz[i] * h; ry[i] = wrapPi(ry[i] + vr[i] * h);
      if (x[i] > PRED_HALF + 1 || x[i] < -PRED_HALF - 1 || z[i] > PRED_HALF + 1 || z[i] < -PRED_HALF - 1) {
        x[i] = clamp(x[i], -32, 32); z[i] = clamp(z[i], -32, 32); vx[i] = 0; vz[i] = 0;
      }
      const wall = PRED_HALF - 0.35;
      if (x[i] > wall) { x[i] = wall; if (vx[i] > 0) vx[i] *= -0.28; }
      else if (x[i] < -wall) { x[i] = -wall; if (vx[i] < 0) vx[i] *= -0.28; }
      if (z[i] > wall) { z[i] = wall; if (vz[i] > 0) vz[i] *= -0.28; }
      else if (z[i] < -wall) { z[i] = -wall; if (vz[i] < 0) vz[i] *= -0.28; }
    }
  }

  function reconcile(h) {
    for (let i = 0; i < N; i++) {
      if (!live[i] || !hasAuth[i] || hidden[i]) continue;
      let rate = PRED_RATE_REMOTE;
      if (converge) rate = PRED_RATE_END;
      else if (!finger) rate = PRED_RATE_UP;
      else if (underPalm(i) || recentlyPushed(i)) rate = PRED_RATE_PALM;
      const dx = ax[i] - x[i], dz = az[i] - z[i];
      if (!converge && finger && (underPalm(i) || recentlyPushed(i))) {
        const along = dx * vx[i] + dz * vz[i];
        if (along < 0) rate *= 0.22;
      }
      const err = hypot2(dx, dz);
      if (!converge && err > 14 && !(finger && (underPalm(i) || recentlyPushed(i)))) rate = Math.max(rate, 14);
      const a = 1 - Math.exp(-rate * h);
      x[i] += dx * a; z[i] += dz * a;
      const grounded = Math.abs(ay[i] - REST_Y) < 0.42 && Math.abs(aup[i]) >= 0.5;
      if (grounded) y[i] = REST_Y;
      else y[i] += (ay[i] - y[i]) * Math.min(1, a * 1.15);
      const dyaw = wrapPi(ary[i] - ry[i]);
      ry[i] = wrapPi(ry[i] + dyaw * a);
      up[i] += (aup[i] - up[i]) * a;
      if (!converge) {
        vx[i] += dx * a * 0.35; vz[i] += dz * a * 0.35;
      } else {
        vx[i] *= 1 - a * 0.65; vz[i] *= 1 - a * 0.65; vr[i] *= 1 - a * 0.65;
      }
      if (grounded) y[i] = REST_Y;
      if (converge && err < 0.04 && Math.abs(dyaw) < 0.02) {
        x[i] = ax[i]; y[i] = grounded ? REST_Y : ay[i]; z[i] = az[i]; ry[i] = ary[i]; up[i] = aup[i];
        vx[i] = 0; vz[i] = 0; vr[i] = 0;
      }
    }
  }

  function markFrozen() {
    if (!stir) { frozen.fill(0); return; }
    for (let i = 0; i < N; i++) frozen[i] = stirKeep.includes(i) ? 0 : 1;
  }

  function tick(h) {
    markFrozen();
    applyPalms(h);
    integrate(h);
    collide();
    collide();
    reconcile(h);
  }

  const api = {
    x, y, z, vx, vz, ry, vr, up, live, frozen, hidden, hasAuth, palms,
    get seeded() { return seeded; },
    get hits() { return hits; },
    load(P) {
      for (let i = 0; i < N; i++) {
        loadPose(P, i);
        vx[i] = 0; vz[i] = 0; vr[i] = 0;
        ax[i] = x[i]; ay[i] = y[i]; az[i] = z[i]; ary[i] = ry[i]; aup[i] = up[i];
        hasAuth[i] = live[i]; hidden[i] = 0; frozen[i] = 0; pushedAt[i] = 0;
      }
      acc = 0; seeded = 1; hits = 0;
    },
    write(P) { for (let i = 0; i < N; i++) if (live[i]) writePose(P, i); return P; },
    setPalm(slot, tx, tz, on) {
      const o = palms[slot | 0]; if (!o) return;
      if (!on) { o.on = 0; o.placed = 0; o.sp = 0; return; }
      o.on = 1; o.tx = tx; o.tz = tz;
    },
    clearPalms() { for (let p = 0; p < palms.length; p++) { palms[p].on = 0; palms[p].placed = 0; palms[p].sp = 0; } },
    setFinger(on) { finger = on ? 1 : 0; },
    setStir(on) { stir = on ? 1 : 0; },
    setStirWinds(ids) { stirKeep = Array.isArray(ids) && ids.length ? ids.slice() : WINDS_PRED.slice(); },
    setConverge(on) { converge = on ? 1 : 0; },
    setNow(ms) { nowMs = ms; },
    setHidden(i, on) { hidden[i] = on ? 1 : 0; if (on) hasAuth[i] = 0; },
    setAuthPose(i, p) {
      if (!p) { hasAuth[i] = 0; return; }
      ax[i] = p[0]; ay[i] = p[1]; az[i] = p[2];
      aqx[i] = p[3]; aqy[i] = p[4]; aqz[i] = p[5]; aqw[i] = p[6];
      ary[i] = yawFromQuat(p[3], p[4], p[5], p[6]);
      aup[i] = upFromQuat(p[3], p[5]) >= -0.15 ? 1 : -1;
      hasAuth[i] = 1; hidden[i] = 0;
      if (!live[i] && p[1] > 0.2) { loadPoseFromAuth(i); live[i] = 1; }
    },
    setAuth(P, hide) {
      for (let i = 0; i < N; i++) {
        const o = i * 7;
        if (hide && hide[i]) { hidden[i] = 1; hasAuth[i] = 0; continue; }
        hidden[i] = 0;
        if (P[o + 1] <= 0.2) { live[i] = 0; hasAuth[i] = 0; continue; }
        ax[i] = P[o]; ay[i] = P[o + 1]; az[i] = P[o + 2];
        ary[i] = yawFromQuat(P[o + 3], P[o + 4], P[o + 5], P[o + 6]);
        aup[i] = upFromQuat(P[o + 3], P[o + 5]) >= -0.15 ? 1 : -1;
        hasAuth[i] = 1;
        if (!live[i]) { loadPose(P, i); vx[i] = vz[i] = vr[i] = 0; }
      }
    },
    step(dt) {
      dt = clamp(dt, 0, 0.05);
      acc = Math.min(acc + dt, 0.05);
      let n = 0;
      while (acc >= PRED_DT && n < 3) { tick(PRED_DT); acc -= PRED_DT; n++; }
      if (!n && dt > 0) tick(Math.min(dt, PRED_DT));
      return n;
    },
    tick
  };

  function loadPoseFromAuth(i) {
    x[i] = ax[i]; y[i] = ay[i]; z[i] = az[i]; ry[i] = ary[i]; up[i] = aup[i];
    vx[i] = 0; vz[i] = 0; vr[i] = 0;
  }

  return api;
}

export function benchPredict(steps = 180) {
  const pred = makePredict();
  const P = new Float32Array(PRED_N * 7);
  for (let i = 0; i < PRED_N; i++) {
    const b = Math.floor(i / 36), n = i % 36, c = n % 4;
    const col = 2 * (n >> 2) + (c & 1), row = 2 * b + (c >> 1);
    P.set([(col - 8.5) * 2.95, PRED_TH / 2, (row - 3.5) * 3.95, 0, 0, 0, 1], i * 7);
  }
  pred.load(P);
  pred.setAuth(P);
  pred.setFinger(1);
  pred.setPalm(0, 0, 0, 1);
  for (let i = 0; i < 20; i++) { pred.setPalm(0, Math.sin(i / 4) * 12, Math.cos(i / 5) * 10, 1); pred.step(PRED_DT); }
  const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  for (let i = 0; i < steps; i++) {
    pred.setNow(t0 + i * 16);
    pred.setPalm(0, Math.sin(i / 7) * 14, Math.cos(i / 6) * 12, 1);
    pred.step(PRED_DT);
  }
  const t1 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  return { ms: (t1 - t0) / steps, total: t1 - t0, steps };
}
