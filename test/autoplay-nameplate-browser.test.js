// 兩位玩家：一人開自動代打，另一人的名牌應顯示代打中；關掉後恢復名字
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const PORT = 3959;
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(p => fs.existsSync(p));
assert.ok(chrome, '需要本機 Chrome 才能做代打名牌測試');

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
  await page.mouse.click(box.x, box.y);
}

async function waitUntil(page, pred, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await page.evaluate(pred)) return;
    await nap(80);
  }
  throw new Error('timeout ' + label);
}

async function openNamed(browser, name) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1280, height: 720 });
  await page.goto(`http://127.0.0.1:${PORT}/?play=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => document.getElementById('net')?.textContent !== '連線中…', { timeout: 25000 });
  await page.click('#name', { clickCount: 3 });
  await page.type('#name', name);
  return page;
}

async function reachPlay(pages) {
  let seenPlay = false;
  for (let n = 0; n < 180; n++) {
    const ph = await pages[0].evaluate(() => window.mj?.table?.G?.ph);
    if (ph === 13) { seenPlay = true; return; }
    for (const page of pages) {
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
    }
    await nap(160);
  }
  const ph = await pages[0].evaluate(() => window.mj?.table?.G?.ph);
  assert.ok(seenPlay || ph === 13, '應進入打牌，實際 ' + ph);
  assert.equal(ph, 13, '檢查名牌時應仍在打牌，實際 ' + ph);
}

function plateState(page, targetId) {
  return page.evaluate(id => {
    const t = window.mj.table, G = t.G, seat = G.seats.indexOf(id);
    const el = document.getElementById('seat' + seat);
    const badge = el?.querySelector('.dai');
    return {
      seat,
      name: el?.querySelector('.n')?.textContent || '',
      badge: badge && !badge.hidden ? badge.textContent.trim() : '',
      plate: (el?.innerText || '').replace(/\s+/g, ''),
      au: G.au?.[seat],
      autoPlay: G.autoPlay?.[seat],
      names: G.names?.[seat]
    };
  }, targetId);
}

let browser;
try {
  await waitHealth();
  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist']
  });
  const a = await openNamed(browser, '阿甲');
  await a.click('#open');
  await a.waitForSelector('#room:not([hidden])', { timeout: 10000 });
  await a.waitForFunction(() => !document.getElementById('say')?.textContent?.includes('3D 牌桌載入失敗'), { timeout: 15000 });
  const code = (await a.$eval('#rc', el => el.textContent)).replace(/[^0-9]/g, '');
  const b = await openNamed(browser, '阿乙');
  await b.click('#code', { clickCount: 3 });
  await b.type('#code', code);
  await b.click('#join');
  await b.waitForSelector('#room:not([hidden])', { timeout: 10000 });
  await a.waitForSelector('#bot', { timeout: 8000 });
  await tapEl(a, '#bot'); await nap(160);
  await tapEl(a, '#bot'); await nap(160);
  await a.waitForFunction(() => [...document.querySelectorAll('#pseats .ps')].filter(el => !el.classList.contains('free')).length === 4, { timeout: 8000 });
  await reachPlay([a, b]);
  await waitUntil(a, () => !document.getElementById('playauto')?.hidden, 15000, '應出現自動代打');
  const aId = await a.evaluate(() => window.mj.table.me);
  const before = await plateState(b, aId);
  assert.notEqual(before.name, '代打中', '開啟前其他玩家應看到原本名字');
  assert.equal(before.badge, '', '開啟前不應顯示代打中徽章');

  await a.$eval('#playauto', el => el.click());
  await waitUntil(b, () => {
    const t = window.mj?.table, id = [...(t?.G?.seats || [])].find(x => x && x !== t.me && !String(x).startsWith('bot'));
    if (!id) return false;
    const seat = t.G.seats.indexOf(id);
    const el = document.getElementById('seat' + seat);
    const badge = el?.querySelector('.dai');
    return !!(t.G.au?.[seat] || t.G.autoPlay?.[seat]) && ((el?.querySelector('.n')?.textContent || '').includes('代打中') || (badge && !badge.hidden));
  }, 6000, '其他玩家應看到代打中');
  const on = await plateState(b, aId);
  assert.equal(on.au, 1);
  assert.ok(on.name.includes('代打中') || on.badge === '代打中' || on.plate.includes('代打中'), '其他玩家名牌應清楚顯示代打中');
  const selfOn = await plateState(a, aId);
  const selfHits = (selfOn.plate.match(/代打中/g) || []).length;
  assert.equal(selfOn.badge, '代打中', '本家名牌應以徽章顯示代打中');
  assert.equal(selfHits, 1, '本家名牌的代打中只能出現一次，實際 ' + selfOn.plate);
  assert.notEqual(selfOn.name, '代打中', '本家名牌應保留原本名字');

  await a.$eval('#playauto', el => el.click());
  await waitUntil(b, () => {
    const t = window.mj?.table, id = [...(t?.G?.seats || [])].find(x => x && x !== t.me && !String(x).startsWith('bot'));
    if (!id) return false;
    const seat = t.G.seats.indexOf(id);
    const el = document.getElementById('seat' + seat);
    const badge = el?.querySelector('.dai');
    return !t.G.au?.[seat] && (el?.querySelector('.n')?.textContent || '') !== '代打中' && (!badge || badge.hidden);
  }, 6000, '關閉後其他玩家應恢復名字');
  const off = await plateState(b, aId);
  assert.equal(off.au, 0);
  assert.notEqual(off.name, '代打中');
  assert.equal(off.badge, '');
  console.log('autoplay nameplate browser ok');
} finally {
  if (browser) await browser.close();
  sv.kill('SIGTERM');
}
