// 語音包：462 段 MP3（含大牌語音、流程提示、房間提示、hello 試聽與 bc 墊話）與 manifest 都在，伺服器以 audio/mpeg 送出；帶 ?v= 才長期快取
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const VOICES = path.join(ROOT, 'public/voices');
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
  'ph_add_bot', 'ph_start_seat', 'ph_stir_winds', 'ph_tap_wash',
  'hello', 'bc_1', 'bc_2', 'bc_3', 'bc_4'
];

assert.equal(fs.existsSync(path.join(VOICES, 'manifest.json')), true, 'manifest.json');
const man = JSON.parse(fs.readFileSync(path.join(VOICES, 'manifest.json'), 'utf8'));
assert.equal(Array.isArray(man.packs) && man.packs.length, 6);
let n = 0;
for (const pack of PACKS) {
  for (const clip of CLIPS) {
    const f = path.join(VOICES, pack, clip + '.mp3');
    assert.equal(fs.existsSync(f), true, pack + '/' + clip + '.mp3');
    assert.ok(fs.statSync(f).size > 200, pack + '/' + clip + ' 太小');
    n++;
  }
}
assert.equal(n, 462);
assert.equal(man.packs.every(p => p.clip_count === 77), true);
assert.equal(Array.isArray(man.bigHand?.keys) && man.bigHand.keys.length === 16, true);
assert.equal(Array.isArray(man.phase?.keys) && man.phase.keys.length === 11, true);
assert.equal(man.total_files, 462);
for (const pack of PACKS) {
  const listed = Object.keys(man.packs.find(p => p.id === pack).files);
  assert.equal(listed.length, 77, pack + ' manifest files');
  for (const clip of CLIPS) assert.equal(man.packs.find(p => p.id === pack).files[clip], pack + '/' + clip + '.mp3');
}

const PORT = 3917;
const sv = spawn(process.execPath, [path.join(ROOT, 'server.js')], { env: { ...process.env, PORT, MJ_FAST: '1' } });
const nap = ms => new Promise(r => setTimeout(r, ms));
sv.stderr.on('data', d => process.stderr.write(d));
sv.stdout.on('data', d => process.stdout.write(d));

try {
  await nap(900);
  const manRes = await fetch(`http://localhost:${PORT}/voices/manifest.json`);
  assert.equal(manRes.status, 200);
  assert.match(manRes.headers.get('content-type') || '', /json/);
  assert.match(manRes.headers.get('cache-control') || '', /must-revalidate|no-cache/);
  assert.doesNotMatch(manRes.headers.get('cache-control') || '', /immutable/);
  const mp3 = await fetch(`http://localhost:${PORT}/voices/xiaobao/m1.mp3`);
  assert.equal(mp3.status, 200);
  assert.equal(mp3.headers.get('content-type'), 'audio/mpeg');
  assert.match(mp3.headers.get('cache-control') || '', /must-revalidate|no-cache/);
  assert.doesNotMatch(mp3.headers.get('cache-control') || '', /immutable/);
  const busted = await fetch(`http://localhost:${PORT}/voices/xiaobao/ph_dice.mp3?v=test`);
  assert.equal(busted.status, 200);
  assert.equal(busted.headers.get('content-type'), 'audio/mpeg');
  assert.equal(busted.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  assert.ok((await busted.arrayBuffer()).byteLength > 200);
  const bareDice = await fetch(`http://localhost:${PORT}/voices/xiaobao/ph_dice.mp3`);
  assert.equal(bareDice.status, 200);
  assert.match(bareDice.headers.get('cache-control') || '', /must-revalidate|no-cache/);
  assert.doesNotMatch(bareDice.headers.get('cache-control') || '', /immutable/);
  const buf = Buffer.from(await mp3.arrayBuffer());
  assert.ok(buf.length > 200);
  const phase = await fetch(`http://localhost:${PORT}/voices/lucy/ph_next_round.mp3`);
  assert.equal(phase.status, 200);
  assert.equal(phase.headers.get('content-type'), 'audio/mpeg');
  assert.ok((await phase.arrayBuffer()).byteLength > 200);
  for (const pack of PACKS) {
    const hello = await fetch(`http://localhost:${PORT}/voices/${pack}/hello.mp3`);
    assert.equal(hello.status, 200, pack + '/hello.mp3');
    assert.equal(hello.headers.get('content-type'), 'audio/mpeg');
    assert.ok((await hello.arrayBuffer()).byteLength > 200, pack + ' hello 太小');
    for (const clip of ['bc_1', 'bc_2', 'bc_3', 'bc_4']) {
      const bc = await fetch(`http://localhost:${PORT}/voices/${pack}/${clip}.mp3`);
      assert.equal(bc.status, 200, pack + '/' + clip + '.mp3');
      assert.equal(bc.headers.get('content-type'), 'audio/mpeg');
      assert.ok((await bc.arrayBuffer()).byteLength > 200, pack + ' ' + clip + ' 太小');
    }
  }
  for (const clip of ['ph_add_bot', 'ph_start_seat', 'ph_stir_winds', 'ph_tap_wash']) {
    const r = await fetch(`http://localhost:${PORT}/voices/hardy/${clip}.mp3`);
    assert.equal(r.status, 200, clip);
    assert.equal(r.headers.get('content-type'), 'audio/mpeg');
    assert.ok((await r.arrayBuffer()).byteLength > 200, clip + ' 太小');
  }
  const home = await fetch(`http://localhost:${PORT}/`);
  assert.equal(home.headers.get('cache-control'), 'no-cache');
  const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
  const ver = html.match(/window\.__VOICE_VER__\s*=\s*"([0-9a-f]{8})"/);
  assert.ok(ver && ver[1], 'build.js 應寫入語音內容雜湊');
  const app = fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8');
  assert.match(app, /function voiceUrl\(pack, clip\)/);
  assert.match(app, /\?v=/);
  assert.match(html, /function voiceUrl\(pack, clip\)/);
  assert.match(html, /fetch\(voiceUrl\(pack, clip\)\)/);
  assert.match(html, /voiceUrl\(pack, clip\)/);
  console.log('voices ok');
} finally { sv.kill(); }
