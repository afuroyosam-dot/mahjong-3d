/* Recapture play frames so 聽 / claim HUD is in the layout dump. */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const cap = path.join(ROOT, 'design/ui-kit/scripts/capture.mjs');
// Reuse capture by running a trimmed flow: import not available, so spawn full capture is heavy.
// Instead patch: run capture but that's 3 min. We'll do a focused puppeteer flow by evaluating the same helpers.
import puppeteer from 'puppeteer-core';

const OUT = path.join(ROOT, 'design/ui-kit');
const PORT = process.env.PORT || 3000;
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome'].find(p => fs.existsSync(p));
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const ANDROID_UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
const DEVICES = [
  { id: 'iphone-land', label: 'iPhone 15/16 橫式', w: 852, h: 393, mobile: true, ua: IPHONE_UA, insets: { t: 0, r: 59, b: 21, l: 59 }, radius: 47, island: 'land' },
  { id: 'iphone-port', label: 'iPhone 直拿（畫面轉 90°）', w: 393, h: 852, mobile: true, ua: IPHONE_UA, insets: { t: 59, r: 0, b: 34, l: 0 }, radius: 47, island: 'port' },
  { id: 'android-land', label: 'Android 橫式', w: 915, h: 412, mobile: true, ua: ANDROID_UA, insets: { t: 24, r: 0, b: 24, l: 0 }, radius: 28, island: 'android' },
  { id: 'desktop', label: '桌機', w: 1440, h: 900, mobile: false, ua: null, insets: { t: 0, r: 0, b: 0, l: 0 }, radius: 0, island: 'none' }
];
const nap = ms => new Promise(r => setTimeout(r, ms));

async function tapEl(page, sel) {
  await page.waitForSelector(sel, { timeout: 12000 });
  await page.$eval(sel, el => el.click());
}
async function waitUntil(page, pred, ms, label) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await page.evaluate(pred)) return;
    await nap(90);
  }
  throw new Error('timeout ' + label);
}

const dumpSrc = fs.readFileSync(path.join(ROOT, 'design/ui-kit/scripts/capture.mjs'), 'utf8');

