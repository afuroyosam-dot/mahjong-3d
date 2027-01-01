/* Recapture only install-tutorial frames after scroll fix. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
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

function safeCss(d) {
  const { t, r, b, l } = d.insets;
  return `#lobby{padding-left:max(20px,5vw,${l}px)!important;padding-right:max(20px,5vw,${r}px)!important;padding-bottom:max(22px,${b}px)!important;padding-top:max(18px,${t}px)!important}`;
}

async function dumpLayout(page) {
  const src = fs.readFileSync(path.join(ROOT, 'design/ui-kit/scripts/capture.mjs'), 'utf8');
  const m = src.match(/async function dumpLayout\(page\) \{[\s\S]*?\n\}/);
  if (!m) throw new Error('dumpLayout missing');
  return page.evaluate(eval(`(${m[0].replace('async function dumpLayout(page) {', 'async () => {').replace('return page.evaluate(() => {', 'return (').replace(/\}\);\n\}$/, ')()}')}`));
}

// simpler: duplicate dump by importing via dynamic evaluate of the same walk used in capture
async function dump(page) {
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
          bg: st.backgroundColor, bgImage: st.backgroundImage, color: st.color, radius: st.borderRadius,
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

const browser = await puppeteer.launch({
  executablePath: chrome, headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist']
});
try {
  for (const device of DEVICES) {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage();
    await page.setViewport({ width: device.w, height: device.h, deviceScaleFactor: 2, isMobile: device.mobile, hasTouch: device.mobile });
    if (device.ua) await page.setUserAgent(device.ua);
    await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(() => !!window.mjPwa && document.getElementById('lobby'), { timeout: 20000 });
    await page.addStyleTag({ content: safeCss(device) });
    await page.evaluate(() => { try { localStorage.removeItem('mj-pwa-hide'); } catch {} });
    if (device.id.startsWith('android')) {
      await page.evaluate(() => {
        const e = new Event('beforeinstallprompt');
        e.prompt = async () => {};
        e.userChoice = Promise.resolve({ outcome: 'accepted' });
        window.dispatchEvent(e);
      });
    } else {
      await page.evaluate(() => window.mjPwa?.showInstall('ios'));
    }
    await page.evaluate(() => {
      const lobby = document.getElementById('lobby');
      const pwa = document.getElementById('pwa');
      if (!lobby || !pwa) return;
      pwa.scrollIntoView({ block: 'nearest' });
      const lr = lobby.getBoundingClientRect();
      const pr = pwa.getBoundingClientRect();
      if (pr.bottom > lr.bottom - 10) lobby.scrollTop += pr.bottom - (lr.bottom - 10);
      const pr2 = pwa.getBoundingClientRect();
      if (pr2.top < lr.top + 8) lobby.scrollTop -= (lr.top + 8 - pr2.top);
    });
    await nap(250);
    const layout = await dump(page);
    await page.screenshot({ path: path.join(OUT, 'previews', `${device.id}-install-live.png`), type: 'png' });
    await page.evaluate(() => {
      const s = document.createElement('style');
      s.id = 'kit-hide-hud';
      s.textContent = '#lobby,#room,#top,#pwaupdate{visibility:hidden!important}';
      document.head.appendChild(s);
    });
    await nap(80);
    await page.screenshot({ path: path.join(OUT, 'tables', `${device.id}-install.png`), type: 'png' });
    fs.writeFileSync(path.join(OUT, 'tables', `${device.id}-install.json`), JSON.stringify({ device, phase: 'install', layout }, null, 2));
    console.log('install', device.id, layout.nodes.length);
    await ctx.close();
  }
} finally {
  await browser.close();
}
