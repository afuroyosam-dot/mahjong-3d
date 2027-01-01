// 無頭瀏覽器：洗風牌近鏡、擲骰特寫，桌機與直拿手機（畫面轉 90 度）
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { chromium } from 'playwright-core';

const PORT = 3953;
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(p => fs.existsSync(p));
assert.ok(chrome, '需要本機 Chrome 才能做擲骰畫面測試');
fs.mkdirSync('/opt/cursor/artifacts', { recursive: true });

const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
  env: { ...process.env, PORT }
});
sv.stderr.on('data', d => process.stderr.write(d));
const nap = ms => new Promise(r => setTimeout(r, ms));

async function tapEl(page, sel) {
  await page.waitForSelector(sel, { timeout: 10000 });
  await page.waitForFunction(s => {
    const el = document.querySelector(s); if (!el || el.hidden || el.disabled) return false;
    const r = el.getBoundingClientRect();
    return r.width > 8 && r.height > 8;
  }, sel, { timeout: 12000 });
  const box = await page.$eval(sel, el => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  if (page.viewportSize() && page._touch) await page.touchscreen.tap(box.x, box.y);
  else await page.mouse.click(box.x, box.y);
}

async function waitPh(page, ph, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const cur = await page.evaluate(() => window.mj?.table?.G?.ph);
    if (cur === ph) return cur;
    await nap(80);
  }
  throw new Error('timeout ' + label + ' ph=' + await page.evaluate(() => window.mj?.table?.G?.ph));
}

