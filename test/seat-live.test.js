// 入座人數與準備必須即時廣播：1/4 → 4/4，離開或移除後變 3/4
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const PORT = 3931;
const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
  env: { ...process.env, PORT, GRACE: 800, AWAY: 200, MJ_FAST: '1' }
});
sv.stderr.on('data', d => process.stderr.write(d));
const nap = ms => new Promise(r => setTimeout(r, ms));

function client(token) {
  return new Promise((ok, bad) => {
    const w = new WebSocket(`ws://localhost:${PORT}/ws`);
    const c = { w, send: m => w.readyState === 1 && w.send(JSON.stringify(m)), last: null, states: [] };
    w.on('error', bad);
    w.on('open', () => c.send({ t: 'hello', token }));
    w.on('message', d => {
      if (typeof d !== 'string' && d[0] !== 0x7b) return;
      const m = JSON.parse(d);
      if (m.t === 'hi') { Object.assign(c, m); ok(c); }
      else if (m.t === 'st') { c.last = m; c.states.push(m); }
    });
  });
}

const seated = s => (s?.g?.seats || []).filter(Boolean).length;
const readyN = s => (s?.g?.ready || []).filter(Boolean).length;

async function waitFor(c, pred, ms = 2500, label = 'state') {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (c.last && pred(c.last)) return c.last; await nap(20); }
  throw new Error('timeout ' + label + ' seats=' + seated(c.last) + ' ready=' + readyN(c.last));
}

let a, b, c, d;
try {
  await nap(700);
  a = await client('tok-a');
  a.send({ t: 'join', r: 'table-3931', n: 'A' });
  await waitFor(a, s => seated(s) === 1, 2000, '1/4');

  b = await client('tok-b');
  b.send({ t: 'join', r: 'table-3931', n: 'B' });
  await waitFor(a, s => seated(s) === 2, 800, 'A sees 2/4');
  await waitFor(b, s => seated(s) === 2, 800, 'B sees 2/4');

  c = await client('tok-c');
  c.send({ t: 'join', r: 'table-3931', n: 'C' });
  await waitFor(a, s => seated(s) === 3, 800, 'A sees 3/4');
  await waitFor(b, s => seated(s) === 3, 800, 'B sees 3/4');

  d = await client('tok-d');
  d.send({ t: 'join', r: 'table-3931', n: 'D' });
  await waitFor(a, s => seated(s) === 4, 800, 'A sees 4/4');
  await waitFor(b, s => seated(s) === 4, 800, 'B sees 4/4');
  await waitFor(c, s => seated(s) === 4, 800, 'C sees 4/4');

  a.send({ t: 'in', k: 'rd', on: 1 });
  await waitFor(b, s => readyN(s) === 1, 800, 'B sees ready 1');
  b.send({ t: 'in', k: 'rd', on: 1 });
  await waitFor(a, s => readyN(s) === 2, 800, 'A sees ready 2');

  d.send({ t: 'leave' });
  await waitFor(a, s => seated(s) === 3, 800, 'leave 3/4');
  await waitFor(b, s => seated(s) === 3, 800, 'B leave 3/4');
  await waitFor(c, s => seated(s) === 3, 800, 'C leave 3/4');

  a.send({ t: 'in', k: 'ab', i: -1 });
  await waitFor(b, s => seated(s) === 4, 800, 'bot 4/4');
  const botSeat = a.last.g.seats.findIndex(id => typeof id === 'string' && /^bot/.test(id));
  assert.ok(botSeat >= 0, '應有電腦座位');
  a.send({ t: 'in', k: 'ab', i: botSeat });
  await waitFor(b, s => seated(s) === 3, 800, 'remove bot 3/4');
  await waitFor(c, s => seated(s) === 3, 800, 'C remove bot 3/4');

  console.log('seat live ok');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  a?.w.close(); b?.w.close(); c?.w.close(); d?.w.close();
  sv.kill();
}
