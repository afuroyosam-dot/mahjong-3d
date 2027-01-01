// 真的用瀏覽器搓牌：洗風牌與洗牌時拖過桌面，牌要跟著動；自動代搓也要能推動牌
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const PORT = 3994;
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(p => fs.existsSync(p));
assert.ok(chrome, '需要本機 Chrome 才能做搓牌畫面測試');
fs.mkdirSync('/opt/cursor/artifacts', { recursive: true });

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
  const box = await page.$eval(sel, el => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.click(box.x, box.y);
}

async function poseSum(page) {
  return page.evaluate(() => {
    const s = window.mj.shown;
    let x = 0, z = 0;
    const tiles = [];
    for (let i = 0; i < 144; i++) {
      x += s[i * 7]; z += s[i * 7 + 2];
      tiles.push([s[i * 7], s[i * 7 + 2]]);
    }
    return {
      ph: window.mj?.table?.G?.ph,
      sr: window.mj?.table?.G?.sr || 0,
      x, z, tiles,
      hands: window.mj.hands,
      mix: document.getElementById('mixbar')?.style.width || '',
      auto: document.getElementById('autob')?.getAttribute('aria-pressed'),
      hit: (() => {
        const p = window.mj.client([0, 1.2, 0]);
        return document.elementFromPoint(p[0], p[1])?.id || '';
      })()
    };
  });
}

function tileShift(before, after) {
  let n = 0, max = 0, cluster = 0, out = 0;
  for (let i = 0; i < 144; i++) {
    const d = Math.hypot(after.tiles[i][0] - before.tiles[i][0], after.tiles[i][1] - before.tiles[i][1]);
    if (d > 1.2) n++;
    max = Math.max(max, d);
    if (Math.hypot(before.tiles[i][0], before.tiles[i][1]) < 16 && d > 2) cluster++;
    if (Math.abs(after.tiles[i][0]) > 34.8 || Math.abs(after.tiles[i][1]) > 34.8) out++;
  }
  return { n, max, cluster, out, sum: Math.hypot(after.x - before.x, after.z - before.z) };
}

async function dragTable(page, useTouch) {
  const box = await page.evaluate(() => {
    const p = window.mj.client([0, 1.2, 0]);
    return { x: p[0], y: p[1] };
  });
  let seenHands = null;
  const capture = async () => {
    const during = await poseSum(page);
    if (Array.isArray(during.hands?.[0])) seenHands = during.hands;
    return during;
  };
  if (useTouch) {
    await page.touchscreen.touchStart(box.x, box.y);
    for (let i = 0; i < 28; i++) {
      await page.touchscreen.touchMove(box.x + Math.sin(i / 3) * 56, box.y + Math.cos(i / 3) * 38);
      await nap(35);
      if (i === 6 || i === 16) await capture();
    }
    const during = await capture();
    await page.touchscreen.touchEnd();
    if (seenHands) during.hands = seenHands;
    return during;
  }
  await page.mouse.move(box.x, box.y);
  await page.mouse.down();
  for (let i = 0; i < 28; i++) {
    await page.mouse.move(box.x + Math.sin(i / 3) * 56, box.y + Math.cos(i / 3) * 38);
    await nap(35);
    if (i === 6 || i === 16) await capture();
  }
  const during = await capture();
  await page.mouse.up();
  if (seenHands) during.hands = seenHands;
  return during;
}

