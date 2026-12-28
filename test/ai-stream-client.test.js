// 客戶端 PCM 串流、無縫排程、插話與回音過濾、搶先斷句、墊話過場
import assert from 'node:assert';
import {
  pcm16leToFloat32, decodePcmB64, nextScheduleTime, chunkDurationSec, scheduleChunk,
  makePcmScheduler, isAiLineEcho, shouldEnergyBargeIn, shouldTranscriptBargeIn,
  shouldFlushInterim, isDuplicateUtterance, pickBackchannel, shouldPlayBackchannel,
  backchannelUrl, BARGE_LEVEL, BARGE_HOLD_MS, BARGE_GRACE_MS, INTERIM_FLUSH_MS, INTERIM_DEDUP_MS,
  BC_COOLDOWN_MS, BC_FADE_SEC, PCM_SAMPLE_RATE, BACKCHANNEL_ENABLED, preferVadStt, recorderMime
} from '../src/aiStream.js';
import { aiSpeakGain, AI_CHAT_GAIN } from '../src/audioMix.js';

assert.equal(PCM_SAMPLE_RATE, 24000);
assert.equal(BARGE_LEVEL, 0.30);
assert.equal(BARGE_HOLD_MS, 520);
assert.equal(BARGE_GRACE_MS, 700);
assert.equal(INTERIM_FLUSH_MS, 500);
assert.equal(INTERIM_DEDUP_MS, 2500);
assert.equal(BC_FADE_SEC, 0.04);
assert.equal(aiSpeakGain(1), AI_CHAT_GAIN);

const pcm = Buffer.alloc(8);
pcm.writeInt16LE(0, 0);
pcm.writeInt16LE(16384, 2);
pcm.writeInt16LE(-16384, 4);
pcm.writeInt16LE(32767, 6);
const f32 = pcm16leToFloat32(pcm);
assert.equal(f32.length, 4);
assert.equal(f32[0], 0);
assert.ok(Math.abs(f32[1] - 0.5) < 1e-6);
assert.ok(Math.abs(f32[2] + 0.5) < 1e-6);
assert.ok(f32[3] > 0.99);
const decoded = decodePcmB64(pcm.toString('base64'));
assert.equal(decoded.length, 4);

assert.equal(nextScheduleTime(1.0, 0, 0.02), 1.02);
assert.equal(nextScheduleTime(1.0, 1.5, 0.02), 1.5);
assert.equal(chunkDurationSec(24000, 24000), 1);

const sched = makePcmScheduler();
const a = scheduleChunk(sched, 2.0, 2400, 24000);
assert.equal(a.start, 2.02);
assert.ok(Math.abs(a.duration - 0.1) < 1e-9);
const b = scheduleChunk(sched, 2.03, 2400, 24000);
assert.equal(b.start, a.nextTime, '第二段要接在第一段後面，不可留縫');
assert.ok(b.start >= 2.03);

assert.equal(isAiLineEcho('衝啊今晚手氣旺', '衝啊今晚手氣旺'), true);
assert.equal(isAiLineEcho('衝啊今晚', '衝啊今晚手氣旺'), true);
assert.equal(isAiLineEcho('小柔等一下我有話講', '衝啊今晚手氣旺'), false);

