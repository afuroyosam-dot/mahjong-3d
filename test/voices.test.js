// 語音包檔案齊全，伺服器以 audio/mpeg 送出 MP3
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(new URL('../package.json', import.meta.url)));
const VOICES = path.join(ROOT, 'public/voices');
const PACKS = ['xiaobao', 'lucy', 'tiffy', 'hardy', 'xiaobai', 'djallen'];
const CLIPS = [
  'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7', 'm8', 'm9',
  'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9',
  's1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9',
  'z1', 'z2', 'z3', 'z4', 'z5', 'z6', 'z7',
  'chi', 'pon', 'kong', 'ankong', 'addkong', 'flower', 'ting', 'hu', 'zimo', 'pass', 'draw'
];

assert.equal(fs.existsSync(path.join(VOICES, 'manifest.json')), true, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(path.join(VOICES, 'manifest.json'), 'utf8'));
assert.equal(manifest.total_files, 270);
assert.deepEqual(manifest.packs.map(p => p.id), PACKS);

let n = 0;
for (const pack of PACKS) {
  for (const clip of CLIPS) {
    const f = path.join(VOICES, pack, clip + '.mp3');
    assert.equal(fs.existsSync(f), true, f);
    assert.ok(fs.statSync(f).size > 200, f + ' too small');
    n++;
  }
}
assert.equal(n, 270);

const PORT = 3919;
const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
  env: { ...process.env, PORT, MJ_FAST: '1' }
});
sv.stderr.on('data', d => process.stderr.write(d));
const nap = ms => new Promise(r => setTimeout(r, ms));

try {
  await nap(900);
  const man = await fetch(`http://localhost:${PORT}/voices/manifest.json`);
  assert.equal(man.status, 200);
  assert.match(man.headers.get('content-type') || '', /application\/json/);
  assert.match(man.headers.get('cache-control') || '', /immutable/);
  const mp3 = await fetch(`http://localhost:${PORT}/voices/xiaobao/m1.mp3`);
  assert.equal(mp3.status, 200);
  assert.equal(mp3.headers.get('content-type'), 'audio/mpeg');
  assert.match(mp3.headers.get('cache-control') || '', /public, max-age=31536000, immutable/);
  const buf = Buffer.from(await mp3.arrayBuffer());
  assert.ok(buf.length > 200);
  console.log('voices ok');
} finally {
  sv.kill();
}
