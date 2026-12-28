// 報牌播放：suspended/interrupted 要喚醒、卡住或失敗的片段不可堵住佇列、結束後還原音量
import assert from 'node:assert';
import {
  audioNeedsResume, clipWatchdogMs, makeVoicePlayState, voicePlayStart, voicePlayFinish,
  voicePlayWatchdog, restoredCalloutGain, VOICE_WATCHDOG_MS
} from '../src/voicePlay.js';
import { calloutGain, CALLOUT_BASE_GAIN, CALLOUT_DUCK_GAIN } from '../src/audioMix.js';

assert.equal(audioNeedsResume('suspended'), true);
assert.equal(audioNeedsResume('interrupted'), true);
assert.equal(audioNeedsResume('running'), false);

assert.ok(clipWatchdogMs(0.8) >= 900);
assert.ok(clipWatchdogMs(9) <= VOICE_WATCHDOG_MS);

{
  const st = makeVoicePlayState();
  const gen = voicePlayStart(st, 'z4', 1000, 0.7);
  assert.equal(st.busy, true);
  assert.equal(voicePlayWatchdog(st, 1200), false, '尚未逾時不可誤判卡住');
  assert.equal(voicePlayFinish(st, gen + 1), false, '舊片段結束不可清掉新片段');
  assert.equal(st.busy, true);
  assert.equal(voicePlayWatchdog(st, 1000 + clipWatchdogMs(0.7)), true, '逾時必須解開忙碌狀態');
  assert.equal(st.busy, false);
}

{
  const st = makeVoicePlayState();
  voicePlayStart(st, 'p8', 0, 0.5);
  assert.equal(voicePlayFinish(st, st.gen), true, '播放失敗或中斷後應能結束並繼續下一則');
  assert.equal(st.busy, false);
  const gen2 = voicePlayStart(st, 'hu', 10, 0.6);
  assert.equal(st.clip, 'hu');
  voicePlayFinish(st, gen2);
  assert.equal(st.ducked, false);
}

assert.equal(calloutGain(true, 1, false), CALLOUT_BASE_GAIN);
assert.equal(calloutGain(true, 1, true), CALLOUT_BASE_GAIN * CALLOUT_DUCK_GAIN);
assert.equal(restoredCalloutGain(true, 1, false), 0.55);
assert.ok(Math.abs(restoredCalloutGain(true, 1, true) - 0.25) < 1e-9);
assert.equal(calloutGain(true, 1, false), restoredCalloutGain(true, 1, false), '閃避結束後應回到正常報牌音量');

console.log('voice play ok');
