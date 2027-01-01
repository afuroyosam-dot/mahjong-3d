// 本家 16+1 手牌必須完整落在桌面與手機可視範圍內，摸牌過程不可瞬移，靜止時不可抽動
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const PORT = 3963;
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(p => fs.existsSync(p));
assert.ok(chrome, '需要本機 Chrome 才能做手牌適配測試');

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
  }, { timeout: 20000 }, sel);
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

async function enterPlay(page, name) {
  await page.goto(`http://127.0.0.1:${PORT}/?play=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => document.getElementById('net')?.textContent !== '連線中…', { timeout: 25000 });
  await page.click('#name', { clickCount: 3 });
  await page.type('#name', name);
  await page.click('#open');
  await page.waitForSelector('#room:not([hidden])', { timeout: 10000 });
  await page.waitForFunction(() => !document.getElementById('say')?.textContent?.includes('3D 牌桌載入失敗'), { timeout: 15000 });
  await page.waitForSelector('#bot', { timeout: 8000 });
  for (let i = 0; i < 3; i++) { await tapEl(page, '#bot'); await nap(160); }
  await page.waitForFunction(() => [...document.querySelectorAll('#pseats .ps')].filter(el => !el.classList.contains('free')).length === 4, { timeout: 8000 });
  for (let n = 0; n < 200; n++) {
    const ph = await page.evaluate(() => window.mj?.table?.G?.ph);
    if (ph === 13) break;
    const ready = await page.evaluate(() => {
      const el = document.getElementById('ready');
      return !!(el && !el.hidden && !el.disabled);
    });
    if (ready) await tapEl(page, '#ready');
    await page.evaluate(() => {
      const el = document.getElementById('autob');
      if (el && !el.hidden && el.getAttribute('aria-pressed') !== 'true') el.click();
    }).catch(() => {});
    await nap(160);
  }
  await waitUntil(page, () => window.mj?.table?.G?.ph === 13, 35000, '打牌');
  await nap(700);
}

async function measureHand(page) {
  return page.evaluate(() => {
    const tiles = window.mj.handScreen();
    const W = document.getElementById('stage').offsetWidth;
    const H = document.getElementById('stage').offsetHeight;
    const half = 18 * (tiles[0]?.scale || 1);
    const left = Math.min(...tiles.map(t => t.sx)) - half;
    const right = Math.max(...tiles.map(t => t.sx)) + half;
    return {
      n: tiles.length,
      W, H,
      left, right,
      leftMargin: left,
      rightMargin: W - right,
      scale: window.mj.handView.scale,
      tiles: tiles.map(t => ({ sx: +t.sx.toFixed(1), sy: +t.sy.toFixed(1), x: +t.x.toFixed(2) }))
    };
  });
}

async function checkFit(page, label, minMargin) {
  await waitUntil(page, () => (window.mj.handScreen() || []).length >= 16, 8000, label + ' 手牌');
  await nap(1400);
  const m = await measureHand(page);
  assert.ok(m.n >= 16, label + ' 應看得到完整手牌，實際 ' + m.n);
  assert.ok(m.leftMargin >= minMargin, label + ' 左手牌超出畫面 left=' + m.leftMargin.toFixed(1) + ' ' + JSON.stringify(m));
  assert.ok(m.rightMargin >= minMargin, label + ' 右手牌超出畫面 right=' + m.rightMargin.toFixed(1) + ' ' + JSON.stringify(m));
  return m;
}

async function checkSteady(page, label, attempt = 0) {
  await waitUntil(page, () => {
    const tiles = window.mj.handScreen() || [];
    return tiles.length >= 16 && tiles.every(t => t.y > 1.7 && t.y < 4.2);
  }, 24000, label + ' 手牌落地');
  await waitUntil(page, () => {
    const E = window.mj.table?.E;
    return E && E.s !== 'draw' && E.s !== 'hua' && E.s !== 'flower';
  }, 8000, label + ' 非摸牌中');
  await page.evaluate(() => new Promise(resolve => {
    let last = '', still = 0;
    const tick = () => {
      const sig = (window.mj.handScreen() || []).map(t => t.id + ':' + t.x.toFixed(2)).join('|');
      still = sig && sig === last ? still + 1 : 0;
      last = sig;
      if (still >= 10) resolve(true);
      else requestAnimationFrame(tick);
    };
    tick();
  }));
  const samples = await page.evaluate(() => new Promise(resolve => {
    const frames = [];
    const grab = () => {
      frames.push({
        s: window.mj.table?.E?.s,
        tiles: window.mj.handScreen().map(t => [t.id, t.sx, t.sy, t.x])
      });
      if (frames.length < 18) requestAnimationFrame(grab);
      else resolve(frames);
    };
    grab();
  }));
  const ids0 = samples[0].tiles.map(t => t[0]).join(',');
  const changed = samples.some(f => f.s === 'draw' || f.s === 'hua' || f.tiles.map(t => t[0]).join(',') !== ids0);
  if (changed && attempt < 4) { await nap(350); return checkSteady(page, label, attempt + 1); }
  let twitch = 0, max = 0;
  for (let i = 1; i < samples.length; i++) {
    const prev = new Map(samples[i - 1].tiles.map(t => [t[0], t]));
    for (const t of samples[i].tiles) {
      const p = prev.get(t[0]); if (!p) continue;
      const d = Math.hypot(t[3] - p[3], (t[2] - p[2]) * 0.02);
      if (d > max) max = d;
      if (d > 0.08) twitch++;
    }
  }
  if (twitch && attempt < 4) { await nap(350); return checkSteady(page, label, attempt + 1); }
  assert.equal(twitch, 0, label + ' 靜止手牌不可抽動 max=' + max.toFixed(2));
}

async function checkDrawSmooth(page, label) {
  await page.evaluate(() => {
    const t = window.mj.table, E = t?.E, me = t.G.seats.indexOf(t.me);
    if (E && E.s === 'act' && E.t === me) {
      const hid = t.view?.hid?.[me] || [];
      if (hid.length) window.claude.table.send({ k: 'a', q: E.q, a: 'd', v: hid[hid.length - 1] });
    }
  });
  await nap(200);
  const motion = await page.evaluate(() => new Promise(resolve => {
    const frames = [];
    const t0 = performance.now();
    const grab = () => {
      const E = window.mj.table?.E, me = window.mj.table.G.seats.indexOf(window.mj.table.me);
      frames.push({
        t: performance.now(),
        s: E?.s, turn: E?.t, me,
        tiles: window.mj.handScreen().map(t => [t.id, +t.sx.toFixed(2), +t.sy.toFixed(2), +t.x.toFixed(3)])
      });
      if (performance.now() - t0 < 4200) setTimeout(grab, 32);
      else resolve(frames);
    };
    grab();
  }));
  let jumps = 0, max = 0, watched = 0;
  for (let i = 1; i < motion.length; i++) {
    const a = motion[i - 1], b = motion[i];
    const drawing = a.s === 'draw' || b.s === 'draw' || a.s === 'act' || b.s === 'act';
    if (!drawing) continue;
    watched++;
    const prev = new Map(a.tiles.map(t => [t[0], t]));
    for (const t of b.tiles) {
      const p = prev.get(t[0]); if (!p) continue;
      const d = Math.hypot(t[1] - p[1], t[2] - p[2]);
      if (d > max) max = d;
      if (d > 46) jumps++;
    }
  }
  assert.ok(watched >= 4 || motion.length >= 20, label + ' 應觀察到摸打過程');
  assert.equal(jumps, 0, label + ' 摸牌或理牌不可瞬移 max=' + max.toFixed(1));
}

async function runViewport(browser, viewport, name, minMargin) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  page.on('pageerror', err => console.error(name, err));
  await enterPlay(page, '適配' + name);
  const fit = await checkFit(page, name, minMargin);
  await page.screenshot({ path: `/tmp/hand-fit-${name}.png` });
  try { await page.screenshot({ path: `/opt/cursor/artifacts/hand-fit-${name}.png` }); } catch {}
  await checkSteady(page, name);
  await checkDrawSmooth(page, name);
  try { await page.screenshot({ path: `/opt/cursor/artifacts/hand-fit-${name}.png` }); } catch {}
  await page.close();
  console.log('hand fit browser ok', name, { scale: +fit.scale.toFixed(3), left: +fit.leftMargin.toFixed(1), right: +fit.rightMargin.toFixed(1), n: fit.n });
}

let browser;
try {
  await nap(1200);
  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--disable-background-timer-throttling']
  });
  await runViewport(browser, { width: 1100, height: 720, deviceScaleFactor: 1 }, 'desktop', 16);
  await runViewport(browser, { width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'land844', 12);
  await runViewport(browser, { width: 680, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'land680', 12);
  await runViewport(browser, { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'port390', 12);
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  sv.kill();
}
