/* Capture live HUD geometry + 3D table PNGs for the Illustrator UI kit. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = path.join(ROOT, 'design/ui-kit');
const PORT = process.env.PORT || 3000;
const BASE = `http://127.0.0.1:${PORT}/`;
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(p => fs.existsSync(p));
if (!chrome) throw new Error('Chrome not found');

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
  return `
#bar{top:max(10px,${t}px)!important;left:max(12px,${l}px)!important;right:max(12px,${r}px)!important}
#dock{padding-bottom:max(24px,${b}px)!important;padding-left:max(14px,${l}px)!important;padding-right:max(14px,${r}px)!important}
.land #tools{left:max(8px,${l}px)!important;top:max(58px,${t + 46}px)!important}
.land #ready{right:max(8px,${r}px)!important;top:max(58px,${t + 46}px)!important}
.land #meter{right:max(8px,${r}px)!important}
#lobby{padding-left:max(20px,5vw,${l}px)!important;padding-right:max(20px,5vw,${r}px)!important;padding-bottom:max(22px,${b}px)!important;padding-top:max(18px,${t}px)!important}
#top{top:max(10px,${t}px)!important;left:max(12px,${l}px)!important;right:max(12px,${r}px)!important}
.rot #bar{left:max(12px,${t}px)!important;right:max(12px,${b}px)!important;top:max(8px,${r}px)!important}
#tingbtn{left:max(8px,${l}px)!important}
#tingdock{right:max(8px,${r}px)!important}
#sndpanel{right:max(8px,${r}px)!important}
`;
}

async function tapEl(page, sel) {
  await page.waitForSelector(sel, { timeout: 12000 });
  await page.waitForFunction(s => {
    const el = document.querySelector(s); if (!el || el.hidden || el.disabled) return false;
    const r = el.getBoundingClientRect();
    return r.width > 6 && r.height > 6;
  }, { timeout: 15000 }, sel);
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
      const shown = vis(el);
      if (shown) {
        const st = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        const onScreen = r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
        if (onScreen) {
          const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' ');
          const leaf = el.childElementCount === 0;
          const inputType = el.tagName === 'INPUT' ? (el.type || 'text') : '';
          let text = own;
          if (leaf) text = (el.value || el.getAttribute('placeholder') || el.textContent || '').replace(/\s+/g, ' ').trim();
          if (el.tagName === 'SELECT') text = el.options[el.selectedIndex]?.text || text;
          if (inputType === 'range') text = '';
          const bgImage = st.backgroundImage && /url\(\s*["']?data:/.test(st.backgroundImage) ? 'atlas' : st.backgroundImage;
          nodes.push({
            tag: el.tagName.toLowerCase(),
            id: el.id || '',
            cls: typeof el.className === 'string' ? el.className : '',
            x: +r.left.toFixed(2), y: +r.top.toFixed(2), w: +r.width.toFixed(2), h: +r.height.toFixed(2),
            bg: st.backgroundColor,
            bgImage,
            color: st.color,
            radius: st.borderRadius,
            font: st.fontFamily,
            size: parseFloat(st.fontSize) || 16,
            weight: st.fontWeight,
            shadow: st.boxShadow,
            align: st.textAlign,
            padL: parseFloat(st.paddingLeft) || 0,
            padT: parseFloat(st.paddingTop) || 0,
            text,
            leaf,
            opacity: st.opacity,
            transform: st.transform,
            inputType,
            value: el.tagName === 'INPUT' ? String(el.value ?? '') : ''
          });
        }
      }
      for (const c of el.children) walk(c);
    };
    for (const id of ['lobby', 'room', 'top', 'pwaupdate']) {
      const el = document.getElementById(id);
      if (el) walk(el);
    }
    const seats = [...document.querySelectorAll('#seats .seat, #pseats .ps')].map(el => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    });
    return {
      vw: innerWidth, vh: innerHeight,
      land: document.body.classList.contains('land'),
      rot: document.body.classList.contains('rot'),
      nodes, seats
    };
  });
}

async function hideHud(page, hide) {
  await page.evaluate(on => {
    let s = document.getElementById('kit-hide-hud');
    if (on) {
      if (!s) {
        s = document.createElement('style');
        s.id = 'kit-hide-hud';
        s.textContent = '#lobby,#room,#top,#pwaupdate{visibility:hidden!important}';
        document.head.appendChild(s);
      }
    } else if (s) s.remove();
  }, hide);
}

async function shot(page, file) {
  await page.screenshot({ path: file, type: 'png', captureBeyondViewport: false });
}

async function capturePhase(page, device, phase) {
  await nap(280);
  if (phase === 'play') {
    await page.evaluate(() => {
      const play = document.getElementById('play'); if (play) play.hidden = false;
      const acts = document.getElementById('acts');
      if (acts) {
        acts.hidden = false;
        if (![...acts.querySelectorAll('button')].some(b => /吃|碰|槓|胡|過/.test(b.textContent))) {
          acts.innerHTML = '<div id="big"><i></i><span>上家打出</span></div><button class="tile" type="button">吃</button><button class="tile" type="button">碰</button><button class="tile" type="button">槓</button><button class="tile big" type="button">胡</button><button class="tile pass" type="button">過</button>';
        }
      }
      const tingui = document.getElementById('tingui');
      if (tingui) tingui.hidden = false;
      const btn = document.getElementById('tingbtn');
      if (btn) { btn.hidden = false; btn.removeAttribute('hidden'); }
      const pill = document.getElementById('tingpill');
      if (pill) { pill.hidden = false; if (!pill.textContent) pill.textContent = '聽 三萬、六萬　還剩 3 張'; }
      const dock = document.getElementById('tingdock');
      if (dock) dock.hidden = false;
      const wait = document.getElementById('tingwait');
      if (wait) { wait.hidden = false; if (!wait.textContent) wait.textContent = '聽牌中　剩 3'; }
      const da = document.getElementById('da'); if (da) da.hidden = true;
    });
  }
  const layout = await dumpLayout(page);
  const uiPath = path.join(OUT, 'previews', `${device.id}-${phase}-live.png`);
  await shot(page, uiPath);
  await hideHud(page, true);
  await nap(120);
  const tablePath = path.join(OUT, 'tables', `${device.id}-${phase}.png`);
  await shot(page, tablePath);
  await hideHud(page, false);
  const jsonPath = path.join(OUT, 'tables', `${device.id}-${phase}.json`);
  fs.writeFileSync(jsonPath, JSON.stringify({ device, phase, layout }, null, 2));
  console.log('captured', device.id, phase, 'nodes', layout.nodes.length);
}

async function forceInstall(page, device) {
  if (device.id.startsWith('android')) {
    await page.evaluate(() => {
      const e = new Event('beforeinstallprompt');
      e.prompt = async () => {};
      e.userChoice = Promise.resolve({ outcome: 'accepted' });
      window.dispatchEvent(e);
    });
  } else if (device.id.startsWith('iphone')) {
    await page.evaluate(() => window.mjPwa?.showInstall('ios'));
  } else {
    await page.evaluate(() => window.mjPwa?.showInstall('ios'));
  }
  await nap(200);
}

async function enterRoom(page) {
  await page.waitForFunction(() => document.getElementById('net')?.textContent !== '連線中…', { timeout: 25000 });
  await page.click('#name', { clickCount: 3 });
  await page.type('#name', '阿明');
  await tapEl(page, '#open');
  await page.waitForSelector('#room:not([hidden])', { timeout: 12000 });
  await page.waitForFunction(() => !document.getElementById('say')?.textContent?.includes('3D 牌桌載入失敗'), { timeout: 20000 });
  await page.waitForSelector('#bot', { timeout: 10000 });
  for (let i = 0; i < 3; i++) { await tapEl(page, '#bot'); await nap(180); }
  for (let n = 0; n < 10; n++) {
    const filled = await page.evaluate(() => [...document.querySelectorAll('#pseats .ps')].filter(el => !el.classList.contains('free')).length);
    if (filled === 4) break;
    try { await tapEl(page, '#bot'); } catch {}
    await nap(220);
  }
  await page.waitForFunction(() => [...document.querySelectorAll('#pseats .ps')].filter(el => !el.classList.contains('free')).length === 4, { timeout: 20000 });
}

async function advanceTo(page, targetPh) {
  for (let n = 0; n < 260; n++) {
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
    if (st.ph === targetPh) return;
    if (st.auto && targetPh !== 2) {
      try { await page.evaluate(() => window.claude?.table?.send({ k: 'au', on: 1 })); } catch {}
    }
    if (/開始洗牌|砌牌|洗好了|開始抽位/.test(st.ready) && st.ph !== targetPh) {
      try { await tapEl(page, '#ready'); } catch {}
    }
    await page.evaluate(() => {
      const t = window.mj?.table; if (!t || t.G.ph !== 11) return;
      const me = t.G.seats.indexOf(t.me);
      if (t.G.ds === me && !t.G.dv) window.claude?.table?.send({ k: 'dice', v: [0, 12, 40, -90, Date.now()] });
    }).catch(() => {});
    await nap(160);
  }
  throw new Error('未能進入階段 ' + targetPh);
}

async function dressPlay(page) {
  await page.evaluate(() => {
    const apply = () => {
      const da = document.getElementById('da');
      if (da) da.hidden = true;
      const acts = document.getElementById('acts');
      if (acts && ![...acts.querySelectorAll('button')].some(b => /吃|碰|槓|胡|過/.test(b.textContent))) {
        acts.innerHTML = '<div id="big"><i></i><span>上家打出</span></div>'
          + '<button class="tile" type="button">吃</button>'
          + '<button class="tile" type="button">碰</button>'
          + '<button class="tile" type="button">槓</button>'
          + '<button class="tile big" type="button">胡</button>'
          + '<button class="tile pass" type="button">過</button>';
      }
      const tingui = document.getElementById('tingui');
      if (tingui) tingui.hidden = false;
      const btn = document.getElementById('tingbtn');
      if (btn) { btn.hidden = false; btn.textContent = '聽'; }
      const pill = document.getElementById('tingpill');
      if (pill) { pill.hidden = false; pill.textContent = '聽 三萬、六萬　還剩 3 張'; }
      const dock = document.getElementById('tingdock');
      if (dock) dock.hidden = false;
      const wait = document.getElementById('tingwait');
      if (wait) { wait.hidden = false; wait.textContent = '聽牌中　剩 3'; }
      if (typeof window.placeTingHud === 'function') window.placeTingHud();
    };
    apply();
    if (!window.__kitDress) {
      window.__kitDress = () => { apply(); window.__kitDressRaf = requestAnimationFrame(window.__kitDress); };
      window.__kitDress();
    }
  });
  await nap(120);
}

async function runDevice(browser, device) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({
    width: device.w, height: device.h,
    deviceScaleFactor: 2,
    isMobile: device.mobile,
    hasTouch: device.mobile
  });
  if (device.ua) await page.setUserAgent(device.ua);
  page.on('pageerror', err => console.error(device.id, err.message));
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => !!window.mjPwa && document.getElementById('lobby'), { timeout: 20000 });
  await page.addStyleTag({ content: safeCss(device) });
  await page.evaluate(() => { try { localStorage.removeItem('mj-pwa-hide'); } catch {} });

  await capturePhase(page, device, 'lobby');
  await forceInstall(page, device);
  await page.evaluate(() => {
    const lobby = document.getElementById('lobby');
    const pwa = document.getElementById('pwa');
    if (lobby && pwa) {
      pwa.scrollIntoView({ block: 'nearest' });
      const lr = lobby.getBoundingClientRect();
      const pr = pwa.getBoundingClientRect();
      if (pr.bottom > lr.bottom - 10) lobby.scrollTop += pr.bottom - (lr.bottom - 10);
      const pr2 = pwa.getBoundingClientRect();
      if (pr2.top < lr.top + 8) lobby.scrollTop -= (lr.top + 8 - pr2.top);
    }
  });
  await nap(200);
  await capturePhase(page, device, 'install');

  await page.evaluate(() => { const p = document.getElementById('pwa'); if (p) p.hidden = true; });
  await enterRoom(page);
  await capturePhase(page, device, 'room');

  await tapEl(page, '#ready');
  await waitUntil(page, () => document.getElementById('panel')?.hidden, 15000, '開始流程');
  await advanceTo(page, 2);
  await page.evaluate(() => {
    const auto = document.getElementById('autob');
    if (auto && auto.getAttribute('aria-pressed') !== 'true') auto.click();
  });
  await nap(400);
  await capturePhase(page, device, 'wash');

  await advanceTo(page, 13);
  await nap(600);
  await dressPlay(page);
  await nap(280);
  await capturePhase(page, device, 'play');

  await page.evaluate(() => {
    if (window.__kitDressRaf) cancelAnimationFrame(window.__kitDressRaf);
    window.__kitDress = null;
  });
  await page.click('#snd');
  await page.waitForFunction(() => !document.getElementById('sndpanel')?.hidden, { timeout: 5000 });
  await page.evaluate(() => {
    const apply = () => {
      const da = document.getElementById('da'); if (da) da.hidden = true;
      const sayb = document.getElementById('sayb'); if (sayb) sayb.hidden = true;
      for (const id of ['sortb', 'playauto', 'autowait', 'endroom', 'autob']) {
        const el = document.getElementById(id); if (el) el.hidden = false;
      }
      const auto = document.getElementById('auto'); if (auto) auto.hidden = false;
      const setplay = document.getElementById('setplay'); if (setplay) setplay.hidden = false;
    };
    apply();
    window.__kitAssist = () => { apply(); window.__kitAssistRaf = requestAnimationFrame(window.__kitAssist); };
    window.__kitAssist();
    const panel = document.getElementById('sndpanel');
    const target = document.getElementById('autowait') || document.getElementById('setplay');
    if (panel && target) {
      const fits = () => {
        const r = target.getBoundingClientRect();
        const p = panel.getBoundingClientRect();
        return r.width > 8 && r.height > 8
          && r.left >= 4 && r.top >= 4
          && r.right <= innerWidth - 4 && r.bottom <= innerHeight - 4
          && r.left >= p.left - 1 && r.right <= p.right + 1
          && r.top >= p.top - 1 && r.bottom <= p.bottom + 1;
      };
      const max = Math.max(0, panel.scrollHeight - panel.clientHeight);
      for (let top = 0; top <= max; top += 16) {
        panel.scrollTop = top;
        if (fits()) break;
      }
    }
  });
  await capturePhase(page, device, 'settings');
  await page.evaluate(() => {
    if (window.__kitAssistRaf) cancelAnimationFrame(window.__kitAssistRaf);
    window.__kitAssist = null;
  });
  await page.click('#setclose').catch(() => page.click('#snd'));
  await nap(200);

  const opened = await page.evaluate(() => {
    const seat = document.querySelector('#seats .seat');
    if (!seat) return false;
    seat.click();
    return true;
  });
  if (opened) {
    try {
      await page.waitForFunction(() => !document.getElementById('scorepop')?.hidden, { timeout: 4000 });
    } catch {
      await page.evaluate(() => {
        const pop = document.getElementById('scorepop');
        if (!pop) return;
        pop.hidden = false;
        pop.innerHTML = '<header><i class="spav" style="--c:#ffd24a">阿</i><div><b>阿明</b><span>東家 · 莊</span></div></header>'
          + '<p class="splab">本場正負點數</p><p class="spscore pos">+120</p>'
          + '<p class="spstats"><span>胡 <b>1</b></span><span>自摸 <b>0</b></span><span>放槍 <b>0</b></span></p>'
          + '<ol class="sprounds"><li><span>第 1 局</span><b class="pos">+120</b></li></ol>';
        pop.style.left = '40%'; pop.style.top = '28%';
      });
    }
  }
  await capturePhase(page, device, 'score');

  await ctx.close();
}

fs.mkdirSync(path.join(OUT, 'tables'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'previews'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'screens'), { recursive: true });

const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist', '--font-render-hinting=none']
});
try {
  for (const d of DEVICES) {
    console.log('===', d.id, d.w + 'x' + d.h);
    await runDevice(browser, d);
  }
} finally {
  await browser.close();
}
console.log('capture done');
