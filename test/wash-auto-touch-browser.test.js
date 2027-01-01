// 直拿轉 90 度：代搓開著時，手指拖過桌面仍要推動牌
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const PORT = 3996;
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(p => fs.existsSync(p));
assert.ok(chrome, '需要本機 Chrome 才能做直拿洗牌觸控測試');

const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
  env: { ...process.env, PORT }
});
sv.stderr.on('data', d => process.stderr.write(d));
const nap = ms => new Promise(r => setTimeout(r, ms));

async function tapEl(page, sel) {
  await page.waitForFunction(s => {
    const el = document.querySelector(s); if (!el || el.hidden || el.disabled) return false;
    const r = el.getBoundingClientRect();
    return r.width > 8 && r.height > 8;
  }, { timeout: 15000 }, sel);
  await page.$eval(sel, el => el.click());
}

async function tiles(page) {
  return page.evaluate(() => {
    const s = window.mj.shown, out = [];
    for (let i = 0; i < 144; i++) out.push([s[i * 7], s[i * 7 + 2]]);
    return {
      ph: window.mj?.table?.G?.ph,
      auto: document.getElementById('autob')?.getAttribute('aria-pressed'),
      tiles: out,
      hands: window.mj.hands
    };
  });
}

function movedCount(before, after) {
  let n = 0, max = 0;
  for (let i = 0; i < 144; i++) {
    const d = Math.hypot(after.tiles[i][0] - before.tiles[i][0], after.tiles[i][1] - before.tiles[i][1]);
    if (d > 1.2) n++;
    if (d > max) max = d;
  }
  return { n, max };
}

async function waitPh(page, ph, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await page.evaluate(() => window.mj?.table?.G?.ph) === ph) return;
    await nap(80);
  }
  throw new Error('timeout ' + label + ' ph=' + await page.evaluate(() => window.mj?.table?.G?.ph));
}

let browser;
try {
  for (let i = 0; i < 50; i++) {
    try { if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) break; } catch {}
    await nap(100);
  }
  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  page.on('pageerror', err => console.error(err));
  await page.goto(`http://127.0.0.1:${PORT}/?play=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => document.getElementById('net')?.textContent !== '連線中…', { timeout: 20000 });
  await page.click('#name', { clickCount: 3 });
  await page.type('#name', '觸控洗牌');
  await tapEl(page, '#open');
  await page.waitForSelector('#room:not([hidden])', { timeout: 10000 });
  await page.waitForFunction(() => !document.getElementById('say')?.textContent?.includes('3D 牌桌載入失敗'), { timeout: 15000 });
  for (let i = 0; i < 3; i++) { await tapEl(page, '#bot'); await nap(180); }
  await page.waitForFunction(() => [...document.querySelectorAll('#pseats .ps')].filter(el => !el.classList.contains('free')).length === 4, { timeout: 12000 });
  await tapEl(page, '#ready');
  await page.waitForFunction(() => document.getElementById('panel')?.hidden, { timeout: 15000 });
  await waitPh(page, 6, 40000, '洗風牌');
  const stirBox = await page.evaluate(() => {
    const p = window.mj.client([0, 1.2, 0]);
    return { x: p[0], y: p[1] };
  });
  const stirT0 = Date.now();
  while (Date.now() - stirT0 < 8000) {
    if (await page.evaluate(() => window.mj?.table?.G?.ph) !== 6) break;
    await page.touchscreen.touchStart(stirBox.x, stirBox.y);
    for (let i = 0; i < 16; i++) {
      await page.touchscreen.touchMove(stirBox.x + Math.sin(i / 3) * 48, stirBox.y + Math.cos(i / 3) * 32);
      await nap(30);
    }
    await page.touchscreen.touchEnd();
  }
  const tWash = Date.now();
  while (Date.now() - tWash < 50000) {
    const st = await page.evaluate(() => ({
      ph: window.mj?.table?.G?.ph,
      ready: document.getElementById('ready')?.textContent || '',
      hidden: document.getElementById('ready')?.hidden
    }));
    if (st.ph === 2) break;
    if (/開始洗牌/.test(st.ready) && !st.hidden) await tapEl(page, '#ready');
    await nap(100);
  }
  await waitPh(page, 2, 15000, '洗牌');
  assert.equal(await page.evaluate(() => document.body.classList.contains('rot')), true, '直拿應轉 90 度');

  const autoOn = await page.$eval('#autob', el => el.getAttribute('aria-pressed') === 'true').catch(() => false);
  if (!autoOn) await page.$eval('#autob', el => el.click());
  await nap(250);
  assert.equal(await page.$eval('#autob', el => el.getAttribute('aria-pressed')), 'true', '代搓應保持開啟');

  const box = await page.evaluate(() => {
    const p = window.mj.client([0, 1.2, 0]);
    return { x: p[0], y: p[1] };
  });
  const auto0 = await tiles(page);
  await nap(720);
  const auto1 = await tiles(page);
  const autoShift = movedCount(auto0, auto1);
  const before = await tiles(page);
  await page.touchscreen.touchStart(box.x, box.y);
  let sawHand = false;
  for (let i = 0; i < 24; i++) {
    await page.touchscreen.touchMove(box.x + Math.sin(i / 3) * 52, box.y + Math.cos(i / 3) * 36);
    await nap(30);
    const mid = await tiles(page);
    if (Array.isArray(mid.hands?.[0])) sawHand = true;
  }
  await page.touchscreen.touchEnd();
  await nap(280);
  const after = await tiles(page);
  const shift = movedCount(before, after);
  assert.equal(after.ph, 2, '拖曳期間應仍在洗牌');
  assert.equal(after.auto, 'true', '拖曳後代搓仍應開著');
  assert.equal(sawHand, true, '觸控拖曳應送出手位');
  assert.ok(shift.n >= 8, '代搓開著時手指仍應推動多張牌，movedTiles=' + shift.n);
  assert.ok(shift.max > 3, '代搓開著時手指最大位移應夠大，max=' + shift.max.toFixed(2));
  assert.ok(shift.max > autoShift.max + 1.5 || shift.n > autoShift.n + 4, '手指拖曳的位移應大於同時段只開代搓，drag=' + JSON.stringify(shift) + ' auto=' + JSON.stringify(autoShift));
  console.log('wash auto touch browser ok', { shift, autoShift });
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  sv.kill();
}
