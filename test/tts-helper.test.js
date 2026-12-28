// ElevenLabs TTS 請求格式，以及沒有金鑰時要安靜失敗
import assert from 'node:assert';
import { ttsRequest, synthesizeTts, VOICE_IDS, transcribeScribe, ttsProvider, customTtsRequest, clearTtsCache, ttsStreamUrl, ttsBosMessage, canStreamTts, sttFileMeta } from '../server/tts.js';

assert.equal(VOICE_IDS.xiaobao, 'H5cwfyNzXJCflQ525hPa');
assert.equal(VOICE_IDS.lucy, 'r4thHOi5MAZw256OxDPJ');
assert.equal(VOICE_IDS.tiffy, '1AKkSX7KMPHIWuz76m0n');
assert.equal(VOICE_IDS.hardy, 'FS8UtxyDrvYcNCxVaziq');
assert.equal(VOICE_IDS.xiaobai, 'YaHyfWIwVxVEIhSTnKOi');
assert.equal(VOICE_IDS.djallen, 'lcRaSg5QsH61bfHjo8qM');

const req = ttsRequest(VOICE_IDS.hardy, '衝啊今晚旺');
assert.equal(req.url, 'https://api.elevenlabs.io/v1/text-to-speech/FS8UtxyDrvYcNCxVaziq?output_format=mp3_44100_64');
assert.equal(req.method, 'POST');
assert.equal(req.body.model_id, 'eleven_flash_v2_5');
assert.equal(req.body.language_code, 'zh');
assert.equal(req.body.text, '衝啊今晚旺');

assert.equal(await synthesizeTts('hardy', '衝啊', { apiKey: '' }), null);
assert.equal(await transcribeScribe(Buffer.from('abc'), 'audio/webm', { apiKey: '' }), '');
assert.deepEqual(sttFileMeta('audio/mp4'), { mime: 'audio/mp4', name: 'speech.mp4' });
assert.deepEqual(sttFileMeta('audio/aac'), { mime: 'audio/aac', name: 'speech.aac' });
assert.equal(sttFileMeta('audio/webm').name, 'speech.webm');

let seen = null;
const fake = async (url, opt) => {
  seen = { url, opt, body: JSON.parse(opt.body) };
  return { ok: true, arrayBuffer: async () => Uint8Array.from({ length: 120 }, (_, i) => i + 1).buffer };
};
const b64 = await synthesizeTts('lucy', '摸到花了', { apiKey: 'test-key', fetch: fake, timeout: 1000 });
assert.ok(b64 && b64.length > 20);
assert.equal(seen.url, 'https://api.elevenlabs.io/v1/text-to-speech/r4thHOi5MAZw256OxDPJ?output_format=mp3_44100_64');
assert.equal(seen.body.model_id, 'eleven_flash_v2_5');
assert.equal(seen.body.language_code, 'zh');
assert.equal(seen.opt.headers['xi-api-key'], 'test-key');

const cached = await synthesizeTts('lucy', '摸到花了', { apiKey: 'test-key', fetch: async () => { throw new Error('should use cache'); } });
assert.equal(cached, b64);

const fail = await synthesizeTts('kai', 'x', { apiKey: 'k', fetch: async () => ({ ok: false }) });
assert.equal(fail, null);

assert.equal(ttsProvider({ env: {} }), 'none');
assert.equal(ttsProvider({ env: { ELEVENLABS_API_KEY: 'k' } }), 'elevenlabs');
assert.equal(ttsProvider({ env: { CUSTOM_TTS_URL: 'https://tts.example/speak', ELEVENLABS_API_KEY: 'k' } }), 'custom');
const custom = customTtsRequest('hardy', '衝啊', { env: { CUSTOM_TTS_URL: 'https://tts.example/speak', CUSTOM_TTS_API_KEY: 'abc' } });
assert.equal(custom.body.language, 'zh-TW');
assert.equal(custom.headers.authorization, 'Bearer abc');

clearTtsCache();
let rawSeen = 0;
const rawB64 = await synthesizeTts('hardy', '自摸啦', {
  env: { CUSTOM_TTS_URL: 'https://tts.example/raw' },
  fetch: async () => {
    rawSeen++;
    return { ok: true, headers: { get: () => 'audio/mpeg' }, arrayBuffer: async () => Uint8Array.from({ length: 100 }, (_, i) => i + 2).buffer };
  }
});
assert.ok(rawB64 && rawSeen === 1);
assert.equal(await synthesizeTts('hardy', '沒有服務', { env: {}, apiKey: '' }), null);

assert.match(ttsStreamUrl(VOICE_IDS.hardy), /output_format=pcm_24000/);
assert.equal(ttsBosMessage('k').generation_config.chunk_length_schedule.join(','), '50,90,120,160');
assert.equal(canStreamTts({ env: { ELEVENLABS_API_KEY: 'k' } }), true);
assert.equal(canStreamTts({ env: { CUSTOM_TTS_URL: 'https://x', ELEVENLABS_API_KEY: 'k' } }), false);

console.log('tts helper ok');
