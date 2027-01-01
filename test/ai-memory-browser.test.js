// 桌面與手機橫式：六模板陣容選擇與角色記憶檢視
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const PORT = 3967;
const chrome = ['/usr/local/bin/google-chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find(p => fs.existsSync(p));
assert.ok(chrome, '需要本機 Chrome 才能做記憶介面測試');
const memDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mj-mem-ui-'));

const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
  env: { ...process.env, PORT, MJ_FAST: '1', MEMORY_DATA_DIR: memDir }
});
sv.stderr.on('data', d => process.stderr.write(d));
const nap = ms => new Promise(r => setTimeout(r, ms));

async function openTable(page, name) {
  await page.goto(`http://127.0.0.1:${PORT}/?play=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForFunction(() => document.getElementById('net')?.textContent !== '連線中…', { timeout: 15000 });
  await page.click('#name', { clickCount: 3 });
  await page.type('#name', name);
  await page.click('#open');
  await page.waitForSelector('#room:not([hidden])', { timeout: 10000 });
}

async function checkPanel(page, label) {
  await page.click('#snd');
  await page.waitForFunction(() => !document.getElementById('sndpanel')?.hidden, { timeout: 4000 });
  await page.waitForFunction(() => document.getElementById('roster')?.dataset.ready === '1' && document.querySelectorAll('#roster .slot').length === 3, { timeout: 6000 });
  const ui = await page.evaluate(() => ({
    slots: document.querySelectorAll('#roster .slot').length,
    options: [...document.querySelectorAll('#roster .slot select[data-k=actor] option')].map(o => o.value),
    names: [...document.querySelectorAll('#roster .slot select[data-k=actor]')].map(s => s.value),
    viewers: document.querySelectorAll('#memview details').length,
    titles: [...document.querySelectorAll('#memview summary')].map(s => s.textContent),
    tableCovered: (() => {
      const panel = document.getElementById('sndpanel').getBoundingClientRect();
      return panel.width > 0 && panel.height > 0 && panel.right <= innerWidth + 2 && panel.bottom <= innerHeight + 8;
    })()
  }));
  assert.equal(ui.slots, 3, label + ' 應有三個座位模板');
  assert.deepEqual(ui.names, ['hardy', 'lucy', 'xiaobao'], label + ' 預設陣容');
  assert.ok(new Set(ui.options).size >= 6, label + ' 應能選六個模板');
  assert.equal(ui.viewers, 6, label + ' 應有六位角色記憶抽屜');
  assert.ok(ui.titles.includes('阿雄') && ui.titles.includes('美玲姐'), label + ' 記憶檢視要列出角色');
  assert.equal(ui.tableCovered, true, label + ' 聲音面板不可超出畫面');

  await page.select('#roster .slot[data-slot="0"] select[data-k=actor]', 'tiffy');
  await nap(400);
  const renamed = await page.$eval('#roster .slot[data-slot="0"] select[data-k=actor]', el => el.value);
  assert.equal(renamed, 'tiffy', label + ' 可改選美玲姐');
  const disabled = await page.evaluate(() => {
    const other = document.querySelector('#roster .slot[data-slot="1"] select[data-k=actor] option[value=tiffy]');
    return other?.disabled === true;
  });
  assert.equal(disabled, true, label + ' 同一桌不可重複角色');

  await page.$eval('#roster .slot[data-slot="0"] input[data-k=name]', el => { el.value = '玲姐'; el.dispatchEvent(new Event('input', { bubbles: true })); });
  await nap(400);
  await page.click('#memview details[data-actor=hardy] summary');
  const summary = await page.$eval('#memview details[data-actor=hardy]', el => el.open);
  assert.equal(summary, true, label + ' 可展開角色記憶');
}

let browser;
try {
  await nap(900);
  browser = await puppeteer.launch({
    executablePath: chrome,
    headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist']
  });

  const deskCtx = await browser.createBrowserContext();
  const desk = await deskCtx.newPage();
  await desk.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  desk.on('pageerror', err => console.error(err));
  await openTable(desk, '桌機陣容');
  await checkPanel(desk, '桌面');

  const landCtx = await browser.createBrowserContext();
  const land = await landCtx.newPage();
  await land.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  land.on('pageerror', err => console.error(err));
  await openTable(land, '橫式陣容');
  await checkPanel(land, '手機橫式');

  console.log('ai memory browser ok');
} finally {
  if (browser) await browser.close();
  sv.kill();
  fs.rmSync(memDir, { recursive: true, force: true });
}
