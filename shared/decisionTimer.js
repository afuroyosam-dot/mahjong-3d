/* 決策倒數：伺服器與瀏覽器共用的進度計算。出現前半段隱藏，後半段從滿格扣到空。 */

export const DECISION_HALF = 0.5;
export const DECISION_URGENT = 0.25;

export function dtClamp(v, a, b) {
  const n = Number(v);
  if (!Number.isFinite(n)) return a;
  return Math.max(a, Math.min(b, n));
}

export function remainingMs(timer, serverNow) {
  if (!timer || !Number.isFinite(timer.deadlineAt) || !Number.isFinite(serverNow)) return 0;
  return Math.max(0, timer.deadlineAt - serverNow);
}

export function elapsedMs(timer, serverNow) {
  if (!timer || !Number.isFinite(timer.totalMs) || timer.totalMs <= 0) return 0;
  return dtClamp(timer.totalMs - remainingMs(timer, serverNow), 0, timer.totalMs);
}

/* 已過時間 <= 50%：隱藏。超過一半後，用剩餘時間佔後半段的比例，從 1 扣到 0。 */
export function barFillRatio(remaining, totalMs) {
  if (!(totalMs > 0) || !Number.isFinite(remaining)) return null;
  const left = dtClamp(remaining, 0, totalMs);
  const elapsed = totalMs - left;
  if (elapsed <= totalMs * DECISION_HALF) return null;
  return dtClamp(left / (totalMs * DECISION_HALF), 0, 1);
}

export function barColor(fill) {
  const f = dtClamp(fill, 0, 1);
  if (f >= DECISION_URGENT) return '#ffd86b';
  const t = 1 - f / DECISION_URGENT;
  const lerp = (a, b) => Math.round(a + (b - a) * t);
  const gold = [255, 216, 107], coral = [255, 90, 74];
  return `rgb(${lerp(gold[0], coral[0])},${lerp(gold[1], coral[1])},${lerp(gold[2], coral[2])})`;
}

export function decisionBarView(timer, serverNow) {
  const seats = Array.isArray(timer?.seats) ? timer.seats.filter(s => s >= 0 && s < 4) : [];
  const totalMs = timer?.totalMs;
  if (!seats.length || !(totalMs > 0)) {
    return { visible: false, fill: 0, seats: [], color: '#ffd86b', remainingMs: 0, elapsedMs: 0 };
  }
  const left = remainingMs(timer, serverNow);
  const elapsed = elapsedMs(timer, serverNow);
  const fill = barFillRatio(left, totalMs);
  if (fill == null) {
    return { visible: false, fill: 1, seats, color: barColor(1), remainingMs: left, elapsedMs: elapsed };
  }
  return { visible: true, fill, seats, color: barColor(fill), remainingMs: left, elapsedMs: elapsed };
}

export function estimateServerNow(serverNow, receivedAt, localNow) {
  if (!Number.isFinite(serverNow) || !Number.isFinite(receivedAt) || !Number.isFinite(localNow)) return serverNow;
  return serverNow + Math.max(0, localNow - receivedAt);
}
