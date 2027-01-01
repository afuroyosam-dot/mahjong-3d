// 開 AI 不可要麥克風；開麥才收音；關麥釋放軌道並回到播放
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const PORT = 3991;
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(p => fs.existsSync(p));
assert.ok(chrome, '需要本機 Chrome 才能做音訊工作階段測試');

const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
  env: { ...process.env, PORT, MJ_FAST: '1' }
});
sv.stderr.on('data', d => process.stderr.write(d));
const nap = ms => new Promise(r => setTimeout(r, ms));

async function openTable(page, name) {
  await page.goto(`http://127.0.0.1:${PORT}/?play=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => document.getElementById('net')?.textContent !== '連線中…', { timeout: 15000 });
  await page.click('#name', { clickCount: 3 });
  await page.type('#name', name);
  await page.click('#open');
  await page.waitForSelector('#room:not([hidden])', { timeout: 10000 });
}

let browser;
try {
  await nap(900);
  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  page.on('pageerror', err => console.error(err));
  await openTable(page, '音訊桌');

  await page.evaluate(() => {
    window.__gum = 0;
    const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (...args) => {
      window.__gum++;
      window.__gumConstraints = args[0];
      const stream = await orig(...args);
      window.__lastStream = stream;
      return stream;
    };
  });

  const before = await page.evaluate(() => ({
    gum: window.__gum,
    micOn: window.mjMic.micOn,
    capturing: window.mjMic.capturing,
    live: window.mjMic.captureLive,
    session: window.mjMic.audioSessionType,
    ai: window.mjMic.aiChat
  }));
  assert.equal(before.micOn, false);
  assert.equal(before.capturing, false);
  assert.equal(before.gum, 0, '進桌尚未開麥不可呼叫 getUserMedia');

  await page.evaluate(() => window.mjMic.toggleAiChat(true));
  await nap(250);
  const afterAi = await page.evaluate(() => ({
    gum: window.__gum,
    micOn: window.mjMic.micOn,
    capturing: window.mjMic.capturing,
    ai: window.mjMic.aiChat
  }));
  assert.equal(afterAi.ai, true);
  assert.equal(afterAi.micOn, false);
  assert.equal(afterAi.capturing, false);
  assert.equal(afterAi.gum, 0, '只開 AI 互動不可呼叫 getUserMedia');

  await page.evaluate(() => window.mjMic.setMic(true));
  await page.waitForFunction(() => window.mjMic.capturing === true, { timeout: 5000 });
  const on = await page.evaluate(() => ({
    gum: window.__gum,
    capturing: window.mjMic.capturing,
    live: window.mjMic.captureLive,
    echo: window.__gumConstraints?.audio?.echoCancellation,
    agc: window.__gumConstraints?.audio?.autoGainControl,
    tracks: window.__lastStream?.getTracks?.().map(t => t.readyState) || []
  }));
  assert.ok(on.gum >= 1, '開麥才呼叫 getUserMedia');
  assert.equal(on.capturing, true);
  assert.ok(on.live >= 1);
  assert.equal(on.echo, true);
  assert.equal(on.agc, false, '沒有真人通話時不要開自動增益');
  assert.ok(on.tracks.every(s => s === 'live'));

  await page.evaluate(() => window.mjMic.setMic(false));
  await nap(80);
  const off = await page.evaluate(() => ({
    micOn: window.mjMic.micOn,
    capturing: window.mjMic.capturing,
    live: window.mjMic.captureLive,
    session: window.mjMic.audioSessionType,
    tracks: window.__lastStream?.getTracks?.().map(t => t.readyState) || []
  }));
  assert.equal(off.micOn, false);
  assert.equal(off.capturing, false);
  assert.equal(off.live, 0);
  assert.ok(off.tracks.every(s => s === 'ended'), '關麥必須 stop 所有軌道');
  if (off.session) assert.equal(off.session, 'playback');

  await page.evaluate(() => {
    const btn = document.getElementById('micmode');
    if (btn && btn.getAttribute('aria-pressed') !== 'true') btn.click();
  });
  await page.evaluate(() => window.mjMic.setMic(true));
  await nap(80);
  const pttArmed = await page.evaluate(() => ({
    micOn: window.mjMic.micOn,
    capturing: window.mjMic.capturing,
    live: window.mjMic.captureLive
  }));
  assert.equal(pttArmed.micOn, true);
  assert.equal(pttArmed.capturing, false, '按住說話未按下不可保持收音');
  assert.equal(pttArmed.live, 0);

  console.log('audio session browser ok');
} finally {
  if (browser) await browser.close();
  sv.kill();
}
