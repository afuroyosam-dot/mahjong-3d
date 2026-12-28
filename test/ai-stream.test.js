// RunPod SSE → ElevenLabs WS 串流、失敗備援、插話取消與第二位牌咖預先備稿
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table, isBot } from '../src/table.js';
import {
  streamLlm, parseSseDataLine, takeReadyClauses, makeDirector, isStreamingLlmProvider
} from '../server/aiChat.js';
import {
  ttsStreamUrl, ttsBosMessage, canStreamTts, openTtsStream, VOICE_IDS
} from '../server/tts.js';

assert.equal(isStreamingLlmProvider('runpod'), true);
assert.equal(isStreamingLlmProvider('gemini'), false);
assert.deepEqual(parseSseDataLine('data: {"choices":[{"delta":{"content":"衝啊"}}]}'), { delta: '衝啊' });
assert.deepEqual(parseSseDataLine('data: [DONE]'), { done: true });
assert.equal(parseSseDataLine(': ping'), null);

const c1 = takeReadyClauses('衝啊今晚');
assert.equal(c1.clauses.length, 0);
assert.equal(c1.rest, '衝啊今晚');
const c2 = takeReadyClauses('衝啊今晚手氣旺，再來');
assert.deepEqual(c2.clauses, ['衝啊今晚手氣旺，']);
assert.equal(c2.rest, '再來');
const c3 = takeReadyClauses('一二三四五六七八九十', false);
assert.equal(c3.clauses[0].replace(/\s+/g, '').length, 8);
const c4 = takeReadyClauses('尾句', true);
assert.deepEqual(c4.clauses, ['尾句']);

assert.equal(
  ttsStreamUrl(VOICE_IDS.hardy),
  'wss://api.elevenlabs.io/v1/text-to-speech/FS8UtxyDrvYcNCxVaziq/stream-input?model_id=eleven_flash_v2_5&output_format=pcm_24000&language_code=zh&inactivity_timeout=20'
);
const bos = ttsBosMessage('el-key');
assert.equal(bos.text, ' ');
assert.equal(bos.voice_settings.stability, 0.45);
assert.equal(bos.generation_config.chunk_length_schedule[0], 50);
assert.equal(bos.xi_api_key, 'el-key');
assert.equal(canStreamTts({ apiKey: 'k', env: {} }), true);
assert.equal(canStreamTts({ apiKey: 'k', env: { CUSTOM_TTS_URL: 'https://tts.example' } }), false);

function sseResponse(chunks) {
  const encoder = new TextEncoder();
  let i = 0;
  return {
    ok: true,
    headers: { get: () => 'text/event-stream' },
    body: {
      getReader() {
        return {
          async read() {
            if (i >= chunks.length) return { done: true };
            return { done: false, value: encoder.encode(chunks[i++]) };
          }
        };
      }
    }
  };
}

const deltas = [];
const streamed = await streamLlm({ system: 's', user: 'u' }, {
  env: { RUNPOD_LLM_ENDPOINT_ID: 'ep123', RUNPOD_API_KEY: 'rp' },
  timeout: 1000,
  fetch: async (_url, opt) => {
    assert.equal(JSON.parse(opt.body).stream, true);
    return sseResponse([
      'data: {"choices":[{"delta":{"content":"衝"}}]}\n',
      'data: {"choices":[{"delta":{"content":"啊今晚"}}]}\n\n',
      'data: [DONE]\n'
    ]);
  }
}, d => deltas.push(d));
assert.equal(streamed, '衝啊今晚');
assert.deepEqual(deltas, ['衝', '啊今晚']);

const ac = new AbortController();
ac.abort();
await assert.rejects(() => streamLlm({ system: 's', user: 'u' }, {
  env: { OPENAI_API_KEY: 'o' },
  signal: ac.signal,
  timeout: 500,
  fetch: async (_url, opt) => {
    if (opt.signal?.aborted) throw new Error('aborted');
    return sseResponse([]);
  }
}));

