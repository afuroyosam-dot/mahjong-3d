// 無頭瀏覽器：決策過半後名牌下方出現倒數條，過半前隱藏
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const PORT = 3957;
const ART = '/opt/cursor/artifacts';
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(p => fs.existsSync(p));
assert.ok(chrome, '需要本機 Chrome 才能做畫面測試');
fs.mkdirSync(ART, { recursive: true });

const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
  env: { ...process.env, PORT, MJ_FAST: '1' }
});
sv.stderr.on('data', d => process.stderr.write(d));
const nap = ms => new Promise(r => setTimeout(r, ms));

async function waitHealth() {
  const t0 = Date.now();
  while (Date.now() - t0 < 15000) {
    try { if ((await fetch(`http://127.0.0.1:${PORT}/healthz`)).ok) return; } catch {}
    await nap(100);
  }
  throw new Error('server healthz timeout');
}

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
    await nap(30);
  }
  let dump = '';
  try { dump = JSON.stringify(await page.evaluate(readBars)); } catch {}
  throw new Error('timeout ' + label + ' ' + dump);
}

function readBars() {
  const t = window.mj?.table;
  const timer = t?.decisionTimer;
  const now = Number.isFinite(t?.serverNow) ? t.serverNow + (performance.now() - (t.serverAt || 0)) : Date.now();
  const elapsed = timer ? now - timer.startedAt : 0;
  const bars = [0, 1, 2, 3].map(i => {
    const seat = document.getElementById('seat' + i);
    const bar = seat?.querySelector('.dtbar');
    const fill = bar?.querySelector('b');
    const hidden = !bar || bar.hidden || getComputedStyle(bar).display === 'none';
    const seatBox = seat?.getBoundingClientRect();
    const barBox = bar?.getBoundingClientRect();
    return {
      i, hidden,
      width: fill ? fill.getBoundingClientRect().width : 0,
      under: !!(seatBox && barBox && barBox.bottom <= seatBox.bottom + 1 && barBox.top >= seatBox.top + seatBox.height * 0.4),
      text: (bar?.textContent || '').trim()
    };
  });
  return {
    ph: t?.G?.ph, timer, elapsed, total: timer?.totalMs || 0,
    bars, vis: bars.filter(b => !b.hidden)
  };
}

async function tapReadyIfShown(page) {
  const ready = await page.evaluate(() => {
    const el = document.getElementById('ready');
    if (!el || el.hidden || el.disabled) return false;
    const r = el.getBoundingClientRect();
    return r.width > 8 && r.height > 8;
  });
  if (!ready) return;
  try { await tapEl(page, '#ready'); }
  catch { await page.evaluate(() => document.getElementById('ready')?.click()); }
  await page.evaluate(() => {
    const next = document.getElementById('next');
    if (next && !next.hidden && !next.disabled) next.click();
    const ready = document.getElementById('ready');
    if (ready && !ready.hidden && !ready.disabled) ready.click();
  });
}

