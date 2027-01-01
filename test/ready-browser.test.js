// 真的用 Chromium 點準備：桌機與直拿手機（畫面轉 90 度）都要能開始
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const PORT = 3923;
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(p => fs.existsSync(p));
assert.ok(chrome, '需要本機 Chrome 才能做準備按鈕測試');

const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
  env: { ...process.env, PORT, MJ_FAST: '1' }
});
sv.stderr.on('data', d => process.stderr.write(d));
const nap = ms => new Promise(r => setTimeout(r, ms));

async function tapEl(page, sel) {
  await page.waitForSelector(sel, { timeout: 10000 });
  await page.waitForFunction(s => {
    const el = document.querySelector(s); if (!el || el.hidden || el.disabled) return false;
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    return r.width > 8 && r.height > 8 && x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight;
  }, { timeout: 10000 }, sel);
  const box = await page.$eval(sel, el => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, hidden: el.hidden, disabled: el.disabled, w: r.width, h: r.height };
  });
  assert.ok(box.w > 8 && box.h > 8, sel + ' 應有可點範圍，實際 ' + box.w + 'x' + box.h);
  assert.equal(box.hidden, false, sel + ' 應看得到');
  assert.equal(box.disabled, false, sel + ' 應可按');
  const top = await page.evaluate((x, y) => {
    const el = document.elementFromPoint(x, y);
    return el ? (el.id || el.closest('button')?.id || el.tagName) : '';
  }, box.x, box.y);
  assert.ok(String(top).includes(sel.slice(1)) || ['ready', 'bot', 'next'].includes(top), sel + ' 被擋住：' + top);
  if (page.viewport()?.hasTouch) await page.touchscreen.tap(box.x, box.y);
  else await page.mouse.click(box.x, box.y);
}

async function openTable(page, name) {
  await page.goto(`http://127.0.0.1:${PORT}/?play=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => document.getElementById('net')?.textContent !== '連線中…', { timeout: 15000 });
  await page.click('#name', { clickCount: 3 });
  await page.type('#name', name);
  await page.click('#open');
  await page.waitForSelector('#room:not([hidden])', { timeout: 10000 });
  await page.waitForFunction(() => !document.getElementById('say')?.textContent?.includes('3D 牌桌載入失敗'), { timeout: 15000 });
  await page.waitForSelector('#bot', { timeout: 8000 });
  await page.waitForFunction(() => {
    const el = document.getElementById('bot'); if (!el) return false;
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    return r.width > 8 && r.height > 8 && x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight;
  }, { timeout: 10000 });
  for (let i = 0; i < 3; i++) {
    await tapEl(page, '#bot');
    await nap(180);
  }
  await page.waitForFunction(() => [...document.querySelectorAll('#pseats .ps')].filter(el => !el.classList.contains('free')).length === 4, { timeout: 8000 });
  await page.waitForFunction(() => {
    const b = document.getElementById('ready');
    return b && !b.hidden && !b.disabled;
  }, { timeout: 8000 });
}

async function waitReadyClick(page) {
  await page.waitForFunction(() => {
    const b = document.getElementById('ready');
    return b && !b.hidden && !b.disabled;
  }, { timeout: 20000 });
  await tapEl(page, '#ready');
}

async function waitUntil(page, pred, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await page.evaluate(() => ({
      panel: document.getElementById('panel') && !document.getElementById('panel').hidden,
      wash: document.getElementById('auto') && !document.getElementById('auto').hidden,
      readyText: document.getElementById('ready')?.textContent || '',
      readyHidden: document.getElementById('ready')?.hidden,
      readyDisabled: document.getElementById('ready')?.disabled,
      say: document.getElementById('say')?.textContent || ''
    }));
    if (pred(s)) return s;
    await nap(80);
  }
  throw new Error('timeout ' + label);
}

async function runViewport(browser, viewport, name) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  page.on('pageerror', err => console.error(name, err));
  await openTable(page, name);
  if (viewport.isMobile) {
    const rot = await page.evaluate(() => document.body.classList.contains('rot'));
    assert.equal(rot, true, '直拿手機應把舞台轉 90 度');
  }

  await waitReadyClick(page);
  await waitUntil(page, s => !s.panel, 15000, name + ' 等人準備後應開始');

  await waitUntil(page, s => /開始洗牌/.test(s.readyText) || s.wash, 60000, name + ' 應進入入座或洗牌');
  const seated = await page.evaluate(() => document.getElementById('ready')?.textContent || '');
  if (/開始洗牌/.test(seated)) await waitReadyClick(page);
  const washT0 = Date.now();
  while (Date.now() - washT0 < 60000) {
    const s = await page.evaluate(() => ({
      ph: window.mj?.table?.G?.ph,
      wash: document.getElementById('auto') && !document.getElementById('auto').hidden,
      readyText: document.getElementById('ready')?.textContent || '',
      readyHidden: document.getElementById('ready')?.hidden
    }));
    if (s.ph === 2 || s.wash || /砌牌/.test(s.readyText)) break;
    if (/開始洗牌/.test(s.readyText) && !s.readyHidden) await waitReadyClick(page);
    await nap(200);
    if (Date.now() - washT0 >= 60000) throw new Error('timeout ' + name + ' 應進入洗牌');
  }
  await waitReadyClick(page);
  await waitUntil(page, s => !s.wash, 20000, name + ' 洗好了之後應離開洗牌');
  await page.close();
}

let browser;
try {
  await nap(900);
  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist']
  });
  await runViewport(browser, { width: 1100, height: 720, deviceScaleFactor: 1 }, '桌機');
  await runViewport(browser, { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, '手機');
  console.log('ready browser ok');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  sv.kill();
}
