/* Render SVG screens to PNG with Chrome, rsvg-convert, and Inkscape. */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(KIT, 'previews', 'svg');
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome'].find(p => fs.existsSync(p));
fs.mkdirSync(OUT, { recursive: true });

const screens = fs.readdirSync(path.join(KIT, 'screens')).filter(n => n.endsWith('.svg')).sort();

for (const name of screens) {
  const svg = path.join(KIT, 'screens', name);
  const stem = name.replace(/\.svg$/, '');
  const rsvg = spawnSync('rsvg-convert', ['-o', path.join(OUT, `${stem}-rsvg.png`), svg], { encoding: 'utf8' });
  if (rsvg.status !== 0) console.error('rsvg', stem, rsvg.stderr);
  const ink = spawnSync('inkscape', [svg, '--export-type=png', `--export-filename=${path.join(OUT, `${stem}-inkscape.png`)}`], { encoding: 'utf8' });
  if (ink.status !== 0) console.error('inkscape', stem, ink.stderr);
  console.log('raster', stem);
}

const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--allow-file-access-from-files']
});
const page = await browser.newPage();
for (const name of screens) {
  const svg = path.join(KIT, 'screens', name);
  const stem = name.replace(/\.svg$/, '');
  await page.goto('file://' + svg, { waitUntil: 'networkidle0', timeout: 60000 });
  const dim = await page.evaluate(() => {
    const el = document.querySelector('svg');
    return { w: Math.ceil(el.width.baseVal.value), h: Math.ceil(el.height.baseVal.value) };
  });
  await page.setViewport({ width: dim.w, height: dim.h, deviceScaleFactor: 1 });
  await page.screenshot({ path: path.join(OUT, `${stem}-chrome.png`), clip: { x: 0, y: 0, width: dim.w, height: dim.h } });
  console.log('chrome', stem, dim.w + 'x' + dim.h);
}
await browser.close();
console.log('previews done', screens.length);
