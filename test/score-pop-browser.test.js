// 無頭瀏覽器：點四家名牌看本場正負點數，結算與本場總結可開洗牌回放
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const PORT = 3966;
const ART = '/opt/cursor/artifacts';
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(p => fs.existsSync(p));
assert.ok(chrome, '需要本機 Chrome 才能做名牌點數測試');
fs.mkdirSync(ART, { recursive: true });

const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
  env: { ...process.env, PORT, MJ_FAST: '1', AWAY: '600000', GRACE: '600000' }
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
  await waitUntil(page, s => {
    const el = document.querySelector(s); if (!el || el.hidden || el.disabled) return false;
    const r = el.getBoundingClientRect();
    return r.width > 8 && r.height > 8;
  }, 20000, '可點 ' + sel, sel);
  await page.evaluate(s => document.querySelector(s).click(), sel);
}

async function waitUntil(page, pred, ms, label, arg) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await page.evaluate(pred, arg)) return;
    await nap(80);
  }
  let dump = '';
  try {
    dump = JSON.stringify(await page.evaluate(() => ({
      ph: window.mj?.table?.G?.ph,
      popHidden: document.getElementById('scorepop')?.hidden,
      popSeat: document.getElementById('scorepop')?.dataset?.seat,
      popText: document.getElementById('scorepop')?.innerText,
      seatsHidden: document.getElementById('seats')?.hidden,
      sumHidden: document.getElementById('sum')?.hidden,
      roomEnded: window.mj?.table?.roomEnded,
      histEnded: window.mj?.table?.hist?.ended
    })));
  } catch (e) { dump = e.message; }
  throw new Error('timeout ' + label + ' ' + dump);
}

async function reachPlay(page) {
  for (let n = 0; n < 400; n++) {
    const ph = await page.evaluate(() => window.mj?.table?.G?.ph);
    if (ph === 13) return;
    const ready = await page.evaluate(() => {
      const el = document.getElementById('ready');
      return !!(el && !el.hidden && !el.disabled);
    });
    if (ready) await tapEl(page, '#ready');
    const pick = await page.evaluate(() => window.mj?.table?.G?.ph === 8);
    if (pick) {
      await page.evaluate(() => {
        const G = window.mj.table.G, me = G.seats.indexOf(window.mj.table.me);
        if (me < 0 || G.pk[me] >= 0) return;
        const w = [0, 1, 2, 3].find(x => !G.pk.includes(x));
        if (w !== undefined) window.claude.table.send({ k: 'pt', w });
      });
    }
    const dice = await page.evaluate(() => {
      const t = window.mj?.table, G = t?.G;
      return G?.ph === 11 && G.seats[G.ds] === t.me;
    });
    if (dice) await page.evaluate(() => window.claude.table.send({ k: 'dice', v: [0, 12, 0, -90, Date.now()] }));
    await nap(140);
  }
  const ph = await page.evaluate(() => window.mj?.table?.G?.ph);
  assert.equal(ph, 13, '應進入打牌，實際 ' + ph);
}

function popState(page) {
  return page.evaluate(() => {
    const pop = document.getElementById('scorepop');
    const bg = document.getElementById('scorepopbg');
    const r = pop && !pop.hidden ? pop.getBoundingClientRect() : null;
    const st = document.getElementById('stage').getBoundingClientRect();
    return {
      hidden: !pop || pop.hidden,
      bgHidden: !bg || bg.hidden,
      text: pop && !pop.hidden ? pop.innerText : '',
      html: pop && !pop.hidden ? pop.innerHTML : '',
      seat: pop?.dataset?.seat || '',
      box: r ? { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } : null,
      stage: { l: st.left, t: st.top, r: st.right, b: st.bottom },
      vw: innerWidth, vh: innerHeight,
      pe: pop ? getComputedStyle(pop).pointerEvents : '',
      bgPe: bg ? getComputedStyle(bg).pointerEvents : ''
    };
  });
}

function assertInView(st, label) {
  assert.ok(st.box && st.box.w > 40 && st.box.h > 40, label + ' 應看得到點數卡');
  assert.ok(st.box.l >= -1 && st.box.t >= -1 && st.box.r <= st.vw + 1 && st.box.b <= st.vh + 1, label + ' 點數卡應留在視窗內 ' + JSON.stringify(st.box) + ' vw=' + st.vw + ' vh=' + st.vh);
}

let sawAutoSummary = false;
async function ensureTableUi(page) {
  const sumOpen = await page.evaluate(() => !document.getElementById('sum')?.hidden);
  if (sumOpen) {
    sawAutoSummary = true;
    await page.evaluate(() => document.getElementById('sumstay')?.click());
    await waitUntil(page, () => document.getElementById('sum')?.hidden, 8000, '關閉本場總結以便點名牌');
  }
}

