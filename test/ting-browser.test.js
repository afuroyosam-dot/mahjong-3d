// 無頭瀏覽器：本機聽牌提示、剩餘張數、右側自動等胡開關，桌機與手機橫式都不擋 HUD
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const PORT = 3963;
const ART = '/opt/cursor/artifacts';
fs.mkdirSync(ART, { recursive: true });
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(p => fs.existsSync(p));
assert.ok(chrome, '需要本機 Chrome 才能做聽牌畫面測試');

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

function idsFor(kinds) {
  const used = Array(34).fill(0);
  return kinds.map(k => k * 4 + used[k]++);
}
const tenpai0 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 13, 24, 25];
const hand17 = idsFor([...tenpai0, 27]);
const hand16 = idsFor(tenpai0);
const pub = Array(34).fill(0); pub[23] = 2; pub[26] = 1;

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
  for (let n = 0; n < 8; n++) {
    const filled = await page.evaluate(() => [...document.querySelectorAll('#pseats .ps')].filter(el => !el.classList.contains('free')).length);
    if (filled === 4) break;
    try { await tapEl(page, '#bot'); } catch {}
    await nap(250);
  }
  await page.waitForFunction(() => [...document.querySelectorAll('#pseats .ps')].filter(el => !el.classList.contains('free')).length === 4, { timeout: 20000 });
  await tapEl(page, '#ready');
  await waitUntil(page, () => document.getElementById('panel')?.hidden, 15000, '開始');
  for (let n = 0; n < 220; n++) {
    const st = await page.evaluate(() => {
      const b = document.getElementById('ready');
      const wrap = document.getElementById('auto');
      const auto = document.getElementById('autob');
      return {
        ph: window.mj?.table?.G?.ph,
        ready: b && !b.hidden && !b.disabled ? b.textContent : '',
        auto: !!(wrap && !wrap.hidden && auto && auto.getAttribute('aria-pressed') !== 'true')
      };
    });
    if (st.ph === 13) return;
    if (st.auto) {
      try { await page.evaluate(() => window.claude?.table?.send({ k: 'au', on: 1 })); } catch {}
    }
    if (/開始洗牌|砌牌|洗好了/.test(st.ready)) { try { await tapEl(page, '#ready'); } catch {} }
    await page.evaluate(() => {
      const t = window.mj?.table; if (!t || t.G.ph !== 11) return;
      const me = t.G.seats.indexOf(t.me);
      if (t.G.ds === me && !t.G.dv) window.claude?.table?.send({ k: 'dice', v: [0, 12, 40, -90, Date.now()] });
    }).catch(() => {});
    await nap(180);
  }
  throw new Error('未能進入打牌');
}

function rectsOverlap(a, b) {
  return !(a.r <= b.l || a.l >= b.r || a.b <= b.t || a.t >= b.b);
}

async function boxes(page, sels) {
  return page.evaluate(list => {
    const out = {};
    for (const sel of list) {
      const el = document.querySelector(sel);
      if (!el || el.hidden) { out[sel] = null; continue; }
      const r = el.getBoundingClientRect();
      out[sel] = { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height };
    }
    return out;
  }, sels);
}

async function assertNoOverlap(page, mainSel, others) {
  const b = await boxes(page, [mainSel, ...others]);
  const main = b[mainSel];
  assert.ok(main && main.w > 8 && main.h > 8, mainSel + ' 應看得到');
  for (const sel of others) {
    if (!b[sel] || b[sel].w < 4) continue;
    assert.equal(rectsOverlap(main, b[sel]), false, mainSel + ' 不可重疊 ' + sel);
  }
}

async function shot(page, name) {
  const path = `${ART}/${name}.png`;
  await page.screenshot({ path, fullPage: false });
  return path;
}

