/* 台灣 16 張聽牌：只看自己的手牌與桌上公開牌，不算牌牆、不算別人蓋著的手牌。
   胡牌判定沿用規則引擎的 wins／shanten（五組面子＋一對眼，0–5 組副露）。花牌不列入計算。 */
function tingKindOf(id) {
  if (id == null || id < 0) return -1;
  if (typeof kindOf === 'function') return kindOf(id);
  return id < 136 ? id >> 2 : 34 + id - 136;
}
function tingMeldNeed(melds) {
  const n = typeof melds === 'number' ? melds : (Array.isArray(melds) ? melds.length : 0);
  return 5 - n;
}
function tingCounts(ids) {
  const c = Array(34).fill(0);
  for (const i of ids || []) {
    const k = tingKindOf(i);
    if (k >= 0 && k < 34) c[k]++;
  }
  return c;
}
function tingCanHu(c, need) {
  if (need < 0) return false;
  if (typeof wins === 'function') return wins(c, need);
  if (typeof shanten === 'function') return shanten(c, need) === -1;
  throw new Error('tingHelper 需要規則引擎的 wins／shanten');
}
function tingTileName(k) {
  if (k < 0 || k > 33) return '';
  if (k < 9) return '一二三四五六七八九'[k] + '萬';
  if (k < 18) return '一二三四五六七八九'[k - 9] + '筒';
  if (k < 27) return '一二三四五六七八九'[k - 18] + '條';
  return '東南西北中發白'[k - 27];
}
function remainingOf(kind, seen) {
  const n = Array.isArray(seen) ? (seen[kind] || 0) : 0;
  return Math.max(0, 4 - n);
}
function addCounts(a, b) {
  const c = Array(34).fill(0);
  for (let k = 0; k < 34; k++) c[k] = (a?.[k] || 0) + (b?.[k] || 0);
  return c;
}
/* 公開可見張數：四家亮出的副露（別人的暗槓不算）＋牌河。不含自己手牌、不含牌牆、不含別人蓋牌。 */
function publicSeenCounts(E, seat) {
  const c = Array(34).fill(0);
  const add = id => { const k = tingKindOf(id); if (k >= 0 && k < 34) c[k]++; };
  for (const id of E?.d || []) add(id);
  if (E?.l >= 0 && !(E.d || []).includes(E.l)) add(E.l);
  for (let s = 0; s < 4; s++) {
    for (const m of E?.m?.[s] || []) {
      if (m.t === 'a' && s !== seat) continue;
      for (const id of m.i || []) add(id);
    }
  }
  return c;
}
function localSeenCounts(E, seat) {
  return addCounts(tingCounts(E?.h?.[seat] || []), publicSeenCounts(E, seat));
}
function findTenpaiWaits(hand16, melds) {
  const c = tingCounts(hand16), need = tingMeldNeed(melds), w = [];
  if (need < 0) return w;
  for (let k = 0; k < 34; k++) {
    if (c[k] >= 4) continue;
    c[k]++;
    if (tingCanHu(c, need)) w.push(k);
    c[k]--;
  }
  return w;
}
function waitsWithRemaining(waitKinds, seen) {
  return (waitKinds || []).map(kind => ({ kind, remaining: remainingOf(kind, seen) }));
}
function findDiscardToTing(hand17, melds, publicCounts) {
  const hand = (hand17 || []).filter(id => { const k = tingKindOf(id); return k >= 0 && k < 34; });
  const pub = publicCounts || Array(34).fill(0);
  const seen = addCounts(tingCounts(hand), pub);
  const tried = new Set(), out = {};
  for (const id of hand) {
    const dk = tingKindOf(id);
    if (tried.has(dk)) continue;
    tried.add(dk);
    const rest = [];
    let removed = false;
    for (const x of hand) {
      if (!removed && tingKindOf(x) === dk) { removed = true; continue; }
      rest.push(x);
    }
    const kinds = findTenpaiWaits(rest, melds);
    if (!kinds.length) continue;
    const waits = waitsWithRemaining(kinds, seen);
    out[dk] = { waits, totalRemaining: waits.reduce((a, w) => a + w.remaining, 0) };
  }
  return out;
}
function discardTingEntries(map) {
  return Object.keys(map || {}).map(k => +k).sort((a, b) => a - b).map(discardKind => ({ discardKind, ...map[discardKind] }));
}
function formatWaitList(waits) {
  return (waits || []).map(w => tingTileName(w.kind) + (w.remaining != null ? '×' + w.remaining : '')).join('、');
}
function formatDiscardTingHint(discardKind, info) {
  const waits = info?.waits || [];
  const names = waits.map(w => tingTileName(w.kind)).join('、');
  return `打 ${tingTileName(discardKind)} → 聽 ${names}（共 ${info?.totalRemaining ?? 0} 張）`;
}
function formatTenpaiSummary(waits) {
  const list = waits || [];
  const total = list.reduce((a, w) => a + (w.remaining || 0), 0);
  if (!list.length) return '';
  return `聽 ${formatWaitList(list)}（共 ${total} 張）`;
}
function standingTileCount(hand, melds) {
  return tingCounts(hand).reduce((a, b) => a + b, 0) + 3 * (Array.isArray(melds) ? melds.length : 0);
}
function isStandingTenpai(hand, melds) {
  return standingTileCount(hand, melds) === 16 && findTenpaiWaits(hand, melds).length > 0;
}
/* 自動等胡決策：純函式，方便測試。回傳 stop／discard-drawn／pass／null */
function autoWaitDecision(opt) {
  const o = opt || {};
  if (!o.on) return null;
  const phase = o.phase, options = o.options || {};
  if (phase === 'hua' || o.isFlower) return { type: 'flower' };
  if (phase === 'act') {
    if (options.hu) return { type: 'stop', reason: 'zimo' };
    if (o.myTurn) return { type: 'discard-drawn' };
    return null;
  }
  if (phase === 'claim' || phase === 'rob') {
    if (options.hu) return { type: 'stop', reason: 'hu' };
    if (options.pon || options.chi || options.kan || (options.kong && options.kong.length)) return { type: 'pass' };
    return null;
  }
  return null;
}
function tingDockVisible(standingTenpai, roundOver) {
  return !!standingTenpai && !roundOver;
}
function nextAutoWaitOn(prevOn, sessionAlive, roundOver) {
  if (roundOver || !sessionAlive) return false;
  return !!prevOn;
}
function discardDrawnKeepsTenpai(hand17, drawnId, melds) {
  const hand = (hand17 || []).slice();
  const i = drawnId >= 0 ? hand.indexOf(drawnId) : -1;
  if (i >= 0) hand.splice(i, 1);
  else if (hand.length) hand.pop();
  return findTenpaiWaits(hand, melds).length > 0;
}
