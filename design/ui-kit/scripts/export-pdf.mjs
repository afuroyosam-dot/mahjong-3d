/* Export SVG artboards to PDF with Chrome so text stays real text. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome'].find(p => fs.existsSync(p));
fs.mkdirSync(path.join(KIT, 'pdf'), { recursive: true });

const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: 'new',
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--allow-file-access-from-files']
});
const page = await browser.newPage();

async function pdfOf(svgPath, pdfPath) {
  await page.goto('file://' + svgPath, { waitUntil: 'networkidle0', timeout: 60000 });
  const dim = await page.evaluate(() => {
    const svg = document.querySelector('svg');
    return { w: Math.ceil(svg.width.baseVal.value), h: Math.ceil(svg.height.baseVal.value) };
  });
  await page.pdf({
    path: pdfPath,
    width: dim.w + 'px',
    height: dim.h + 'px',
    printBackground: true,
    margin: { top: 0, right: 0, bottom: 0, left: 0 }
  });
  console.log('pdf', path.basename(pdfPath), dim.w + 'x' + dim.h);
}

for (const f of fs.readdirSync(path.join(KIT, 'screens')).filter(n => n.endsWith('.svg'))) {
  await pdfOf(path.join(KIT, 'screens', f), path.join(KIT, 'pdf', f.replace(/\.svg$/, '.pdf')));
}
await pdfOf(path.join(KIT, 'mahjong-ui-kit.svg'), path.join(KIT, 'mahjong-ui-kit.pdf'));
await browser.close();
