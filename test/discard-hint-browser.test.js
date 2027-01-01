// 輪到自己打牌時顯示「請打牌」，打出後收起；倒數條不可壓到手牌
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const PORT = 3984;
const ART = '/opt/cursor/artifacts';
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(p => fs.existsSync(p));
assert.ok(chrome, '需要本機 Chrome 才能做打牌提示測試');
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

function readHud() {
  const t = window.mj.table, E = t.E, me = t.G.seats.indexOf(t.me);
  const st = document.getElementById('stage').getBoundingClientRect();
  const rot = document.body.classList.contains('rot');
  const boxOf = el => {
    if (!el || el.hidden || !el.offsetWidth) return null;
    const r = el.getBoundingClientRect();
    return rot
      ? { l: r.top - st.top, r: r.bottom - st.top, t: st.right - r.right, b: st.right - r.left }
      : { l: r.left - st.left, r: r.right - st.left, t: r.top - st.top, b: r.bottom - st.top };
  };
  const hit = (a, b) => a && b && !(a.r <= b.l + 1 || a.l >= b.r - 1 || a.b <= b.t + 1 || a.t >= b.b - 1);
  const hand = window.mj.handBox();
  const handR = hand ? { l: hand.left, t: hand.top, r: hand.right, b: hand.bot } : null;
  const clock = boxOf(document.getElementById('clock'));
  const hint = document.getElementById('discardhint');
  const hintBox = boxOf(hint);
  const sayb = boxOf(document.getElementById('sayb'));
  const W = document.getElementById('stage').offsetWidth, H = document.getElementById('stage').offsetHeight;
  return {
    me, s: E?.s, turn: E?.t, dr: E?.dr, q: E?.q,
    hintHidden: !hint || hint.hidden, hintText: hint?.textContent || '',
    clockHidden: document.getElementById('clock').hidden,
    clockHit: hit(clock, handR), hintHit: hit(hintBox, handR), hintCall: hit(hintBox, sayb),
    clock, hintBox, hand,
    hintInside: !hintBox || (hintBox.l >= 2 && hintBox.r <= W - 2 && hintBox.t >= 2 && hintBox.b <= H - 2),
    clockInside: !clock || (clock.l >= 2 && clock.r <= W - 2 && clock.t >= 2 && clock.b <= H - 2)
  };
}

async function waitMyDiscard(page) {
  return waitUntil(page, () => {
    const t = window.mj?.table, E = t?.E;
    if (!E || t.G?.ph !== 13) return false;
    const me = t.G.seats.indexOf(t.me);
    if (E.s === 'draw' && E.t === me) window.claude.table.send({ k: 'a', q: E.q, a: 'draw' });
    if ((E.s === 'claim' || E.s === 'rob') && E.t !== me) {
      const acts = [...document.querySelectorAll('#acts button')];
      const pass = acts.find(b => b.textContent.trim() === '過');
      if (pass) pass.click();
    }
    return E.s === 'act' && E.t === me;
  }, 25000, '自己出牌');
}

async function checkViewport(page, tag, shot) {
  await waitMyDiscard(page);
  await nap(80);
  const hud = await page.evaluate(readHud);
  assert.equal(hud.hintHidden, false, tag + ' 輪到自己應顯示請打牌 ' + JSON.stringify(hud));
  assert.equal(hud.hintText, '請打牌', tag + ' 提示文字');
  assert.equal(hud.hintHit, false, tag + ' 請打牌不可重疊手牌 ' + JSON.stringify(hud));
  assert.ok(!hud.hintCall, tag + ' 請打牌不可重疊喊牌 ' + JSON.stringify(hud));
  assert.equal(hud.hintInside, true, tag + ' 請打牌應留在畫面內 ' + JSON.stringify(hud));
  assert.equal(hud.clockHidden, false, tag + ' 出牌倒數條應顯示 ' + JSON.stringify(hud));
  assert.equal(hud.clockHit, false, tag + ' 倒數條不可重疊手牌 ' + JSON.stringify(hud));
  assert.equal(hud.clockInside, true, tag + ' 倒數條應留在畫面內 ' + JSON.stringify(hud));
  if (shot) await page.screenshot({ path: `${ART}/${shot}.png`, fullPage: false });
  await page.evaluate(() => {
    const t = window.mj.table, E = t.E, me = t.G.seats.indexOf(t.me);
    const hid = E.h[me] || [];
    const tile = hid.find(id => id !== E.nd) ?? hid[hid.length - 1];
    window.claude.table.send({ k: 'a', q: E.q, a: 'd', v: tile });
  });
  await waitUntil(page, () => {
    const hint = document.getElementById('discardhint');
    const E = window.mj?.table?.E, me = window.mj.table.G.seats.indexOf(window.mj.table.me);
    return hint?.hidden && !(E?.s === 'act' && E?.t === me);
  }, 4000, tag + ' 打出後收起請打牌');
}

let browser;
try {
  await waitHealth();
  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 852, height: 393, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await enterPlay(page, '打牌提示');
  await checkViewport(page, 'land852', 'discard_hint_landscape_852x393');
  await page.setViewport({ width: 393, height: 852, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.evaluate(() => window.dispatchEvent(new Event('resize')));
  await nap(400);
  await checkViewport(page, 'port393', 'discard_hint_portrait_393x852');
  console.log('discard hint browser ok');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  sv.kill('SIGTERM');
}