async function openReady(page, name) {
  await page.goto(`http://127.0.0.1:${PORT}/?play=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => document.getElementById('net')?.textContent !== '連線中…', { timeout: 20000 });
  await page.click('#name', { clickCount: 3 });
  await page.type('#name', name);
  await tapEl(page, '#open');
  await page.waitForSelector('#room:not([hidden])', { timeout: 10000 });
  await page.waitForFunction(() => !document.getElementById('say')?.textContent?.includes('3D 牌桌載入失敗'), { timeout: 15000 });
  await page.waitForSelector('#bot', { timeout: 8000 });
  for (let i = 0; i < 3; i++) { await tapEl(page, '#bot'); await nap(180); }
  await page.waitForFunction(() => [...document.querySelectorAll('#pseats .ps')].filter(el => !el.classList.contains('free')).length === 4, { timeout: 12000 });
  await tapEl(page, '#ready');
  await page.waitForFunction(() => document.getElementById('panel')?.hidden, { timeout: 15000 });
}

async function waitPh(page, ph, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const cur = await page.evaluate(() => window.mj?.table?.G?.ph);
    if (cur === ph) return;
    await nap(80);
  }
  throw new Error('timeout ' + label + ' ph=' + await page.evaluate(() => window.mj?.table?.G?.ph));
}

async function runView(browser, viewport, name, useTouch) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  page.on('pageerror', err => console.error(name, err));
  await openReady(page, name);
  if (viewport.isMobile && viewport.height > viewport.width) {
    const rot = await page.evaluate(() => document.body.classList.contains('rot'));
    assert.equal(rot, true, name + ' 直拿應轉 90 度');
  }

  await waitPh(page, 6, 25000, name + ' 洗風牌');
  await nap(700);
  const stirBefore = await poseSum(page);
  assert.equal(stirBefore.hit, 'view', name + ' 洗風牌時桌心要點得到畫布');
  let stirDuring = null;
  for (let i = 0; i < 4; i++) {
    stirDuring = await dragTable(page, useTouch);
    if (Array.isArray(stirDuring.hands?.[0])) break;
    await nap(200);
  }
  assert.ok(Array.isArray(stirDuring?.hands?.[0]), name + ' 洗風牌拖曳要送出手位');
  const stirT0 = Date.now();
  while (Date.now() - stirT0 < 8000) {
    const ph = await page.evaluate(() => window.mj?.table?.G?.ph);
    if (ph !== 6) break;
    await dragTable(page, useTouch);
  }
  const stirAfter = await poseSum(page);
  const stirShift = tileShift(stirBefore, stirAfter);
  assert.ok(stirAfter.ph !== 6 || stirAfter.sr > stirBefore.sr + 0.15, name + ' 手動搓風牌應推進洗風進度');
  assert.ok(stirShift.max > 1.4 || stirAfter.ph !== 6, name + ' 手動搓風應推動風牌，max=' + stirShift.max.toFixed(2));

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
  await waitPh(page, 2, 15000, name + ' 洗牌');
  await nap(350);

  // 先停代搓，確認手動拖曳仍能推動牌
  const autoOn = await page.$eval('#autob', el => el.getAttribute('aria-pressed') === 'true').catch(() => false);
  if (autoOn) { await page.$eval('#autob', el => el.click()); await nap(250); }
  const washBefore = await poseSum(page);
  assert.equal(washBefore.hit, 'view', name + ' 洗牌時桌心要點得到畫布');
  let washDuring = null;
  for (let i = 0; i < 4; i++) {
    washDuring = await dragTable(page, useTouch);
    if (Array.isArray(washDuring.hands?.[0])) break;
    await nap(200);
  }
  assert.ok(Array.isArray(washDuring?.hands?.[0]), name + ' 洗牌拖曳要送出手位');
  await nap(450);
  const washAfter = await poseSum(page);
  const washShift = tileShift(washBefore, washAfter);
  const moved = washShift.sum;
  assert.ok(moved > 18, name + ' 手動洗牌後牌位應明顯改變，moved=' + moved.toFixed(1));
  assert.ok(washShift.n >= 18, name + ' 單次掃過應推動多張牌，movedTiles=' + washShift.n);
  assert.ok(washShift.max > 4.5, name + ' 手動洗牌最大位移應夠大，max=' + washShift.max.toFixed(2));
  assert.ok(washShift.cluster >= 6, name + ' 手動洗牌應搓散桌心牌堆，cluster=' + washShift.cluster);
  assert.equal(washShift.out, 0, name + ' 手動洗牌後牌不可離開木框');

  await page.$eval('#autob', el => el.click());
  await nap(200);
  const autoPressed = await page.$eval('#autob', el => el.getAttribute('aria-pressed'));
  assert.equal(autoPressed, 'true', name + ' 自動代搓應能打開');
  assert.equal(await page.evaluate(() => window.mj?.table?.G?.ph), 2, name + ' 自動代搓開始時仍應在洗牌');
  const autoBefore = await poseSum(page);
  const tick0 = await page.evaluate(() => window.mj.washServerTick || 0);
  let autoMoved = 0, autoAfter = autoBefore, autoShift = tileShift(autoBefore, autoBefore);
  const autoT0 = Date.now();
  while (Date.now() - autoT0 < 5000) {
    await nap(200);
    autoAfter = await poseSum(page);
    autoMoved = Math.max(autoMoved, Math.hypot(autoAfter.x - autoBefore.x, autoAfter.z - autoBefore.z));
    autoShift = tileShift(autoBefore, autoAfter);
    if (autoMoved > 4 && autoShift.n >= 4) break;
  }
  const tick1 = await page.evaluate(() => window.mj.washServerTick || 0);
  assert.equal(await page.evaluate(() => window.mj?.table?.G?.ph), 2, name + ' 自動代搓結束時仍應在洗牌');
  assert.ok(tick1 > tick0, name + ' 自動代搓應推進伺服器洗牌 tick');
  assert.ok(autoMoved > 4, name + ' 自動代搓應推動牌，moved=' + autoMoved.toFixed(1));
  assert.ok(autoShift.n >= 4, name + ' 自動代搓在沒有幽靈掌時應推動多張牌，movedTiles=' + autoShift.n);

  await page.screenshot({ path: `/opt/cursor/artifacts/wash-drag-${name}.png` });
  await page.close();
  console.log('wash drag browser ok', name, { stirSr: stirAfter.sr, washMoved: +moved.toFixed(1), autoMoved: +autoMoved.toFixed(1) });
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
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--disable-background-timer-throttling']
  });
  await runView(browser, { width: 1280, height: 800, deviceScaleFactor: 1 }, 'desktop', false);
  await runView(browser, { width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'land', true);
  await runView(browser, { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'rot', true);
  console.log('wash drag browser ok');
} finally {
  if (browser) await browser.close();
  sv.kill();
}
