/* 本機手牌視覺排序：只改自己看到的排列，不改伺服器牌序、牌號，也不影響別人看到的桌面。 */
function stdHandOrder(ids, kindOfId, tieOfId) {
  const tie = typeof tieOfId === 'function' ? tieOfId : (id => id);
  return (ids || []).slice().sort((a, b) => (kindOfId(a) - kindOfId(b)) || (tie(a) - tie(b)) || (a - b));
}
function autoSortedHand(ids, drawn, kindOfId, tieOfId) {
  const list = Array.isArray(ids) ? ids.slice() : [];
  if (drawn != null && drawn >= 0 && list.includes(drawn)) {
    return [...stdHandOrder(list.filter(id => id !== drawn), kindOfId, tieOfId), drawn];
  }
  return stdHandOrder(list, kindOfId, tieOfId);
}
function handAutoSignature(ids, drawn, kindOfId) {
  return (ids || []).map(id => (kindOfId ? kindOfId(id) : 0)).slice().sort((a, b) => a - b).join(',') + '#' + (drawn == null ? -1 : drawn) + '#' + (ids || []).length;
}
function syncHandOrder(prev, ids, opt) {
  const list = Array.isArray(ids) ? ids.slice() : [];
  if (!list.length) return [];
  const kindOfId = opt && opt.kindOfId || (() => 0);
  if (!opt || opt.reset || !prev || !prev.length) return stdHandOrder(list, kindOfId);
  const live = new Set(list), keep = prev.filter(id => live.has(id)), seen = new Set(keep);
  const added = list.filter(id => !seen.has(id)), drawn = opt.drawn;
  if (drawn != null && added.includes(drawn)) return [...keep, ...added.filter(id => id !== drawn), drawn];
  return [...keep, ...added];
}
function moveHandTile(order, id, to) {
  const next = (order || []).slice(), i = next.indexOf(id);
  if (i < 0) return next;
  next.splice(i, 1);
  next.splice(Math.max(0, Math.min(next.length, to | 0)), 0, id);
  return next;
}
function slotFromU(u, slots) {
  if (!slots || !slots.length) return 0;
  let best = 0, bd = 1e9;
  for (let i = 0; i < slots.length; i++) { const d = Math.abs(slots[i] - u); if (d < bd) { bd = d; best = i; } }
  return best;
}
function handDragKind(dx, dyUp, moved, autoSort) {
  if (!moved) return 'tap';
  const ax = Math.abs(dx), ay = Math.abs(dyUp);
  if (autoSort) return (dyUp < -12 && ay >= ax) ? 'other' : 'up';
  if (dyUp > 10 && dyUp > ax * 0.72) return 'up';
  if (ax > ay * 1.4 && dyUp < 16) return 'horiz';
  if (dyUp > 0) return 'up';
  return ax >= ay ? 'horiz' : 'other';
}
function handAreaHit(b) { return b >= 0; }
function handTileDist(dx, dy) { return Math.hypot(dx, dy); }
function handTileHit(dist, mobile) { return dist <= (mobile ? 78 : 68); }
function handPoseSignature(ids, kindOfId) {
  return (ids || []).map(id => id + ':' + (kindOfId ? kindOfId(id) : 0)).join(',');
}
function handTileFlying(o, y, oHand) {
  oHand = oHand == null ? 33.35 : oHand;
  return o < oHand - 3.6 || y > 3.55 || y < 1.52;
}
function handKeepFlight(o, y, oHand) {
  return handTileFlying(o, y, oHand) && handApproach(o, y, oHand) < 0.98;
}
function handApproach(o, y, oHand) {
  oHand = oHand == null ? 33.35 : oHand;
  const depth = Math.max(0, Math.min(1, (o - (oHand - 10)) / 10));
  const height = y > 3.55 ? Math.max(0, 1 - (y - 3.55) / 3.2) : 1;
  return Math.max(0, Math.min(1, depth * height));
}
function lerpHandValue(cur, target, dt, rate) {
  if (!Number.isFinite(cur)) return target;
  const k = 1 - Math.exp(-Math.max(0, rate || 14) * Math.max(0, Math.min(0.05, dt || 0)));
  const next = cur + (target - cur) * k;
  return Math.abs(target - next) < 0.012 ? target : next;
}
function viewportChanged(prevW, prevH, nextW, nextH, eps) {
  eps = eps == null ? 10 : eps;
  return Math.abs((nextW || 0) - (prevW || 0)) >= eps || Math.abs((nextH || 0) - (prevH || 0)) >= eps;
}
function pinRestingTiles(shown, target, insts, eps) {
  eps = eps == null ? 0.14 : eps;
  let n = 0;
  for (const i of insts || []) {
    const o = i * 7;
    const d = Math.hypot(shown[o] - target[o], shown[o + 1] - target[o + 1], shown[o + 2] - target[o + 2]);
    if (d <= eps) {
      shown[o] = target[o]; shown[o + 1] = target[o + 1]; shown[o + 2] = target[o + 2];
      shown[o + 3] = target[o + 3]; shown[o + 4] = target[o + 4]; shown[o + 5] = target[o + 5]; shown[o + 6] = target[o + 6];
      n++;
    }
  }
  return n;
}
function handSwipeDiscard(opt) {
  const o = opt || {};
  if (!o.moved) return !!(o.was && o.tap !== false);
  if (o.mode === 'horiz') return false;
  const up = o.mode === 'up' || (!o.mode && o.moved);
  if (!up) return false;
  return (o.upPx >= 34) || (o.out < 31) || (o.fwd > 22);
}
