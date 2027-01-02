// 打牌後中間字卡只出現一次，顯示期間不可先藏再亮；同一張打出不可重播
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const PORT = 3995;
const ART = '/opt/cursor/artifacts';
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(p => fs.existsSync(p));
assert.ok(chrome, '需要本機 Chrome 才能做打牌字卡閃爍測試');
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

async function waitUntil(page, pred, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await page.evaluate(pred);
    if (s) return s;
    await nap(40);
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
  for (let i = 0; i < 3; i++) { await page.$eval('#bot', el => el.click()); await nap(180); }
  try {
    await page.waitForFunction(() => (window.mj?.table?.G?.seats || []).filter(Boolean).length === 4, { timeout: 8000 });
  } catch {
    for (let i = 0; i < 3; i++) { await page.$eval('#bot', el => el.click()); await nap(180); }
    await page.waitForFunction(() => (window.mj?.table?.G?.seats || []).filter(Boolean).length === 4, { timeout: 8000 });
  }
  for (let n = 0; n < 240; n++) {
    const ph = await page.evaluate(() => window.mj?.table?.G?.ph);
    if (ph === 13) break;
    await page.evaluate(() => {
      const ready = document.getElementById('ready');
      if (ready && !ready.hidden && !ready.disabled) ready.click();
      const next = document.getElementById('next');
      if (next && !next.hidden) next.click();
    });
    await nap(120);
  }
  await waitUntil(page, () => window.mj?.table?.G?.ph === 13, 20000, '打牌');
}