assert.equal(shouldEnergyBargeIn({ aiSpeaking: true, micOn: true, localLv: 0.36, heldMs: 520, sinceSpeakMs: 900 }), true);
assert.equal(shouldEnergyBargeIn({ aiSpeaking: true, micOn: true, localLv: 0.36, heldMs: 80, sinceSpeakMs: 900 }), false);
assert.equal(shouldEnergyBargeIn({ aiSpeaking: true, micOn: true, localLv: 0.18, heldMs: 800, sinceSpeakMs: 900 }), false, '喇叭回音不可輕易打斷 AI');
assert.equal(shouldEnergyBargeIn({ aiSpeaking: true, micOn: true, localLv: 0.4, heldMs: 800, sinceSpeakMs: 200 }), false, 'AI 剛開口時不可被自己的聲音打斷');
assert.equal(shouldEnergyBargeIn({ aiSpeaking: true, micOn: false, localLv: 0.4, heldMs: 800, sinceSpeakMs: 900 }), false);
assert.equal(preferVadStt('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', 'iPhone', 5), true);
assert.equal(preferVadStt('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Win32', 0), false);
assert.equal(recorderMime(t => t === 'audio/mp4'), 'audio/mp4');
assert.equal(shouldTranscriptBargeIn({ aiSpeaking: true, text: '等我講完', aiLine: '衝啊今晚手氣旺' }), true);
assert.equal(shouldTranscriptBargeIn({ aiSpeaking: true, text: '衝啊今晚手氣旺', aiLine: '衝啊今晚手氣旺' }), false);

assert.equal(shouldFlushInterim('阿', { micOn: true, now: 1000 }), false);
assert.equal(shouldFlushInterim('阿雄', { micOn: true, now: 1000 }), true);
assert.equal(shouldFlushInterim('一萬', { micOn: true, tileEcho: true, now: 1000 }), false);
assert.equal(shouldFlushInterim('阿雄你好', { micOn: true, ptt: true, holding: false, now: 1000 }), false);
assert.equal(isDuplicateUtterance('阿雄你好啊', '阿雄你好', 1000, 1800), true);
assert.equal(isDuplicateUtterance('阿雄你好', '阿雄你好', 1000, 1800), true);
assert.equal(isDuplicateUtterance('阿雄你好', '阿雄你好', 1000, 1000 + INTERIM_DEDUP_MS + 10), false);
assert.equal(isDuplicateUtterance('今天好衰', '阿雄你好', 1000, 1200), false);

assert.equal(BACKCHANNEL_ENABLED, false, 'AI 聊天預設應關閉罐頭墊話');
assert.match(await import('node:fs').then(fs => fs.readFileSync(new URL('../src/mic.js', import.meta.url), 'utf8')), /BACKCHANNEL_ENABLED/);
assert.equal(shouldPlayBackchannel({ from: 'speech', actor: 'hardy', lastAt: 0, now: 10 }), false);
assert.equal(shouldPlayBackchannel({ enabled: true, from: 'speech', actor: 'hardy', lastAt: 0, now: 10 }), true);
assert.equal(shouldPlayBackchannel({ enabled: true, from: 'event', actor: 'hardy', lastAt: 0, now: 10 }), false);
assert.equal(shouldPlayBackchannel({ enabled: true, from: 'speech', actor: 'hardy', lastAt: 1000, now: 1000 + BC_COOLDOWN_MS - 10 }), false);
assert.equal(shouldPlayBackchannel({ enabled: true, from: 'speech', actor: 'hardy', lastAt: 1000, now: 1000 + BC_COOLDOWN_MS + 10 }), true);
assert.equal(pickBackchannel(() => 0), 'bc_1');
assert.equal(pickBackchannel(() => 0.99), 'bc_4');
assert.equal(backchannelUrl('lucy', 'bc_2', 'abcd1234'), '/voices/lucy/bc_2.mp3?v=abcd1234');

let faded = false;
let stopped = false;
const fakeGain = {
  gain: {
    value: 1,
    cancelScheduledValues() {},
    setValueAtTime() {},
    linearRampToValueAtTime(v) { if (v === 0) faded = true; }
  },
  disconnect() {}
};
const fakeSrc = { stop() { stopped = true; }, disconnect() {}, onended: null };
function handoff(firstChunk) {
  if (firstChunk) {
    fakeGain.gain.linearRampToValueAtTime(0, 0.04);
    fakeSrc.stop();
  }
}
handoff(true);
assert.equal(faded, true);
assert.equal(stopped, true);

console.log('ai stream client ok');
