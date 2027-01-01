/* 共用播放引擎：單一 AudioContext、手勢解鎖、中斷後重試、解碼快取與語音佇列上限。 */
export const TABLE_VOICE_QUEUE_MAX = 6;
export const ROOM_VOICE_QUEUE_MAX = 8;
export const MAX_SFX_SOURCES_MOBILE = 8;
export const MAX_SFX_SOURCES_DESKTOP = 16;
export const AUDIO_RETRY_LIMIT = 8;

const URGENT_CLIPS = new Set(['chi', 'pon', 'kong', 'ankong', 'addkong', 'hu', 'zimo']);

export function audioContextCtor(win = globalThis) {
  return win?.AudioContext || win?.webkitAudioContext || null;
}

export function isDecodedBuffer(data) {
  return !!(data && typeof data === 'object' && typeof data.duration === 'number' && data.duration > 0);
}

export function clipOfVoiceItem(item) {
  if (!item) return '';
  if (Array.isArray(item)) return item[1] || '';
  if (item.clip) return item.clip;
  if (item.text) return 'tts';
  return '';
}

export function isUrgentClip(clip) {
  const c = String(clip || '');
  return URGENT_CLIPS.has(c) || c.startsWith('bh_');
}

export function shouldInterruptVoice(currentClip, incomingClip) {
  if (!currentClip) return true;
  if (isUrgentClip(currentClip) && !isUrgentClip(incomingClip)) return false;
  return true;
}

export function trimVoiceQueue(queue, max, urgentFn = isUrgentClip) {
  if (!Array.isArray(queue)) return queue;
  const cap = Math.max(1, max | 0);
  while (queue.length > cap) {
    const i = queue.findIndex(item => !urgentFn(clipOfVoiceItem(item)));
    if (i >= 0) queue.splice(i, 1);
    else queue.shift();
  }
  return queue;
}

export function makeRetryQueue(limit = AUDIO_RETRY_LIMIT) {
  return { items: [], limit: Math.max(1, limit | 0) };
}

function retryKey(item) {
  if (!item) return '';
  if (item.kind === 'clack') return 'clack';
  if (item.kind === 'voice') return 'voice:' + (item.pack || '') + '/' + (item.clip || '') + ':' + (item.preview ? 1 : 0);
  return item.kind + ':' + clipOfVoiceItem(item.item || item);
}

export function enqueueRetry(queue, item) {
  if (!queue || !item) return queue;
  const key = retryKey(item);
  queue.items = queue.items.filter(x => retryKey(x) !== key);
  queue.items.push(item);
  while (queue.items.length > queue.limit) {
    const i = queue.items.findIndex(x => x.kind !== 'voice' || !isUrgentClip(x.clip || clipOfVoiceItem(x.item)));
    if (i >= 0) queue.items.splice(i, 1);
    else queue.items.shift();
  }
  return queue;
}

export function takeRetries(queue) {
  if (!queue) return [];
  return queue.items.splice(0);
}

export function maxSfxSources(mobile) {
  return mobile ? MAX_SFX_SOURCES_MOBILE : MAX_SFX_SOURCES_DESKTOP;
}

export function canStartSfx(liveCount, mobile) {
  return (liveCount | 0) < maxSfxSources(mobile);
}

export function playSilentUnlock(ac) {
  if (!ac || ac.state === 'closed') return false;
  try {
    const rate = ac.sampleRate || 22050;
    const buf = ac.createBuffer(1, 1, rate);
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.connect(ac.destination);
    src.start(0);
    return true;
  } catch {
    return false;
  }
}

export function htmlAudioVolume(gain) {
  const g = Number(gain);
  if (!Number.isFinite(g) || g <= 0) return 0;
  return Math.max(0, Math.min(1, g));
}

export async function decodeAudioBytes(ac, raw) {
  if (!ac || !raw) return null;
  let copy = raw;
  try { if (raw.slice) copy = raw.slice(0); } catch { copy = raw; }
  try {
    const buf = await new Promise((ok, bad) => {
      let settled = false;
      const done = v => { if (!settled) { settled = true; ok(v); } };
      const fail = e => { if (!settled) { settled = true; bad(e || new Error('decode')); } };
      try {
        const pending = ac.decodeAudioData(copy, done, fail);
        if (pending && typeof pending.then === 'function') pending.then(done, fail);
      } catch (err) { fail(err); }
    });
    return isDecodedBuffer(buf) ? buf : null;
  } catch {
    return null;
  }
}

export function playbackBlocked(ac) {
  if (!ac || ac.state === 'closed') return true;
  return ac.state !== 'running';
}
