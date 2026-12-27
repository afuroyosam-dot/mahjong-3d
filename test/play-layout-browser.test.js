// 無頭瀏覽器：洗牌用快照內插，打牌時手牌／副露不互相插入
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const PORT = 3941;
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(p => fs.existsSync(p));
assert.ok(chrome, '需要本機 Chrome 才能做畫面測試');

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
    return r.width > 8 && r.height > 8;
  }, { timeout: 12000 }, sel);
  const box = await page.$eval(sel, el => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  if (page.viewport()?.hasTouch) await page.touchscreen.tap(box.x, box.y);
  else await page.mouse.click(box.x, box.y);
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

async function enterWash(page) {
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => document.getElementById('net')?.textContent !== '連線中…', { timeout: 25000 });
  await page.click('#name', { clickCount: 3 });
  await page.type('#name', '排位檢查');
  await page.click('#open');
  await page.waitForSelector('#room:not([hidden])', { timeout: 10000 });
  await page.waitForFunction(() => !document.getElementById('say')?.textContent?.includes('3D 牌桌載入失敗'), { timeout: 15000 });
  await page.waitForSelector('#bot', { timeout: 8000 });
  for (let i = 0; i < 3; i++) { await tapEl(page, '#bot'); await nap(160); }
  await page.waitForFunction(() => [...document.querySelectorAll('#pseats .ps')].filter(el => !el.classList.contains('free')).length === 4, { timeout: 8000 });
  await tapEl(page, '#ready');
  await waitUntil(page, () => document.getElementById('panel')?.hidden, 15000, '開始');
  await waitUntil(page, () => /開始洗牌/.test(document.getElementById('ready')?.textContent || ''), 35000, '入座');
  await tapEl(page, '#ready');
  await waitUntil(page, () => window.mj?.table?.G?.ph === 2, 20000, '洗牌');
  await page.waitForFunction(() => window.mj?.washOn && window.mj?.washInterp?.snaps?.length >= 3, { timeout: 12000 });
  await nap(400);
}

async function checkWashSmooth(page, attempt = 0) {
  const motion = await page.evaluate(() => new Promise(resolve => {
    const frames = [];
    const t0 = performance.now();
    const grab = () => {
      const shown = window.mj.shown, idAt = window.mj.idAt;
      const row = [];
      for (let i = 0; i < 144; i++) row.push(idAt[i] || i, shown[i * 7], shown[i * 7 + 2]);
      frames.push({ t: performance.now(), row });
      if (performance.now() - t0 < 1200) setTimeout(grab, 40);
      else resolve({
        frames: frames.length,
        rollback: window.mj.washRollbackWork || 0,
        snaps: window.mj.washInterp.snaps.length,
        sim: !!window.mj.washView,
        framesTiles: frames
      });
    };
    grab();
  }));
  assert.equal(motion.rollback, 0, '洗牌客戶端不可做回滾');
  assert.ok(motion.snaps >= 2, '應收到洗牌快照');
  assert.ok(motion.frames >= 8, '應能連續觀察洗牌畫面，實際 ' + motion.frames);
  let jumps = 0, max = 0;
  const startT = motion.framesTiles[0]?.t || 0;
  for (let i = 1; i < motion.framesTiles.length; i++) {
    if (motion.framesTiles[i].t - startT < 180) continue;
    const dt = Math.max(16, motion.framesTiles[i].t - motion.framesTiles[i - 1].t);
    const lim = Math.max(3.2, dt * 0.05);
    const prev = new Map();
    const a = motion.framesTiles[i - 1].row, b = motion.framesTiles[i].row;
    for (let k = 0; k < 144; k++) prev.set(a[k * 3], [a[k * 3 + 1], a[k * 3 + 2]]);
    for (let k = 0; k < 144; k++) {
      const q = prev.get(b[k * 3]); if (!q) continue;
      const d = Math.hypot(b[k * 3 + 1] - q[0], b[k * 3 + 2] - q[1]);
      if (d < 0.02) continue;
      if (d > max) max = d;
      if (d > lim && d > 8) jumps++;
    }
  }
  if (jumps && attempt < 1) { await nap(300); return checkWashSmooth(page, attempt + 1); }
  assert.equal(jumps, 0, '洗牌畫面不可瞬移 max=' + max.toFixed(3));
}

async function reachPlay(page) {
  for (let n = 0; n < 80; n++) {
    const ph = await page.evaluate(() => window.mj?.table?.G?.ph);
    if (ph === 13) return;
    const ready = await page.evaluate(() => {
      const el = document.getElementById('ready');
      return !!(el && !el.hidden && !el.disabled);
    });
    if (ready) await tapEl(page, '#ready');
    await nap(180);
  }
  const ph = await page.evaluate(() => window.mj?.table?.G?.ph);
  assert.equal(ph, 13, '應進入打牌階段，實際 ' + ph);
}

async function checkPlayLayout(page) {
  await page.waitForFunction(() => window.mj?.table?.E && window.mj.table.G.ph === 13, { timeout: 15000 });
  await nap(700);
  const report = await page.evaluate(() => {
    const shown = window.mj.shown;
    const tiles = [];
    for (let i = 0; i < 144; i++) {
      tiles.push({ i, x: shown[i * 7], y: shown[i * 7 + 1], z: shown[i * 7 + 2] });
    }
    const hits = [];
    for (let i = 0; i < tiles.length; i++) {
      for (let j = i + 1; j < tiles.length; j++) {
        const a = tiles[i], b = tiles[j];
        const dx = Math.abs(a.x - b.x), dz = Math.abs(a.z - b.z), dy = Math.abs(a.y - b.y);
        if (dx < 1.15 && dz < 1.15 && dy < 1.15) hits.push([a.i, b.i, +dx.toFixed(2), +dz.toFixed(2), +dy.toFixed(2)]);
      }
    }
    return { hits: hits.slice(0, 8), n: hits.length, ph: window.mj.table.G.ph };
  });
  assert.equal(report.n, 0, '打牌時牌不可互相插入 ' + JSON.stringify(report.hits));
}

async function runViewport(browser, viewport, name) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  page.on('pageerror', err => console.error(name, err));
  await enterWash(page);
  await checkWashSmooth(page);
  await reachPlay(page);
  await checkPlayLayout(page);
  await page.screenshot({ path: `/tmp/play-layout-${name}.png` });
  await page.close();
  console.log('play layout browser ok', name);
}

let browser;
try {
  await nap(1400);
  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows']
  });
  await runViewport(browser, { width: 1100, height: 720, deviceScaleFactor: 1 }, 'desktop');
  await runViewport(browser, { width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'mobile');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  sv.kill();
}
