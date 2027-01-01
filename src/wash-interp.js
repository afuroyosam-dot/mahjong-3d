/* 洗牌畫面：只內插伺服器快照，不做客戶端物理、checksum 或回滾。 */
const WASH_INTERP_N = 144;
const WASH_INTERP_DELAY = 88;
const WASH_INTERP_DELAY_MIN = 64;
const WASH_INTERP_DELAY_MAX = 136;
const WASH_INTERP_RING = 32;
const WASH_POSE_SCALE = 50;
const WASH_YAW_MOD = 1024;

function lerpAngle(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function washYawToRad(yaw) {
  return ((yaw % WASH_YAW_MOD) + WASH_YAW_MOD) % WASH_YAW_MOD / WASH_YAW_MOD * Math.PI * 2;
}

function washRadToYaw(rad) {
  let a = rad / (Math.PI * 2) * WASH_YAW_MOD;
  a = ((a % WASH_YAW_MOD) + WASH_YAW_MOD) % WASH_YAW_MOD;
  return a;
}

function packWashPose(P, face, yaw, ids) {
  const p = new Array(WASH_INTERP_N * 4);
  for (let i = 0; i < WASH_INTERP_N; i++) {
    const o = i * 7, k = i * 4;
    p[k] = Math.round(P[o] * WASH_POSE_SCALE);
    p[k + 1] = Math.round(P[o + 2] * WASH_POSE_SCALE);
    p[k + 2] = yaw ? (yaw[i] | 0) : Math.round(washRadToYaw(Math.atan2(2 * (P[o + 6] * P[o + 4] + P[o + 3] * P[o + 5]), 1 - 2 * (P[o + 3] * P[o + 3] + P[o + 4] * P[o + 4]))));
    p[k + 3] = face && face[i] > 0 ? 1 : 0;
  }
  return { p, ids: ids ? Array.from(ids) : null };
}

function unpackWashTile(p, i) {
  const k = i * 4;
  return {
    x: p[k] / WASH_POSE_SCALE,
    z: p[k + 1] / WASH_POSE_SCALE,
    yaw: p[k + 2] | 0,
    up: p[k + 3] ? 1 : 0
  };
}

function washPoseToShown(tile, out, o) {
  const yaw = washYawToRad(tile.yaw);
  const s = Math.sin(yaw / 2), c = Math.cos(yaw / 2);
  out[o] = tile.x;
  out[o + 1] = 1;
  out[o + 2] = tile.z;
  if (tile.up) { out[o + 3] = 0; out[o + 4] = s; out[o + 5] = 0; out[o + 6] = c; }
  else { out[o + 3] = s; out[o + 4] = 0; out[o + 5] = c; out[o + 6] = 0; }
}

function makeWashInterp() {
  const snaps = [];
  let delay = WASH_INTERP_DELAY;
  let offset = null;
  let lastLocal = 0;
  let lastRender = 0;
  let lastSampleLocal = 0;
  let hold = 0;
  const lastOut = Array.from({ length: WASH_INTERP_N }, () => ({ x: 0, z: 0, yaw: 0, up: 0, id: 0 }));
  let haveOut = 0;
  const gaps = [];
  return {
    snaps, get delay() { return delay; }, get hold() { return hold; },
    clear() { snaps.length = 0; offset = null; lastLocal = 0; lastRender = 0; lastSampleLocal = 0; hold = 0; haveOut = 0; gaps.length = 0; delay = WASH_INTERP_DELAY; },
    push(snap, localNow) {
      if (!snap || !snap.p || snap.p.length < WASH_INTERP_N * 4) return false;
      const ts = +snap.ts;
      if (!Number.isFinite(ts)) return false;
      if (snaps.length && ts + 0.01 < snaps[snaps.length - 1].ts) return false;
      if (snaps.length && Math.abs(ts - snaps[snaps.length - 1].ts) < 0.4) snaps.pop();
      snaps.push({
        ts, tk: snap.tk | 0, p: snap.p.slice ? snap.p.slice() : snap.p,
        ids: snap.ids ? snap.ids.slice() : null,
        fk: snap.fk ? snap.fk.slice() : null,
        rev: Array.isArray(snap.rev) ? snap.rev : [],
        auto: snap.auto | 0, gen: snap.gen | 0, seed: snap.seed >>> 0
      });
      while (snaps.length > WASH_INTERP_RING && (!lastRender || snaps[1].ts < lastRender - 40)) snaps.shift();
      while (snaps.length > WASH_INTERP_RING + 8) snaps.shift();
      if (localNow != null) {
        const sample = localNow - ts;
        offset = offset == null ? sample : Math.min(offset * 0.92 + sample * 0.08, Math.min(offset, sample) + 18);
        if (lastLocal) {
          gaps.push(localNow - lastLocal);
          if (gaps.length > 16) gaps.shift();
          const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
          let mx = 0; for (const g of gaps) if (g > mx) mx = g;
          delay = Math.max(WASH_INTERP_DELAY_MIN, Math.min(WASH_INTERP_DELAY_MAX, WASH_INTERP_DELAY + Math.max(0, mx - avg) * 0.55));
        }
        lastLocal = localNow;
      }
      return true;
    },
    serverNow(localNow) {
      if (offset == null) return snaps.length ? snaps[snaps.length - 1].ts : 0;
      return localNow - offset;
    },
    sample(localNow, outTiles) {
      if (!snaps.length) return null;
      const newest = snaps[snaps.length - 1], oldest = snaps[0];
      const dt = lastSampleLocal ? Math.max(0, localNow - lastSampleLocal) : 16;
      lastSampleLocal = localNow;
      let renderTime = lastRender ? lastRender + Math.min(48, Math.max(8, dt)) : this.serverNow(localNow) - delay;
      const target = this.serverNow(localNow) - delay;
      if (lastRender && target > renderTime) renderTime += Math.min(18, target - renderTime);
      if (renderTime < oldest.ts) renderTime = oldest.ts;
      hold = 0;
      if (renderTime >= newest.ts) {
        hold = 1;
        renderTime = newest.ts;
      }
      if (lastRender && renderTime < lastRender) renderTime = lastRender;
      lastRender = renderTime;
      let a = oldest, b = newest, alpha = 0;
      if (snaps.length === 1 || renderTime <= oldest.ts) { a = b = oldest; alpha = 0; }
      else if (renderTime >= newest.ts) { a = b = newest; alpha = 0; }
      else {
        for (let i = 0; i < snaps.length - 1; i++) {
          if (renderTime >= snaps[i].ts && renderTime <= snaps[i + 1].ts) {
            a = snaps[i]; b = snaps[i + 1];
            const span = Math.max(1, b.ts - a.ts);
            alpha = Math.max(0, Math.min(1, (renderTime - a.ts) / span));
            break;
          }
        }
      }
      const tiles = outTiles || Array.from({ length: WASH_INTERP_N }, () => ({ x: 0, z: 0, yaw: 0, up: 0 }));
      for (let i = 0; i < WASH_INTERP_N; i++) {
        const A = unpackWashTile(a.p, i), B = unpackWashTile(b.p, i);
        const t = tiles[i] || (tiles[i] = { x: 0, z: 0, yaw: 0, up: 0 });
        t.x = A.x + (B.x - A.x) * alpha;
        t.z = A.z + (B.z - A.z) * alpha;
        t.yaw = washRadToYaw(lerpAngle(washYawToRad(A.yaw), washYawToRad(B.yaw), alpha));
        const src = alpha < 0.5 ? a : b;
        t.up = (src.p[i * 4 + 3] ? 1 : 0);
        t.id = (src.ids && src.ids[i]) || (b.ids && b.ids[i]) || (a.ids && a.ids[i]) || 0;
        t.kind = src.fk && src.fk[i] >= 0 ? src.fk[i] : (t.up && b.fk && b.fk[i] >= 0 ? b.fk[i] : (t.up && a.fk && a.fk[i] >= 0 ? a.fk[i] : -1));
        if (haveOut) {
          const jump = Math.hypot(t.x - lastOut[i].x, t.z - lastOut[i].z);
          if (jump > 3.2) {
            const ease = Math.min(1, Math.max(0.16, dt / 95));
            t.x = lastOut[i].x + (t.x - lastOut[i].x) * ease;
            t.z = lastOut[i].z + (t.z - lastOut[i].z) * ease;
            t.yaw = washRadToYaw(lerpAngle(washYawToRad(lastOut[i].yaw), washYawToRad(t.yaw), ease));
          }
        }
        lastOut[i].x = t.x; lastOut[i].z = t.z; lastOut[i].yaw = t.yaw; lastOut[i].up = t.up; lastOut[i].id = t.id;
      }
      haveOut = 1;
      return { tiles, renderTime, alpha, hold, delay, rev: newest.rev, ids: newest.ids, fk: newest.fk, auto: newest.auto, gen: newest.gen, tk: newest.tk };
    }
  };
}

function washInterpMotion(samples) {
  let teleport = 0, back = 0, swap = 0;
  for (let i = 1; i < samples.length; i++) {
    const prev = samples[i - 1], cur = samples[i];
    for (let k = 0; k < WASH_INTERP_N; k++) {
      const d = Math.hypot(cur[k].x - prev[k].x, cur[k].z - prev[k].z);
      if (d > 4.2) teleport++;
    }
  }
  for (let i = 2; i < samples.length; i++) {
    for (let k = 0; k < WASH_INTERP_N; k++) {
      const a = samples[i - 2][k], b = samples[i - 1][k], c = samples[i][k];
      const d1x = b.x - a.x, d1z = b.z - a.z, d2x = c.x - b.x, d2z = c.z - b.z;
      const m1 = Math.hypot(d1x, d1z), m2 = Math.hypot(d2x, d2z);
      if (m1 > 0.12 && m2 > 0.12 && d1x * d2x + d1z * d2z < -0.02) back++;
    }
  }
  if (samples.length >= 2) {
    const a = samples[0], b = samples[samples.length - 1];
    const used = new Uint8Array(WASH_INTERP_N);
    for (let i = 0; i < WASH_INTERP_N; i++) {
      let best = -1, bd = 1e9;
      for (let j = 0; j < WASH_INTERP_N; j++) {
        if (used[j]) continue;
        const d = Math.hypot(a[i].x - b[j].x, a[i].z - b[j].z);
        if (d < bd) { bd = d; best = j; }
      }
      if (best >= 0) used[best] = 1;
      if (best !== i && bd < 1.2) swap++;
    }
  }
  return { teleport, back, swap };
}
