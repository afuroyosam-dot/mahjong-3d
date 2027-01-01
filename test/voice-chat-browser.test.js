// 兩個獨立瀏覽器同桌：晚開麥的一方也要把聲音送出去
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const PORT = 3947;
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(p => fs.existsSync(p));
assert.ok(chrome, '需要本機 Chrome 才能做語音互通測試');

const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
  env: { ...process.env, PORT, MJ_FAST: '1' }
});
sv.stderr.on('data', d => process.stderr.write(d));
const nap = ms => new Promise(r => setTimeout(r, ms));

async function launch() {
  return puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required']
  });
}

async function openJoin(page, name, code) {
  await page.goto(`http://127.0.0.1:${PORT}/?play=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => document.getElementById('net')?.textContent !== '連線中…', { timeout: 15000 });
  await page.click('#name', { clickCount: 3 });
  await page.type('#name', name);
  if (!code) await page.click('#open');
  else {
    await page.click('#code', { clickCount: 3 });
    await page.type('#code', code);
    await page.click('#join');
  }
  await page.waitForSelector('#room:not([hidden])', { timeout: 12000 });
  await page.waitForFunction(() => window.mjMic && window.mj?.table, { timeout: 8000 });
}

async function waitConnected(page, ms = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const states = await page.evaluate(() => window.mjMic.peerStates || []);
    if (states.some(s => (s.remoteTracks || []).includes('live'))) {
      return states;
    }
    await nap(150);
  }
  return page.evaluate(() => window.mjMic.peerStates || []);
}

let browserA, browserB;
try {
  await nap(900);
  browserA = await launch();
  browserB = await launch();
  const a = await browserA.newPage();
  const b = await browserB.newPage();
  a.on('pageerror', err => console.error(err));
  b.on('pageerror', err => console.error(err));
  await a.setViewport({ width: 1100, height: 720 });
  await b.setViewport({ width: 1100, height: 720 });
  await openJoin(a, '阿甲');
  const code = await a.$eval('#rc', el => el.textContent.trim());
  await openJoin(b, '阿乙', code);
  await nap(500);

  const seatA = await a.evaluate(() => window.mj.table.G.seats.indexOf(window.mj.table.me));
  const seatB = await b.evaluate(() => window.mj.table.G.seats.indexOf(window.mj.table.me));
  assert.notEqual(seatA, seatB);
  const lower = seatA < seatB ? a : b;
  const higher = seatA < seatB ? b : a;

  await lower.evaluate(() => window.mjMic.setMic(true));
  await lower.waitForFunction(() => window.mjMic.capturing === true, { timeout: 5000 });
  await nap(400);
  await higher.evaluate(() => window.mjMic.setMic(true));
  await higher.waitForFunction(() => window.mjMic.capturing === true, { timeout: 5000 });

  const lowerStates = await waitConnected(lower);
  const higherStates = await waitConnected(higher);
  assert.ok(lowerStates.some(s => (s.remoteTracks || []).includes('live')), '晚開麥的一方也要把聲音送到先開麥的人：' + JSON.stringify(lowerStates));
  assert.ok(higherStates.some(s => (s.remoteTracks || []).includes('live')), '先開麥的一方聲音要送到晚開麥的人：' + JSON.stringify(higherStates));

  const hidden = await lower.evaluate(() => document.getElementById('rtc-audio')?.hidden === true);
  assert.equal(hidden, false, '遠端語音元件不可用 hidden 藏起來');
  const rtcStat = await lower.$eval('#rtcstat', el => el.textContent);
  assert.match(rtcStat, /TURN|語音/);

  console.log('voice chat browser ok');
} finally {
  if (browserA) await browserA.close();
  if (browserB) await browserB.close();
  sv.kill();
}
