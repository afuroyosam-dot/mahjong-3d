// 防自觸：報牌／AI 語音播放中與 400ms 尾韻不可收音，並過濾剛唸過的牌名
import assert from 'node:assert';
import {
  makeAudioGate, setGameVoiceBusy, setAiVoiceBusy, gateBusy, shouldAcceptSpeech,
  isCalloutEcho, GATE_TAIL_MS, noteCallout, micHudLabel
} from '../src/audioGate.js';

const gate = makeAudioGate();
assert.equal(gateBusy(gate, 0), false);
assert.equal(shouldAcceptSpeech(gate, 0, '阿雄你好'), true);

setGameVoiceBusy(gate, true, 1000, 'm1');
assert.equal(gate.gameVoiceBusy, true);
assert.equal(gateBusy(gate, 1000), true);
assert.equal(shouldAcceptSpeech(gate, 1100, '你好'), false, '報牌播放中不可收音');

setGameVoiceBusy(gate, false, 2000);
assert.equal(gate.gameVoiceBusy, false);
assert.equal(gateBusy(gate, 2000 + GATE_TAIL_MS - 1), true, '尾韻 400ms 仍要擋住');
assert.equal(shouldAcceptSpeech(gate, 2000 + GATE_TAIL_MS - 10, '今天手氣如何'), false);
assert.equal(gateBusy(gate, 2000 + GATE_TAIL_MS + 1), false);
assert.equal(shouldAcceptSpeech(gate, 2000 + GATE_TAIL_MS + 1, '今天手氣如何'), true);

const echo = makeAudioGate();
noteCallout(echo, 5000, 'p5');
assert.equal(isCalloutEcho(echo, 5200, '五筒'), true);
assert.equal(shouldAcceptSpeech(echo, 5200, '五筒'), false, '剛唸過的牌名要當回音丟掉');
assert.equal(shouldAcceptSpeech(echo, 5200, '阿凱你在幹嘛'), true);
assert.equal(isCalloutEcho(echo, 5000 + 1600, '五筒'), false, '超過 1.5 秒就不再當回音');

const ai = makeAudioGate();
setAiVoiceBusy(ai, true, 10);
assert.equal(shouldAcceptSpeech(ai, 20, '小柔'), false, 'AI 聊天播放中不可收音');
setAiVoiceBusy(ai, false, 100);
assert.equal(gateBusy(ai, 100 + GATE_TAIL_MS - 1), true);
assert.equal(gateBusy(ai, 100 + GATE_TAIL_MS + 1), false);

assert.equal(micHudLabel(false, false, false, false), '麥克風關');
assert.equal(micHudLabel(true, false, false, false), '麥克風開');
assert.equal(micHudLabel(true, true, false, false), '播報中暫停收音');
assert.equal(micHudLabel(true, false, true, false), '按住說話');

console.log('audio gate ok');
