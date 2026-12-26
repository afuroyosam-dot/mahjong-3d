// 手機縮放鎖：viewport 禁止縮放，輸入框字級至少 16px，避免 iOS 對焦時自動放大
import assert from 'node:assert';
import fs from 'node:fs';

const head = fs.readFileSync(new URL('../src/head.html', import.meta.url), 'utf8');
const app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
assert.match(head, /name="viewport"[^>]*user-scalable=no/);
assert.match(head, /name="viewport"[^>]*maximum-scale=1/);
assert.match(head, /touch-action:manipulation/);
assert.match(head, /#view\{[^}]*touch-action:none/);
assert.match(head, /#lobby\{[^}]*touch-action:pan-y/);
assert.match(head, /#rules\{[^}]*touch-action:pan-y/);
assert.match(head, /#res\{[^}]*touch-action:pan-y/);
assert.match(head, /input\{[^}]*font-size:17px/);
assert.match(app, /gesturestart/);
console.log('zoom lock ok');
