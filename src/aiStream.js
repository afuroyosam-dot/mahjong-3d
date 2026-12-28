/* AI 串流語音：PCM16 → Float32、無縫排程、插話打斷、搶先斷句、墊話過場。 */
export const PCM_SAMPLE_RATE = 24000;
export const PCM_LEAD_SEC = 0.02;
export const BARGE_LEVEL = 0.30;
export const BARGE_HOLD_MS = 520;
export const BARGE_GRACE_MS = 700;
export const INTERIM_FLUSH_MS = 500;
export const INTERIM_DEDUP_MS = 2500;
export const INTERIM_MIN_CHARS = 2;
export const BC_COOLDOWN_MS = 3000;
export const BC_FADE_SEC = 0.04;
export const BC_CLIPS = ['bc_1', 'bc_2', 'bc_3', 'bc_4'];
export const BACKCHANNEL_ENABLED = false;

export function pcm16leToFloat32(bytes) {
  const src = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  const n = src.byteLength >> 1;
  const out = new Float32Array(n);
  const view = new DataView(src.buffer, src.byteOffset, n * 2);
  for (let i = 0; i < n; i++) out[i] = view.getInt16(i * 2, true) / 32768;
  return out;
}

export function decodePcmB64(audioB64) {
  const raw = String(audioB64 || '');
  if (!raw) return new Float32Array(0);
  const bin = typeof atob === 'function' ? atob(raw) : Buffer.from(raw, 'base64').toString('binary');
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return pcm16leToFloat32(bytes);
}

export function nextScheduleTime(currentTime, nextTime, lead = PCM_LEAD_SEC) {
  const now = Number(currentTime) || 0;
  const prev = Number(nextTime) || 0;
  return Math.max(now + (Number(lead) || 0), prev);
}

export function chunkDurationSec(sampleCount, sampleRate = PCM_SAMPLE_RATE) {
  const n = Math.max(0, sampleCount | 0);
  const rate = sampleRate > 0 ? sampleRate : PCM_SAMPLE_RATE;
  return n / rate;
}

export function normAiSpeech(text) {
  return String(text || '').replace(/[\s，。！？、,.!?~～…]/g, '');
}

export function isAiLineEcho(transcript, aiLine) {
  const a = normAiSpeech(transcript);
  const b = normAiSpeech(aiLine);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 2 && b.includes(a)) return true;
  if (b.length >= 2 && a.includes(b) && a.length <= b.length + 2) return true;
  return false;
}

export function shouldEnergyBargeIn(opts = {}) {
  if (!opts.aiSpeaking) return false;
  if (!opts.micOn || opts.muted) return false;
  if (opts.ptt && !opts.holding) return false;
  if ((Number(opts.sinceSpeakMs) || 0) < BARGE_GRACE_MS) return false;
  const lv = Number(opts.localLv) || 0;
  const held = Number(opts.heldMs) || 0;
  return lv > BARGE_LEVEL && held >= BARGE_HOLD_MS;
}

export function preferVadStt(ua, platform, maxTouchPoints) {
  const s = String(ua || '');
  if (/iPhone|iPad|iPod/i.test(s)) return true;
  if (String(platform || '') === 'MacIntel' && (Number(maxTouchPoints) || 0) > 1) return true;
  return false;
}

export function recorderMime(isTypeSupported) {
  const cands = ['audio/mp4', 'audio/aac', 'audio/webm;codecs=opus', 'audio/webm'];
  for (const t of cands) {
    try { if (typeof isTypeSupported !== 'function' || isTypeSupported(t)) return t; } catch {}
  }
  return 'audio/mp4';
}

export function shouldTranscriptBargeIn(opts = {}) {
  if (!opts.aiSpeaking) return false;
  const text = String(opts.text || '').trim();
  if (text.length < 1) return false;
  if (isAiLineEcho(text, opts.aiLine)) return false;
  return true;
}

export function makeInterimState() {
  return { text: '', updatedAt: 0, lastSentText: '', lastSentAt: 0, timer: 0 };
}

export function isDuplicateUtterance(text, lastSentText, lastSentAt, now, windowMs = INTERIM_DEDUP_MS) {
  const a = normAiSpeech(text);
  const b = normAiSpeech(lastSentText);
  if (!a || !b) return false;
  if ((Number(now) || 0) - (Number(lastSentAt) || 0) > windowMs) return false;
  return a === b || a.startsWith(b) || b.startsWith(a);
}

export function shouldFlushInterim(text, opts = {}) {
  const raw = String(text || '').trim();
  const compact = normAiSpeech(raw);
  if (compact.length < INTERIM_MIN_CHARS) return false;
  if (opts.tileEcho) return false;
  if (opts.ptt && !opts.holding) return false;
  if (!opts.micOn) return false;
  if (isDuplicateUtterance(raw, opts.lastSentText, opts.lastSentAt, opts.now)) return false;
  return true;
}

export function pickBackchannel(rng = Math.random) {
  const i = Math.abs(Math.floor((rng() || 0) * BC_CLIPS.length)) % BC_CLIPS.length;
  return BC_CLIPS[i];
}

export function shouldPlayBackchannel(opts = {}) {
  if (opts.enabled !== true && !BACKCHANNEL_ENABLED) return false;
  if (opts.from !== 'speech' && opts.fromSpeech !== true) return false;
  if (!opts.actor) return false;
  const now = Number(opts.now) || 0;
  const last = Number(opts.lastAt) || 0;
  if (last && now - last < BC_COOLDOWN_MS) return false;
  return true;
}

export function backchannelUrl(actor, clip, ver) {
  const a = String(actor || '');
  const c = String(clip || 'bc_1');
  return '/voices/' + a + '/' + c + '.mp3' + (ver ? '?v=' + ver : '');
}

export function makePcmScheduler() {
  return { nextTime: 0, playing: false, turnId: 0 };
}

export function scheduleChunk(state, currentTime, sampleCount, sampleRate = PCM_SAMPLE_RATE) {
  const start = nextScheduleTime(currentTime, state.nextTime, PCM_LEAD_SEC);
  const dur = chunkDurationSec(sampleCount, sampleRate);
  state.nextTime = start + dur;
  state.playing = true;
  return { start, duration: dur, nextTime: state.nextTime };
}
