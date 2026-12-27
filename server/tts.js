/* ElevenLabs TTS：有金鑰才合成，失敗就回 null，讓客戶端只顯示對話泡泡。 */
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

export async function synthesizeTts(actor, text, opts = {}) {
  const keyName = String(actor || '');
  const voiceId = VOICE_IDS[keyName] || keyName;
  const line = String(text || '').trim();
  const apiKey = opts.apiKey ?? process.env.ELEVENLABS_API_KEY;
  if (!apiKey || !voiceId || !line) return null;
  const ck = voiceId + '|' + line;
  const hit = cacheGet(ck);
  if (hit) return hit;
  const req = ttsRequest(voiceId, line);
  const fetchFn = opts.fetch || fetch;
  const timeout = opts.timeout ?? 6000;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeout);
  try {
    const res = await fetchFn(req.url, {
      method: req.method,
      headers: { ...req.headers, 'xi-api-key': apiKey },
      body: JSON.stringify(req.body),
      signal: ac.signal
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 80) return null;
    const b64 = buf.toString('base64');
    cacheSet(ck, b64);
    return b64;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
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