async function runViewport(browser, vp, tag) {
  const page = await browser.newPage();
  await page.setViewport(vp);
  page.on('pageerror', err => console.error(tag, err));
  await enterPlay(page, '聽牌' + tag);
  for (let i = 0; i < 50; i++) {
    const st = await page.evaluate(() => ({
      ph: window.mj?.table?.G?.ph,
      cine: document.body.classList.contains('cine'),
      next: !!document.getElementById('next')
    }));
    if (st.ph === 13 && !st.cine) break;
    if (st.ph === 14 && st.next && !st.cine) { try { await tapEl(page, '#next'); } catch {} }
    await nap(160);
    if (i === 49) throw new Error(tag + ' 未能停在打牌畫面');
  }

  await page.evaluate(({ hand17, pub }) => {
    window.mj.setTingPreview({ hand: hand17, melds: [], publicCounts: pub, myTurn: true, selectedKind: -1 });
  }, { hand17, pub });
  await nap(200);
  const hint = await page.evaluate(() => window.mj.ting());
  assert.equal(hint.hint, true, tag + ' 應出現聽提示');
  assert.equal(hint.hintHidden, false, tag + ' 聽按鈕應顯示');
  const east = hint.discardMap[27] || hint.discardMap['27'];
  assert.ok(east, tag + ' 打東應可聽');
  assert.equal(east.totalRemaining, 5, tag + ' 公開牌後應共 5 張');
  const panelText = await page.$eval('#tingpanel', el => el.hidden ? '' : el.textContent);
  assert.match(panelText, /共 5 張/, tag + ' 面板應顯示總張數');
  await shot(page, `ting-hint-${tag}`);

  await page.evaluate(({ hand17, pub }) => {
    window.mj.setTingPreview({ hand: hand17, melds: [], publicCounts: pub, myTurn: true, selectedKind: 27 });
  }, { hand17, pub });
  await nap(150);
  const pill = await page.$eval('#tingpill', el => el.hidden ? '' : el.textContent);
  assert.match(pill, /打 東 → 聽/, tag + ' 選牌後應顯示聽什麼');
  assert.match(pill, /共 5 張/, tag + ' 選牌提示應含總張數');
  await shot(page, `ting-pill-${tag}`);

  await page.evaluate(({ hand16, pub }) => {
    window.mj.setTingPreview({ hand: hand16, melds: [], publicCounts: pub, myTurn: false, selectedKind: -1 });
  }, { hand16, pub });
  await nap(200);
  const wait = await page.evaluate(() => window.mj.ting());
  assert.equal(wait.tenpai, true, tag + ' 應進入聽牌');
  assert.equal(wait.dockHidden, false, tag + ' 右側開關應出現');
  assert.match(wait.waitText, /共 5 張/, tag + ' 聽牌摘要應含剩餘張數');
  assert.match(wait.switchText, /自動等胡/, tag + ' 應顯示自動等胡開關');
  assert.match(wait.switchText, /OFF/, tag + ' 預設關閉');
  if (tag !== 'rot') {
    await assertNoOverlap(page, '#tingdock', ['#bar', '#seat0', '#seat1', '#seat2', '#seat3', '#acts', '#tingbtn']);
  }
  await page.evaluate(({ hand17, pub }) => {
    window.mj.setTingPreview({ hand: hand17, melds: [], publicCounts: pub, myTurn: true, selectedKind: 27 });
  }, { hand17, pub });
  await nap(120);
  if (tag !== 'rot') {
    await assertNoOverlap(page, '#tingbtn', ['#seat0', '#bar']);
    await assertNoOverlap(page, '#tingpanel', ['#tingbtn', '#bar']);
  }
  await page.evaluate(({ hand16, pub }) => {
    window.mj.setTingPreview({ hand: hand16, melds: [], publicCounts: pub, myTurn: false, selectedKind: -1 });
  }, { hand16, pub });
  await nap(80);
  await shot(page, `ting-autowait-${tag}`);

  if (await page.$eval('#sndpanel', el => el.hidden)) await page.click('#snd');
  await page.waitForFunction(() => !document.getElementById('sndpanel')?.hidden && !document.getElementById('autowait')?.hidden, { timeout: 4000 });
  await page.$eval('#autowait', el => { el.scrollIntoView({ block: 'center' }); el.click(); });
  await nap(120);
  const on = await page.evaluate(() => window.mj.ting());
  assert.equal(on.autoWait, true, tag + ' 應可打開自動等胡');
  assert.match(on.switchText, /自動等胡/);
  assert.match(on.switchText, /ON/);
  await shot(page, `ting-autowait-on-${tag}`);

  await page.evaluate(() => window.mj.setTingPreview(null));
  await nap(150);
  const cleared = await page.evaluate(() => window.mj.ting());
  if (!cleared.tenpai) {
    assert.equal(cleared.dockHidden, true, tag + ' 離聽或非聽時應隱藏開關');
    assert.equal(cleared.autoWait, false, tag + ' 離聽應關掉自動等胡');
  }

  const leaked = await page.evaluate(() => {
    const g = window.mj.table?.G || {};
    return JSON.stringify(g).includes('自動等胡') || JSON.stringify(g).includes('"ting"');
  });
  assert.equal(leaked, false, tag + ' 聽牌狀態不可寫進公開牌局');
  await page.close();
}

let browser;
try {
  for (let i = 0; i < 40; i++) {
    try { if ((await fetch(`http://127.0.0.1:${PORT}/`)).ok) break; } catch {}
    await nap(100);
  }
  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist']
  });
  await runViewport(browser, { width: 1280, height: 800, deviceScaleFactor: 1 }, 'desktop');
  await runViewport(browser, { width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'land');
  await runViewport(browser, { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'rot');
  console.log('ting browser ok');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  sv.kill();
}
