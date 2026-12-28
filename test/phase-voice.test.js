// 流程語音：六家都有 72 段對局語音、1 段試聽 hello 與 4 段墊話 bc，階段切換只播一次，洗牌與下一把不重疊，靜音與重載不重播
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const M = require('./load.cjs')(['phasevoice.js'], 'PHASE_VOICE_KEYS,phaseVoiceSnap,phaseVoiceCues,makePhaseVoiceTracker,isUrgentVoice');
const PACKS = ['xiaobao', 'lucy', 'tiffy', 'hardy', 'xiaobai', 'djallen'];
const CLIPS = [
  'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9',
  'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9',
  's1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9',
  'z1', 'z2', 'z3', 'z4', 'z5', 'z6', 'z7',
  'chi', 'pon', 'kong', 'ankong', 'addkong', 'flower', 'ting', 'hu', 'zimo', 'pass', 'draw',
  'bh_tianhu', 'bh_dihu', 'bh_dasixi', 'bh_xiaosixi', 'bh_dasanyuan', 'bh_xiaosanyuan',
  'bh_ziyise', 'bh_qingyise', 'bh_hunyise', 'bh_pengpenghu', 'bh_gangshang', 'bh_qianggang',
  'bh_haidi', 'bh_menqing_zimo', 'bh_yipaoduoxiang', 'bh_manguan',
  'ph_seat', 'ph_wash', 'ph_gather', 'ph_dice', 'ph_deal', 'ph_draw_game', 'ph_next_round',
  'ph_add_bot', 'ph_start_seat', 'ph_stir_winds', 'ph_tap_wash'
];

assert.equal(CLIPS.length, 72);
assert.deepEqual(M.PHASE_VOICE_KEYS, ['ph_seat', 'ph_wash', 'ph_gather', 'ph_dice', 'ph_deal', 'ph_draw_game', 'ph_next_round']);
for (const pack of PACKS) {
  const dir = path.join(ROOT, 'public/voices', pack);
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.mp3'));
  assert.equal(files.length, 77, pack + ' 應有 77 段（含 hello 試聽與 bc 墊話）');
  for (const clip of CLIPS) {
    const f = path.join(dir, clip + '.mp3');
    assert.equal(fs.existsSync(f), true, pack + '/' + clip + '.mp3');
    assert.ok(fs.statSync(f).size > 200, pack + '/' + clip + ' 太小');
  }
  const hello = path.join(dir, 'hello.mp3');
  assert.equal(fs.existsSync(hello), true, pack + '/hello.mp3');
  assert.ok(fs.statSync(hello).size > 200, pack + '/hello 太小');
  for (const clip of ['bc_1', 'bc_2', 'bc_3', 'bc_4']) {
    const f = path.join(dir, clip + '.mp3');
    assert.equal(fs.existsSync(f), true, pack + '/' + clip + '.mp3');
    assert.ok(fs.statSync(f).size > 200, pack + '/' + clip + ' 太小');
  }
}

assert.equal(M.isUrgentVoice('hu'), true);
assert.equal(M.isUrgentVoice('zimo'), true);
assert.equal(M.isUrgentVoice('kong'), true);
assert.equal(M.isUrgentVoice('pon'), true);
assert.equal(M.isUrgentVoice('chi'), true);
assert.equal(M.isUrgentVoice('bh_dasanyuan'), true);
assert.equal(M.isUrgentVoice('ph_wash'), false);
assert.equal(M.isUrgentVoice('m1'), false);

const snap = (ph, draw = 0, extra = {}) => ({ ph, draw, picker: extra.picker ?? -1, mySeat: extra.mySeat ?? 0, ds: extra.ds ?? -1 });
assert.deepEqual(M.phaseVoiceCues(snap(7), snap(8, 0, { picker: 1, mySeat: 0 })), []);
assert.deepEqual(M.phaseVoiceCues(snap(8, 0, { picker: 1, mySeat: 0 }), snap(8, 0, { picker: 0, mySeat: 0 })), ['ph_seat']);
assert.deepEqual(M.phaseVoiceCues(snap(7), snap(8, 0, { picker: 0, mySeat: 0 })), ['ph_seat']);
assert.deepEqual(M.phaseVoiceCues(snap(6), snap(8, 0, { picker: 0, mySeat: 0 })), ['ph_seat']);
assert.deepEqual(M.phaseVoiceCues(snap(0), snap(5)), ['ph_start_seat']);
assert.deepEqual(M.phaseVoiceCues(snap(5), snap(6)), ['ph_stir_winds']);
assert.deepEqual(M.phaseVoiceCues(snap(9), snap(10)), ['ph_tap_wash']);
assert.deepEqual(M.phaseVoiceCues(snap(1), snap(2)), ['ph_wash']);
assert.deepEqual(M.phaseVoiceCues(snap(14), snap(2)), ['ph_next_round']);
assert.deepEqual(M.phaseVoiceCues(snap(2), snap(3)), ['ph_gather']);
assert.deepEqual(M.phaseVoiceCues(snap(3), snap(11, 0, { ds: 1, mySeat: 0 })), []);
assert.deepEqual(M.phaseVoiceCues(snap(3), snap(11, 0, { ds: 0, mySeat: 0 })), ['ph_dice']);
assert.deepEqual(M.phaseVoiceCues(snap(11, 0, { ds: 0, mySeat: 0 }), snap(11, 0, { ds: 0, mySeat: 0 })), []);
assert.deepEqual(M.phaseVoiceCues(snap(11, 0, { ds: 1, mySeat: 0 }), snap(11, 0, { ds: 0, mySeat: 0 })), ['ph_dice']);
assert.deepEqual(M.phaseVoiceCues(snap(11), snap(12)), ['ph_deal']);
assert.deepEqual(M.phaseVoiceCues(snap(13), snap(14, 1)), ['ph_draw_game']);
assert.deepEqual(M.phaseVoiceCues(snap(13), snap(14, 0)), []);
assert.deepEqual(M.phaseVoiceCues(snap(2), snap(2)), []);
assert.deepEqual(M.phaseVoiceCues(snap(11), snap(11)), []);
assert.deepEqual(M.phaseVoiceSnap({ ph: 14 }, { r: { k: 'draw' } }), { ph: 14, draw: 1, picker: -1, mySeat: -1, ds: -1 });
assert.deepEqual(M.phaseVoiceSnap({ ph: 14 }, { r: { k: 'hu' } }), { ph: 14, draw: 0, picker: -1, mySeat: -1, ds: -1 });
assert.deepEqual(M.phaseVoiceSnap({ ph: 8, po: 0, pk: [-1, -1, -1, -1], seats: ['a', 'b', 'c', 'd'] }, null, { mySeat: 2 }), { ph: 8, draw: 0, picker: 0, mySeat: 2, ds: -1 });

