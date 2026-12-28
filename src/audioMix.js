/* 報牌與 AI 互動語音的音量基準：報牌先壓低，AI 語音再拉齊。 */
export const CALLOUT_BASE_GAIN = 0.55;
export const CALLOUT_DUCK_GAIN = 0.25;
export const AI_CHAT_GAIN = 1.9;

export function calloutGain(soundOn, callVol, ducked) {
  const vol = Math.max(0, Math.min(1, Number(callVol) || 0));
  return (soundOn ? 1 : 0) * vol * CALLOUT_BASE_GAIN * (ducked ? CALLOUT_DUCK_GAIN : 1);
}

export function aiSpeakGain(chatVol) {
  const vol = Math.max(0, Math.min(1, Number(chatVol) || 0));
  return AI_CHAT_GAIN * vol;
}

export function aiHudLabel(state) {
  if (state === 'starting' || state === 'warming') return 'AI 啟動中(約2分)';
  if (state === 'ready') return 'AI 互動中';
  if (state === 'error') return 'AI 啟動失敗';
  return 'AI 互動關';
}
export function aiHudHint(state) {
  if (state === 'starting' || state === 'warming') return 'AI 啟動中（約 2 分鐘，冷啟動完成後會自動轉綠）';
  if (state === 'ready') return 'AI 互動中';
  if (state === 'error') return 'AI 啟動失敗';
  return 'AI 互動關';
}
