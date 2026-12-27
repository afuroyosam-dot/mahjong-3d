/* 打牌提示卡：有人喊牌時不要再蓋一張打牌字卡。出現後有最短／最長顯示時間。 */
export const CALLOUT_MIN_MS = 900;
export const CALLOUT_MAX_MS = 2200;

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
    pendingHide: false
  };
}

function showNow(clock, now, payload) {
  clock.visible = true;
  clock.shownAt = now;
  clock.hideAt = now + CALLOUT_MAX_MS;
  clock.current = payload;
  clock.pending = null;
  clock.pendingHide = false;
  return { action: 'show', payload };
}

function hideNow(clock) {
  clock.visible = false;
  clock.shownAt = 0;
  clock.hideAt = 0;
  clock.current = null;
  clock.pending = null;
  clock.pendingHide = false;
  return { action: 'hide' };
}

export function calloutRequestShow(clock, now, payload) {
  if (!clock) return { action: 'none' };
  if (!clock.visible) return showNow(clock, now, payload);
  const age = now - clock.shownAt;
  if (age < CALLOUT_MIN_MS) {
    clock.pending = payload;
    clock.pendingHide = false;
    return { action: 'hold', payload: clock.current };
  }
  return showNow(clock, now, payload);
}

export function calloutRequestHide(clock, now, reason) {
  if (!clock) return { action: 'none' };
  if (reason === 'claim' || reason === 'force') return hideNow(clock);
  if (!clock.visible) {
    clock.pending = null;
    clock.pendingHide = false;
    return { action: 'none' };
  }
  const age = now - clock.shownAt;
  clock.pending = null;
  if (age < CALLOUT_MIN_MS) {
    clock.pendingHide = true;
    clock.hideAt = Math.min(clock.hideAt || (clock.shownAt + CALLOUT_MAX_MS), clock.shownAt + CALLOUT_MIN_MS);
    return { action: 'hold', payload: clock.current };
  }
  return hideNow(clock);
}

export function calloutTick(clock, now) {
  if (!clock || !clock.visible) return { action: 'none' };
  const age = now - clock.shownAt;
  if (clock.pending && age >= CALLOUT_MIN_MS) return showNow(clock, now, clock.pending);
  if (clock.pendingHide && age >= CALLOUT_MIN_MS) return hideNow(clock);
  if (age >= CALLOUT_MAX_MS || (clock.hideAt && now >= clock.hideAt)) {
    if (clock.pending) return showNow(clock, now, clock.pending);
    return hideNow(clock);
  }
  return { action: 'none', payload: clock.current };
}
