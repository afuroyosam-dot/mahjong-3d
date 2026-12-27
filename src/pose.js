/* 洗牌牌位：緊湊二進位關鍵幀／差分幀。代號仍是防作弊臨時代號，不是真實牌號。 */
export const POSE_MAGIC0 = 0x4d, POSE_MAGIC1 = 0x4a, POSE_VER = 1;
export const POSE_KEY = 1, POSE_DELTA = 2;
export const POSE_F_POSE = 1, POSE_F_HIDE = 2, POSE_F_GATHER = 4, POSE_F_KIND = 8, POSE_F_CLEAR = 16;
export const POS_SCALE = 100, QUAT_SCALE = 32767;
export const POSE_POS_EPS = 0.035, POSE_QUAT_EPS = 0.012;

const N = 144;
const KEY_MAX = 12 + N * 20;
const DELTA_MAX = 12 + N * 18;

export function poseStreaming(ph) {
  return ph === 1 || ph === 2 || ph === 3 || ph === 5 || ph === 6 || ph === 7 || ph === 8 || ph === 9 || ph === 11 || ph === 12 || ph === 13 || ph === 14;
}

const clampi = (v, a, b) => v < a ? a : v > b ? b : v;
export const qPos = v => clampi(Math.round(v * POS_SCALE), -32767, 32767);
export const qQuat = v => clampi(Math.round(v * QUAT_SCALE), -32767, 32767);
export const uPos = v => v / POS_SCALE;
export const uQuat = v => v / QUAT_SCALE;

export function writePose(view, o, p, qo) {
  view.setInt16(o, qPos(p[0]), true);
  view.setInt16(o + 2, qPos(p[1]), true);
  view.setInt16(o + 4, qPos(p[2]), true);
  view.setInt16(o + 6, qQuat(p[3]), true);
  view.setInt16(o + 8, qQuat(p[4]), true);
  view.setInt16(o + 10, qQuat(p[5]), true);
  view.setInt16(o + 12, qQuat(p[6]), true);
  if (qo) {
    qo[0] = view.getInt16(o, true); qo[1] = view.getInt16(o + 2, true); qo[2] = view.getInt16(o + 4, true);
    qo[3] = view.getInt16(o + 6, true); qo[4] = view.getInt16(o + 8, true); qo[5] = view.getInt16(o + 10, true); qo[6] = view.getInt16(o + 12, true);
  }
  return o + 14;
}

export function readPose(view, o, out) {
  out[0] = uPos(view.getInt16(o, true));
  out[1] = uPos(view.getInt16(o + 2, true));
  out[2] = uPos(view.getInt16(o + 4, true));
  out[3] = uQuat(view.getInt16(o + 6, true));
  out[4] = uQuat(view.getInt16(o + 8, true));
  out[5] = uQuat(view.getInt16(o + 10, true));
  out[6] = uQuat(view.getInt16(o + 12, true));
  return o + 14;
}

export function poseMoved(P, i, lastQ) {
  const o = i * 7, b = i * 7;
  if (!lastQ) return true;
  if (Math.abs(qPos(P[o]) - lastQ[b]) > POSE_POS_EPS * POS_SCALE) return true;
  if (Math.abs(qPos(P[o + 1]) - lastQ[b + 1]) > POSE_POS_EPS * POS_SCALE) return true;
  if (Math.abs(qPos(P[o + 2]) - lastQ[b + 2]) > POSE_POS_EPS * POS_SCALE) return true;
  for (let k = 3; k < 7; k++) if (Math.abs(qQuat(P[o + k]) - lastQ[b + k]) > POSE_QUAT_EPS * QUAT_SCALE) return true;
  return false;
}

function header(view, type, seq, ph, flags) {
  view.setUint8(0, POSE_MAGIC0); view.setUint8(1, POSE_MAGIC1); view.setUint8(2, POSE_VER);
  view.setUint8(3, type); view.setUint16(4, seq & 65535, true); view.setUint8(6, ph & 255); view.setUint8(7, flags & 255);
}