class FakeWS {
  constructor(url, opts) {
    this.url = url;
    this.opts = opts;
    this.readyState = 0;
    this.sent = [];
    FakeWS.last = this;
    queueMicrotask(() => {
      this.readyState = 1;
      this.onopen?.();
      this._open?.();
    });
  }
  on(ev, fn) { this['_' + ev] = fn; }
  send(raw) { this.sent.push(JSON.parse(raw)); }
  close() {
    this.readyState = 3;
    this._close?.();
    this.onclose?.();
  }
  emit(obj) {
    const raw = JSON.stringify(obj);
    this._message?.(raw);
    this.onmessage?.({ data: raw });
  }
}

const audioChunks = [];
const sessionP = openTtsStream('hardy', {
  apiKey: 'el-key',
  WebSocket: FakeWS,
  timeout: 1000,
  firstAudioMs: 800,
  onAudio: b64 => audioChunks.push(b64)
});
const session = await sessionP;
assert.match(FakeWS.last.url, /pcm_24000/);
assert.equal(FakeWS.last.opts.headers['xi-api-key'], 'el-key');
assert.equal(FakeWS.last.sent[0].text, ' ');
assert.equal(FakeWS.last.sent[0].xi_api_key, 'el-key');
session.sendText('衝啊今晚');
assert.equal(FakeWS.last.sent[1].try_trigger_generation, true);
assert.match(FakeWS.last.sent[1].text, /衝啊今晚/);
const pcm = Buffer.alloc(480, 3).toString('base64');
FakeWS.last.emit({ audio: pcm });
FakeWS.last.emit({ audio: pcm });
assert.equal(audioChunks.length, 2);
session.end();
assert.equal(FakeWS.last.sent.at(-1).text, '');
FakeWS.last.emit({ isFinal: true });
const done = await session.done;
assert.equal(done.gotAudio, true);

const abortWs = [];
class AbortWS extends FakeWS {
  close() { abortWs.push('closed'); super.close(); }
}
const dying = await openTtsStream('lucy', { apiKey: 'el-key', WebSocket: AbortWS, timeout: 1000, firstAudioMs: 800 });
dying.abort();
assert.ok(abortWs.includes('closed'));
assert.equal((await dying.done).aborted, true);

const silent = await openTtsStream('hardy', {
  apiKey: 'el-key',
  timeout: 400,
  firstAudioMs: 80,
  WebSocket: FakeWS
});
silent.sendText('還沒出聲');
const silentDone = await silent.done;
assert.equal(silentDone.gotAudio, false);

const X = await loadEngine();
const table = new Table(X, '8833', { fast: true });
const host = { id: 'h1', token: 't1', ws: { readyState: 1 } };
table.join(host, '阿明', 'hardy');
table.intent(host.id, { k: 'ab', i: -1 });
table.intent(host.id, { k: 'ab', i: -1 });
table.intent(host.id, { k: 'ab', i: -1 });
assert.equal(table.G.seats.filter(isBot).length, 3);

class LiveWS extends FakeWS {
  send(raw) {
    super.send(raw);
    const msg = JSON.parse(raw);
    if (msg.text && msg.text !== ' ') {
      queueMicrotask(() => this.emit({ audio: Buffer.alloc(240, 9).toString('base64') }));
    }
    if (msg.text === '') {
      queueMicrotask(() => this.emit({ isFinal: true }));
    }
  }
}

const seen = [];
const director = makeDirector({
  rng: () => 0.9,
  tts: { apiKey: 'el-key', env: { ELEVENLABS_API_KEY: 'el-key' }, WebSocket: LiveWS, timeout: 1000, firstAudioMs: 800 },
  llm: {
    env: { RUNPOD_LLM_ENDPOINT_ID: 'ep123', RUNPOD_API_KEY: 'rp' },
    timeout: 1000,
    fetch: async () => sseResponse([
      'data: {"choices":[{"delta":{"content":"衝啊"}}]}\n',
      'data: {"choices":[{"delta":{"content":"今晚旺"}}]}\n',
      'data: [DONE]\n'
    ])
  }
});
const live = await director.onPlayerSpeech(table, '阿雄你好啊', p => seen.push(p));
assert.ok(seen.some(x => x.t === 'ai_thinking' && x.from === 'speech' && x.actor));
assert.ok(seen.some(x => x.t === 'ai_stream_start' && x.format === 'pcm_24000' && x.sampleRate === 24000));
assert.ok(seen.some(x => x.t === 'ai_stream_text'));
const chunks = seen.filter(x => x.t === 'ai_stream_chunk');
assert.ok(chunks.length >= 1);
assert.deepEqual(chunks.map(c => c.seq), chunks.map((_, i) => i));
assert.equal(live.t, 'ai_stream_end');
assert.ok(live.turnId >= 1);
assert.equal(JSON.stringify(seen).includes('"h"'), false);

