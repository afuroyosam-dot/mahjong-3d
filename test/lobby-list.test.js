// 大廳桌號、加入前先掛監聽、牌面仍用原版明體
import assert from 'node:assert';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';

const app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const head = fs.readFileSync(new URL('../src/head.html', import.meta.url), 'utf8');
assert.match(app, /Noto Serif TC/);
assert.doesNotMatch(app, /TileKai/);
assert.match(app, /k < 3/);
assert.match(app, /#fff8ea/);
assert.match(app, /HAND_BOOST = 1\.29/);
assert.match(app, /HAND_BOOST_MOBILE = 1\.32/);
assert.match(head, /id="sayb"/);
assert.doesNotMatch(app, /打出 /);
assert.match(head, /id="da"/);
assert.doesNotMatch(head, /TileKai/);

const X = await loadEngine();
const table = new Table(X, 'table-8177', { fast: true });
table.join({ id: 'p0', token: 't0', ws: { readyState: 1 } }, '小明');
assert.equal(table.lobbyInfo().c, '8177');
table.prepareFog();
const first = table.binaryPoses().get('p0');
assert.equal(first[3], 1, '新進桌的人應先收到關鍵幀');

const PORT = 3917;
const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], { env: { ...process.env, PORT, GRACE: 5000, MJ_FAST: '1' } });
const nap = ms => new Promise(r => setTimeout(r, ms));
sv.stderr.on('data', d => process.stderr.write(d));

const client = () => new Promise((ok, bad) => {
  const w = new WebSocket(`ws://localhost:${PORT}/ws`);
  const c = { w, send: m => w.send(JSON.stringify(m)), lobby: null, pong: 0 };
  w.on('error', bad);
  w.on('open', () => c.send({ t: 'hello' }));
  w.on('message', d => {
    if (typeof d !== 'string' && d[0] !== 0x7b) return;
    const m = JSON.parse(d);
    if (m.t === 'hi') ok(c);
    else if (m.t === 'lb') c.lobby = m;
    else if (m.t === 'pong') c.pong++;
  });
});

try {
  await nap(700);
  const a = await client(), b = await client();
  a.send({ t: 'join', r: 'table-8177', n: '小明' });
  b.send({ t: 'join', r: 'lobby' });
  b.send({ t: 'ping' });
  await nap(250);
  const row = (b.lobby?.tables || []).find(t => t.c === '8177');
  assert.ok(row, '大廳應列出四位桌號');
  assert.equal(row.q, 1);
  assert.ok(b.pong >= 1, '心跳應有回應');
  a.w.close(); b.w.close();
  console.log('lobby list ok');
} finally { sv.kill(); }
