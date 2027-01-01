// 手機打牌：本家手牌不可被底部名牌或聽／理牌／代打／吃碰按鈕擋住
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const PORT = 3971;
const ART = '/opt/cursor/artifacts';
fs.mkdirSync(ART, { recursive: true });
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(p => fs.existsSync(p));
assert.ok(chrome, '需要本機 Chrome 才能做手牌名牌測試');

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

function idsFor(kinds) {
  const used = Array(34).fill(0);
  return kinds.map(k => k * 4 + used[k]++);
}
const tenpai0 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 13, 24, 25];
const hand17 = idsFor([...tenpai0, 27]);
const pub = Array(34).fill(0);

async function enterPlay(page, name) {
  await page.goto(`http://127.0.0.1:${PORT}/?play=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => document.getElementById('net')?.textContent !== '連線中…', { timeout: 25000 });
  await page.click('#name', { clickCount: 3 });
  await page.type('#name', name);
  await page.click('#open');
  await page.waitForSelector('#room:not([hidden])', { timeout: 10000 });
  await page.waitForFunction(() => !document.getElementById('say')?.textContent?.includes('3D 牌桌載入失敗'), { timeout: 20000 });
  await page.waitForSelector('#bot', { timeout: 8000 });
  for (let i = 0; i < 3; i++) { await tapEl(page, '#bot'); await nap(160); }
  await page.waitForFunction(() => [...document.querySelectorAll('#pseats .ps')].filter(el => !el.classList.contains('free')).length === 4, { timeout: 12000 });
  for (let n = 0; n < 220; n++) {
    const ph = await page.evaluate(() => window.mj?.table?.G?.ph);
    if (ph === 13) break;
    const ready = await page.evaluate(() => {
      const el = document.getElementById('ready');
      return !!(el && !el.hidden && !el.disabled);
    });
    if (ready) { try { await tapEl(page, '#ready'); } catch {} }
    await page.evaluate(() => {
      const el = document.getElementById('autob');
      if (el && !el.hidden && el.getAttribute('aria-pressed') !== 'true') el.click();
    }).catch(() => {});
    await nap(160);
  }
  await waitUntil(page, () => window.mj?.table?.G?.ph === 13, 20000, '打牌');
  await waitUntil(page, () => (window.mj.handScreen() || []).length >= 13, 12000, '手牌');
  await nap(900);
}

function rectsOverlap(a, b, pad = 2) {
  return a && b && !(a.r <= b.l + pad || a.l >= b.r - pad || a.b <= b.t + pad || a.t >= b.b - pad);
}

async function measure(page) {
  return page.evaluate(() => {
    const stage = document.getElementById('stage');
    const W = stage.offsetWidth, H = stage.offsetHeight;
    const box = window.mj.handBox();
    const me = window.mj.table.G.seats.indexOf(window.mj.table.me);
    const rect = id => {
      const el = document.getElementById(id);
      if (!el || el.hidden) return null;
      const r = el.getBoundingClientRect(), st = stage.getBoundingClientRect();
      const rot = document.body.classList.contains('rot');
      return rot
        ? { l: r.top - st.top, r: r.bottom - st.top, t: st.right - r.right, b: st.right - r.left }
        : { l: r.left - st.left, r: r.right - st.left, t: r.top - st.top, b: r.bottom - st.top };
    };
    const river = window.mj.at([0, 0.6, 0]);
    return {
      W, H, box, river,
      self: rect('seat' + me),
      left: rect('seat' + ((me + 3) % 4)),
      right: rect('seat' + ((me + 1) % 4)),
      sortb: rect('sortb'),
      playauto: rect('playauto'),
      tingbtn: rect('tingbtn'),
      acts: rect('acts'),
      n: (window.mj.handScreen() || []).length
    };
  });
}

async function runViewport(browser, vp, tag, mobile) {
  const page = await browser.newPage();
  await page.setViewport(vp);
  page.on('pageerror', err => console.error(tag, err));
  await enterPlay(page, 'Sam2');
  try {
    await page.waitForFunction(() => {
      const el = document.getElementById('playauto');
      return !!(el && !el.hidden);
    }, { timeout: 8000 });
    await page.$eval('#playauto', el => el.click());
    await nap(300);
  } catch {}
  await page.evaluate(({ hand17, pub }) => {
    window.mj.setTingPreview({ hand: hand17, melds: [], publicCounts: pub, myTurn: true, selectedKind: -1 });
  }, { hand17, pub });
  await nap(250);
  await page.evaluate(() => {
    const acts = document.getElementById('acts');
    acts.innerHTML = '<button class="tile">吃</button><button class="tile">碰</button><button class="tile">槓</button><button class="tile big">胡</button><button class="tile pass">過</button>';
    window.mj.placeSortBtn();
  });
  await waitUntil(page, () => {
    const box = window.mj.handBox && window.mj.handBox();
    return !!(box && (window.mj.handScreen() || []).length >= 13);
  }, 8000, tag + ' 手牌定位');
  const m = await measure(page);
  const buttons = await page.evaluate(() => {
    const acts = document.getElementById('acts');
    acts.innerHTML = '<button class="tile">吃</button><button class="tile">碰</button><button class="tile">槓</button><button class="tile big">胡</button><button class="tile pass">過</button>';
    window.mj.placeSortBtn();
    const stage = document.getElementById('stage');
    const rot = document.body.classList.contains('rot');
    return [...document.querySelectorAll('#acts .tile')].map(el => {
      const r = el.getBoundingClientRect(), st = stage.getBoundingClientRect();
      return rot
        ? { l: r.top - st.top, r: r.bottom - st.top, t: st.right - r.right, b: st.right - r.left }
        : { l: r.left - st.left, r: r.right - st.left, t: r.top - st.top, b: r.bottom - st.top };
    });
  });
  assert.ok(m.box && m.n >= 13, tag + ' 應看得到手牌');
  assert.ok(m.self, tag + ' 應看得到本家名牌');
  const gap = m.self.t - m.box.bot;
  if (mobile) assert.ok(gap >= 8, tag + ' 手牌底部應離開名牌，實際間距 ' + gap.toFixed(1));
  else assert.ok(gap >= 8, tag + ' 桌機手牌也不可被名牌擋住，實際間距 ' + gap.toFixed(1));
  const hand = { l: m.box.left, r: m.box.right, t: m.box.top, b: m.box.bot };
  for (const key of ['sortb', 'playauto', 'tingbtn']) {
    if (!m[key] || (m[key].r - m[key].l) < 4) continue;
    assert.equal(rectsOverlap(hand, m[key]), false, tag + ' ' + key + ' 不可重疊手牌 ' + JSON.stringify({ hand, hud: m[key] }));
  }
  const onTable = key => m[key] && (m[key].r - m[key].l) >= 4;
  if (mobile) {
    assert.ok(buttons.length >= 5, tag + ' 應看得到吃碰槓胡過');
    for (const b of buttons) {
      assert.equal(rectsOverlap(hand, b), false, tag + ' 吃碰按鈕不可重疊手牌 ' + JSON.stringify({ hand, btn: b }));
      assert.ok(b.b <= hand.t + 1, tag + ' 吃碰按鈕應在手牌上方 ' + JSON.stringify({ handTop: hand.t, btn: b }));
    }
  }
  if (mobile && onTable('tingbtn') && onTable('sortb')) {
    assert.ok(m.tingbtn.b <= m.sortb.t + 2, tag + ' 聽應疊在自動理牌上方');
    assert.equal(rectsOverlap(m.tingbtn, m.sortb), false, tag + ' 聽不可重疊自動理牌');
  }
  if (mobile && onTable('tingbtn') && onTable('playauto')) {
    assert.equal(rectsOverlap(m.tingbtn, m.playauto), false, tag + ' 聽不可重疊自動代打');
  }
  if (mobile && onTable('tingbtn')) {
    assert.equal(rectsOverlap(hand, m.tingbtn), false, tag + ' 聽不可重疊手牌');
    if (m.self) assert.equal(rectsOverlap(m.self, m.tingbtn), false, tag + ' 聽不可重疊本家名牌');
  }
  if (mobile && m.left && m.right) {
    assert.ok(Math.abs(((m.left.t + m.left.b) / 2) - ((m.right.t + m.right.b) / 2)) <= 6, tag + ' 左右名牌應對齊 ' + JSON.stringify({ left: m.left, right: m.right }));
    assert.equal(rectsOverlap(hand, m.left), false, tag + ' 左側名牌不可重疊手牌');
    assert.equal(rectsOverlap(hand, m.right), false, tag + ' 右側名牌不可重疊手牌');
  }
  assert.ok(m.river[0] > 40 && m.river[0] < m.W - 40 && m.river[1] > 70 && m.river[1] < m.box.top - 8, tag + ' 海底牌應仍看得到且不被手牌擋住 ' + JSON.stringify(m.river));
  assert.ok(m.box.top > 8 && m.box.bot < m.H - 4, tag + ' 手牌應留在畫面內');
  await page.screenshot({ path: `${ART}/hand-nameplate-${tag}.png` });
  await page.close();
  console.log('hand nameplate browser ok', tag, { gap: +gap.toFixed(1), n: m.n });
}

let browser;
try {
  for (let i = 0; i < 40; i++) {
    try { if ((await fetch(`http://127.0.0.1:${PORT}/healthz`)).ok) break; } catch {}
    await nap(100);
  }
  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist']
  });
  await runViewport(browser, { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'port390x844', true);
  await runViewport(browser, { width: 390, height: 664, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'port390x664', true);
  await runViewport(browser, { width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'land844x390', true);
  await runViewport(browser, { width: 1100, height: 720, deviceScaleFactor: 1 }, 'desktop', false);
  console.log('hand nameplate browser ok');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  sv.kill();
}
