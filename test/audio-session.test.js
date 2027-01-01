// 音訊工作階段：沒開麥走播放、開麥才錄音、中斷後喚醒、關麥釋放軌道
import assert from 'node:assert';
import {
  AUDIO_SESSION_PLAYBACK, AUDIO_SESSION_CAPTURE, CAPTURE_PLAYBACK_BOOST,
  audioSessionSupported, desiredAudioSessionType, applyAudioSession,
  shouldCaptureNow, micConstraints, capturePlaybackGain, stopMediaTracks,
  liveTrackCount, recoverAudioContext, bindAudioContextRecovery, unlockAudioContext,
  isInAppBrowser, micEnvironmentIssue, micErrorMessage
} from '../src/audioSession.js';
import { audioNeedsResume } from '../src/voicePlay.js';

assert.equal(desiredAudioSessionType(false), AUDIO_SESSION_PLAYBACK);
assert.equal(desiredAudioSessionType(true), AUDIO_SESSION_CAPTURE);
assert.equal(AUDIO_SESSION_PLAYBACK, 'playback');
assert.equal(AUDIO_SESSION_CAPTURE, 'play-and-record');

assert.equal(shouldCaptureNow({ micOn: false, ptt: false, holding: false }), false, '沒開麥不可收音');
assert.equal(shouldCaptureNow({ micOn: true, ptt: false, holding: false }), true, '自由開麥要收音');
assert.equal(shouldCaptureNow({ micOn: true, ptt: true, holding: false }), false, '按住說話未按下不可收音');
assert.equal(shouldCaptureNow({ micOn: true, ptt: true, holding: true }), true, '按住說話按下才收音');
assert.equal(shouldCaptureNow({ micOn: false, ptt: true, holding: true }), false);

const aiMic = micConstraints(false);
assert.equal(aiMic.audio.echoCancellation, true, '對 AI 說話仍要回音消除');
assert.equal(aiMic.audio.noiseSuppression, true);
assert.equal(aiMic.audio.autoGainControl, false, '只跟 AI 講話時不要開電話用自動增益');
assert.equal(aiMic.audio.channelCount, 1);
const humanMic = micConstraints(true);
assert.equal(humanMic.audio.echoCancellation, true);
assert.equal(humanMic.audio.autoGainControl, true, '真人語音保留自動增益');

assert.equal(capturePlaybackGain(false), 1);
assert.equal(capturePlaybackGain(true), CAPTURE_PLAYBACK_BOOST);
assert.ok(CAPTURE_PLAYBACK_BOOST > 1, '開麥時播放音量要補回來');

{
  const nav = { audioSession: { type: 'auto' } };
  assert.equal(audioSessionSupported(nav), true);
  assert.equal(applyAudioSession('playback', nav), 'playback');
  assert.equal(nav.audioSession.type, 'playback');
  assert.equal(applyAudioSession('play-and-record', nav), 'play-and-record');
  assert.equal(applyAudioSession('playback', nav), 'playback', '關麥後要回到媒體播放');
  assert.equal(audioSessionSupported({}), false);
  assert.equal(applyAudioSession('playback', {}), 'playback');
}

{
  const stopped = [];
  const tracks = [
    { readyState: 'live', stop() { this.readyState = 'ended'; stopped.push('a'); } },
    { readyState: 'live', stop() { this.readyState = 'ended'; stopped.push('b'); } }
  ];
  const stream = { getTracks: () => tracks };
  assert.equal(liveTrackCount(stream), 2);
  assert.equal(stopMediaTracks(stream), 2);
  assert.deepEqual(stopped, ['a', 'b']);
  assert.equal(liveTrackCount(stream), 0, '關麥後不可留下 live 軌道');
  assert.equal(stopMediaTracks(null), 0);
}

assert.equal(audioNeedsResume('interrupted'), true);
assert.equal(audioNeedsResume('suspended'), true);
assert.equal(audioNeedsResume('running'), false);

{
  const ac = {
    state: 'interrupted',
    resume() { this.state = 'running'; return Promise.resolve(); }
  };
  const ok = await recoverAudioContext(ac);
  assert.equal(ok, true);
  assert.equal(ac.state, 'running', 'interrupted 必須能 resume');
}

{
  const ac = {
    state: 'suspended',
    resume() { this.state = 'running'; return Promise.resolve(); }
  };
  assert.equal(await recoverAudioContext(ac), true);
}

{
  const ac = { state: 'closed', resume() { throw new Error('closed'); } };
  assert.equal(await recoverAudioContext(ac), false);
}

{
  const listeners = [];
  const ac = {
    state: 'running',
    resume() { this.state = 'running'; this.resumed = (this.resumed || 0) + 1; return Promise.resolve(); },
    addEventListener(name, fn) { if (name === 'statechange') listeners.push(fn); }
  };
  bindAudioContextRecovery(ac);
  bindAudioContextRecovery(ac);
  assert.equal(listeners.length, 1, '同一個 AudioContext 只綁一次');
  ac.state = 'interrupted';
  listeners[0]();
  await Promise.resolve();
  assert.equal(ac.resumed, 1, '進入 interrupted 要立刻嘗試喚醒');
  ac.state = 'suspended';
  ac.onstatechange();
  await Promise.resolve();
  assert.equal(ac.resumed, 2, '進入 suspended 也要喚醒');
}

{
  let silent = 0;
  const ac = {
    state: 'interrupted',
    resume() { this.state = 'running'; return Promise.resolve(); }
  };
  assert.equal(await unlockAudioContext(ac, true, () => { silent++; }), true);
  assert.ok(silent >= 1, '手勢喚醒要播放靜音緩衝');
}

{
  const ac = {
    state: 'suspended',
    resume() { this.state = 'running'; return Promise.resolve(); }
  };
  assert.equal(await unlockAudioContext(ac, false), true, '非手勢也要能 resume');
}

assert.equal(isInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'), false);
assert.equal(isInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 312.0.0.0.0'), true);
assert.equal(isInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Line/14.0.0'), true);
assert.equal(isInAppBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0.6312.52 Mobile/15E148 Safari/604.1'), false);
assert.equal(micEnvironmentIssue({ ua: 'Instagram 1.0', mediaDevices: { getUserMedia() {} }, secureContext: true }), 'in-app');
assert.equal(micEnvironmentIssue({ ua: 'Safari', mediaDevices: null, secureContext: true }), 'unsupported');
assert.equal(micEnvironmentIssue({ ua: 'Safari', mediaDevices: { getUserMedia() {} }, secureContext: false }), 'insecure');
assert.match(micErrorMessage(null, 'in-app'), /Safari/);
assert.match(micErrorMessage({ name: 'NotAllowedError' }), /權限/);

console.log('audio session ok');
