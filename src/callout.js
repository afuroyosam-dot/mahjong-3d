/* 打牌提示卡：有人喊牌時不要再蓋一張打牌字卡。出現後立刻可被新字卡取代，並有硬上限。 */
export const CALLOUT_MIN_MS = 700;
export const CALLOUT_MAX_MS = 1150;
export const CALLOUT_TYPICAL_MS = 800;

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

export function makeCalloutClock() {
  return {
    visible: false,
    shownAt: 0,
    hideAt: 0,
    current: null,
    pending: null,
    pendingHide: false,
    timer: 0
  };
}

function clearTimers(clock) {
  clock.pending = null;
  clock.pendingHide = false;
  clock.timer = (clock.timer || 0) + 1;
}

function showNow(clock, now, payload) {
  clearTimers(clock);
  clock.visible = true;
  clock.shownAt = now;
  clock.hideAt = now + CALLOUT_MAX_MS;
  clock.current = payload;
  return { action: 'show', payload };
}

function hideNow(clock) {
  clearTimers(clock);
  clock.visible = false;
  clock.shownAt = 0;
  clock.hideAt = 0;
  clock.current = null;
  return { action: 'hide' };
}

export function calloutRequestShow(clock, now, payload) {
  if (!clock) return { action: 'none' };
  return showNow(clock, now, payload);
}

export function calloutRequestHide(clock, now, reason) {
  if (!clock) return { action: 'none' };
  void now; void reason;
  if (!clock.visible) {
    clearTimers(clock);
    return { action: 'none' };
  }
  return hideNow(clock);
}

export function calloutTick(clock, now) {
  if (!clock || !clock.visible) return { action: 'none' };
  const age = now - clock.shownAt;
  if (age >= CALLOUT_MAX_MS || (clock.hideAt && now >= clock.hideAt) || age >= CALLOUT_TYPICAL_MS) {
    return hideNow(clock);
  }
  return { action: 'none', payload: clock.current };
}
