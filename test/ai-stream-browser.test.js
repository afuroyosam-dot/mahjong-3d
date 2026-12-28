// 桌面與手機橫式：AI 串流泡泡、取消與墊話 404 不炸畫面
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const PORT = 3988;
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(p => fs.existsSync(p));
assert.ok(chrome, '需要本機 Chrome 才能做串流介面測試');

const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
  env: { ...process.env, PORT, MJ_FAST: '1' }
});
sv.stderr.on('data', d => process.stderr.write(d));
const nap = ms => new Promise(r => setTimeout(r, ms));

async function openTable(page, name) {
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => document.getElementById('net')?.textContent !== '連線中…', { timeout: 15000 });
  await page.click('#name', { clickCount: 3 });
  await page.type('#name', name);
  await page.click('#open');
  await page.waitForSelector('#room:not([hidden])', { timeout: 10000 });
}

async function smoke(page, label) {
  await page.evaluate(() => {
    window.mjMic.toggleAiChat(true);
  });
  await page.waitForFunction(() => /AI 啟動中|AI 互動中|AI 啟動失敗/.test(document.getElementById('aipower')?.textContent || ''), { timeout: 4000 });
  await page.evaluate(() => {
    window.mjMic.onNet({ t: 'ai_thinking', seat: 1, name: '阿雄', actor: 'hardy', from: 'speech' });
    window.mjMic.onNet({ t: 'ai_stream_start', turnId: 7, seat: 1, name: '阿雄', actor: 'hardy', format: 'pcm_24000', sampleRate: 24000 });
    window.mjMic.onNet({ t: 'ai_stream_text', turnId: 7, seat: 1, text: '衝啊今晚' });
  });
  await nap(80);
  const mid = await page.evaluate(() => [...document.querySelectorAll('.bub')].filter(el => !el.hidden).map(el => el.textContent));
  assert.ok(mid.some(t => t.includes('衝啊今晚')), label + ' 串流文字要 progressive 顯示');
  await page.evaluate(() => {
    window.mjMic.onNet({ t: 'ai_stream_cancel', turnId: 7, seat: 1 });
  });
  await nap(80);
  const talk = await page.evaluate(() => document.getElementById('seat1')?.classList.contains('talk') || document.getElementById('ps1')?.classList.contains('talk'));
  assert.equal(!!talk, false, label + ' 取消後不應維持說話光圈');
  const power = await page.$eval('#aipower', el => el.textContent.trim());
  assert.match(power, /AI 互動/);
}

let browser;
try {
  await nap(900);
  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist']
  });
  const desk = await browser.newPage();
  await desk.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  desk.on('pageerror', err => { throw err; });
  await openTable(desk, '桌機串流');
  await smoke(desk, '桌面');

  const land = await browser.newPage();
  await land.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  land.on('pageerror', err => { throw err; });
  await openTable(land, '橫式串流');
  await smoke(land, '手機橫式');
  console.log('ai stream browser ok');
} finally {
  if (browser) await browser.close();
  sv.kill();
}