export function encodeKeyframe(slots, seq, ph, flags, buf) {
  const out = buf || new Uint8Array(KEY_MAX);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  header(view, POSE_KEY, seq, ph, flags);
  const n = Math.min(N, slots.length);
  view.setUint8(8, n);
  let o = 9;
  for (let s = 0; s < n; s++) {
    const t = slots[s];
    view.setUint16(o, t.id & 65535, true); o += 2;
    let f = 0;
    if (t.p) f |= POSE_F_POSE;
    if (t.o) f |= POSE_F_HIDE;
    if (t.g) f |= POSE_F_GATHER;
    if (t.k !== undefined && t.k !== null && t.k >= 0) f |= POSE_F_KIND;
    view.setUint8(o++, f);
    if (f & POSE_F_KIND) view.setUint8(o++, t.k & 255);
    if (f & POSE_F_POSE) o = writePose(view, o, t.p);
  }
  return out.subarray(0, o);
}

export function encodeDelta(changes, seq, ph, flags, buf, count) {
  const out = buf || new Uint8Array(DELTA_MAX);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  header(view, POSE_DELTA, seq, ph, flags);
  const n = Math.min(255, count ?? changes.length);
  view.setUint8(8, n);
  let o = 9;
  for (let i = 0; i < n; i++) {
    const t = changes[i];
    view.setUint8(o++, t.slot & 255);
    let f = 0;
    if (t.p) f |= POSE_F_POSE;
    if (t.o) f |= POSE_F_HIDE;
    if (t.g) f |= POSE_F_GATHER;
    if (t.k !== undefined && t.k !== null && t.k >= 0) f |= POSE_F_KIND;
    else if (t.c) f |= POSE_F_CLEAR;
    view.setUint8(o++, f);
    if (f & POSE_F_KIND) view.setUint8(o++, t.k & 255);
    if (f & POSE_F_POSE) o = writePose(view, o, t.p);
  }
  return out.subarray(0, o);
}

export function decodePose(data) {
  const u8 = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (u8.byteLength < 9 || u8[0] !== POSE_MAGIC0 || u8[1] !== POSE_MAGIC1 || u8[2] !== POSE_VER) return null;
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const type = u8[3], seq = view.getUint16(4, true), ph = u8[6], flags = u8[7], n = u8[8];
  let o = 9;
  const pose = [0, 0, 0, 0, 0, 0, 1];
  if (type === POSE_KEY) {
    const slots = [];
    for (let s = 0; s < n; s++) {
      if (o + 3 > u8.byteLength) return null;
      const id = view.getUint16(o, true); o += 2;
      const f = u8[o++];
      const rec = { id, slot: s };
      if (f & POSE_F_KIND) rec.k = u8[o++];
      if (f & POSE_F_HIDE) rec.o = 1;
      if (f & POSE_F_GATHER) rec.g = 1;
      if (f & POSE_F_POSE) { o = readPose(view, o, pose); rec.p = pose.slice(); }
      slots.push(rec);
    }
    return { type, seq, ph, flags, key: true, slots };
  }
  if (type === POSE_DELTA) {
    const changes = [];
    for (let i = 0; i < n; i++) {
      if (o + 2 > u8.byteLength) return null;
      const slot = u8[o++], f = u8[o++];
      const rec = { slot };
      if (f & POSE_F_KIND) rec.k = u8[o++];
      if (f & POSE_F_CLEAR) rec.c = 1;
      if (f & POSE_F_HIDE) rec.o = 1;
      if (f & POSE_F_GATHER) rec.g = 1;
      if (f & POSE_F_POSE) { o = readPose(view, o, pose); rec.p = pose.slice(); }
      changes.push(rec);
    }
    return { type, seq, ph, flags, key: false, changes };
  }
  return null;
}

export function makePoseBuf() {
  return { key: new Uint8Array(KEY_MAX), delta: new Uint8Array(DELTA_MAX) };
}
