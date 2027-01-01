// 教學首頁：原始碼、邀請連結、QR、獨立視窗略過
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const head = fs.readFileSync(path.join(ROOT, 'src/head.html'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const tut = fs.readFileSync(path.join(ROOT, 'src/tutorial.js'), 'utf8');
const qr = fs.readFileSync(path.join(ROOT, 'src/qr.js'), 'utf8');
const app = fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8');

assert.match(head, /id="tut"/);
assert.match(head, /先加到主畫面/);
assert.match(head, /先直接玩/);
assert.match(head, /加入主畫面/);
assert.match(head, /安裝應用程式/);
assert.match(head, /請先用 Safari \/ Chrome 開啟/);
assert.match(head, /data-tab="ios"/);
assert.match(head, /data-tab="android"/);
assert.match(head, /data-tab="inapp"/);
assert.match(head, /data-tab="desktop"/);
assert.match(head, /safe-area-inset-top/);
assert.match(head, /safe-area-inset-bottom/);
assert.match(head, /Noto Serif TC/);
assert.match(head, /tut-boot/);
assert.doesNotMatch(head, /id="tut"[\s\S]*rotate\(90deg\)/);
assert.match(html, /先加到主畫面/);
assert.match(html, /function qrSvg/);
assert.match(html, /mjTutorial/);
assert.match(tut, /display-mode: standalone/);
assert.match(tut, /beforeinstallprompt/);
assert.match(tut, /Instagram/);
assert.match(tut, /Messenger/);
assert.match(tut, /searchParams.set\('room'/);
assert.match(app, /shouldHold/);
assert.match(app, /whenPlay/);

const ctx = { console };
vm.createContext(ctx);
vm.runInContext(qr + '\nthis.qrSvg = qrSvg;', ctx);
const svg = ctx.qrSvg('https://example.com/?room=2468#table-2468', 188);
assert.match(svg, /<svg /);
assert.match(svg, /QR Code/);
assert.ok(svg.includes('M'), 'QR 應畫出模組');
const dark = (svg.match(/M/g) || []).length;
assert.ok(dark > 40, 'QR 模組太少');

console.log('tutorial ok');
