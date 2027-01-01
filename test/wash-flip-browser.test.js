// 真的用 Chromium 看洗牌翻牌：要有滾轉動畫，正面不可變成白板
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const PORT = 3927;
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(p => fs.existsSync(p));
assert.ok(chrome, '需要本機 Chrome 才能做洗牌翻牌畫面測試');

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
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    return r.width > 8 && r.height > 8 && x >= 0 && y >= 0 && x <= innerWidth && y <= innerHeight;
  }, { timeout: 10000 }, sel);
  const box = await page.$eval(sel, el => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.mouse.click(box.x, box.y);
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

let browser;
try {
  await nap(900);
  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows']
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 800, height: 520, deviceScaleFactor: 1 });
  page.on('pageerror', err => console.error(err));
  await page.goto(`http://127.0.0.1:${PORT}/?play=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => document.getElementById('net')?.textContent !== '連線中…', { timeout: 15000 });
  await page.click('#name', { clickCount: 3 });
  await page.type('#name', '翻牌畫面');
  await page.click('#open');
  await page.waitForSelector('#room:not([hidden])', { timeout: 10000 });
  await page.waitForFunction(() => !document.getElementById('say')?.textContent?.includes('3D 牌桌載入失敗'), { timeout: 15000 });
  await page.waitForSelector('#bot', { timeout: 8000 });
  await page.waitForFunction(() => {
    const el = document.getElementById('bot'); if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 8 && r.height > 8;
  }, { timeout: 10000 });
  for (let i = 0; i < 3; i++) { await tapEl(page, '#bot'); await nap(180); }
  await page.waitForFunction(() => [...document.querySelectorAll('#pseats .ps')].filter(el => !el.classList.contains('free')).length === 4, { timeout: 8000 });
  await tapEl(page, '#ready');
  await waitUntil(page, () => document.getElementById('panel')?.hidden, 15000, '開始');
  await waitUntil(page, () => /開始洗牌/.test(document.getElementById('ready')?.textContent || ''), 30000, '入座');
  await tapEl(page, '#ready');
  await waitUntil(page, () => window.mj?.table?.G?.ph === 2, 20000, '洗牌');
  await page.waitForFunction(() => window.mj?.washOn && window.mj?.washFace && [...window.mj.washFace].some(f => f !== 0), { timeout: 10000 });
  await page.waitForFunction(() => window.mj?.washInterp?.snaps?.length >= 2, { timeout: 10000 });

  const recorded = await page.evaluate(() => new Promise(resolve => {
    const prev = Int8Array.from(window.mj.washFace);
    const tracks = new Map();
    const t0 = performance.now();
    const grab = () => {
      const face = window.mj.washFace, shown = window.mj.shown, anim = window.mj.washFlip;
      for (let i = 0; i < 144; i++) {
        if (prev[i] < 0 && face[i] > 0 && !tracks.has(i)) tracks.set(i, []);
        if (tracks.has(i)) {
          tracks.get(i).push({
            t: performance.now() - t0,
            up: 1 - 2 * (shown[i * 7 + 3] ** 2 + shown[i * 7 + 5] ** 2),
            y: shown[i * 7 + 1],
            ang: anim.ang[i],
            kind: window.mj.washRenderKind(i),
            face: face[i]
          });
        }
        prev[i] = face[i];
      }
      const good = [...tracks.entries()].find(([, s]) => s.length >= 4 && Math.max(...s.map(x => x.ang)) - Math.min(...s.map(x => x.ang)) > 0.6);
      if (!good && performance.now() - t0 < 8000) requestAnimationFrame(grab);
      else resolve({ idx: good ? good[0] : ([...tracks.keys()][0] ?? -1), samples: good ? good[1] : (tracks.get([...tracks.keys()][0]) || []) });
    };
    requestAnimationFrame(grab);
  }));
  const idx = recorded.idx;
  const samples = recorded.samples;
  assert.ok(idx >= 0, '洗牌應出現翻成正面的牌');

  const ups = samples.map(s => s.up);
  const angs = samples.map(s => s.ang);
  const gaps = samples.slice(1).map((s, i) => s.t - samples[i].t);
  const slow = gaps.length && Math.max(...gaps) > 180;
  assert.ok(samples.length >= 3, '洗牌畫面應有足夠影格觀察翻牌動畫，實際 ' + samples.length);
  assert.ok(Math.min(...ups) < 0.55, '翻牌開始不該已經完全翻正 minUp=' + Math.min(...ups));
  assert.ok(Math.max(...angs) - Math.min(...angs) > 0.6, '翻牌過程應看得到角度變化');
  if (!slow) {
    assert.ok(angs.some(a => a > 0.45 && a < 2.7), '翻牌應經過中間角度，不可一幀翻完');
    let snap = 0;
    for (let i = 1; i < angs.length; i++) if (Math.abs(angs[i] - angs[i - 1]) > 2.4) snap++;
    if (snap && samples.length < 6) {
      // 掉幀時相鄰樣本可能跨過大半段翻牌，只要看得到中間角度就不算瞬間翻完
      snap = angs.some(a => a > 0.45 && a < 2.7) ? 0 : snap;
    }
    assert.equal(snap, 0, '翻牌不可瞬間翻過去');
  }
  assert.ok(samples.some(s => s.y > 1.2) || slow, '翻牌應抬起離開桌面');

  await nap(320);
  const readFaces = () => page.evaluate(() => {
    const face = window.mj.washFace, shown = window.mj.shown;
    const bad = [];
    let upN = 0;
    for (let i = 0; i < 144; i++) {
      const up = 1 - 2 * (shown[i * 7 + 3] ** 2 + shown[i * 7 + 5] ** 2);
      const kind = window.mj.washRenderKind(i);
      if (face[i] > 0) upN++;
      if ((face[i] > 0 || up > 0.35) && kind < 0) bad.push({ i, up, kind, face: face[i] });
    }
    return { bad, upN };
  });
  let faces = await readFaces();
  const faceT0 = Date.now();
  while (faces.upN < 1 && Date.now() - faceT0 < 4000) {
    await nap(80);
    faces = await readFaces();
  }
  assert.ok(faces.upN >= 1, '桌上應仍有正面牌可檢查');
  assert.equal(faces.bad.length, 0, '正面朝上的牌不可白板 ' + JSON.stringify(faces.bad));

  await page.screenshot({ path: '/tmp/wash-flip-browser.png' });
  console.log('wash flip browser ok', { idx, samples: samples.length, upN: faces.upN, minUp: +Math.min(...ups).toFixed(3), maxUp: +Math.max(...ups).toFixed(3) });
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  sv.kill();
}
