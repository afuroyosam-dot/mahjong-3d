// PWA：manifest、圖示、iOS meta、service worker 策略、伺服器 MIME 與快取
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const head = fs.readFileSync(path.join(ROOT, 'src/head.html'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');
const man = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/manifest.webmanifest'), 'utf8'));
const offline = fs.readFileSync(path.join(ROOT, 'public/offline.html'), 'utf8');
const pwa = fs.readFileSync(path.join(ROOT, 'src/pwa.js'), 'utf8');

assert.equal(man.name, '3D搓麻將');
assert.equal(man.short_name, '3D搓麻將');
assert.equal(man.lang, 'zh-Hant');
assert.equal(man.start_url, '/');
assert.equal(man.scope, '/');
assert.equal(man.display, 'fullscreen');
assert.deepEqual(man.display_override, ['fullscreen', 'standalone']);
assert.equal(man.orientation, 'landscape');
assert.equal(man.theme_color, '#8a2233');
assert.equal(man.background_color, '#240b13');
assert.ok(man.icons.some(i => i.sizes === '192x192' && i.src === '/icons/icon-192.png'));
assert.ok(man.icons.some(i => i.sizes === '512x512' && i.purpose === 'any'));
assert.ok(man.icons.some(i => i.sizes === '512x512' && i.purpose === 'maskable'));

function pngSize(file) {
  const b = fs.readFileSync(file);
  assert.equal(b[0], 0x89); assert.equal(b[1], 0x50);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}
assert.deepEqual(pngSize(path.join(ROOT, 'public/icons/icon-192.png')), { w: 192, h: 192 });
assert.deepEqual(pngSize(path.join(ROOT, 'public/icons/icon-512.png')), { w: 512, h: 512 });
assert.deepEqual(pngSize(path.join(ROOT, 'public/icons/icon-maskable-512.png')), { w: 512, h: 512 });
assert.deepEqual(pngSize(path.join(ROOT, 'public/icons/apple-touch-icon.png')), { w: 180, h: 180 });
assert.ok(fs.existsSync(path.join(ROOT, 'src/icons/icon.svg')));
assert.ok(fs.existsSync(path.join(ROOT, 'public/icons/favicon.svg')));

assert.match(head, /rel="manifest"/);
assert.match(head, /apple-mobile-web-app-capable/);
assert.match(head, /apple-mobile-web-app-status-bar-style" content="black-translucent"/);
assert.match(head, /apple-mobile-web-app-title" content="3D搓麻將"/);
assert.match(head, /<title>3D搓麻將<\/title>/);
assert.match(head, /viewport-fit=cover/);
assert.match(head, /safe-area-inset/);
assert.match(head, /apple-touch-icon/);
assert.match(html, /安裝 3D搓麻將/);
assert.match(html, /先加到主畫面/);
assert.match(html, /先直接玩/);
assert.match(html, /safe-area-inset-top/);
assert.match(html, /有新版本，點此更新/);
assert.match(html, /serviceWorker/);
assert.match(offline, /需要網路才能連線打牌/);
assert.match(pwa, /beforeinstallprompt/);
assert.match(pwa, /加入主畫面|Safari/);
assert.match(fs.readFileSync(path.join(ROOT, 'src/tutorial.js'), 'utf8'), /beforeinstallprompt/);
assert.match(fs.readFileSync(path.join(ROOT, 'src/tutorial.js'), 'utf8'), /standalone/);
assert.match(pwa, /orientation/);
assert.match(sw, /const BUILD = '[0-9a-f]{12}'/);
assert.match(sw, /mj-precache-' \+ BUILD/);
assert.doesNotMatch(sw, /__BUILD_HASH__/);
assert.match(sw, /\/healthz/);
assert.match(sw, /\/api\//);
assert.match(sw, /p === '\/api'/);
assert.match(sw, /\/ws/);
assert.match(sw, /skipPath/);
assert.match(sw, /SKIP_WAITING/);
assert.match(sw, /offline\.html/);

const PORT = 3961;
const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], { env: { ...process.env, PORT, MJ_FAST: '1' } });
sv.stderr.on('data', d => process.stderr.write(d));
const nap = ms => new Promise(r => setTimeout(r, ms));

try {
  await nap(800);
  const manRes = await fetch(`http://localhost:${PORT}/manifest.webmanifest`);
  assert.equal(manRes.status, 200);
  assert.match(manRes.headers.get('content-type') || '', /manifest\+json|json/);
  assert.equal(manRes.headers.get('cache-control'), 'no-cache');
  const swRes = await fetch(`http://localhost:${PORT}/sw.js`);
  assert.equal(swRes.status, 200);
  assert.match(swRes.headers.get('content-type') || '', /javascript/);
  assert.equal(swRes.headers.get('cache-control'), 'no-cache');
  assert.equal(swRes.headers.get('service-worker-allowed'), '/');
  const icon = await fetch(`http://localhost:${PORT}/icons/icon-192.png`);
  assert.equal(icon.status, 200);
  assert.equal(icon.headers.get('content-type'), 'image/png');
  const apple = await fetch(`http://localhost:${PORT}/icons/apple-touch-icon.png`);
  assert.equal(apple.status, 200);
  const off = await fetch(`http://localhost:${PORT}/offline.html`);
  assert.equal(off.status, 200);
  assert.match(await off.text(), /需要網路才能連線打牌/);
  const health = await fetch(`http://localhost:${PORT}/healthz`);
  assert.equal(await health.text(), 'ok');
  console.log('pwa ok');
} finally { sv.kill(); }
