// 手機橫式：對局名牌不可出現踢人 ×，也不可擋住自動代打
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const PORT = 3933;
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(p => fs.existsSync(p));
assert.ok(chrome, '需要本機 Chrome 才能做對局介面測試');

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
  }, { timeout: 12000 }, sel);
  await page.$eval(sel, el => el.click());
}

async function waitUntil(page, pred, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await page.evaluate(pred);
    if (s) return s;
    await nap(80);
  }
  throw new Error('timeout ' + label);
}

function visibleKick(page) {
  return page.evaluate(() => {
    const kicks = [...document.querySelectorAll('#seats .kick, #seats .hostkick .kick')];
    return kicks.filter(el => {
      const st = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return !el.hidden && st.display !== 'none' && st.visibility !== 'hidden' && r.width > 2 && r.height > 2;
    }).length;
  });
}

let browser;
try {
  await nap(900);
  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  page.on('pageerror', err => console.error(err));
  await page.goto(`http://127.0.0.1:${PORT}/?play=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => document.getElementById('net')?.textContent !== '連線中…', { timeout: 15000 });
  await page.click('#name', { clickCount: 3 });
  await page.type('#name', '橫式房主');
  await page.click('#open');
  await page.waitForSelector('#room:not([hidden])', { timeout: 10000 });
  await page.waitForFunction(() => {
    const el = document.getElementById('bot'); if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 8 && r.height > 8;
  }, { timeout: 10000 });
  for (let i = 0; i < 3; i++) {
    await tapEl(page, '#bot');
    await nap(220);
  }
  try {
    await page.waitForFunction(() => [...document.querySelectorAll('#pseats .ps')].filter(el => !el.classList.contains('free')).length === 4, { timeout: 4000 });
  } catch {
    for (let i = 0; i < 3; i++) { await tapEl(page, '#bot'); await nap(220); }
    await page.waitForFunction(() => [...document.querySelectorAll('#pseats .ps')].filter(el => !el.classList.contains('free')).length === 4, { timeout: 8000 });
  }
  await page.waitForFunction(() => [...document.querySelectorAll('#pseats .kick')].some(el => !el.hidden), { timeout: 8000 });
  await tapEl(page, '#ready');
  await waitUntil(page, () => document.getElementById('panel')?.hidden, 15000, '開始流程');

  for (let n = 0; n < 80; n++) {
    const ready = await page.evaluate(() => {
      const b = document.getElementById('ready');
      return b && !b.hidden && !b.disabled ? b.textContent : '';
    });
    if (/開始洗牌|砌牌|洗好了/.test(ready)) await tapEl(page, '#ready');
    const phase = await page.evaluate(() => ({
      wash: !document.getElementById('auto')?.hidden,
      playauto: !document.getElementById('playauto')?.hidden,
      seats: !document.getElementById('seats')?.hidden
    }));
    if (phase.wash) {
      assert.equal(await visibleKick(page), 0, '洗牌時桌面名牌不可出現踢人 ×');
    }
    if (phase.playauto) break;
    await nap(120);
  }

  await waitUntil(page, () => !document.getElementById('playauto')?.hidden, 25000, '應出現自動代打');
  assert.equal(await visibleKick(page), 0, '打牌時桌面名牌不可出現踢人 ×');
  assert.equal(await page.$eval('#quickhud', el => el.hidden), false, '快捷開關列應常駐');
  assert.equal(await page.$eval('#playauto', el => el.textContent.trim()), '自動代打off', '關閉時應顯示自動代打off');
  await page.$eval('#playauto', el => el.click());
  await waitUntil(page, () => document.getElementById('playauto')?.textContent.trim() === '自動代打on', 4000, '開啟後應顯示自動代打on');
  await page.$eval('#playauto', el => el.click());
  await waitUntil(page, () => document.getElementById('playauto')?.textContent.trim() === '自動代打off', 4000, '關閉後應顯示自動代打off');
  await page.click('#snd');
  await page.waitForFunction(() => !document.getElementById('sndpanel')?.hidden && !document.getElementById('playautoSet')?.hidden, { timeout: 4000 });
  assert.equal(await page.$eval('#playautoSet', el => el.textContent.trim()), '自動代打off', '設定頁也應保留自動代打');

  const overlap = await page.evaluate(() => {
    const btn = document.getElementById('snd');
    const br = btn.getBoundingClientRect();
    const seats = [...document.querySelectorAll('#seats .seat')].map(el => el.getBoundingClientRect());
    const kicks = [...document.querySelectorAll('#seats .kick')].some(el => {
      const st = getComputedStyle(el);
      return st.display !== 'none' && !el.hidden;
    });
    const hit = seats.some(r => !(r.right < br.left || r.left > br.right || r.bottom < br.top || r.top > br.bottom));
    return { kicks, hit, btn: { l: br.left, t: br.top, r: br.right, b: br.bottom, w: br.width, h: br.height } };
  });
  assert.equal(overlap.kicks, false, '打牌時不可再看到紅色 ×');
  assert.equal(overlap.hit, false, '設定鈕不可被座位名牌擋住');
  assert.ok(overlap.btn.w > 8 && overlap.btn.h > 8, '設定鈕應看得到');

  console.log('live ui browser ok');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  sv.kill();
}
