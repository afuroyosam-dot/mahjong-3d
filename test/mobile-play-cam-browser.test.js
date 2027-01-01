// 手機橫式／直拿：打牌鏡頭拉近、手牌加大，四面牌牆與牌河仍看得到，左側喊牌不裁切
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const PORT = 3977;
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(p => fs.existsSync(p));
assert.ok(chrome, '需要本機 Chrome 才能做手機鏡頭測試');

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
  try {
    await page.waitForFunction(() => [...document.querySelectorAll('#pseats .ps')].filter(el => !el.classList.contains('free')).length === 4, { timeout: 8000 });
  } catch {
    for (let i = 0; i < 3; i++) { await tapEl(page, '#bot'); await nap(180); }
    await page.waitForFunction(() => [...document.querySelectorAll('#pseats .ps')].filter(el => !el.classList.contains('free')).length === 4, { timeout: 8000 });
  }
  for (let n = 0; n < 240; n++) {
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
    await nap(140);
  }
  await waitUntil(page, () => window.mj?.table?.G?.ph === 13, 25000, '打牌');
  await waitUntil(page, () => (window.mj.handScreen() || []).length >= 13, 12000, '手牌');
  await nap(900);
}

function stageBox(page, id) {
  return page.evaluate(sel => {
    const el = document.getElementById(sel);
    if (!el || el.hidden) return null;
    const r = el.getBoundingClientRect(), st = document.getElementById('stage').getBoundingClientRect();
    const rot = document.body.classList.contains('rot');
    return rot
      ? { l: r.top - st.top, r: r.bottom - st.top, t: st.right - r.right, b: st.right - r.left }
      : { l: r.left - st.left, r: r.right - st.left, t: r.top - st.top, b: r.bottom - st.top };
  }, id);
}

