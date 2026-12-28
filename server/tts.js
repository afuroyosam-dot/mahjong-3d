/* TTS：CUSTOM_TTS_URL 優先；否則 ElevenLabs Flash v2.5；都沒有就只出對話泡泡。 */
export const VOICE_IDS = {
  xiaobao: 'H5cwfyNzXJCflQ525hPa',
  lucy: 'r4thHOi5MAZw256OxDPJ',
  tiffy: '1AKkSX7KMPHIWuz76m0n',
  hardy: 'FS8UtxyDrvYcNCxVaziq',
  xiaobai: 'YaHyfWIwVxVEIhSTnKOi',
  djallen: 'lcRaSg5QsH61bfHjo8qM'
};

const LRU_MAX = 48;
const cache = new Map();

export function ttsRequest(voiceId, text) {
  return {
    url: `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_64`,
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'audio/mpeg' },
    body: { text: String(text || ''), model_id: 'eleven_flash_v2_5', language_code: 'zh' }
  };
}

export function customTtsRequest(actor, text, opts = {}) {
  const env = opts.env || process.env;
  const voiceId = VOICE_IDS[actor] || actor || '';
  const headers = { 'content-type': 'application/json', accept: 'audio/mpeg, application/json' };
  const key = opts.customApiKey ?? env.CUSTOM_TTS_API_KEY ?? '';
  if (key) headers.authorization = 'Bearer ' + key;
  return {
    url: String(opts.customUrl ?? env.CUSTOM_TTS_URL ?? ''),
    method: 'POST',
    headers,
    body: { text: String(text || ''), actor: String(actor || ''), voiceId, language: 'zh-TW' }
  };
}

export function ttsProvider(opts = {}) {
  const env = opts.env || process.env;
  if (opts.customUrl ?? env.CUSTOM_TTS_URL) return 'custom';
  if (opts.apiKey ?? env.ELEVENLABS_API_KEY) return 'elevenlabs';
  return 'none';
}

function cacheGet(key) {
  if (!cache.has(key)) return null;
  const v = cache.get(key);
  cache.delete(key);
  cache.set(key, v);
  return v;
}
function cacheSet(key, val) {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, val);
  while (cache.size > LRU_MAX) cache.delete(cache.keys().next().value);
}

export function ttsCacheSize() { return cache.size; }
export function clearTtsCache() { cache.clear(); }

async function readAudioB64(res) {
  const ctype = String(res.headers?.get?.('content-type') || res.headers?.['content-type'] || '');
  if (ctype.includes('application/json')) {
    const data = await res.json();
    const b64 = String(data?.audioB64 || '');
    return b64.length > 20 ? b64 : null;
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 80) return null;
  return buf.toString('base64');
}

async function fetchWithTimeout(fetchFn, url, init, timeout) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeout);
  try {
    return await fetchFn(url, { ...init, signal: ac.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function synthesizeCustom(actor, line, opts) {
  const req = customTtsRequest(actor, line, opts);
  if (!req.url) return null;
  const fetchFn = opts.fetch || fetch;
  const timeout = opts.timeout ?? 6000;
  try {
    const res = await fetchWithTimeout(fetchFn, req.url, {
      method: req.method,
      headers: req.headers,
      body: JSON.stringify(req.body)
    }, timeout);
    if (!res.ok) return null;
    return await readAudioB64(res);
  } catch {
    return null;
  }
}

async function synthesizeEleven(actor, line, opts) {
  const voiceId = VOICE_IDS[actor] || actor;
  const apiKey = opts.apiKey ?? process.env.ELEVENLABS_API_KEY;
  if (!apiKey || !voiceId || !line) return null;
  const req = ttsRequest(voiceId, line);
  const fetchFn = opts.fetch || fetch;
  const timeout = opts.timeout ?? 6000;
  try {
    const res = await fetchWithTimeout(fetchFn, req.url, {
      method: req.method,
      headers: { ...req.headers, 'xi-api-key': apiKey },
      body: JSON.stringify(req.body)
    }, timeout);
    if (!res.ok) return null;
    return await readAudioB64(res);
  } catch {
    return null;
  }
}

export async function synthesizeTts(actor, text, opts = {}) {
  const keyName = String(actor || '');
  const voiceId = VOICE_IDS[keyName] || keyName;
  const line = String(text || '').trim();
  if (!voiceId || !line) return null;
  const env = opts.env || process.env;
  const provider = ttsProvider({ ...opts, env });
  if (provider === 'none') return null;
  const ck = provider + '|' + voiceId + '|' + line;
  const hit = cacheGet(ck);
  if (hit) return hit;
  const b64 = provider === 'custom'
    ? await synthesizeCustom(keyName, line, { ...opts, env })
    : await synthesizeEleven(keyName, line, { ...opts, env });
  if (b64) cacheSet(ck, b64);
  return b64;
}

export async function transcribeScribe(buf, mime, opts = {}) {
  const apiKey = opts.apiKey ?? process.env.ELEVENLABS_API_KEY;
  if (!apiKey || !buf || !buf.length) return '';
  const fetchFn = opts.fetch || fetch;
  const timeout = opts.timeout ?? 8000;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeout);
  try {
    const form = new FormData();
    const type = mime || 'audio/webm';
    form.append('file', new Blob([buf], { type }), type.includes('mp4') ? 'speech.mp4' : 'speech.webm');
    form.append('model_id', 'scribe_v1');
    form.append('language_code', 'zho');
    const res = await fetchFn('https://api.elevenlabs.io/v1/speech-to-text', {
      method: 'POST',
      headers: { 'xi-api-key': apiKey },
      body: form,
      signal: ac.signal
    });
    if (!res.ok) return '';
    const data = await res.json();
    return String(data?.text || '').trim();
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}
