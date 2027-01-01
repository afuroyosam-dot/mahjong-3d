// 教學首頁：平台自動判斷、分頁、邀請碼、獨立視窗直達大廳、截圖
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const PORT = 3963;
const ART = '/opt/cursor/artifacts';
fs.mkdirSync(ART, { recursive: true });
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/local/bin/chrome'].find(p => fs.existsSync(p));
assert.ok(chrome, '需要本機 Chrome 才能做教學首頁測試');

const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
  env: { ...process.env, PORT, MJ_FAST: '1' }
});
sv.stderr.on('data', d => process.stderr.write(d));
const nap = ms => new Promise(r => setTimeout(r, ms));

async function waitHealth() {
  for (let i = 0; i < 40; i++) {
    try { if ((await fetch(`http://127.0.0.1:${PORT}/healthz`)).ok) return; } catch {}
    await nap(100);
  }
  throw new Error('server not ready');
}

async function openPage(browser, { ua, w, h, url, standalone }) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2, isMobile: w < 800, hasTouch: w < 800 });
  if (ua) await page.setUserAgent(ua);
  if (standalone) {
    await page.evaluateOnNewDocument(() => {
      Object.defineProperty(navigator, 'standalone', { configurable: true, get: () => true });
      const orig = window.matchMedia.bind(window);
      window.matchMedia = q => {
        if (String(q).includes('display-mode: standalone') || String(q).includes('display-mode: fullscreen')) {
          return { matches: true, media: q, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; } };
        }
        return orig(q);
      };
    });
  }
  page.on('pageerror', err => console.error(err));
  await page.goto(url || `http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => !!window.mjTutorial && document.getElementById('tut'), { timeout: 15000 });
  return { ctx, page };
}

async function fireInstall(page) {
  await page.evaluate(() => {
    const e = new Event('beforeinstallprompt');
    e.prompt = async () => {};
    e.userChoice = Promise.resolve({ outcome: 'accepted' });
    window.dispatchEvent(e);
  });
}

async function shot(page, name) {
  await page.screenshot({ path: `${ART}/${name}`, fullPage: false });
}

let browser;
try {
  await waitHealth();
  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist']
  });

  {
    const { ctx, page } = await openPage(browser, {
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      w: 390, h: 844
    });
    await page.waitForFunction(() => {
      const tut = document.getElementById('tut');
      const pane = document.querySelector('#tut .tutpane[data-pane="ios"]');
      return tut && !tut.hidden && pane && !pane.hidden && /加入主畫面/.test(tut.textContent) && /新增/.test(tut.textContent);
    }, { timeout: 8000 });
    const state = await page.evaluate(() => ({
      lobbyHidden: document.getElementById('lobby')?.hidden === true,
      rot: document.body.classList.contains('rot'),
      play: document.getElementById('tutplay')?.textContent,
      selected: document.querySelector('#tuttabs [data-tab="ios"]')?.getAttribute('aria-selected')
    }));
    assert.equal(state.lobbyHidden, true);
    assert.equal(state.rot, false, '教學頁不可把畫面轉 90 度');
    assert.equal(state.play, '先直接玩');
    assert.equal(state.selected, 'true');
    await shot(page, 'tutorial_iphone_portrait_390x844.png');
    await page.click('#tuttabs [data-tab="android"]');
    await page.waitForFunction(() => !document.querySelector('#tut .tutpane[data-pane="android"]').hidden, { timeout: 3000 });
    await page.click('#tutplay');
    await page.waitForFunction(() => document.getElementById('tut')?.hidden === true && document.getElementById('lobby')?.hidden === false, { timeout: 5000 });
    await ctx.close();
  }

  {
    const { ctx, page } = await openPage(browser, {
      ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
      w: 390, h: 844
    });
    await page.waitForFunction(() => {
      const pane = document.querySelector('#tut .tutpane[data-pane="android"]');
      return pane && !pane.hidden && /安裝應用程式|加到主畫面/.test(document.getElementById('tut').textContent);
    }, { timeout: 8000 });
    await fireInstall(page);
    await page.waitForFunction(() => {
      const btn = document.getElementById('tutinstall');
      return btn && !btn.hidden && btn.textContent.includes('安裝到主畫面');
    }, { timeout: 5000 });
    await shot(page, 'tutorial_android_portrait_390x844.png');
    await ctx.close();
  }

  {
    const { ctx, page } = await openPage(browser, {
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 312.0.0.0.0',
      w: 390, h: 844
    });
    await page.waitForFunction(() => {
      const pane = document.querySelector('#tut .tutpane[data-pane="inapp"]');
      const copy = document.getElementById('tutcopy');
      return pane && !pane.hidden && copy && /Safari \/ Chrome/.test(pane.textContent);
    }, { timeout: 8000 });
    await shot(page, 'tutorial_instagram_inapp_390x844.png');
    await ctx.close();
  }

  {
    const { ctx, page } = await openPage(browser, {
      ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      w: 1280, h: 800
    });
    await page.waitForFunction(() => {
      const pane = document.querySelector('#tut .tutpane[data-pane="desktop"]');
      const qr = document.querySelector('#tutqr svg');
      return pane && !pane.hidden && qr;
    }, { timeout: 8000 });
    await shot(page, 'tutorial_desktop_1280x800.png');
    await ctx.close();
  }

  {
    const { ctx, page } = await openPage(browser, {
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      w: 390, h: 844,
      url: `http://127.0.0.1:${PORT}/#table-2468`
    });
    await page.waitForFunction(() => /桌號 2468/.test(document.getElementById('tutinvite')?.textContent || ''), { timeout: 8000 });
    const href = await page.$eval('#tutplay', a => a.getAttribute('href'));
    assert.match(href, /play=1/);
    assert.match(href, /2468/);
    const copied = await page.evaluate(() => window.mjTutorial.inviteUrl());
    assert.match(copied, /2468/);
    await page.click('#tutplay');
    await page.waitForFunction(() => document.getElementById('code')?.value === '2468' || /#table-2468/.test(location.hash), { timeout: 8000 });
    await ctx.close();
  }

  {
    const { ctx, page } = await openPage(browser, {
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      w: 390, h: 844,
      standalone: true
    });
    await page.waitForFunction(() => document.getElementById('lobby') && document.getElementById('lobby').hidden === false, { timeout: 8000 });
    const tutHidden = await page.evaluate(() => document.getElementById('tut')?.hidden !== false && !document.documentElement.classList.contains('tut-boot'));
    assert.equal(tutHidden, true, '獨立視窗應直接進大廳');
    await ctx.close();
  }

  {
    const { ctx, page } = await openPage(browser, {
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      w: 844, h: 390
    });
    await page.waitForFunction(() => document.getElementById('tut') && !document.getElementById('tut').hidden, { timeout: 8000 });
    const rot = await page.evaluate(() => document.body.classList.contains('rot'));
    assert.equal(rot, false);
    await shot(page, 'tutorial_iphone_landscape_844x390.png');
    await ctx.close();
  }

  console.log('tutorial browser ok');
} finally {
  if (browser) await browser.close();
  sv.kill();
}