async function installProbe(page) {
  await page.evaluate(() => {
    window.__callFlick = [];
    const snap = () => {
      const el = document.getElementById('da');
      const hint = document.getElementById('discardhint');
      const sayb = document.getElementById('sayb');
      const st = el ? getComputedStyle(el) : null;
      const hs = hint ? getComputedStyle(hint) : null;
      const ss = sayb ? getComputedStyle(sayb) : null;
      const E = window.mj?.table?.E;
      window.__callFlick.push({
        t: performance.now(),
        hidden: !!el?.hidden,
        opacity: st ? +st.opacity : 0,
        display: st?.display || 'none',
        text: (el?.innerText || '').replace(/\s+/g, ' ').trim(),
        tiles: el?.querySelector('.tiles')?.childElementCount || 0,
        hintHidden: !!hint?.hidden,
        hintOpacity: hs ? +hs.opacity : 0,
        hintDisplay: hs?.display || 'none',
        sayHidden: !!sayb?.hidden,
        sayOpacity: ss ? +ss.opacity : 0,
        sayDisplay: ss?.display || 'none',
        sayText: sayb?.textContent || '',
        q: E?.q, l: E?.l, lf: E?.lf, s: E?.s, turn: E?.t
      });
    };
    const obs = new MutationObserver(snap);
    for (const id of ['da', 'discardhint', 'sayb']) {
      const el = document.getElementById(id);
      if (el) obs.observe(el, { attributes: true, childList: true, subtree: true, characterData: true });
    }
    const tick = () => { snap(); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    setInterval(snap, 16);
  });
}

function visible(row, prefix = '') {
  if (prefix === 'hint') return row && !row.hintHidden && row.hintDisplay !== 'none' && row.hintOpacity > 0.05;
  if (prefix === 'say') return row && !row.sayHidden && row.sayDisplay !== 'none' && row.sayOpacity > 0.05;
  return row && !row.hidden && row.display !== 'none' && row.opacity > 0.05 && row.tiles > 0;
}

function analyzeDiscards(log) {
  const issues = [];
  const seen = new Map();
  let cur = null;
  for (const row of log) {
    const vis = visible(row);
    if (row.l >= 0) {
      const key = row.l + ':' + row.lf;
      if (!cur || cur.key !== key) {
        cur = { key, shown: false, hidAfterShow: false, reshown: false, gap: false, lastVis: false, samples: 0 };
        seen.set(key, cur);
      }
      cur.samples++;
      if (vis) {
        if (cur.hidAfterShow) cur.reshown = true;
        cur.shown = true;
        if (cur.lastVis === false && cur.shown && cur.hidAfterShow) cur.gap = true;
      } else if (cur.shown && cur.lastVis) {
        cur.hidAfterShow = true;
      }
      cur.lastVis = vis;
    } else if (cur) {
      cur.lastVis = vis;
    }
  }
  for (const rec of seen.values()) {
    if (rec.reshown) issues.push(rec.key + ' 同一張打出字卡收起後又出現');
    if (rec.gap) issues.push(rec.key + ' 字卡顯示中途消失');
  }
  return { issues, discards: [...seen.values()] };
}

function analyzeSteady(log, pred, label) {
  const issues = [];
  let on = false, hid = false, key = '';
  for (const row of log) {
    const k = pred.key(row);
    const vis = pred.vis(row);
    if (k !== key) { on = false; hid = false; key = k; }
    if (!k) continue;
    if (vis) {
      if (hid) issues.push(label + ' ' + k + ' 顯示後又消失再出現');
      on = true;
    } else if (on) hid = true;
  }
  return issues;
}

async function playAndWatch(page, tag) {
  await installProbe(page);
  const t0 = Date.now();
  let discards = 0, lastL = -1;
  while (Date.now() - t0 < 18000 && discards < 8) {
    await page.evaluate(() => {
      const t = window.mj?.table, E = t?.E;
      if (!E || t.G?.ph !== 13) return;
      const me = t.G.seats.indexOf(t.me);
      if (E.s === 'draw' && E.t === me) window.claude.table.send({ k: 'a', q: E.q, a: 'draw' });
      if ((E.s === 'claim' || E.s === 'rob') && E.t !== me) {
        const pass = [...document.querySelectorAll('#acts button')].find(b => b.textContent.trim() === '過');
        if (pass) pass.click();
      }
      if (E.s === 'act' && E.t === me) {
        const hid = E.h[me] || [];
        const tile = hid.find(id => id !== E.nd) ?? hid[hid.length - 1];
        if (tile != null) window.claude.table.send({ k: 'a', q: E.q, a: 'd', v: tile });
      }
    });
    const l = await page.evaluate(() => window.mj?.table?.E?.l);
    if (l >= 0 && l !== lastL) { lastL = l; discards++; }
    await nap(30);
  }
  await nap(900);
  const log = await page.evaluate(() => window.__callFlick || []);
  const da = analyzeDiscards(log);
  const hintIssues = analyzeSteady(log, {
    key: row => (row.s === 'act' ? 'act:' + row.q + ':' + row.turn : ''),
    vis: row => visible(row, 'hint')
  }, tag + ' 請打牌');
  const sayIssues = analyzeSteady(log, {
    key: row => (row.sayText ? row.sayText + ':' + Math.round(row.t / 1400) : ''),
    vis: row => visible(row, 'say')
  }, tag + ' 喊牌');
  await page.screenshot({ path: `${ART}/after_callout_${tag}.png` });
  fs.writeFileSync(`${ART}/after_callout_${tag}.json`, JSON.stringify({ da, hintIssues, sayIssues, n: log.length }, null, 2));
  assert.equal(da.issues.length, 0, tag + ' 打牌字卡閃爍: ' + da.issues.join('; ') + ' ' + JSON.stringify(da.discards));
  assert.ok(da.discards.some(d => d.shown), tag + ' 應至少看到一次打牌字卡 ' + JSON.stringify(da.discards));
  assert.equal(hintIssues.length, 0, hintIssues.join('; '));
  return { da, hintIssues, sayIssues, discards };
}

let browser;
try {
  await waitHealth();
  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist']
  });
  const desktop = await browser.newPage();
  await desktop.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  await enterPlay(desktop, '字卡桌機');
  const d = await playAndWatch(desktop, 'desktop');
  await desktop.close();

  const mobile = await browser.newPage();
  await mobile.setViewport({ width: 852, height: 393, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await enterPlay(mobile, '字卡手機');
  const m = await playAndWatch(mobile, 'mobile');
  await mobile.close();

  console.log('callout flicker browser ok', { desktop: d.discards, mobile: m.discards, say: [...d.sayIssues, ...m.sayIssues] });
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  sv.kill('SIGTERM');
}