const play = [];
const track = M.makePhaseVoiceTracker();
const step = (ph, extra = {}) => play.push(...track.step(M.phaseVoiceSnap({ ph, ds: extra.ds ?? (ph === 11 ? 0 : -1), pk: extra.pk, po: extra.po, seats: extra.seats }, extra.E || null, { mySeat: extra.mySeat ?? 0, picker: extra.picker }), extra.muted));

step(0);
assert.deepEqual(play, []);
step(5); assert.deepEqual(play, ['ph_start_seat']);
step(6); assert.deepEqual(play, ['ph_start_seat', 'ph_stir_winds']);
step(7);
step(11, { ds: 1, mySeat: 0 }); assert.deepEqual(play, ['ph_start_seat', 'ph_stir_winds']);
step(11, { ds: 0, mySeat: 0 }); assert.deepEqual(play, ['ph_start_seat', 'ph_stir_winds', 'ph_dice']);
step(11, { ds: 0, mySeat: 0 });
step(8, { picker: 1, mySeat: 0 }); assert.deepEqual(play, ['ph_start_seat', 'ph_stir_winds', 'ph_dice']);
step(8, { picker: 0, mySeat: 0 }); assert.deepEqual(play, ['ph_start_seat', 'ph_stir_winds', 'ph_dice', 'ph_seat']);
step(8, { picker: 0, mySeat: 0 }); assert.deepEqual(play.at(-1), 'ph_seat');
step(9); step(10); assert.deepEqual(play.at(-1), 'ph_tap_wash');
step(1);
step(2); assert.deepEqual(play.at(-1), 'ph_wash');
step(2); step(2);
step(3); assert.deepEqual(play.at(-1), 'ph_gather');
step(11, { ds: 0, mySeat: 0 }); assert.deepEqual(play.at(-1), 'ph_dice');
step(12); assert.deepEqual(play.at(-1), 'ph_deal');
step(13); step(13);
step(14, { E: { r: { k: 'hu' } } });
assert.equal(play.includes('ph_draw_game'), false);
step(2); assert.deepEqual(play.at(-1), 'ph_next_round');
assert.equal(play.filter(x => x === 'ph_wash').length, 1);
assert.equal(play.filter(x => x === 'ph_next_round').length, 1);
step(3); step(11, { ds: 0 }); step(12); step(13);
step(14, { E: { r: { k: 'draw' } } });
assert.deepEqual(play.at(-1), 'ph_draw_game');
step(14, { E: { r: { k: 'draw' } } });
assert.equal(play.filter(x => x === 'ph_draw_game').length, 1);

const reload = M.makePhaseVoiceTracker();
assert.deepEqual(reload.step(M.phaseVoiceSnap({ ph: 2 }), false), []);
assert.deepEqual(reload.step(M.phaseVoiceSnap({ ph: 2 }), false), []);
assert.deepEqual(reload.step(M.phaseVoiceSnap({ ph: 3 }), false), ['ph_gather']);

const muted = M.makePhaseVoiceTracker();
assert.deepEqual(muted.step(M.phaseVoiceSnap({ ph: 1 }), true), []);
assert.deepEqual(muted.step(M.phaseVoiceSnap({ ph: 2 }), true), []);
assert.deepEqual(muted.step(M.phaseVoiceSnap({ ph: 2 }), false), []);
assert.deepEqual(muted.step(M.phaseVoiceSnap({ ph: 3 }), false), ['ph_gather']);

const app = fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8');
assert.match(app, /hearPhase\(/);
assert.match(app, /ph_start_seat/);
assert.match(app, /ph_stir_winds/);
assert.match(app, /ph_tap_wash/);
assert.match(app, /ph_add_bot/);
assert.match(app, /roomVoiceTrack\.enter/);
assert.match(app, /hearRoom\(/);
assert.match(app, /zh-TW/);
assert.match(app, /ph_next_round/);
assert.match(app, /isUrgentVoice\(vClip\)/);
assert.match(app, /phaseVoiceTrack\.reset\(\)/);
const built = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
assert.match(built, /function phaseVoiceCues/);
assert.match(built, /function hearPhase/);
assert.match(built, /ph_next_round/);
assert.match(built, /進入房間/);
assert.match(built, /已加入/);
console.log('phase-voice ok');
