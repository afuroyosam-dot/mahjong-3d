// 防自觸：AI 自己講話才暫停收音；報牌期間繼續聽，只丟掉純牌名回音
import assert from 'node:assert';
import {
  makeAudioGate, setGameVoiceBusy, setAiVoiceBusy, gateBusy, shouldAcceptSpeech,
  isCalloutEcho, AI_GATE_TAIL_MS, noteCallout, micHudLabel, noteAiSpeech, isAiSpeechEcho
} from '../src/audioGate.js';
import { calloutGain, aiSpeakGain, CALLOUT_BASE_GAIN, CALLOUT_DUCK_GAIN, AI_CHAT_GAIN, aiHudLabel } from '../src/audioMix.js';

const gate = makeAudioGate();
assert.equal(gateBusy(gate, 0), false);
assert.equal(shouldAcceptSpeech(gate, 0, '阿雄你好'), true);

setGameVoiceBusy(gate, true, 1000, 'm1');
assert.equal(gate.gameVoiceBusy, true);
assert.equal(gateBusy(gate, 1000), false, '報牌播放中不可鎖死麥克風');
assert.equal(shouldAcceptSpeech(gate, 1100, '你好啊今天手氣如何'), true, '報牌期間仍要收下真人句子');
assert.equal(shouldAcceptSpeech(gate, 1100, '一萬'), false, '報牌期間的純牌名要當回音丟掉');

setGameVoiceBusy(gate, false, 2000);
assert.equal(gate.gameVoiceBusy, false);
assert.equal(shouldAcceptSpeech(gate, 2001, '今天手氣如何'), true);

const echo = makeAudioGate();
noteCallout(echo, 5000, 'p5');
assert.equal(isCalloutEcho(echo, 5200, '五筒'), true);
assert.equal(shouldAcceptSpeech(echo, 5200, '五筒'), false, '剛唸過的牌名要當回音丟掉');
assert.equal(shouldAcceptSpeech(echo, 5200, '阿凱你在幹嘛'), true);
assert.equal(isCalloutEcho(echo, 5000 + 1600, '五筒'), false, '超過 1.5 秒就不再當回音');

const ai = makeAudioGate();
setAiVoiceBusy(ai, true, 10);
noteAiSpeech(ai, 10, '衝啊今晚手氣旺');
assert.equal(shouldAcceptSpeech(ai, 20, '衝啊今晚手氣旺'), false, 'AI 自己的台詞回音不可當成插話');
assert.equal(shouldAcceptSpeech(ai, 20, '小柔等一下我有話講'), true, 'AI 播放中真人插話要能收下');
setAiVoiceBusy(ai, false, 100);
assert.equal(gateBusy(ai, 100 + AI_GATE_TAIL_MS - 1), true);
assert.equal(gateBusy(ai, 100 + AI_GATE_TAIL_MS + 1), false);

assert.equal(micHudLabel(false, false, false, false), '麥克風關');
assert.equal(micHudLabel(true, false, false, false), '麥克風開');
assert.equal(micHudLabel(true, true, false, false), '播報中暫停收音');
assert.equal(micHudLabel(true, false, true, false), '按住說話');

assert.equal(CALLOUT_BASE_GAIN, 0.55);
assert.equal(CALLOUT_DUCK_GAIN, 0.25);
assert.equal(AI_CHAT_GAIN, 1.9);
assert.equal(calloutGain(true, 1, false), 0.55);
assert.equal(calloutGain(true, 1, true), 0.55 * 0.25);
assert.equal(calloutGain(false, 1, false), 0);
assert.equal(aiSpeakGain(1), 1.9);
assert.equal(aiHudLabel('off'), 'AI 互動關');
assert.equal(aiHudLabel('starting'), 'AI 啟動中(約2分)');
assert.equal(aiHudLabel('ready'), 'AI 互動中');

console.log('audio gate ok');
