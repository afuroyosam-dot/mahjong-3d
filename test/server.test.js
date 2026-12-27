// 連線伺服器：健康檢查、靜態頁、意圖通道、超大訊息
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const PORT = 3911;
const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], { env: { ...process.env, PORT, GRACE: 5000, MJ_FAST: '1' } });
const nap = ms => new Promise(r => setTimeout(r, ms));
sv.stderr.on('data', d => process.stderr.write(d));
sv.stdout.on('data', d => process.stdout.write(d));

const client = token => new Promise((ok, bad) => {
  const w = new WebSocket(`ws://localhost:${PORT}/ws`);
  const c = { w, send: m => w.send(JSON.stringify(m)), last: null, states: [] };
  w.on('error', bad);
  w.on('open', () => c.send({ t: 'hello', token }));
  w.on('message', d => {
    if (typeof d !== 'string' && !Buffer.isBuffer(d) ? d instanceof ArrayBuffer : d[0] !== 0x7b) { c.bin = (c.bin || 0) + 1; c.lastBin = d; return; }
    const m = JSON.parse(d);
    if (m.t === 'hi') { Object.assign(c, m); ok(c); }
    else if (m.t === 'st') { c.last = m; c.states.push(m); }
    else if (m.t === 'lb') c.lobby = m;
    else if (m.t === 'no') c.deny = m;
  });
});

try {
  await nap(900);
  const a = await client(), b = await client();
  a.send({ t: 'join', r: 'table-1234', n: 'A' });
  b.send({ t: 'join', r: 'table-1234', n: 'B' });
  await nap(200);
  assert.equal(a.last?.g?.seats?.includes(a.id), true);
  assert.equal(b.last?.g?.seats?.includes(b.id), true);
  a.w.send('not json');
  a.send({ t: 'join', r: '../etc', n: 'X' });
  a.send({ t: 'in', k: 'a', q: 1, a: 'd', v: 0 });
  await nap(120);
  assert.equal(a.deny?.t, 'no');
  a.w.terminate();
  await nap(200);
  const a2 = await client(a.token);
  assert.equal(a2.id, a.id, '重連是同一個人');
  a2.send({ t: 'join', r: 'table-1234', n: 'A2' });
  await nap(150);
  assert.equal(a2.last?.g?.seats?.includes(a.id), true, '重連回到原座位');
  const h = await fetch(`http://localhost:${PORT}/`);
  assert.equal(h.status, 200);
  assert.equal((await fetch(`http://localhost:${PORT}/healthz`)).status, 200);
  assert.equal((await fetch(`http://localhost:${PORT}/..%2fserver.js`)).status, 403);
  console.log('server ok');
  b.w.close(); a2.w.close();
} finally { sv.kill(); }