async function openTable(page, name) {
  await page.goto(`http://127.0.0.1:${PORT}/?play=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => document.getElementById('net')?.textContent !== '連線中…', { timeout: 20000 });
  await page.click('#name', { clickCount: 3 });
  await page.fill('#name', name);
  await page.click('#open');
  await page.waitForSelector('#room:not([hidden])', { timeout: 10000 });
  await page.waitForFunction(() => !document.getElementById('say')?.textContent?.includes('3D 牌桌載入失敗'), { timeout: 15000 });
  await page.waitForSelector('#bot', { timeout: 8000 });
  for (let i = 0; i < 3; i++) { await tapEl(page, '#bot'); await nap(160); }
  await page.waitForFunction(() => [...document.querySelectorAll('#pseats .ps')].filter(el => !el.classList.contains('free')).length === 4, { timeout: 8000 });
  await tapEl(page, '#ready');
  await page.waitForFunction(() => document.getElementById('panel')?.hidden, { timeout: 15000 });
}

async function stagePoint(page, x, z) {
  return page.evaluate(([tx, tz]) => {
    const p = window.mj.client([tx, 1.2, tz]);
    return { x: p[0], y: p[1] };
  }, [x, z]);
}

async function runView(browser, viewport, name, shotPrefix) {
  const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, isMobile: !!viewport.isMobile, hasTouch: !!viewport.hasTouch });
  const page = await context.newPage();
  page._touch = !!viewport.hasTouch;
  page.on('pageerror', err => console.error(name, err));
  await openTable(page, name);
  if (viewport.isMobile) {
    const rot = await page.evaluate(() => document.body.classList.contains('rot'));
    assert.equal(rot, true, name + ' 直拿手機應把舞台轉 90 度');
  }
  await waitPh(page, 6, 45000, name + ' 洗風牌');
  const stirT0 = Date.now();
  let stirCam = null;
  while (Date.now() - stirT0 < 5000) {
    stirCam = await page.evaluate(() => window.mj.cam);
    if (stirCam && stirCam.dist < 55) break;
    await nap(80);
  }
  assert.ok(stirCam && stirCam.dist < 55, name + ' 洗風牌鏡頭應拉近，dist=' + stirCam?.dist);
  await page.screenshot({ path: `/opt/cursor/artifacts/${shotPrefix}-stir.png` });
  await page.evaluate(() => window.claude?.table?.send({ k: 'au', on: 1 }));
  await page.waitForFunction(() => !document.getElementById('auto')?.hidden, { timeout: 8000 }).catch(() => {});
  const autoOn = await page.$eval('#autob', el => el.getAttribute('aria-pressed') === 'true').catch(() => false);
  if (!autoOn && !(await page.$eval('#auto', el => el.hidden).catch(() => true))) await page.$eval('#autob', el => el.click());
  const stirBox = await page.evaluate(() => {
    const p = window.mj.client([0, 1.2, 0]);
    return { x: p[0], y: p[1] };
  });
  await page.mouse.move(stirBox.x, stirBox.y);
  await page.mouse.down();
  for (let i = 0; i < 36; i++) {
    const ph = await page.evaluate(() => window.mj?.table?.G?.ph);
    if (ph === 11 || ph === 8) break;
    await page.mouse.move(stirBox.x + Math.sin(i / 3) * 40, stirBox.y + Math.cos(i / 3) * 28);
    await nap(40);
  }
  await page.mouse.up();
  const diceT0 = Date.now();
  while (Date.now() - diceT0 < 40000) {
    const ph = await page.evaluate(() => window.mj?.table?.G?.ph);
    if (ph === 11) break;
    if (ph === 8) {
      const pick = await page.evaluate(() => {
        const G = window.mj.table.G, me = G.seats.indexOf(window.mj.table.me);
        return { me, picker: (() => { for (let k = 0; k < 4; k++) { const s = ((G.po || 0) + k) % 4; if (G.pk[s] < 0 && G.seats[s]) return s; } return -1; })() };
      });
      if (pick.picker === pick.me) {
        const tile = await stagePoint(page, 0, -11);
        await page.mouse.click(tile.x, tile.y);
      }
    }
    await nap(80);
    if (Date.now() - diceT0 >= 40000) throw new Error('timeout ' + name + ' 擲骰 ph=' + ph);
  }
  const closeWait = (async () => {
    const t0 = Date.now();
    let close = null;
    while (Date.now() - t0 < 25000) {
      close = await page.evaluate(() => ({ cam: window.mj.diceCam, dist: window.mj.cam?.dist, y: window.mj.cam?.y, ph: window.mj.table?.G?.ph, dv: window.mj.table?.G?.dv, dc: window.mj.table?.G?.dc }));
      if (close.cam && close.dist >= 72) return close;
      await nap(40);
    }
    return close;
  })();
  const mine = await page.evaluate(() => {
    const t = window.mj.table, G = t.G, me = G.seats.indexOf(t.me);
    return { me, ds: G.ds, dv: G.dv };
  });
  if (mine.me === mine.ds && !mine.dv) {
    const a = await stagePoint(page, 0, 12);
    const b = await stagePoint(page, 0, 2);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) {
      await page.mouse.move(a.x + (b.x - a.x) * i / 8, a.y + (b.y - a.y) * i / 8);
      await nap(30);
    }
    await nap(180);
    await page.mouse.up();
  }
  let close = await closeWait;
  assert.ok(close?.cam, name + ' 擲出後應進入骰子鏡頭 ' + JSON.stringify({ ph: close?.ph, dv: close?.dv, dist: close?.dist, y: Array.isArray(close?.dc) ? [close.dc[1], close.dc[8], close.dc[15]] : close?.dc }));
  assert.ok(close.dist >= 72, name + ' 骰子鏡頭應拉遠，dist=' + close.dist);
  assert.ok(close.y > 8, name + ' 骰子鏡頭不可低於桌布');
  const settleT0 = Date.now();
  while (Date.now() - settleT0 < 8000) {
    const s = await page.evaluate(() => ({ dv: window.mj.table?.G?.dv, cam: window.mj.diceCam, y: window.mj.cam?.y }));
    if (s.dv && s.cam) { close = { ...close, ...s }; break; }
    await nap(40);
  }
  await nap(700);
  await page.screenshot({ path: `/opt/cursor/artifacts/${shotPrefix}-dice-closeup.png` });
  const t1 = Date.now();
  let restored = false;
  while (Date.now() - t1 < 12000) {
    const s = await page.evaluate(() => ({ cam: window.mj.diceCam, ph: window.mj.table?.G?.ph, dist: window.mj.cam?.dist }));
    if (!s.cam && (s.ph !== 11 || s.dist > 50)) { restored = true; break; }
    await nap(80);
  }
  assert.ok(restored, name + ' 特寫結束後應回到一般鏡頭');
  await context.close();
}

let browser;
try {
  await nap(900);
  const built = await fetch(`http://127.0.0.1:${PORT}/`).then(r => r.ok).catch(() => false);
  if (!built) await nap(600);
  browser = await chromium.launch({
    executablePath: chrome,
    headless: true,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist']
  });
  await runView(browser, { width: 1280, height: 720 }, '桌機', 'dice-desktop');
  await runView(browser, { width: 390, height: 844, isMobile: true, hasTouch: true }, '手機', 'dice-mobile');
  console.log('dice browser ok');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  try { await browser?.close(); } catch {}
  sv.kill();
}
