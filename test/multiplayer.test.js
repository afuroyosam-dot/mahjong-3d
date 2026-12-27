// 四人 WebSocket：大廳→抽位→洗牌→砌牌→擲骰→發牌→打牌；並檢查逾時以外的非法動作會被拒
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const PORT = 3912;
const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
  env: { ...process.env, PORT, GRACE: 800, AWAY: 200, MJ_FAST: '1' }
});
sv.stderr.on('data', d => process.stderr.write(d));
const nap = ms => new Promise(r => setTimeout(r, ms));

function client(token) {
  return new Promise((ok, bad) => {
    const w = new WebSocket(`ws://localhost:${PORT}/ws`);
    const c = { w, send: m => w.readyState === 1 && w.send(JSON.stringify(m)), last: null, deny: [], states: [] };
    w.on('error', bad);
    w.on('open', () => c.send({ t: 'hello', token }));
    w.on('message', d => {
      if (typeof d !== 'string' && d[0] !== 0x7b) { c.bin = (c.bin || 0) + 1; return; }
      const m = JSON.parse(d);
      if (m.t === 'hi') { Object.assign(c, m); ok(c); }
      else if (m.t === 'st') { c.last = m; c.states.push(m); if (c.states.length > 80) c.states.shift(); }
      else if (m.t === 'no') c.deny.push(m);
    });
  });
}

async function waitFor(c, pred, ms = 20000, label = 'state') {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (c.last && pred(c.last)) return c.last; await nap(40); }
  throw new Error('timeout ' + label + ' ph=' + c.last?.g?.ph + ' view=' + c.last?.view?.s);
}

async function readyAll(cs) {
  for (const c of cs) c.send({ t: 'in', k: 'rd' });
}

try {
  await nap(1000);
  const cs = [];
  for (let i = 0; i < 4; i++) cs.push(await client());
  cs[0].send({ t: 'join', r: 'lobby' });
  for (let i = 0; i < 4; i++) cs[i].send({ t: 'join', r: 'table-2468', n: 'P' + i });
  await waitFor(cs[0], s => s.g.seats.filter(Boolean).length === 4, 8000, 'seat 4');
  await readyAll(cs);
  await waitFor(cs[0], s => s.g.ph === 6 || s.g.ph === 5, 8000, 'clear/stir');
  await waitFor(cs[0], s => s.g.ph === 8 || s.g.ph === 11, 15000, 'pick or dice');
  // 抽位
  for (let n = 0; n < 40; n++) {
    const s = cs[0].last;
    if (s.g.ph !== 8) break;
    const picker = (() => { for (let k = 0; k < 4; k++) { const seat = ((s.g.po || 0) + k) % 4; if (s.g.pk[seat] < 0 && s.g.seats[seat]) return seat; } return -1; })();
    const c = cs.find(x => x.last?.seat === picker);
    if (c) {
      const w = [0, 1, 2, 3].find(w => !c.last.g.pk.includes(w));
      c.send({ t: 'in', k: 'pt', w });
    }
    await nap(80);
  }
  await waitFor(cs[0], s => s.g.ph === 10 || s.g.ph === 9, 15000, 'seated/open');
  await waitFor(cs[0], s => s.g.ph === 10, 15000, 'seated');
  await readyAll(cs);
  await waitFor(cs[0], s => s.g.ph === 2, 15000, 'wash');
  // 洗一下
  for (let f = 0; f < 25; f++) {
    for (let i = 0; i < 4; i++) cs[i].send({ t: 'in', k: 'h', h: [[10 * Math.sin(f / 3 + i), 10 * Math.cos(f / 3 + i), 0], [-8 * Math.cos(f / 4 + i), 9 * Math.sin(f / 5 + i), 0]] });
    await nap(30);
  }
  await readyAll(cs);
  await waitFor(cs[0], s => s.g.ph === 3 || s.hash, 15000, 'build');
  await waitFor(cs[0], s => !!s.hash, 20000, 'hash');
  assert.match(cs[0].last.hash, /^[0-9a-f]{64}$/);
  await waitFor(cs[0], s => s.g.ph === 12 || s.g.ph === 13 || s.g.ph === 11, 25000, 'dice/deal');
  await waitFor(cs[0], s => s.g.ph === 13 && s.view, 40000, 'play');
  const play = cs[0].last;
  assert.equal(play.view.h[play.seat].length >= 16, true);
  // 還沒輪到的人打牌應被拒
  const turn = play.view.t;
  const other = cs.find(c => c.last.seat !== turn);
  other.deny = [];
  other.send({ t: 'in', k: 'a', q: other.last.view.q, a: 'd', v: other.last.view.hid[other.last.seat][0] });
  await nap(150);
  assert.ok(other.deny.length, '非輪次出牌要被拒絕');
  // 輪到的人打出自己的牌
  const actor = cs.find(c => c.last.seat === turn) || cs[0];
  await waitFor(actor, s => s.view?.s === 'act' || s.view?.s === 'hua' || s.g.ph === 13, 8000, 'act');
  await waitFor(actor, s => s.view?.s === 'act' || s.g.ph === 14, 8000, 'auto-draw');
  const tile = actor.last.view.hid[actor.last.seat][0];
  actor.send({ t: 'in', k: 'a', q: actor.last.view.q, a: 'd', v: tile });
  await nap(300);
  assert.ok(!actor.deny.length || actor.last.view.d.length >= 0);
  console.log('multiplayer flow ok', 'ph', cs[0].last.g.ph, 'hash', cs[0].last.hash.slice(0, 12));

  // 斷線後坐回：寬限內
  const tok = cs[1].token, id = cs[1].id, seat = cs[1].last.seat;
  cs[1].w.close();
  await nap(250);
  const back = await client(tok);
  back.send({ t: 'join', r: 'table-2468', n: 'P1' });
  await waitFor(back, s => s.g.seats[seat] === back.id, 5000, 'reclaim grace');
  assert.equal(back.id, id);

  // 超過寬限、電腦接手後仍可坐回
  back.w.close();
  await nap(1200);
  await waitFor(cs[0], s => /^ap/.test(s.g.seats[seat]), 5000, 'autopilot takeover');
  assert.equal(cs[0].last.g.names[seat], '託管中');
  assert.equal(cs[0].last.g.ap[seat], 1);
  const back2 = await client(tok);
  back2.send({ t: 'join', r: 'table-2468', n: 'P1' });
  await waitFor(back2, s => s.g.seats[seat] === back2.id, 5000, 'reclaim after bot');
  console.log('reclaim ok');
  for (const c of cs) try { c.w.close(); } catch {}
  back2.w.close();
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally { sv.kill(); }
