// 準備：明確開關、連點不互斥、多人／電腦都能從等人、入座、洗牌、結算往下走
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';

const X = await loadEngine();
const PH = { look: 0, wash: 2, stir: 6, pick: 8, seated: 10, end: 14 };

function makeUsers(n, prefix) {
  return Array.from({ length: n }, (_, i) => ({ id: prefix + i, token: prefix + 't' + i, ws: { readyState: 1 } }));
}

function pickIfNeeded(table) {
  if (table.G.ph !== PH.pick) return;
  const b = table.picker();
  if (b < 0) return;
  const w = [0, 1, 2, 3].find(x => !table.G.pk.includes(x));
  table.intent(table.G.seats[b], { k: 'pt', w });
}

async function runTable(label, humans, bots) {
  let clock = 2_000_000 + humans * 1000 + bots * 100;
  const table = new Table(X, String(3000 + humans * 10 + bots), { fast: true, now: () => clock });
  const users = makeUsers(humans, label);
  users.forEach((u, i) => table.join(u, label + i));
  for (let i = 0; i < bots; i++) table.intent(users[0].id, { k: 'ab', i: -1 });
  const step = (n = 1) => { for (let i = 0; i < n; i++) { clock += 50; table.tick(1 / 20); } };
  const readyAll = (on = 1) => users.forEach(u => {
    const r = table.intent(u.id, { k: 'rd', on });
    assert.equal(r.ok, true, r.why || label + ' 準備失敗');
  });

  assert.equal(table.G.ph, PH.look, label + ' 應在等人');
  if (humans > 1) {
    assert.equal(table.intent(users[0].id, { k: 'rd', on: 1 }).ok, true);
    assert.equal(table.intent(users[0].id, { k: 'rd', on: 1 }).ok, true, '重複準備應保持開啟');
    assert.equal(table.rdOf(users[0].id), table.G.k, '連送 on:1 不可把準備關掉');
    assert.equal(table.G.ph, PH.look, '還有人沒準備時不該開始');
    table.intent(users[0].id, { k: 'rd', on: 0 });
    assert.equal(table.rdOf(users[0].id), 0);
  }

  readyAll(1);
  step(2);
  assert.notEqual(table.G.ph, PH.look, label + ' 全員準備後應開始抽位流程');

  for (let n = 0; n < 1200 && table.G.ph !== PH.seated; n++) { pickIfNeeded(table); step(); }
  assert.equal(table.G.ph, PH.seated, label + ' 應完成抽位');
  readyAll(1);
  step(2);
  for (let n = 0; n < 500 && table.G.ph !== PH.wash; n++) step();
  assert.equal(table.G.ph, PH.wash, label + ' 入座準備後應進入洗牌');

  readyAll(1);
  step(2);
  for (let n = 0; n < 800 && table.G.ph === PH.wash; n++) step();
  assert.notEqual(table.G.ph, PH.wash, label + ' 洗牌準備後應離開洗牌');

  for (let n = 0; n < 2500 && table.G.ph !== PH.end; n++) {
    if (table.G.ph === PH.pick) pickIfNeeded(table);
    step();
  }
  if (table.G.ph === PH.end) {
    readyAll(1);
    step(3);
    assert.notEqual(table.G.ph, PH.end, label + ' 結算準備後應進入下一局');
  }
  return table;
}

await runTable('a', 1, 3);
await runTable('b', 2, 2);
await runTable('c', 4, 0);

{
  let clock = 3_500_000;
  const table = new Table(X, '3999', { fast: true, now: () => clock });
  const users = makeUsers(2, 'g');
  users.forEach((u, i) => table.join(u, 'G' + i));
  table.intent(users[0].id, { k: 'ab', i: -1 });
  table.intent(users[0].id, { k: 'ab', i: -1 });
  table.intent(users[0].id, { k: 'rd', on: 1 });
  table.leave(users[1].id, false);
  clock += 50; table.tick(1 / 20);
  assert.notEqual(table.G.ph, PH.look, '另一人斷線且已暫離時，留下的人準備應能開始');
}

const PORT = 3922;
const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
  env: { ...process.env, PORT, GRACE: 800, AWAY: 200, MJ_FAST: '1' }
});
sv.stderr.on('data', d => process.stderr.write(d));
const nap = ms => new Promise(r => setTimeout(r, ms));

function client(token) {
  return new Promise((ok, bad) => {
    const w = new WebSocket(`ws://localhost:${PORT}/ws`);
    const c = { w, send: m => w.readyState === 1 && w.send(JSON.stringify(m)), last: null, deny: [] };
    w.on('error', bad);
    w.on('open', () => c.send({ t: 'hello', token }));
    w.on('message', d => {
      if (typeof d !== 'string' && d[0] !== 0x7b) return;
      const m = JSON.parse(d);
      if (m.t === 'hi') { Object.assign(c, m); ok(c); }
      else if (m.t === 'st') c.last = m;
      else if (m.t === 'no') c.deny.push(m);
    });
  });
}

async function waitFor(c, pred, ms = 20000, label = 'state') {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (c.last && pred(c.last)) return c.last; await nap(40); }
  throw new Error('timeout ' + label + ' ph=' + c.last?.g?.ph);
}

let a, b;
try {
  await nap(800);
  a = await client(); b = await client();
  a.send({ t: 'join', r: 'table-3922', n: 'A' });
  b.send({ t: 'join', r: 'table-3922', n: 'B' });
  await waitFor(a, s => s.g.seats.filter(Boolean).length === 2, 8000, 'seat 2');
  a.send({ t: 'in', k: 'ab', i: -1 });
  a.send({ t: 'in', k: 'ab', i: -1 });
  await waitFor(a, s => s.g.seats.filter(Boolean).length === 4, 8000, 'seat 4');

  a.send({ t: 'in', k: 'rd', on: 1 });
  a.send({ t: 'in', k: 'rd', on: 1 });
  await waitFor(a, s => s.g.ready?.[s.seat] === true, 4000, 'A ready stays on');
  b.send({ t: 'in', k: 'rd', on: 1 });
  await waitFor(a, s => s.g.ph === 5 || s.g.ph === 6, 8000, 'start after ready');

  for (let n = 0; n < 80 && a.last?.g?.ph !== 10; n++) {
    const s = a.last;
    if (s?.g?.ph === 8) {
      const picker = (() => { for (let k = 0; k < 4; k++) { const seat = ((s.g.po || 0) + k) % 4; if (s.g.pk[seat] < 0 && s.g.seats[seat]) return seat; } return -1; })();
      const c = [a, b].find(x => x.last?.seat === picker);
      if (c) {
        const w = [0, 1, 2, 3].find(w => !c.last.g.pk.includes(w));
        c.send({ t: 'in', k: 'pt', w });
      }
    }
    await nap(50);
  }
  await waitFor(a, s => s.g.ph === 10, 15000, 'seated');
  a.send({ t: 'in', k: 'rd', on: 1 });
  b.send({ t: 'in', k: 'rd', on: 1 });
  await waitFor(a, s => s.g.ph === 1 || s.g.ph === 2, 8000, 'wash after seated ready');
  await waitFor(a, s => s.g.ph === 2, 8000, 'wash');

  for (let i = 0; i < 40; i++) a.send({ t: 'in', k: 'h', h: [[4, 3, 0]] });
  a.send({ t: 'in', k: 'rd', on: 1 });
  b.send({ t: 'in', k: 'rd', on: 1 });
  await waitFor(a, s => s.g.ph === 3 || s.hash, 12000, 'build after wash ready');
  console.log('ready flow ok');
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  a?.w.close(); b?.w.close();
  sv.kill();
}
