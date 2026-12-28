/* 莊家確定後，名牌旁的「莊」在洗牌、砌牌、擲骰、發牌、打牌、結算都要一直顯示。 */
export function knownDealerSeat(G, E) {
  if (!G || !G.m) return -1;
  const fromHand = E && Number.isFinite(E.dl) ? E.dl : -1;
  const fromMatch = Number.isFinite(G.m.dl) ? G.m.dl : -1;
  const dl = fromHand >= 0 ? fromHand : fromMatch;
  return dl >= 0 && dl < 4 ? dl : -1;
}

export function dealerBadgeOn(G, E, seat) {
  return knownDealerSeat(G, E) === seat;
}