async function runViewport(browser, vp, tag, mobile) {
  const page = await browser.newPage();
  await page.setViewport(vp);
  page.on('pageerror', err => console.error(tag, err));
  await enterPlay(page, '鏡頭' + tag);
  const m = await page.evaluate(() => {
    const W = document.getElementById('stage').offsetWidth;
    const H = document.getElementById('stage').offsetHeight;
    const box = window.mj.handBox();
    const cam = window.mj.cam;
    const at = p => window.mj.at(p);
    const me = window.mj.table.G.seats.indexOf(window.mj.table.me);
    const th = me * Math.PI / 2, c = Math.cos(th), n = Math.sin(th);
    const seatAt = (u, o, y) => at([u * c + o * n, y, -u * n + o * c]);
    return {
      W, H, cam, box, scale: window.mj.handView.scale,
      near: seatAt(0, 17.4, 2.4), far: seatAt(0, -17.4, 2.4),
      left: seatAt(-17.4, 0, 2.4), right: seatAt(17.4, 0, 2.4),
      center: at([0, 0.6, 0]),
      nearRimL: seatAt(-36, 36, 0.4), nearRimR: seatAt(36, 36, 0.4)
    };
  });
  if (mobile) {
    assert.ok(m.cam.dist < 70, tag + ' 手機打牌鏡頭應拉近 dist=' + m.cam.dist);
    assert.ok(m.box && m.box.bot < m.H - 8, tag + ' 手牌應留在畫面內 ' + JSON.stringify(m.box));
    assert.ok(m.box.top > 8, tag + ' 手牌頂應留在畫面內');
    const tileH = (m.box.bot - m.box.top) / m.H;
    const span = (m.box.right - m.box.left) / m.W;
    assert.ok(tileH >= 0.155, tag + ' 手牌高度應接近畫面 17%，實際 ' + tileH.toFixed(3));
    if (tag !== 'land680') assert.ok(span >= 0.64 && span <= 0.80, tag + ' 手牌寬度應接近畫面 70%，實際 ' + span.toFixed(3));
    else assert.ok(m.box.left > 4 && m.box.right < m.W - 4, tag + ' 窄橫式手牌應留在畫面內 ' + JSON.stringify(m.box));
    for (const key of ['near', 'far', 'left', 'right', 'center']) {
      const p = m[key];
      assert.ok(p[0] > 8 && p[0] < m.W - 8 && p[1] > 40 && p[1] < m.box.top - 4, tag + ' ' + key + ' 應看得到 ' + JSON.stringify(p));
    }
    const self = await stageBox(page, 'seat' + await page.evaluate(() => window.mj.table.G.seats.indexOf(window.mj.table.me)));
    assert.ok(self && self.t - m.box.bot >= 8, tag + ' 手牌不可壓到本家名牌 gap=' + (self ? (self.t - m.box.bot).toFixed(1) : 'none'));
    await page.evaluate(() => {
      const hud = document.getElementById('quickhud');
      const wait = document.getElementById('autowait');
      if (hud) hud.hidden = false;
      if (wait) wait.hidden = false;
      if (typeof window.mj.placeSeats === 'function') window.mj.placeSeats();
    });
    await nap(80);
    const quick = await stageBox(page, 'quickhud');
    if (quick) {
      const hit = !(quick.r <= m.box.left + 2 || quick.l >= m.box.right - 2 || quick.b <= m.box.top + 2 || quick.t >= m.box.bot - 2);
      assert.equal(hit, false, tag + ' 快捷鍵不可重疊手牌');
    }
    const overlaps = await page.evaluate(() => {
      const st = document.getElementById('stage').getBoundingClientRect();
      const rot = document.body.classList.contains('rot');
      const box = el => {
        if (!el || el.hidden || !el.offsetWidth) return null;
        const r = el.getBoundingClientRect();
        return rot
          ? { l: r.top - st.top, r: r.bottom - st.top, t: st.right - r.right, b: st.right - r.left }
          : { l: r.left - st.left, r: r.right - st.left, t: r.top - st.top, b: r.bottom - st.top };
      };
      const hit = (a, b) => a && b && !(a.r <= b.l + 1 || a.l >= b.r - 1 || a.b <= b.t + 1 || a.t >= b.b - 1);
      const quick = box(document.getElementById('quickhud'));
      const names = [];
      for (const id of ['seat0', 'seat1', 'seat2', 'seat3', 'acts', 'sayb']) {
        if (hit(quick, box(document.getElementById(id)))) names.push(id);
      }
      const hand = window.mj.handBox();
      if (hand && hit(quick, { l: hand.left, r: hand.right, t: hand.top, b: hand.bot })) names.push('hand');
      return { names, quick };
    });
    assert.deepEqual(overlaps.names, [], tag + ' 快捷鍵不可重疊名牌、手牌、喊牌或吃碰按鈕 ' + JSON.stringify(overlaps));
    const call = await page.evaluate(() => {
      const t = window.mj.table, me = t.G.seats.indexOf(t.me);
      const el = document.getElementById('sayb');
      el.hidden = false; el.textContent = '碰！'; el.dataset.seat = String((me + 3) % 4);
      window.mj.placeBadge();
      const r = el.getBoundingClientRect(), st = document.getElementById('stage').getBoundingClientRect();
      const rot = document.body.classList.contains('rot');
      return rot
        ? { l: r.top - st.top, r: r.bottom - st.top, t: st.right - r.right, b: st.right - r.left, hidden: el.hidden }
        : { l: r.left - st.left, r: r.right - st.left, t: r.top - st.top, b: r.bottom - st.top, hidden: el.hidden };
    });
    assert.ok(call && !call.hidden && call.l >= 4 && call.r <= m.W - 4 && call.t >= 4 && call.b <= m.H - 4, tag + ' 左側碰！應完整留在畫面內 ' + JSON.stringify(call));
    const clockHit = await page.evaluate(() => {
      const clock = document.getElementById('clock');
      clock.hidden = false;
      window.mj.placeSeats();
      window.mj.placeClock();
      const st = document.getElementById('stage').getBoundingClientRect();
      const rot = document.body.classList.contains('rot');
      const r = clock.getBoundingClientRect();
      const box = rot
        ? { l: r.top - st.top, r: r.bottom - st.top, t: st.right - r.right, b: st.right - r.left }
        : { l: r.left - st.left, r: r.right - st.left, t: r.top - st.top, b: r.bottom - st.top };
      const hand = window.mj.handBox();
      const hit = hand && !(box.r <= hand.left + 1 || box.l >= hand.right - 1 || box.b <= hand.top + 1 || box.t >= hand.bot - 1);
      return { hit: !!hit, box, hand };
    });
    assert.equal(clockHit.hit, false, tag + ' 倒數條不可重疊手牌 ' + JSON.stringify(clockHit));
  } else {
    const clockHit = await page.evaluate(() => {
      const clock = document.getElementById('clock');
      clock.hidden = false;
      window.mj.placeSeats();
      window.mj.placeClock();
      const r = clock.getBoundingClientRect();
      const st = document.getElementById('stage').getBoundingClientRect();
      const box = { l: r.left - st.left, r: r.right - st.left, t: r.top - st.top, b: r.bottom - st.top };
      const hand = window.mj.handBox();
      const hit = hand && !(box.r <= hand.left + 1 || box.l >= hand.right - 1 || box.b <= hand.top + 1 || box.t >= hand.bot - 1);
      return { hit: !!hit, box, hand };
    });
    assert.equal(clockHit.hit, false, tag + ' 倒數條不可重疊手牌 ' + JSON.stringify(clockHit));
    assert.ok(m.cam.dist > 72 && m.cam.dist < 82, tag + ' 桌機鏡頭應維持原距離 dist=' + m.cam.dist);
    assert.ok(Math.abs(m.scale - 1.29) < 0.03, tag + ' 桌機手牌倍率應維持 1.29，實際 ' + m.scale);
  }
  await page.close();
  console.log('mobile play cam ok', tag, { dist: +m.cam.dist.toFixed(2), scale: +m.scale.toFixed(3) });
}

let browser;
try {
  await nap(1200);
  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist']
  });
  await runViewport(browser, { width: 852, height: 393, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'land852', true);
  await runViewport(browser, { width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'land844', true);
  await runViewport(browser, { width: 680, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'land680', true);
  await runViewport(browser, { width: 393, height: 852, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'port393', true);
  await runViewport(browser, { width: 1280, height: 800, deviceScaleFactor: 1 }, 'desk', false);
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  sv.kill();
}