async function tapSeat(page, seat) {
  const box = await page.evaluate(s => {
    const el = document.getElementById('seat' + s);
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, hidden: el.hidden };
  }, seat);
  assert.ok(box.w > 8 && box.h > 8 && !box.hidden, '座位 ' + seat + ' 名牌應看得到');
  await page.evaluate(s => document.getElementById('seat' + s).click(), seat);
}

async function enterTable(page, name) {
  await page.goto(`http://127.0.0.1:${PORT}/?play=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await waitUntil(page, () => document.getElementById('net')?.textContent !== '連線中…', 25000, '連線');
  await page.evaluate(n => {
    const el = document.getElementById('name');
    el.value = n;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('open').click();
  }, name);
  await waitUntil(page, () => !document.getElementById('room')?.hidden, 15000, '進房');
  await waitUntil(page, () => !document.getElementById('say')?.textContent?.includes('3D 牌桌載入失敗'), 20000, '3D');
  await waitUntil(page, () => {
    const el = document.getElementById('bot');
    return !!(el && !el.hidden);
  }, 12000, '加入電腦');
  for (let i = 0; i < 3; i++) { await tapEl(page, '#bot'); await nap(160); }
  await waitUntil(page, () => [...document.querySelectorAll('#pseats .ps')].filter(el => !el.classList.contains('free')).length === 4, 12000, '四人入座');
  await reachPlay(page);
  await page.evaluate(() => { try { localStorage.removeItem('mj-room'); } catch {} });
}

async function checkAvatars(page, label, shotName) {
  await waitUntil(page, () => [...document.querySelectorAll('#seats .seat')].every(el => !el.hidden && el.offsetWidth > 8), 8000, label + ' 名牌');
  for (let rel = 0; rel < 4; rel++) {
    const seat = await page.evaluate(r => {
      const me = window.mj.table.G.seats.indexOf(window.mj.table.me);
      return (me + r) % 4;
    }, rel);
    let st = null;
    for (let tries = 0; tries < 4 && (!st || st.hidden); tries++) {
      await ensureTableUi(page);
      await tapSeat(page, seat);
      try {
        await waitUntil(page, s => !document.getElementById('scorepop')?.hidden && document.getElementById('scorepop')?.dataset?.seat === String(s), 8000, label + ' 打開座位 ' + seat, seat);
      } catch {}
      st = await popState(page);
    }
    assert.equal(st.hidden, false, label + ' 座位 ' + seat + ' 應打開點數卡');
    assert.match(st.text, /本場正負點數/, label + ' 應顯示本場正負點數');
    assert.match(st.text, /胡/, label + ' 應有胡牌次數');
    assert.match(st.text, /自摸/, label + ' 應有自摸次數');
    assert.match(st.text, /放槍/, label + ' 應有放槍次數');
    if (/本場尚未結算/.test(st.text)) assert.match(st.text, /(^|\n)0(\n|$)/, label + ' 尚未結算時累計應為 0');
    else assert.match(st.text, /第 \d+ 局/, label + ' 已有完成局時應列出每局正負');
    assertInView(st, label + ' 座位' + seat);
    if (rel === 0 && shotName) await page.screenshot({ path: `${ART}/${shotName}.png` });
    await tapSeat(page, seat);
    await waitUntil(page, () => document.getElementById('scorepop')?.hidden, 8000, label + ' 再點同一名牌應關閉');
  }
  await tapSeat(page, 0);
  await waitUntil(page, () => !document.getElementById('scorepop')?.hidden, 8000, label + ' 再開');
  await page.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  await waitUntil(page, () => document.getElementById('scorepop')?.hidden, 8000, label + ' Escape 應關閉');
  await tapSeat(page, 1);
  await waitUntil(page, () => !document.getElementById('scorepop')?.hidden, 8000, label + ' 再開以便點外面');
  await page.evaluate(() => document.getElementById('scorepopbg').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })));
  await waitUntil(page, () => document.getElementById('scorepop')?.hidden, 8000, label + ' 點外面應關閉');
  const closed = await popState(page);
  assert.equal(closed.hidden, true);
  assert.equal(closed.bgHidden, true);
  assert.ok(closed.pe === 'none' || closed.hidden, label + ' 關閉後不可擋住桌面');
}

async function waitRoundEnd(page) {
  await page.evaluate(() => {
    const t = window.mj?.table;
    if (t && !t.G?.au?.[t.G.seats.indexOf(t.me)]) window.claude.table.send({ k: 'autoplay', on: 1 });
  });
  await waitUntil(page, () => window.mj?.table?.G?.ph === 14 || window.mj?.table?.roomEnded, 180000, '應打完一局');
  if (await page.evaluate(() => window.mj?.table?.roomEnded)) return 'ended';
  await waitUntil(page, () => {
    const res = document.getElementById('res');
    return res && !res.hidden && document.getElementById('resrec') && document.getElementById('resrep');
  }, 20000, '結算畫面應出現');
  return 'round';
}

let browser;
try {
  await waitHealth();
  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    protocolTimeout: 120000,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist']
  });

  const desk = await browser.newPage();
  desk.on('pageerror', err => console.error('desk', err));
  await desk.setViewport({ width: 1280, height: 720, deviceScaleFactor: 1 });
  sawAutoSummary = false;
  await enterTable(desk, '點數甲');
  await checkAvatars(desk, '桌機', 'desktop-score-pop');

  const endKind = await waitRoundEnd(desk);
  if (await desk.evaluate(() => window.mj?.table?.roomEnded)) {
    const open = await desk.evaluate(() => !document.getElementById('sum')?.hidden);
    assert.ok(open || sawAutoSummary, '房間結束應自動出現本場總結');
  }
  await ensureTableUi(desk);
  const hist0 = await desk.evaluate(() => {
    const t = window.mj.table, rounds = t.hist?.rounds || [];
    return { score: t.hist?.scores?.[0] ?? t.G?.m?.sc?.[0] ?? 0, rounds: rounds.map(r => ({ i: r.i, d: r.deltas?.[0] | 0 })) };
  });
  if (hist0.rounds.length) {
    await tapSeat(desk, 0);
    await waitUntil(desk, () => !document.getElementById('scorepop')?.hidden, 8000, '局末再開點數卡');
    const after = await popState(desk);
    const signed0 = n => (n > 0 ? '+' : '') + n;
    assert.match(after.text, new RegExp(signed0(hist0.score).replace('+', '\\+')), '局末累計應正確，實際 ' + after.text);
    for (const r of hist0.rounds) {
      assert.match(after.text, new RegExp('第 ' + r.i + ' 局'), '局末應列出第 ' + r.i + ' 局');
      assert.match(after.text, new RegExp(signed0(r.d).replace('+', '\\+')), '第 ' + r.i + ' 局正負應正確');
    }
    await desk.evaluate(() => dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  }
  if (endKind === 'round') {
    const recBox = await desk.evaluate(() => { const el = document.getElementById('resrec'); const r = el.getBoundingClientRect(); return { w: r.width, h: r.height, t: el.textContent }; });
    const repBox = await desk.evaluate(() => { const el = document.getElementById('resrep'); const r = el.getBoundingClientRect(); return { w: r.width, h: r.height, t: el.textContent }; });
    assert.ok(recBox.h >= 40 && recBox.w >= 80, '牌桌紀錄應容易點 ' + JSON.stringify(recBox));
    assert.ok(repBox.h >= 40 && repBox.w >= 80, '洗牌回放應容易點 ' + JSON.stringify(repBox));
    assert.equal(recBox.t, '牌桌紀錄');
    assert.equal(repBox.t, '洗牌回放');
    const resText = await desk.evaluate(() => document.getElementById('res').innerText);
    assert.match(resText, /[+-]?\d+/, '結算應顯示分數');
    await desk.screenshot({ path: `${ART}/desktop-round-settle.png` });

    await tapEl(desk, '#resrep');
    await waitUntil(desk, () => !document.getElementById('sum')?.hidden && !document.getElementById('sumrep')?.hidden, 8000, '結算應能開洗牌回放');
    await tapEl(desk, '#sumstay');
    await waitUntil(desk, () => document.getElementById('sum')?.hidden, 8000, '關閉總結');
    await desk.evaluate(() => window.claude.table.send({ k: 'endroom' }));
    await waitUntil(desk, () => !document.getElementById('sum')?.hidden, 12000, '房間結束應自動出現本場總結');
  } else {
    await desk.evaluate(() => document.getElementById('openrec')?.click());
    await waitUntil(desk, () => !document.getElementById('sum')?.hidden, 8000, '應能再開本場總結');
  }
  const sumText = await desk.evaluate(() => document.getElementById('sum').innerText);
  assert.match(sumText, /本場總結/);
  assert.match(sumText, /洗牌回放/);
  await desk.screenshot({ path: `${ART}/desktop-match-summary.png` });
  await desk.close();

  const land = await browser.newPage();
  land.on('pageerror', err => console.error('land', err));
  await land.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await enterTable(land, '點數乙');
  await checkAvatars(land, '手機橫式', 'mobile-land-score-pop');
  await land.close();

  const rot = await browser.newPage();
  rot.on('pageerror', err => console.error('rot', err));
  await rot.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await enterTable(rot, '點數丙');
  const rotated = await rot.evaluate(() => document.body.classList.contains('rot'));
  assert.equal(rotated, true, '直拿手機應轉 90 度');
  await checkAvatars(rot, '直拿旋轉', 'mobile-rot-score-pop');
  await rot.close();

  console.log('score pop browser ok');
} finally {
  if (browser) await browser.close();
  sv.kill('SIGTERM');
}
