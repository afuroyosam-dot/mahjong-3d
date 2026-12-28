/* 報牌播放：喚醒 AudioContext、卡住的片段不可永遠堵住佇列，結束後還原音量。 */
export const VOICE_WATCHDOG_MS = 2800;
export const VOICE_LOAD_TIMEOUT_MS = 1800;

export function audioNeedsResume(state) {
  return state === 'suspended' || state === 'interrupted';
}

export function clipWatchdogMs(durationSec) {
  const d = Number(durationSec);
  if (Number.isFinite(d) && d > 0) return Math.min(VOICE_WATCHDOG_MS, Math.max(900, Math.ceil(d * 1000) + 450));
  return VOICE_WATCHDOG_MS;
}

export function makeVoicePlayState() {
  return {
    busy: false,
    clip: '',
    gen: 0,
    ducked: false,
    gain: 0.55,
    watchdogAt: 0
  };
}

export function voicePlayStart(st, clip, now, durationSec) {
  st.gen = (st.gen || 0) + 1;
  st.busy = true;
  st.clip = clip || '';
  st.watchdogAt = now + clipWatchdogMs(durationSec);
  return st.gen;
}

export function voicePlayFinish(st, gen) {
  if (gen != null && gen !== st.gen) return false;
  st.busy = false;
  st.clip = '';
  st.watchdogAt = 0;
  st.ducked = false;
  return true;
}

export function voicePlayWatchdog(st, now) {
  if (!st?.busy) return false;
  if (st.watchdogAt && now >= st.watchdogAt) return voicePlayFinish(st, st.gen);
  return false;
}

export function restoredCalloutGain(soundOn, callVol, ducked) {
  const vol = Math.max(0, Math.min(1, Number(callVol) || 0));
  return (soundOn ? 1 : 0) * vol * 0.55 * (ducked ? 0.25 / 0.55 : 1);
}