async function enterTable(page) {
  await page.goto(`http://127.0.0.1:${PORT}/?play=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => document.getElementById('net')?.textContent !== '連線中…', { timeout: 25000 });
  await page.click('#name', { clickCount: 3 });
  await page.type('#name', '倒數檢查');
  await page.click('#open');
  await page.waitForSelector('#room:not([hidden])', { timeout: 10000 });
  await page.waitForFunction(() => !document.getElementById('say')?.textContent?.includes('3D 牌桌載入失敗'), { timeout: 15000 });
  await page.waitForSelector('#bot', { timeout: 8000 });
  await nap(300);
  for (let n = 0; n < 12; n++) {
    const filled = await page.evaluate(() => (window.mj?.table?.G?.seats || []).filter(Boolean).length);
    if (filled === 4) break;
    await page.evaluate(() => document.getElementById('bot')?.click());
    await nap(180);
  }
  await page.waitForFunction(() => (window.mj?.table?.G?.seats || []).filter(Boolean).length === 4, { timeout: 8000 });
  await page.evaluate(() => document.getElementById('ready')?.click());
}

async function driveTable(page) {
  const ph = await page.evaluate(() => window.mj?.table?.G?.ph);
  await tapReadyIfShown(page);
  if (ph === 8) {
    await page.evaluate(() => {
      const G = window.mj.table.G, me = G.seats.indexOf(window.mj.table.me);
      if (me < 0 || G.pk[me] >= 0) return;
      const w = [0, 1, 2, 3].find(x => !G.pk.includes(x));
      if (w !== undefined) window.claude.table.send({ k: 'pt', w });
    });
  }
  if (ph === 11) {
    await page.evaluate(() => {
      const t = window.mj.table, G = t.G;
      if (G.seats[G.ds] === t.me) window.claude.table.send({ k: 'dice', v: [0, 12, 40, -90, Date.now()] });
    });
  }
  if (ph === 2) {
    await page.evaluate(() => {
      const n = Date.now() / 200;
      window.claude.table.send({ k: 'h', h: [[10 * Math.sin(n), 10 * Math.cos(n), 0], [-8 * Math.cos(n), 9 * Math.sin(n), 0]] });
    });
  }
}

async function reachPlay(page) {
  for (let n = 0; n < 200; n++) {
    const ph = await page.evaluate(() => window.mj?.table?.G?.ph);
    if (ph === 13) return;
    await driveTable(page);
    await page.evaluate(() => {
      const next = document.getElementById('next');
      if (next) next.click();
    });
    await nap(120);
  }
  const ph = await page.evaluate(() => window.mj?.table?.G?.ph);
  assert.equal(ph, 13, '應進入打牌階段，實際 ' + ph);
}

async function waitFreshDecision(page) {
  return waitUntil(page, () => {
    const t = window.mj?.table, timer = t?.decisionTimer;
    if (!timer || t.G?.ph !== 13 || t.E?.s !== 'act') return false;
    const me = t.G.seats.indexOf(t.me);
    if (!timer.seats.includes(me)) return false;
    return [0, 1, 2, 3].every(i => document.getElementById('seat' + i)?.querySelector('.dtbar')?.hidden !== false);
  }, 12000, '自己的決策計時');
}

async function shot(page, name) {
  await page.screenshot({ path: `${ART}/${name}.png`, fullPage: false });
}

async function checkViewport(page, tag) {
  let lastErr = null;
  for (let attempt = 0; attempt < 6; attempt++) {
    const ph = await page.evaluate(() => window.mj?.table?.G?.ph);
    if (ph !== 13) await reachPlay(page);
    try {
      await waitFreshDecision(page);
      const early = await page.evaluate(readBars);
      assert.ok(early.timer, tag + ' 應收到 decisionTimer');
      assert.equal(early.vis.length, 0, tag + ' 未過半時倒數條應隱藏');
      await shot(page, `decision-bar-${tag}-before-half`);

      await waitUntil(page, () => {
        return [0, 1, 2, 3].some(i => {
          const bar = document.getElementById('seat' + i)?.querySelector('.dtbar');
          const fill = bar?.querySelector('b');
          if (!bar || bar.hidden || !fill) return false;
          const bw = bar.getBoundingClientRect().width, fw = fill.getBoundingClientRect().width;
          return bw > 8 && fw / bw > 0.35 && fw / bw < 0.95;
        });
      }, 3000, tag + ' 過半');
      await shot(page, `decision-bar-${tag}-after-half`);
      return;
    } catch (err) {
      lastErr = err;
      await nap(200);
    }
  }
  throw lastErr;
}

let browser;
try {
  await waitHealth();
  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  await enterTable(page);
  await reachPlay(page);
  await checkViewport(page, 'desktop');

  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await nap(400);
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await nap(250);
  await checkViewport(page, 'mobile-land');
  console.log('decision timer browser ok');
} finally {
  if (browser) await browser.close();
  sv.kill('SIGTERM');
}
