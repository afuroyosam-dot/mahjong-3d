// 內建瀏覽器 UA 判斷，以及跳出系統瀏覽器的網址
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(ROOT, 'src/openBrowser.js'), 'utf8');
const ctx = { console, URL, encodeURIComponent };
vm.createContext(ctx);
vm.runInContext(src + `
this.detectInAppKind = detectInAppKind;
this.isInAppUa = isInAppUa;
this.buildOpenBrowserHop = buildOpenBrowserHop;
this.lineExternalUrl = lineExternalUrl;
this.androidIntentUrl = androidIntentUrl;
this.iosSafariUrl = iosSafariUrl;
this.withInviteParams = withInviteParams;
`, ctx);

const UA = {
  lineIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari/604.1 Line/14.0.0',
  lineAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 Line/14.0.0',
  igIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 312.0.0.0.0',
  igAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 Instagram 312.0.0.0.0',
  fb: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/450.0.0.0.0;]',
  messenger: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/450.0]',
  threads: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Barcelona 300.0.0.0.0',
  safari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  chrome: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36'
};

assert.equal(ctx.detectInAppKind(UA.lineIos), 'line');
assert.equal(ctx.detectInAppKind(UA.igIos), 'instagram');
assert.equal(ctx.detectInAppKind(UA.fb), 'facebook');
assert.equal(ctx.detectInAppKind(UA.messenger), 'messenger');
assert.equal(ctx.detectInAppKind(UA.threads), 'threads');
assert.equal(ctx.detectInAppKind(UA.safari), '');
assert.equal(ctx.detectInAppKind(UA.chrome), '');
assert.equal(ctx.isInAppUa(UA.igAndroid), true);

const href = 'https://mahjong.example/play?foo=1#table-2468';
const kept = ctx.withInviteParams(href, '2468');
assert.equal(kept.searchParams.get('room'), '2468');
assert.equal(kept.searchParams.get('foo'), '1');
assert.equal(kept.hash, '#table-2468');

const line = ctx.lineExternalUrl('https://mahjong.example/?room=2468#table-2468', '2468');
assert.match(line, /openExternalBrowser=1/);
assert.match(line, /room=2468/);
assert.match(line, /#table-2468/);

const intent = ctx.androidIntentUrl('https://mahjong.example/app?room=1357#table-1357', '1357');
assert.match(intent, /^intent:\/\/mahjong\.example\/app\?/);
assert.match(intent, /scheme=https/);
assert.match(intent, /package=com\.android\.chrome/);
assert.match(intent, /S\.browser_fallback_url=/);
assert.match(decodeURIComponent(intent), /room=1357/);
assert.match(decodeURIComponent(intent), /#table-1357/);

const safariHop = ctx.iosSafariUrl('https://mahjong.example/?room=2468#table-2468', '2468');
assert.equal(safariHop.startsWith('x-safari-https://mahjong.example/'), true);
assert.match(safariHop, /room=2468/);
assert.match(safariHop, /#table-2468/);

const lineHop = ctx.buildOpenBrowserHop('https://mahjong.example/?room=2468', UA.lineAndroid, '2468');
assert.equal(lineHop.kind, 'line');
assert.equal(lineHop.auto, true);
assert.match(lineHop.url, /openExternalBrowser=1/);

const androidHop = ctx.buildOpenBrowserHop('https://mahjong.example/?room=2468', UA.igAndroid, '2468');
assert.equal(androidHop.kind, 'android');
assert.equal(androidHop.auto, true);
assert.match(androidHop.url, /^intent:\/\//);

const iosHop = ctx.buildOpenBrowserHop('https://mahjong.example/?room=2468', UA.igIos, '2468');
assert.equal(iosHop.kind, 'ios');
assert.equal(iosHop.auto, false);
assert.match(iosHop.url, /^x-safari-https:\/\//);

console.log('open browser ok');