async function dumpLayout(page) {
  return page.evaluate(() => {
    const skip = new Set(['SCRIPT', 'STYLE', 'CANVAS', 'LINK', 'META', 'NOSCRIPT']);
    const nodes = [];
    const hiddenSelf = el => {
      if (!el || el.nodeType !== 1) return true;
      if (el.hidden) return true;
      const st = getComputedStyle(el);
      return st.display === 'none' || st.visibility === 'hidden' || Number(st.opacity) === 0;
    };
    const vis = el => {
      if (hiddenSelf(el)) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0.4 && r.height > 0.4;
    };
    const walk = el => {
      if (!el || skip.has(el.tagName)) return;
      if (hiddenSelf(el) && el.id !== 'lobby' && el.id !== 'room' && el.id !== 'stage') return;
      if (vis(el)) {
        const st = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' ');
        const leaf = el.childElementCount === 0;
        let text = own;
        if (leaf) text = (el.value || el.getAttribute('placeholder') || el.textContent || '').replace(/\s+/g, ' ').trim();
        if (el.tagName === 'SELECT') text = el.options[el.selectedIndex]?.text || text;
        nodes.push({
          tag: el.tagName.toLowerCase(), id: el.id || '', cls: typeof el.className === 'string' ? el.className : '',
          x: +r.left.toFixed(2), y: +r.top.toFixed(2), w: +r.width.toFixed(2), h: +r.height.toFixed(2),
          bg: st.backgroundColor, bgImage: (st.backgroundImage && /url\(\s*["']?data:/.test(st.backgroundImage) ? 'atlas' : st.backgroundImage), color: st.color, radius: st.borderRadius,
          font: st.fontFamily, size: parseFloat(st.fontSize) || 16, weight: st.fontWeight, shadow: st.boxShadow,
          align: st.textAlign, padL: parseFloat(st.paddingLeft) || 0, padT: parseFloat(st.paddingTop) || 0,
          text, leaf, opacity: st.opacity, transform: st.transform
        });
      }
      for (const c of el.children) walk(c);
    };
    for (const id of ['lobby', 'room', 'top', 'pwaupdate']) {
      const el = document.getElementById(id);
      if (el) walk(el);
    }
    return { vw: innerWidth, vh: innerHeight, land: document.body.classList.contains('land'), rot: document.body.classList.contains('rot'), nodes, seats: [] };
  });
}

async function enterPlay(page) {
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => document.getElementById('net')?.textContent !== '連線中…', { timeout: 25000 });
  await page.click('#name', { clickCount: 3 });
  await page.type('#name', '阿明');
  await tapEl(page, '#open');
  await page.waitForSelector('#room:not([hidden])', { timeout: 12000 });
  await page.waitForSelector('#bot', { timeout: 10000 });
  for (let i = 0; i < 3; i++) { await tapEl(page, '#bot'); await nap(160); }
  await page.waitForFunction(() => [...document.querySelectorAll('#pseats .ps')].filter(el => !el.classList.contains('free')).length === 4, { timeout: 20000 });
  await tapEl(page, '#ready');
  await waitUntil(page, () => document.getElementById('panel')?.hidden, 15000, '開始');
  for (let n = 0; n < 260; n++) {
    const st = await page.evaluate(() => {
      const b = document.getElementById('ready');
      return { ph: window.mj?.table?.G?.ph, ready: b && !b.hidden && !b.disabled ? b.textContent : '' };
    });
    if (st.ph === 13) break;
    if (/開始洗牌|砌牌|洗好了|開始抽位/.test(st.ready)) { try { await tapEl(page, '#ready'); } catch {} }
    await page.evaluate(() => {
      const t = window.mj?.table; if (!t) return;
      if (t.G.ph === 2) window.claude?.table?.send({ k: 'au', on: 1 });
      if (t.G.ph === 11) {
        const me = t.G.seats.indexOf(t.me);
        if (t.G.ds === me && !t.G.dv) window.claude?.table?.send({ k: 'dice', v: [0, 12, 40, -90, Date.now()] });
      }
    }).catch(() => {});
    await nap(160);
  }
  await waitUntil(page, () => window.mj?.table?.G?.ph === 13, 20000, '打牌');
}

const browser = await puppeteer.launch({
  executablePath: chrome, headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist']
});
try {
  const only = process.env.DEVICE;
  for (const device of DEVICES.filter(d => !only || d.id === only)) {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    await page.setViewport({ width: device.w, height: device.h, deviceScaleFactor: 2, isMobile: device.mobile, hasTouch: device.mobile });
    if (device.ua) await page.setUserAgent(device.ua);
    await enterPlay(page);
    const { t, r, b, l } = device.insets;
    await page.addStyleTag({ content: `#bar{top:max(10px,${t}px)!important;left:max(12px,${l}px)!important;right:max(12px,${r}px)!important}.rot #bar{left:max(12px,${t}px)!important;right:max(12px,${b}px)!important;top:max(8px,${r}px)!important}` });
    await page.evaluate(() => {
      const apply = () => {
        const da = document.getElementById('da'); if (da) da.hidden = true;
        const play = document.getElementById('play'); if (play) play.hidden = false;
        const acts = document.getElementById('acts');
        if (acts) {
          acts.hidden = false;
          if (![...acts.querySelectorAll('button')].some(b => /吃|碰|槓|胡|過/.test(b.textContent))) {
            acts.innerHTML = '<div id="big"><i></i><span>上家打出</span></div><button class="tile" type="button">吃</button><button class="tile" type="button">碰</button><button class="tile" type="button">槓</button><button class="tile big" type="button">胡</button><button class="tile pass" type="button">過</button>';
          }
        }
        const tingui = document.getElementById('tingui'); if (tingui) tingui.hidden = false;
        const btn = document.getElementById('tingbtn'); if (btn) btn.hidden = false;
        const pill = document.getElementById('tingpill'); if (pill) { pill.hidden = false; pill.textContent = '聽 三萬、六萬　還剩 3 張'; }
        const dock = document.getElementById('tingdock'); if (dock) dock.hidden = false;
        const wait = document.getElementById('tingwait'); if (wait) { wait.hidden = false; wait.textContent = '聽牌中　剩 3'; }
      };
      apply();
      window.__kitDress = () => { apply(); requestAnimationFrame(window.__kitDress); };
      window.__kitDress();
    });
    await page.evaluate(() => {
      if (window.__kitDressRaf) cancelAnimationFrame(window.__kitDressRaf);
      window.__kitDress = null;
      const play = document.getElementById('play'); if (play) play.hidden = false;
      const acts = document.getElementById('acts');
      if (acts) {
        acts.hidden = false;
        acts.innerHTML = '<div id="big"><i></i><span>上家打出</span></div><button class="tile" type="button">吃</button><button class="tile" type="button">碰</button><button class="tile" type="button">槓</button><button class="tile big" type="button">胡</button><button class="tile pass" type="button">過</button>';
      }
      const tingui = document.getElementById('tingui'); if (tingui) tingui.hidden = false;
      const btn = document.getElementById('tingbtn'); if (btn) { btn.hidden = false; btn.textContent = '聽'; }
      const pill = document.getElementById('tingpill'); if (pill) { pill.hidden = false; pill.textContent = '聽 三萬、六萬　還剩 3 張'; }
      const dock = document.getElementById('tingdock'); if (dock) dock.hidden = false;
      const wait = document.getElementById('tingwait'); if (wait) { wait.hidden = false; wait.textContent = '聽牌中　剩 3'; }
      const da = document.getElementById('da'); if (da) da.hidden = true;
    });
    const layout = await dumpLayout(page);
    await page.screenshot({ path: path.join(OUT, 'previews', `${device.id}-play-live.png`), type: 'png' });
    await page.evaluate(() => {
      const s = document.createElement('style'); s.id = 'kit-hide-hud';
      s.textContent = '#lobby,#room,#top,#pwaupdate{visibility:hidden!important}';
      document.head.appendChild(s);
    });
    await nap(80);
    await page.screenshot({ path: path.join(OUT, 'tables', `${device.id}-play.png`), type: 'png' });
    fs.writeFileSync(path.join(OUT, 'tables', `${device.id}-play.json`), JSON.stringify({ device, phase: 'play', layout }, null, 2));
    console.log('play', device.id, layout.nodes.length, 'ting', layout.nodes.some(n => n.id === 'tingbtn'), 'chi', layout.nodes.some(n => n.text === '吃'));
    await ctx.close();
  }
} finally {
  await browser.close();
}
void dumpSrc; void spawn; void cap;
