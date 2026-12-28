/* 本機手牌視覺排序：只改自己看到的排列，不改伺服器牌序、牌號，也不影響別人看到的桌面。 */
function stdHandOrder(ids, kindOfId) {
  return (ids || []).slice().sort((a, b) => (kindOfId(a) - kindOfId(b)) || (a - b));
}
function autoSortedHand(ids, drawn, kindOfId) {
  const list = Array.isArray(ids) ? ids.slice() : [];
  if (drawn != null && drawn >= 0 && list.includes(drawn)) {
    return [...stdHandOrder(list.filter(id => id !== drawn), kindOfId), drawn];
  }
  return stdHandOrder(list, kindOfId);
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
