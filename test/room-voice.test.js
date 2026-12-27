// 房間與抽位語音：進房、加人、加電腦、開始抽位、搓風牌、點擊開始洗牌，且不重播
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const M = require('./load.cjs')(['phasevoice.js'], 'roomCodeSpeech,playerJoinSpeech,roomSeatCues,makeRoomVoiceTracker,phaseVoiceCues,phaseVoiceSnap,makePhaseVoiceTracker,ROOM_VOICE_FALLBACK');

assert.equal(M.roomCodeSpeech('8483'), '進入房間 8 4 8 3');
assert.equal(M.roomCodeSpeech('table-1024'), '進入房間 1 0 2 4');
assert.equal(M.playerJoinSpeech('阿明'), '阿明 已加入');
assert.equal(M.ROOM_VOICE_FALLBACK.ph_add_bot, '加入電腦');
assert.equal(M.ROOM_VOICE_FALLBACK.ph_start_seat, '開始抽位');
assert.equal(M.ROOM_VOICE_FALLBACK.ph_stir_winds, '請搓亂風牌');
assert.equal(M.ROOM_VOICE_FALLBACK.ph_tap_wash, '點擊開始洗牌');

const room = M.makeRoomVoiceTracker();
assert.deepEqual(room.enter('8483', false), [{ text: '進入房間 8 4 8 3' }]);
assert.deepEqual(room.enter('8483', false), []);
assert.deepEqual(room.step({ me: 'a', humans: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], bots: [] }, false), []);
assert.deepEqual(room.step({ me: 'a', humans: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], bots: [] }, false), []);
assert.deepEqual(room.step({ me: 'a', humans: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }], bots: [] }, false), [{ text: 'C 已加入' }]);
assert.deepEqual(room.step({ me: 'a', humans: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }], bots: ['bot1'] }, false), [{ clip: 'ph_add_bot', text: '加入電腦' }]);
assert.deepEqual(room.step({ me: 'a', humans: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }], bots: ['bot1'] }, false), []);
assert.deepEqual(room.enter('8483', true), []);

const muted = M.makeRoomVoiceTracker();
assert.deepEqual(muted.enter('1111', true), []);
assert.deepEqual(muted.step({ me: 'a', humans: [{ id: 'a', name: 'A' }], bots: [] }, true), []);
assert.deepEqual(muted.step({ me: 'a', humans: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], bots: [] }, true), []);

const snap = ph => M.phaseVoiceSnap({ ph }, null, { mySeat: 0 });
assert.deepEqual(M.phaseVoiceCues(snap(0), snap(5)), ['ph_start_seat']);
assert.deepEqual(M.phaseVoiceCues(snap(5), snap(6)), ['ph_stir_winds']);
assert.deepEqual(M.phaseVoiceCues(snap(9), snap(10)), ['ph_tap_wash']);
assert.deepEqual(M.phaseVoiceCues(snap(10), snap(10)), []);

const track = M.makePhaseVoiceTracker();
assert.deepEqual(track.step(snap(0), false), []);
assert.deepEqual(track.step(snap(5), false), ['ph_start_seat']);
assert.deepEqual(track.step(snap(5), false), []);
assert.deepEqual(track.step(snap(6), false), ['ph_stir_winds']);
assert.deepEqual(track.step(snap(10), false), ['ph_tap_wash']);
assert.deepEqual(track.step(snap(10), false), []);

const reload = M.makePhaseVoiceTracker();
assert.deepEqual(reload.step(snap(10), false), []);
assert.deepEqual(reload.step(snap(10), false), []);

for (const pack of ['xiaobao', 'lucy', 'tiffy', 'hardy', 'xiaobai', 'djallen']) {
  for (const clip of ['ph_add_bot', 'ph_start_seat', 'ph_stir_winds', 'ph_tap_wash']) {
    const f = path.join(ROOT, 'public/voices', pack, clip + '.mp3');
    assert.equal(fs.existsSync(f), true, pack + '/' + clip + '.mp3');
    assert.ok(fs.statSync(f).size > 200, pack + '/' + clip + ' 太小');
  }
}

const app = fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8');
assert.match(app, /roomVoiceTrack\.enter/);
assert.match(app, /hearRoom\(/);
assert.match(app, /ph_add_bot/);
assert.match(app, /speakZh\(/);
assert.match(app, /ROOM_VOICE_FALLBACK/);
assert.match(app, /voiceQ\.push/);
const built = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
assert.match(built, /function roomCodeSpeech/);
assert.match(built, /請搓亂風牌/);
assert.match(built, /點擊開始洗牌/);
console.log('room voice ok');
