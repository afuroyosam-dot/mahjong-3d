/* TTS：CUSTOM_TTS_URL 優先；否則 ElevenLabs Flash v2.5；都沒有就只出對話泡泡。 */
import WebSocket from 'ws';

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

export const TTS_STREAM_FORMAT = 'pcm_24000';
export const TTS_STREAM_RATE = 24000;

export function ttsStreamUrl(voiceId) {
  return `wss://api.elevenlabs.io/v1/text-to-speech/${voiceId}/stream-input?model_id=eleven_flash_v2_5&output_format=pcm_24000&language_code=zh&inactivity_timeout=20`;
}

export function ttsBosMessage(apiKey) {
  return {
    text: ' ',
    voice_settings: { stability: 0.45, similarity_boost: 0.75 },
    generation_config: { chunk_length_schedule: [50, 90, 120, 160] },
    xi_api_key: apiKey
  };
}

export function canStreamTts(opts = {}) {
  const env = opts.env || process.env;
  if (opts.customUrl ?? env.CUSTOM_TTS_URL) return false;
  return !!(opts.apiKey ?? env.ELEVENLABS_API_KEY);
}

function bindWs(ws, event, fn) {
  if (typeof ws.on === 'function') ws.on(event, fn);
  else ws['on' + event] = fn;
}

function wsSend(ws, obj) {
  const raw = JSON.stringify(obj);
  if (typeof ws.send === 'function') ws.send(raw);
}

export function openTtsStream(actor, opts = {}) {
  const voiceId = VOICE_IDS[actor] || actor;
  const apiKey = opts.apiKey ?? process.env.ELEVENLABS_API_KEY;
  const WS = opts.WebSocket || WebSocket;
  const timeout = opts.timeout ?? 8000;
  const firstAudioMs = opts.firstAudioMs ?? 2800;
  if (!voiceId || !apiKey) return Promise.reject(new Error('tts'));
  return new Promise((resolve, reject) => {
    let opened = false;
    let settled = false;
    let gotAudio = false;
    let closed = false;
    let aborted = false;
    let doneSettled = false;
    let doneResolve;
    const done = new Promise(r => { doneResolve = r; });
    const finishDone = info => {
      if (doneSettled) return;
      doneSettled = true;
      doneResolve(info || { aborted, gotAudio });
    };
    let ws;
    try {
      ws = new WS(ttsStreamUrl(voiceId), { headers: { 'xi-api-key': apiKey } });
    } catch (err) {
      reject(err);
      return;
    }
    const armAudioTimer = () => {
      if (gotAudio || aborted) return;
      clearTimeout(audioTimer);
      audioTimer = setTimeout(() => { if (opened && !gotAudio && !aborted) failBeforeAudio(new Error('tts audio timeout')); }, firstAudioMs);
    };
    const session = {
      sendText(chunk) {
        if (closed || aborted) return;
        const text = String(chunk || '');
        if (!text) return;
        armAudioTimer();
        try { wsSend(ws, { text: text.endsWith(' ') ? text : text + ' ', try_trigger_generation: true }); } catch {}
      },
      end() {
        if (closed || aborted) return;
        armAudioTimer();
        try { wsSend(ws, { text: '' }); } catch {}
      },
      abort() {
        aborted = true;
        closed = true;
        try { ws.close(); } catch {}
        finishDone({ aborted: true, gotAudio });
      },
      get gotAudio() { return gotAudio; },
      done
    };
    const failBeforeAudio = err => {
      if (gotAudio || aborted) return;
      closed = true;
      try { ws.close(); } catch {}
      if (!settled) {
        settled = true;
        reject(err || new Error('tts ws'));
      }
      finishDone({ aborted: false, gotAudio: false, error: true });
    };
    const openTimer = setTimeout(() => { if (!opened) failBeforeAudio(new Error('tts open timeout')); }, timeout);
    let audioTimer = 0;
    bindWs(ws, 'open', () => {
      opened = true;
      clearTimeout(openTimer);
      try { wsSend(ws, ttsBosMessage(apiKey)); } catch (err) { failBeforeAudio(err); return; }
      if (!settled) { settled = true; resolve(session); }
    });
    bindWs(ws, 'message', raw => {
      if (aborted) return;
      let msg;
      try { msg = JSON.parse(typeof raw === 'string' ? raw : String(raw?.data || raw || '')); } catch { return; }
      if (msg?.audio) {
        gotAudio = true;
        clearTimeout(audioTimer);
        opts.onAudio?.(String(msg.audio));
      }
      if (msg?.isFinal || msg?.is_final) {
        closed = true;
        try { ws.close(); } catch {}
        finishDone({ aborted: false, gotAudio });
      }
    });
    bindWs(ws, 'error', err => {
      clearTimeout(openTimer);
      clearTimeout(audioTimer);
      if (!gotAudio) failBeforeAudio(err);
      else opts.onError?.(err);
    });
    bindWs(ws, 'close', () => {
      clearTimeout(openTimer);
      clearTimeout(audioTimer);
      closed = true;
      if (!opened && !settled) {
        settled = true;
        reject(new Error('tts ws closed'));
      }
      finishDone({ aborted, gotAudio });
    });
  });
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

export function sttFileMeta(mime) {
  const m = String(mime || '').toLowerCase();
  if (m.includes('mp4') || m.includes('m4a') || m.includes('aac')) {
    return { mime: m.includes('aac') && !m.includes('mp4') ? 'audio/aac' : 'audio/mp4', name: m.includes('aac') && !m.includes('mp4') ? 'speech.aac' : 'speech.mp4' };
  }
  if (m.includes('mpeg') || m.includes('mp3')) return { mime: 'audio/mpeg', name: 'speech.mp3' };
  if (m.includes('wav')) return { mime: 'audio/wav', name: 'speech.wav' };
  return { mime: m || 'audio/webm', name: 'speech.webm' };
}

export async function transcribeScribe(buf, mime, opts = {}) {
  const apiKey = opts.apiKey ?? process.env.ELEVENLABS_API_KEY;
  if (!apiKey || !buf || !buf.length) return '';
  const fetchFn = opts.fetch || fetch;
  const timeout = opts.timeout ?? 15000;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeout);
  const meta = sttFileMeta(mime);
  try {
    const form = new FormData();
    form.append('file', new Blob([buf], { type: meta.mime }), meta.name);
    form.append('model_id', 'scribe_v1');
    form.append('language_code', 'zho');
    const res = await fetchFn('https://api.elevenlabs.io/v1/speech-to-text', {
      method: 'POST',
      headers: { 'xi-api-key': apiKey },
      body: form,
      signal: ac.signal
    });
    if (!res.ok) {
      console.log('[aiChat] stt error', { status: res.status, mime: meta.mime, bytes: buf.length });
      return '';
    }
    const data = await res.json();
    const text = String(data?.text || '').trim();
    console.log('[aiChat] stt', { mime: meta.mime, bytes: buf.length, text: text.slice(0, 40) });
    return text;
  } catch (e) {
    console.log('[aiChat] stt error', { mime: meta.mime, bytes: buf.length, err: String(e?.message || e) });
    return '';
  } finally {
    clearTimeout(timer);
  }
}
