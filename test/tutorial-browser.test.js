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
      const share = document.querySelector('[data-iosflow="share"]');
      return tut && !tut.hidden && pane && !pane.hidden && share && !share.hidden && /3D搓麻將/.test(tut.textContent) && /打開為網頁 App/.test(tut.textContent) && /新增/.test(tut.textContent) && window.mjTutorial.iosInstallFlow() === 'share';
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
    const title = await page.title();
    assert.equal(title, '3D搓麻將');
    const apple = await page.$eval('meta[name="apple-mobile-web-app-title"]', el => el.content);
    assert.equal(apple, '3D搓麻將');
    await page.waitForFunction(() => document.getElementById('tutshareptr') && !document.getElementById('tutshareptr').hidden, { timeout: 3000 });
    await shot(page, 'tutorial_iphone_old_safari_390x844.png');
    await page.click('#tuttabs [data-tab="android"]');
    await page.waitForFunction(() => !document.querySelector('#tut .tutpane[data-pane="android"]').hidden, { timeout: 3000 });
    await shot(page, 'tutorial_android_tab_from_iphone_390x844.png');
    await page.click('#tuttabs [data-tab="inapp"]');
    await page.waitForFunction(() => !document.querySelector('#tut .tutpane[data-pane="inapp"]').hidden, { timeout: 3000 });
    await shot(page, 'tutorial_inapp_tab_390x844.png');
    await page.click('#tuttabs [data-tab="desktop"]');
    await page.waitForFunction(() => !document.querySelector('#tut .tutpane[data-pane="desktop"]').hidden && document.querySelector('#tutqr svg'), { timeout: 3000 });
    await shot(page, 'tutorial_desktop_tab_390x844.png');
    await page.click('#tutplay');
    await page.waitForFunction(() => document.getElementById('tut')?.hidden === true && document.getElementById('lobby')?.hidden === false, { timeout: 5000 });
    await ctx.close();
  }

  {
    const { ctx, page } = await openPage(browser, {
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
      w: 390, h: 844
    });
    await page.waitForFunction(() => {
      const tut = document.getElementById('tut');
      const dots = document.querySelector('[data-iosflow="dots"]');
      const ptr = document.getElementById('tutshareptr');
      return tut && !tut.hidden && dots && !dots.hidden && /右下角/.test(tut.textContent) && /加入/.test(tut.textContent) && /往下滑/.test(tut.textContent) && window.mjTutorial.iosInstallFlow() === 'dots' && ptr && !ptr.hidden && document.getElementById('tut').classList.contains('ptr-dots');
    }, { timeout: 8000 });
    const ptrBox = await page.evaluate(() => {
      const r = document.getElementById('tutshareptr').getBoundingClientRect();
      return { right: innerWidth - r.right, bottom: innerHeight - r.bottom, text: document.getElementById('tutsharetxt')?.textContent };
    });
    assert.ok(ptrBox.right < 40, 'iOS 26 箭頭應靠右下角 ' + JSON.stringify(ptrBox));
    assert.equal(ptrBox.text, '請點右下角 ···');
    await shot(page, 'tutorial_iphone_ios26_390x844.png');
    await page.evaluate(() => document.querySelector('[data-iosflow="dots"]').scrollIntoView({ block: 'center' }));
    await shot(page, 'tutorial_iphone_ios26_steps_390x844.png');
    await ctx.close();
  }

  {
    const { ctx, page } = await openPage(browser, {
      ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
      w: 390, h: 844
    });
    await page.waitForFunction(() => {
      const pane = document.querySelector('#tut .tutpane[data-pane="android"]');
      const btn = document.getElementById('tutinstall');
      return pane && !pane.hidden && btn && !btn.hidden && /安裝 3D搓麻將/.test(btn.textContent);
    }, { timeout: 8000 });
    await fireInstall(page);
    await page.waitForFunction(() => {
      const btn = document.getElementById('tutinstall');
      return btn && !btn.hidden && btn.textContent.includes('安裝 3D搓麻將');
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
      const open = document.getElementById('tutopen');
      return pane && !pane.hidden && open && /用瀏覽器開啟/.test(open.textContent);
    }, { timeout: 8000 });
    const hop = await page.evaluate(() => window.mjTutorial.hopPlan());
    assert.equal(hop.kind, 'ios');
    assert.equal(hop.auto, false);
    assert.match(hop.url, /^x-safari-https:\/\//);
    await shot(page, 'tutorial_instagram_inapp_390x844.png');
    await page.click('#tutopen');
    await page.waitForFunction(() => document.getElementById('tutinappfall') && !document.getElementById('tutinappfall').hidden, { timeout: 4000 });
    await shot(page, 'tutorial_instagram_inapp_fallback_390x844.png');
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
    await page.click('#tuttabs [data-tab="ios"]');
    await page.waitForFunction(() => !document.querySelector('#tut .tutpane[data-pane="ios"]').hidden, { timeout: 3000 });
    await shot(page, 'tutorial_desktop_ios_tab_1280x800.png');
    await page.click('#tuttabs [data-tab="android"]');
    await page.waitForFunction(() => !document.querySelector('#tut .tutpane[data-pane="android"]').hidden, { timeout: 3000 });
    await shot(page, 'tutorial_desktop_android_tab_1280x800.png');
    await page.click('#tuttabs [data-tab="inapp"]');
    await page.waitForFunction(() => !document.querySelector('#tut .tutpane[data-pane="inapp"]').hidden, { timeout: 3000 });
    await shot(page, 'tutorial_desktop_inapp_tab_1280x800.png');
    await ctx.close();
  }

  {
    const { ctx, page } = await openPage(browser, {
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      w: 390, h: 844,
      url: `http://127.0.0.1:${PORT}/#table-2468`
    });
    await page.waitForFunction(() => /桌號 2468/.test(document.getElementById('tutinvite')?.textContent || ''), { timeout: 8000 });
    const kept = await page.evaluate(() => window.mjTutorial.inviteUrl());
    assert.match(kept, /room=2468/);
    assert.match(kept, /#table-2468/);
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