class FailWS extends FakeWS {
  constructor(url, opts) {
    super(url, opts);
    queueMicrotask(() => {
      setTimeout(() => this.close(), 10);
    });
  }
}
const fallbackSeen = [];
const fallbackDir = makeDirector({
  rng: () => 0.9,
  tts: {
    apiKey: 'el-key',
    env: { ELEVENLABS_API_KEY: 'el-key' },
    WebSocket: FailWS,
    timeout: 400,
    firstAudioMs: 200,
    fetch: async () => ({ ok: true, headers: { get: () => 'audio/mpeg' }, arrayBuffer: async () => Uint8Array.from({ length: 120 }, (_, i) => i + 1).buffer })
  }
});
const fb = await fallbackDir.onPlayerSpeech(table, '小柔哈囉', p => fallbackSeen.push(p));
assert.equal(fb.t, 'ai_speak');
assert.ok(fb.audioB64);

class HangWS extends FakeWS {
  constructor(url, opts) {
    super(url, opts);
    this.closed = false;
  }
  close() { this.closed = true; super.close(); }
}
let hangInst = null;
class TrackHang extends HangWS {
  constructor(url, opts) { super(url, opts); hangInst = this; }
}
let releaseLlm;
const bargeSeen = [];
const bargeDir = makeDirector({
  rng: () => 0.1,
  tts: { apiKey: 'el-key', env: { ELEVENLABS_API_KEY: 'el-key' }, WebSocket: TrackHang, timeout: 2000, firstAudioMs: 1500 },
  llm: {
    env: { XAI_API_KEY: 'x' },
    timeout: 2000,
    fetch: (_url, opt) => new Promise((resolve, reject) => {
      releaseLlm = () => resolve(sseResponse(['data: {"choices":[{"delta":{"content":"慢慢講"}}]}\n', 'data: [DONE]\n']));
      opt.signal?.addEventListener?.('abort', () => reject(new Error('aborted')));
    })
  }
});
const pending = bargeDir.onPlayerSpeech(table, '阿凱你怎麼看', p => bargeSeen.push(p));
await new Promise(r => setTimeout(r, 40));
const cancel = bargeDir.bargeIn(table.code, p => bargeSeen.push(p));
assert.equal(cancel.t, 'ai_stream_cancel');
releaseLlm?.();
await pending;
assert.ok(bargeSeen.some(x => x.t === 'ai_stream_cancel'));
assert.equal(bargeSeen.some(x => x.t === 'ai_stream_end'), false);
await new Promise(r => setTimeout(r, 400));
assert.equal(bargeSeen.filter(x => x.t === 'ai_speak' || x.t === 'ai_stream_end').length, 0, '插話後不可再播出第二位牌咖');

const customSeen = [];
const customDir = makeDirector({
  rng: () => 0.9,
  tts: {
    apiKey: 'el-key',
    env: { CUSTOM_TTS_URL: 'https://tts.example/speak', ELEVENLABS_API_KEY: 'el-key' },
    fetch: async () => ({ ok: true, headers: { get: () => 'application/json' }, json: async () => ({ audioB64: Buffer.alloc(90, 7).toString('base64') }) })
  }
});
const custom = await customDir.onPlayerSpeech(table, '阿雄你好', p => customSeen.push(p));
assert.equal(custom.t, 'ai_speak');
assert.equal(customSeen.some(x => x.t === 'ai_stream_start'), false);

console.log('ai stream ok');
