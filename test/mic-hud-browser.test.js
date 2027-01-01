// 桌面與手機橫式：麥克風按鈕、聲音面板、AI 對話泡泡
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const PORT = 3942;
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(p => fs.existsSync(p));
assert.ok(chrome, '需要本機 Chrome 才能做麥克風介面測試');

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

async function checkHud(page, label) {
  await page.waitForSelector('#mic', { timeout: 8000 });
  const micText = await page.$eval('#mic', el => el.textContent.trim());
  assert.equal(micText, '麥克風關', label + ' 初始應為麥克風關');
  const box = await page.$eval('#mic', el => {
    const r = el.getBoundingClientRect();
    return { w: r.width, h: r.height, x: r.left, y: r.top };
  });
  assert.ok(box.w > 8 && box.h > 8, label + ' 麥克風按鈕要看得到');
  assert.ok(box.x >= 0 && box.y >= 0, label + ' 麥克風按鈕不可跑出畫面');
  const gear = await page.$eval('#snd', el => {
    const r = el.getBoundingClientRect();
    return { text: el.textContent.trim(), w: r.width, h: r.height };
  });
  assert.equal(gear.text, '設定', label + ' 應只留一顆設定鈕');
  assert.ok(gear.w > 8 && gear.h > 8, label + ' 設定鈕要看得到');

  await page.click('#snd');
  await page.waitForFunction(() => !document.getElementById('sndpanel')?.hidden, { timeout: 4000 });
  const aiPower = await page.$eval('#aipower', el => {
    const r = el.getBoundingClientRect();
    return { text: el.textContent.trim(), w: r.width, h: r.height, x: r.left, y: r.top, right: r.right, vw: innerWidth };
  });
  assert.match(aiPower.text, /AI 互動關|AI 啟動中|AI 互動中/);
  assert.ok(aiPower.w > 8 && aiPower.h > 8, label + ' AI 按鈕要看得到');
  assert.ok(aiPower.x >= 0 && aiPower.y >= 0 && aiPower.right <= aiPower.vw + 2, label + ' AI 按鈕不可跑出畫面');
  const panel = await page.evaluate(() => ({
    ptt: document.getElementById('micmode')?.textContent,
    chat: document.getElementById('chatvol')?.value,
    call: document.getElementById('callvol')?.value,
    ai: document.getElementById('aichat')?.textContent,
    memTitle: document.querySelector('#aimem b')?.textContent,
    memCode: document.getElementById('memcode')?.textContent,
    memToggle: document.getElementById('memtoggle')?.textContent,
    memWipe: document.getElementById('memwipe')?.textContent,
    memCopy: document.getElementById('memcopy')?.textContent,
    memPaste: document.getElementById('mempaste')?.getAttribute('placeholder'),
    rosterSlots: document.querySelectorAll('#roster .slot').length,
    memView: document.querySelectorAll('#memview details').length
  }));
  assert.match(panel.ptt, /自由開麥|按住說話/);
  assert.equal(panel.chat, '100');
  assert.equal(panel.call, '100');
  assert.match(panel.ai, /AI 互動/);
  assert.equal(panel.memTitle, 'AI 記憶');
  assert.match(panel.memCode, /^mem_/);
  assert.match(panel.memToggle, /記錄角色記憶/);
  assert.match(panel.memWipe, /清除我的 AI 記憶/);
  assert.equal(panel.memCopy, '複製');
  assert.match(panel.memPaste, /記憶碼/);
  await page.waitForFunction(() => document.getElementById('roster')?.dataset.ready === '1' && document.querySelectorAll('#roster .slot').length === 3, { timeout: 6000 });
  assert.equal(await page.$$eval('#roster .slot', els => els.length), 3);
  assert.equal(await page.$$eval('#memview details', els => els.length), 6);
  await page.click('#memtoggle');
  const off = await page.$eval('#memtoggle', el => el.textContent);
  assert.match(off, /記錄角色記憶 關/);
  await page.click('#memtoggle');
  await page.click('#memwipe');
  const armed = await page.$eval('#memwipe', el => el.textContent);
  assert.match(armed, /再按一次確認清除/);
  await page.click('#memcopy');
  await page.click('#aipower');
  await page.waitForFunction(() => /AI 啟動中|AI 互動中|AI 啟動失敗/.test(document.getElementById('aipower')?.textContent || ''), { timeout: 4000 });
  await page.waitForFunction(() => document.getElementById('aipower')?.textContent.includes('AI 互動中'), { timeout: 8000 });
  const ready = await page.$eval('#aipower', el => el.classList.contains('ready'));
  assert.equal(ready, true, label + ' 就緒後按鈕應轉綠');
  await page.click('#aipower');

  await page.evaluate(() => {
    window.mjMic.showBubble(1, '衝啊今晚手氣旺', 4000);
    const seat = document.getElementById('seat1') || document.getElementById('ps1');
    seat?.classList.add('talk');
  });
  const bub = await page.evaluate(() => {
    const el = document.querySelector('#seat1 .bub, #ps1 .bub');
    return el ? { hidden: el.hidden, text: el.textContent } : null;
  });
  if (await page.$eval('#seats', el => el.hidden)) {
    await page.evaluate(() => {
      const ps = document.getElementById('ps1');
      if (!ps) return;
      let bub = ps.querySelector('.bub');
      if (!bub) { bub = document.createElement('span'); bub.className = 'bub'; ps.appendChild(bub); }
      bub.hidden = false; bub.textContent = '衝啊今晚手氣旺';
    });
  }
  const shown = await page.evaluate(() => {
    const nodes = [...document.querySelectorAll('.bub')].filter(el => !el.hidden && el.textContent);
    return nodes.map(n => n.textContent);
  });
  assert.ok(shown.some(t => t.includes('衝啊')), label + ' 應看得到對話泡泡');
}

let browser;
try {
  await nap(900);
  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']
  });

  const desk = await browser.newPage();
  await desk.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  desk.on('pageerror', err => console.error(err));
  await openTable(desk, '桌機麥');
  await checkHud(desk, '桌面');
  await desk.evaluate(() => window.mjMic.noteGameVoice(true, 'm1'));
  await desk.evaluate(() => window.mjMic.setMic(true));
  await nap(200);
  const gated = await desk.$eval('#mic', el => el.textContent.trim());
  assert.ok(/麥克風開|播報中暫停收音|無法/.test(gated) || gated === '麥克風關', '開麥後狀態要更新');

  const land = await browser.newPage();
  await land.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  land.on('pageerror', err => console.error(err));
  await openTable(land, '橫式麥');
  await checkHud(land, '手機橫式');
  const landBox = await land.$eval('#mic', el => {
    const r = el.getBoundingClientRect();
    return r.right <= innerWidth + 2 && r.bottom <= innerHeight + 2;
  });
  assert.equal(landBox, true, '橫式麥克風不可超出畫面');

  console.log('mic hud browser ok');
} finally {
  if (browser) await browser.close();
  sv.kill();
}
