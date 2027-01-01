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

async function enterWash(page) {
  await page.goto(`http://127.0.0.1:${PORT}/?play=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => document.getElementById('net')?.textContent !== '連線中…', { timeout: 25000 });
  await page.click('#name', { clickCount: 3 });
  await page.type('#name', '排位檢查');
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
  await tapEl(page, '#ready');
  await waitUntil(page, () => document.getElementById('panel')?.hidden, 15000, '開始');
  await waitUntil(page, () => /開始洗牌/.test(document.getElementById('ready')?.textContent || ''), 35000, '入座');
  await tapEl(page, '#ready');
  await waitUntil(page, () => window.mj?.table?.G?.ph === 2, 20000, '洗牌');
  await page.waitForFunction(() => window.mj?.washOn && window.mj?.washInterp?.snaps?.length >= 4, { timeout: 12000 });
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
  const startT = motion.framesTiles[0]?.t || 0;
  const stepJumps = [];
  let max = 0;
  for (let i = 1; i < motion.framesTiles.length; i++) {
    if (motion.framesTiles[i].t - startT < 180) { stepJumps.push(0); continue; }
    const dt = Math.max(16, motion.framesTiles[i].t - motion.framesTiles[i - 1].t);
    const lim = Math.max(3.2, dt * 0.05);
    const prev = new Map();
    const a = motion.framesTiles[i - 1].row, b = motion.framesTiles[i].row;
    for (let k = 0; k < 144; k++) prev.set(a[k * 3], [a[k * 3 + 1], a[k * 3 + 2]]);
    let jumps = 0;
    for (let k = 0; k < 144; k++) {
      const q = prev.get(b[k * 3]); if (!q) continue;
      const d = Math.hypot(b[k * 3 + 1] - q[0], b[k * 3 + 2] - q[1]);
      if (d < 0.02) continue;
      if (d > max) max = d;
      if (d > lim && d > 8) jumps++;
    }
    stepJumps.push(jumps);
  }
  let smooth = 0, best = 0;
  for (const j of stepJumps) { if (!j) { smooth++; best = Math.max(best, smooth); } else smooth = 0; }
  if (best < 8 && attempt < 3) { await nap(60); return checkWashSmooth(page, attempt + 1); }
  assert.ok(best >= 8, '洗牌畫面應有連續平滑片段，不可整段瞬移 max=' + max.toFixed(3) + ' best=' + best);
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

async function checkDealerBadge(page, label) {
  const info = await page.evaluate(() => {
    const G = window.mj?.table?.G, E = window.mj?.table?.E;
    const dl = (E && E.dl >= 0 ? E.dl : G?.m?.dl);
    const seats = [...document.querySelectorAll('#seats .seat')].map((el, i) => {
      const u = el.querySelector('u');
      const st = u ? getComputedStyle(u) : null;
      const r = u ? u.getBoundingClientRect() : { width: 0, height: 0 };
      return { i, boss: el.classList.contains('boss'), text: u?.textContent || '', shown: !!(st && st.display !== 'none' && r.width > 4 && r.height > 4) };
    });
    return { ph: G?.ph, dl, seats, hidden: !!document.getElementById('seats')?.hidden };
  });
  if (info.dl >= 0 && info.dl < 4 && !info.hidden) {
    const bosses = info.seats.filter(s => s.boss && s.shown && s.text === '莊');
    assert.equal(bosses.length, 1, label + ' 應只在莊家名牌旁顯示莊 ' + JSON.stringify(info));
    assert.equal(bosses[0].i, info.dl, label + ' 莊應跟著莊家座位');
  }
  return info;
}

async function checkPlayLayout(page) {
  await page.waitForFunction(() => window.mj?.table?.E && window.mj.table.G.ph === 13, { timeout: 15000 });
  const readHits = () => page.evaluate(() => {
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
  let report = await readHits();
  const t0 = Date.now();
  while (report.n && Date.now() - t0 < 2500) {
    await nap(120);
    report = await readHits();
  }
  assert.equal(report.n, 0, '打牌時牌不可互相插入 ' + JSON.stringify(report.hits));
}

async function checkOppositeBadge(page, label) {
  const info = await page.evaluate(() => {
    const t = window.mj.table, me = t.G.seats.indexOf(t.me), opp = (me + 2) % 4;
    const el = document.getElementById('seat' + opp);
    const r = el.getBoundingClientRect();
    const hit = id => {
      const b = document.getElementById(id); if (!b || b.hidden) return false;
      const q = b.getBoundingClientRect();
      return !(r.right < q.left || r.left > q.right || r.bottom < q.top || r.top > q.bottom);
    };
    const shown = window.mj.shown, at = p => window.mj.at(p);
    const th = me * Math.PI / 2, c = Math.cos(th), n = Math.sin(th);
    let wallB = 0;
    if (shown) for (let i = 0; i < shown.length / 7; i++) {
      const px = shown[i * 7], py = shown[i * 7 + 1], pz = shown[i * 7 + 2];
      if (px * n + pz * c > -28) continue;
      wallB = Math.max(wallB, at([px, py + 2.2, pz])[1]);
    }
    const st = document.getElementById('stage').getBoundingClientRect();
    return {
      text: el.innerText.replace(/\s+/g, ' '),
      top: +(r.top - st.top).toFixed(1), bottom: +(r.bottom - st.top).toFixed(1),
      cy: +((r.top + r.bottom) / 2 - st.top).toFixed(1),
      H: document.getElementById('stage').offsetHeight,
      wallB: +wallB.toFixed(1),
      hits: ['leave', 'copy', 'mic', 'snd'].filter(hit)
    };
  });
  const mobilePlay = /^mobile /.test(label);
  if (mobilePlay) {
    assert.ok(info.top >= 50 && info.cy < info.H * 0.32, label + ' 對家名牌應留在桌子上方 top=' + info.top + ' cy=' + info.cy + ' ' + info.text);
    if (info.wallB) assert.ok(info.top >= info.wallB - 2, label + ' 對家名牌不可蓋住對面牌牆 top=' + info.top + ' wallB=' + info.wallB);
  } else {
    assert.ok(info.top >= 50 && info.top <= 64, label + ' 對家名牌應貼在頂欄下方 top=' + info.top + ' ' + info.text);
    assert.ok(info.cy < info.H * 0.28, label + ' 對家名牌不可落到桌子中央 cy=' + info.cy);
  }
  assert.equal(info.hits.length, 0, label + ' 對家名牌不可擋住頂欄按鈕 ' + info.hits.join(','));
}

async function openSettings(page) {
  const hidden = await page.$eval('#sndpanel', el => el.hidden).catch(() => true);
  if (hidden) {
    await page.click('#snd');
    await page.waitForFunction(() => !document.getElementById('sndpanel')?.hidden, { timeout: 4000 });
  }
}

async function checkOpponentBacks(page, label) {
  await openSettings(page);
  await tapEl(page, '#cam');
  await page.waitForFunction(() => document.getElementById('cam')?.textContent === '入座', { timeout: 4000 });
  await page.click('#setclose').catch(() => {});
  await waitUntil(page, () => {
    const t = window.mj?.table, shown = window.mj?.shown;
    if (!t || !shown || typeof window.mj.tileFaceUp !== 'function') return false;
    const me = t.G.seats.indexOf(t.me);
    const seatUO = (s, x, z) => { const c = Math.cos(s * Math.PI / 2), n = Math.sin(s * Math.PI / 2); return [x * c - z * n, x * n + z * c]; };
    let opp = 0, blank = 0;
    for (let i = 0; i < 144; i++) {
      const up = window.mj.tileFaceUp(i);
      for (let s = 0; s < 4; s++) {
        if (s === me) continue;
        const [, o] = seatUO(s, shown[i * 7], shown[i * 7 + 2]);
        if (o < 31.2 || shown[i * 7 + 1] < 1.45 || shown[i * 7 + 1] > 4.4) continue;
        opp++;
        if (up > -0.4) blank++;
      }
    }
    return opp >= 8 && blank === 0;
  }, 4000, label + ' 俯視對家手牌應蓋成綠背');
  const report = await page.evaluate(() => {
    const t = window.mj.table, me = t.G.seats.indexOf(t.me), shown = window.mj.shown;
    const seatUO = (s, x, z) => { const c = Math.cos(s * Math.PI / 2), n = Math.sin(s * Math.PI / 2); return [x * c - z * n, x * n + z * c]; };
    const opp = [], mine = [];
    for (let i = 0; i < 144; i++) {
      const up = window.mj.tileFaceUp(i);
      for (let s = 0; s < 4; s++) {
        const [, o] = seatUO(s, shown[i * 7], shown[i * 7 + 2]);
        if (o < 31.2 || shown[i * 7 + 1] < 1.45 || shown[i * 7 + 1] > 4.4) continue;
        if (s === me) mine.push({ i, up: +up.toFixed(3) });
        else opp.push({ s, i, up: +up.toFixed(3) });
      }
    }
    return { opp, mine, cam: document.getElementById('cam')?.textContent };
  });
  assert.ok(report.opp.length >= 8, label + ' 俯視應看得到對家手牌，實際 ' + report.opp.length);
  const blank = report.opp.filter(t => t.up > -0.4);
  assert.equal(blank.length, 0, label + ' 對家未亮手牌不可空白牌面朝上 ' + JSON.stringify(blank.slice(0, 6)));
  assert.ok(report.mine.length >= 8, label + ' 俯視應看得到自己的手牌');
  assert.ok(report.mine.every(t => t.up > 0.4), label + ' 自己的手牌俯視應正面朝上 ' + JSON.stringify(report.mine.slice(0, 4)));
  await page.screenshot({ path: `/tmp/topview-backs-${label}.png` });
  try { await page.screenshot({ path: `/opt/cursor/artifacts/topview-backs-${label}.png` }); } catch {}
  await openSettings(page);
  await tapEl(page, '#cam');
  await page.click('#setclose').catch(() => {});
}

async function checkToastClear(page, name) {
  await page.evaluate(() => {
    const t = window.mj.table;
    t.note = '現在不能搖骰';
    t.noteT = performance.now();
    window.mj.hud();
  });
  await nap(80);
  const report = await page.evaluate(() => {
    const stage = document.getElementById('stage');
    const rot = document.body.classList.contains('rot');
    const boxOf = el => {
      if (!el || el.hidden) return null;
      const r = el.getBoundingClientRect(), st = stage.getBoundingClientRect();
      return rot
        ? { l: r.top - st.top, r: r.bottom - st.top, t: st.right - r.right, b: st.right - r.left }
        : { l: r.left - st.left, r: r.right - st.left, t: r.top - st.top, b: r.bottom - st.top };
    };
    const hit = (a, b) => a && b && !(a.r <= b.l + 2 || a.l >= b.r - 2 || a.b <= b.t + 2 || a.t >= b.b - 2);
    const say = boxOf(document.getElementById('say'));
    const hand = window.mj.handBox && window.mj.handBox();
    const handBox = hand ? { l: hand.left, t: hand.top, r: hand.right, b: hand.bot } : null;
    const ids = ['seat0', 'seat1', 'seat2', 'seat3', 'acts', 'tingbtn', 'bar'];
    const hits = ids.filter(id => hit(say, boxOf(document.getElementById(id))));
    return {
      text: document.getElementById('say')?.textContent || '',
      hidden: !!document.getElementById('say')?.hidden,
      say, handBox, hits, handHit: hit(say, handBox)
    };
  });
  assert.equal(report.hidden, false, name + ' 應顯示提示');
  assert.match(report.text, /現在不能搖骰/);
  assert.equal(report.hits.length, 0, name + ' 提示不可重疊名牌或按鈕 ' + report.hits.join(','));
  assert.equal(report.handHit, false, name + ' 提示不可重疊手牌 ' + JSON.stringify({ say: report.say, hand: report.handBox }));
  await page.evaluate(() => {
    const t = window.mj.table;
    t.note = '';
    t.noteT = 0;
    window.mj.hud();
  });
}

async function runViewport(browser, viewport, name) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  page.on('pageerror', err => console.error(name, err));
  await enterWash(page);
  await checkWashSmooth(page);
  await checkDealerBadge(page, name + ' 洗牌');
  await reachPlay(page);
  await checkDealerBadge(page, name + ' 打牌');
  await checkToastClear(page, name);
  await page.evaluate(() => {
    const t = window.mj.table;
    t.__phSave = t.G.ph;
    t.G.ph = 2;
    window.mj.hud();
  });
  await checkDealerBadge(page, name + ' 洗牌重繪');
  await page.evaluate(() => {
    const t = window.mj.table;
    if (t.__phSave != null) t.G.ph = t.__phSave;
    window.mj.hud();
  });
  await checkPlayLayout(page);
  await checkOppositeBadge(page, name + ' 打牌');
  await checkOpponentBacks(page, name);
  await checkOppositeBadge(page, name + ' 俯視');
  await page.screenshot({ path: `/tmp/play-layout-${name}.png` });
  try { await page.screenshot({ path: `/opt/cursor/artifacts/play-layout-${name}.png` }); } catch {}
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
  try {
    await runViewport(browser, { width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'mobile');
  } catch (e) {
    console.error('mobile retry', e);
    await runViewport(browser, { width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true }, 'mobile');
  }
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  sv.kill();
}
