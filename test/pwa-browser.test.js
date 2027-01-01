// 大廳安裝提示：Android 按鈕、iOS 說明、內建瀏覽器、關閉後記住、入座後隱藏
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const PORT = 3962;
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/local/bin/chrome'].find(p => fs.existsSync(p));
assert.ok(chrome, '需要本機 Chrome 才能做 PWA 介面測試');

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

async function openPage(browser, { ua, w, h }) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  if (ua) await page.setUserAgent(ua);
  page.on('pageerror', err => console.error(err));
  await page.goto(`http://127.0.0.1:${PORT}/?play=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => !!window.mjPwa && document.getElementById('lobby'), { timeout: 15000 });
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
      ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
      w: 390, h: 844
    });
    await fireInstall(page);
    await page.waitForFunction(() => {
      const box = document.getElementById('pwa'), btn = document.getElementById('pwainstall');
      return box && !box.hidden && btn && !btn.hidden && btn.textContent.includes('安裝 3D搓麻將');
    }, { timeout: 8000 });
    const sw = await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.register('/sw.js');
      return { scope: reg.scope, hasSw: true };
    });
    assert.ok(sw.hasSw, '應註冊 service worker');
    const man = await page.evaluate(async () => (await fetch('/manifest.webmanifest')).json());
    assert.equal(man.short_name, '3D搓麻將');
    await page.click('#pwahide');
    await page.waitForFunction(() => document.getElementById('pwa')?.hidden === true, { timeout: 3000 });
    assert.equal(await page.evaluate(() => localStorage.getItem('mj-pwa-hide')), '1');
    await ctx.close();
  }

  {
    const { ctx, page } = await openPage(browser, {
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      w: 390, h: 844
    });
    await page.waitForFunction(() => {
      const box = document.getElementById('pwa'), guide = document.getElementById('pwaios');
      return box && !box.hidden && guide && !guide.hidden && /加入主畫面/.test(guide.textContent);
    }, { timeout: 8000 });
    await ctx.close();
  }

  {
    const { ctx, page } = await openPage(browser, {
      ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Line/14.0.0',
      w: 390, h: 844
    });
    await page.waitForFunction(() => {
      const box = document.getElementById('pwa'), tip = document.getElementById('pwainapp'), copy = document.getElementById('pwacopy');
      return box && !box.hidden && tip && !tip.hidden && copy && !copy.hidden && /Safari \/ Chrome/.test(tip.textContent);
    }, { timeout: 8000 });
    await ctx.close();
  }

  {
    const { ctx, page } = await openPage(browser, {
      ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
      w: 844, h: 390
    });
    await page.waitForFunction(() => document.getElementById('net')?.textContent !== '連線中…', { timeout: 15000 });
    await fireInstall(page);
    await page.waitForFunction(() => document.getElementById('pwa') && !document.getElementById('pwa').hidden, { timeout: 8000 });
    await page.click('#name', { clickCount: 3 });
    await page.type('#name', '安裝測試');
    await page.click('#open');
    await page.waitForSelector('#room:not([hidden])', { timeout: 10000 });
    await page.waitForFunction(() => document.getElementById('pwa')?.hidden === true && document.getElementById('lobby')?.hidden === true, { timeout: 5000 });
    await ctx.close();
  }

  console.log('pwa browser ok');
} finally {
  if (browser) await browser.close();
  sv.kill();
}
