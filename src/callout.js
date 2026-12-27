/* 打牌提示卡：有人喊牌時不要再蓋一張打牌字卡。 */
export function localClaimPromptActive(E, seat, opt) {
  if (!E || E.r || seat < 0) return false;
  if (E.s !== 'claim' && E.s !== 'rob') return false;
  return !!opt;
}

export function shouldShowDiscardCallout(E, seat, opt) {
  return !localClaimPromptActive(E, seat, opt);
}

export function shouldShowTableCallout(kind, E, seat, opt) {
  if (localClaimPromptActive(E, seat, opt)) return false;
  return kind === 'discard' || kind === 'claim' || kind === 'flower';
}
