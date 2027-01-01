// 把 src/icons 的 SVG 轉成 PWA 需要的 PNG。執行：node scripts/make-icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/local/bin/chrome'].find(p => fs.existsSync(p));
if (!chrome) throw new Error('需要本機 Chrome 才能產生圖示');

const jobs = [
  { src: 'src/icons/icon.svg', dest: 'public/icons/icon-192.png', size: 192 },
  { src: 'src/icons/icon.svg', dest: 'public/icons/icon-512.png', size: 512 },
  { src: 'src/icons/icon-maskable.svg', dest: 'public/icons/icon-maskable-512.png', size: 512 },
  { src: 'src/icons/icon.svg', dest: 'public/icons/apple-touch-icon.png', size: 180 },
  { src: 'src/icons/favicon.svg', dest: 'public/icons/favicon-32.png', size: 32 }
];

const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: 'new',
  args: ['--no-sandbox', '--disable-gpu']
});
try {
  const page = await browser.newPage();
  for (const job of jobs) {
    const svg = fs.readFileSync(path.join(ROOT, job.src), 'utf8');
    await page.setViewport({ width: job.size, height: job.size, deviceScaleFactor: 1 });
    await page.setContent(`<!DOCTYPE html><html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${job.size}" height="${job.size}" `)}</body></html>`, { waitUntil: 'load' });
    const buf = await page.screenshot({ type: 'png', omitBackground: true, clip: { x: 0, y: 0, width: job.size, height: job.size } });
    fs.mkdirSync(path.dirname(path.join(ROOT, job.dest)), { recursive: true });
    fs.writeFileSync(path.join(ROOT, job.dest), buf);
    console.log(job.dest, buf.length);
  }
  fs.copyFileSync(path.join(ROOT, 'src/icons/icon.svg'), path.join(ROOT, 'public/icons/icon.svg'));
  fs.copyFileSync(path.join(ROOT, 'src/icons/icon-maskable.svg'), path.join(ROOT, 'public/icons/icon-maskable.svg'));
  fs.copyFileSync(path.join(ROOT, 'src/icons/favicon.svg'), path.join(ROOT, 'public/icons/favicon.svg'));
} finally {
  await browser.close();
}
