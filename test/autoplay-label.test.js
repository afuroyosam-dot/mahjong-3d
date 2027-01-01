// 自動代打按鈕：關閉顯示自動代打off，開啟顯示自動代打on
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(root, 'src/app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'src/head.html'), 'utf8');

assert.match(app, /set\(btn, on \? '自動代打on' : '自動代打off'\)/, '同步與切換時應寫入 on/off 標籤');
assert.match(html, /id="playauto"[^>]*>自動代打off</, '初始畫面應顯示自動代打off');
assert.match(html, /id="quickhud"/, '打牌時應有常駐快捷開關列');
assert.match(html, /id="playautoSet"/, '設定頁也應保留自動代打');
assert.match(html, /id="autowaitSet"/, '設定頁也應保留自動等胡');
assert.doesNotMatch(app, /關閉代打/, '不應再使用關閉代打舊文案');

const label = on => on ? '自動代打on' : '自動代打off';
assert.equal(label(false), '自動代打off');
assert.equal(label(true), '自動代打on');

console.log('autoplay label ok');
