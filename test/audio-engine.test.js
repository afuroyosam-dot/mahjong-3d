// 共用播放引擎：解鎖、重試佇列、解碼、語音上限、單一 AudioContext
import assert from 'node:assert';
import fs from 'node:fs';
import {
  audioContextCtor, isDecodedBuffer, clipOfVoiceItem, isUrgentClip, shouldInterruptVoice,
  trimVoiceQueue, makeRetryQueue, enqueueRetry, takeRetries, canStartSfx, maxSfxSources,
  playSilentUnlock, htmlAudioVolume, decodeAudioBytes, playbackBlocked,
  TABLE_VOICE_QUEUE_MAX, ROOM_VOICE_QUEUE_MAX
} from '../src/audioEngine.js';
import { unlockAudioContext, recoverAudioContext } from '../src/audioSession.js';
import { VOICE_LOAD_TIMEOUT_MS } from '../src/voicePlay.js';

assert.equal(audioContextCtor({ AudioContext: function A() {}, webkitAudioContext: function W() {} }).name, 'A');
assert.equal(audioContextCtor({ webkitAudioContext: function W() {} }).name, 'W');
assert.equal(audioContextCtor({}), null);

assert.equal(isDecodedBuffer({ duration: 0.4 }), true);
assert.equal(isDecodedBuffer('blob:voice'), false);
assert.equal(isDecodedBuffer(null), false);
assert.equal(isDecodedBuffer({ duration: 0 }), false);

assert.equal(clipOfVoiceItem(['lucy', 'hu']), 'hu');
assert.equal(clipOfVoiceItem({ clip: 'pon' }), 'pon');
assert.equal(clipOfVoiceItem({ text: '進入房間' }), 'tts');

assert.equal(isUrgentClip('hu'), true);
assert.equal(isUrgentClip('zimo'), true);
assert.equal(isUrgentClip('bh_manguan'), true);
assert.equal(isUrgentClip('m1'), false);
assert.equal(shouldInterruptVoice('hu', 'm3'), false, '胡牌播報不可被打牌語音打斷');
assert.equal(shouldInterruptVoice('m3', 'hu'), true, '胡牌可以打斷一般報牌');
assert.equal(shouldInterruptVoice('m1', 'p2'), true);
assert.equal(shouldInterruptVoice('', 'm1'), true);

{
  const q = [['a', 'm1'], ['a', 'hu'], ['a', 'p2'], ['a', 'zimo'], ['a', 's3'], ['a', 'm4'], ['a', 'p5']];
  trimVoiceQueue(q, TABLE_VOICE_QUEUE_MAX);
  assert.ok(q.length <= TABLE_VOICE_QUEUE_MAX);
  assert.ok(q.some(x => x[1] === 'hu'), '佇列滿時仍要保留胡牌');
  assert.ok(q.some(x => x[1] === 'zimo'), '佇列滿時仍要保留自摸');
}

{
  const q = [];
  for (let i = 0; i < 12; i++) q.push(['a', 'm1']);
  trimVoiceQueue(q, ROOM_VOICE_QUEUE_MAX);
  assert.equal(q.length, ROOM_VOICE_QUEUE_MAX);
}

assert.equal(maxSfxSources(true), 8);
assert.equal(canStartSfx(7, true), true);
assert.equal(canStartSfx(8, true), false, '行動裝置同時音效來源要有上限');
assert.equal(canStartSfx(15, false), true);
assert.equal(canStartSfx(16, false), false);

{
  const q = makeRetryQueue(3);
  enqueueRetry(q, { kind: 'voice', pack: 'lucy', clip: 'm1' });
  enqueueRetry(q, { kind: 'voice', pack: 'lucy', clip: 'hu' });
  enqueueRetry(q, { kind: 'clack', n: 2, loud: 1 });
  enqueueRetry(q, { kind: 'voice', pack: 'lucy', clip: 'm1' });
  assert.equal(q.items.filter(x => x.clip === 'm1').length, 1, '同一則語音重試不可重複堆疊');
  enqueueRetry(q, { kind: 'voice', pack: 'lucy', clip: 'p9' });
  assert.ok(q.items.length <= 3);
  assert.ok(q.items.some(x => x.clip === 'hu'), '重試佇列滿時不可丟掉胡牌');
  const taken = takeRetries(q);
  assert.equal(taken.length > 0, true);
  assert.equal(q.items.length, 0);
}

assert.equal(htmlAudioVolume(0.55), 0.55);
assert.equal(htmlAudioVolume(1.4), 1);
assert.equal(htmlAudioVolume(-1), 0);
assert.equal(htmlAudioVolume(NaN), 0);

assert.equal(playbackBlocked(null), true);
assert.equal(playbackBlocked({ state: 'running' }), false);
assert.equal(playbackBlocked({ state: 'suspended' }), true);
assert.equal(playbackBlocked({ state: 'interrupted' }), true);
assert.equal(playbackBlocked({ state: 'closed' }), true);

{
  let started = 0;
  const ac = {
    state: 'suspended',
    sampleRate: 22050,
    destination: {},
    createBuffer() { return { duration: 0 }; },
    createBufferSource() {
      return { connect() {}, start() { started++; } };
    }
  };
  assert.equal(playSilentUnlock(ac), true);
  assert.equal(started, 1, '手勢解鎖必須立刻播一段靜音');
}

{
  const raw = new Uint8Array([1, 2, 3, 4]).buffer;
  const ac = {
    decodeAudioData(buf, ok) {
      assert.notEqual(buf, raw, 'decodeAudioData 必須吃複本，避免原緩衝被拆掉');
      const decoded = { duration: 0.3, getChannelData() { return new Float32Array(1); } };
      if (ok) ok(decoded);
      return Promise.resolve(decoded);
    }
  };
  const buf = await decodeAudioBytes(ac, raw);
  assert.equal(isDecodedBuffer(buf), true);
}

{
  const ac = {
    decodeAudioData() { return Promise.reject(new Error('interrupted')); }
  };
  assert.equal(await decodeAudioBytes(ac, new ArrayBuffer(4)), null, '解碼失敗不可當成已就緒');
}

{
  let silent = 0;
  const ac = {
    state: 'suspended',
    resume() { this.state = 'running'; return Promise.resolve(); }
  };
  const ok = await unlockAudioContext(ac, true, () => { silent++; });
  assert.equal(ok, true);
  assert.ok(silent >= 1, '手勢解鎖要走靜音緩衝');
  assert.equal(await recoverAudioContext(ac), true);
}

assert.ok(VOICE_LOAD_TIMEOUT_MS >= 3500, '語音載入逾時不可太短，避免還沒解碼就被丟掉');

const app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const chat = fs.readFileSync(new URL('../src/voiceChat.js', import.meta.url), 'utf8');
assert.match(app, /audioContextCtor/);
assert.match(app, /playSilentUnlock/);
assert.match(app, /makeRetryQueue/);
assert.match(app, /decodeAudioBytes/);
assert.match(app, /applyAudioSession\(AUDIO_SESSION_PLAYBACK\)/);
assert.match(app, /addEventListener\('pageshow'/);
assert.match(app, /addEventListener\('focus'/);
assert.match(app, /vRaw/);
assert.doesNotMatch(app, /new AudioContext\(\)/);
assert.doesNotMatch(chat, /new Ctx\(\)/);
assert.match(chat, /opts\.getAudioContext/);

console.log('audio engine ok');
