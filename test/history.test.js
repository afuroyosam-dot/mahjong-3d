// 牌桌紀錄、洗牌回放關鍵幀、局中不可洩漏回放
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';
import {
  makeHistory, startRoundCapture, captureKeyframe, finishRound, publicArchive,
  publicReplay, canRevealRound, unpackFrames, leakScan, endRoomHistory
} from '../src/history.js';

const X = await loadEngine();
const PH = { look: 0, wash: 2, pick: 8, seated: 10, play: 13, end: 14 };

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

async function runTo(table, users, pred, max = 4000) {
  let clock = table._clock;
  const step = () => { clock.t += 50; table.tick(1 / 20); };
  const readyAll = () => users.forEach(u => table.intent(u.id, { k: 'rd', on: 1 }));
  for (let n = 0; n < max && !pred(table); n++) {
    pickIfNeeded(table);
    if ([0, 10, 2, 14].includes(table.G.ph)) readyAll();
    step();
  }
  clock.t = clock.t;
  return table;
}

{
  const hist = makeHistory();
  const P = X.freshLayout();
  startRoundCapture(hist, { i: 1, now: 0, names: ['A', 'B', 'C', 'D'], wind: 0, dealer: 0 });
  for (let t = 0; t < 20; t++) {
    P[0] = t * 0.4;
    captureKeyframe(hist, P, 2, t * 80);
  }
  assert.ok(hist.live.frames.length >= 8, '洗牌應錄到關鍵幀');
  assert.equal(canRevealRound(hist, 1, false), false, '局中不可公開回放');
  const mid = publicArchive(hist, false);
  assert.equal(mid.rounds.length, 0);
  assert.equal(leakScan(mid).hasBlob, false);
  const E = {
    r: { k: 'hu', w: [{ s: 0, f: -1, id: 0, l: [['自摸', 1]], n: 1, p: [60, -20, -20, -20], dt: 0 }] },
    h: [[0, 1, 2, 3], [4], [8], [12]],
    f: [[], [], [], []],
    m: [[], [], [], []]
  };
  const G = { m: { sc: [60, -20, -20, -20] } };
  finishRound(hist, { E, G, names: ['A', 'B', 'C', 'D'], kindOf: X.kindOf, now: 2000 });
  assert.equal(hist.rounds.length, 1);
  assert.equal(hist.rounds[0].outcome, 'zimo');
  assert.equal(hist.stats[0].zimo, 1);
  assert.equal(canRevealRound(hist, 1, false), true);
  const frames = unpackFrames(hist.rounds[0].packed);
  assert.equal(frames.length, hist.rounds[0].frames.length);
  const replay = publicReplay(hist.rounds[0]);
  assert.equal(replay.kinds.length, 144);
  endRoomHistory(hist, 'complete', 3000);
  const arch = publicArchive(hist, true);
  assert.equal(arch.ended, 1);
  assert.equal(arch.standings[0].name, 'A');
}

{
  let t = 4_000_000;
  const clock = { t };
  const table = new Table(X, '3881', { fast: true, now: () => clock.t });
  table._clock = clock;
  const users = makeUsers(1, 'h');
  table.join(users[0], '阿明');
  for (let i = 0; i < 3; i++) table.intent(users[0].id, { k: 'ab', i: -1 });
  await runTo(table, users, tb => tb.G.ph === PH.wash, 2000);
  assert.equal(table.G.ph, PH.wash, '應進入洗牌');
  for (let n = 0; n < 12; n++) { clock.t += 50; table.tick(1 / 20); }
  assert.ok(table.hist.live?.frames.length >= 1, '洗牌過程應錄關鍵幀');
  const snap = table.snapshot(users[0].id);
  const dumped = JSON.stringify(snap);
  assert.equal(dumped.includes('"blob"'), false, '局中快照不可含回放資料');
  assert.equal(dumped.includes('"kinds"'), false, '局中快照不可含全部牌面');
  assert.equal(table.replayPayload(1).ok, false, '局中不可取回放');
  const liveArch = table.archivePayload();
  assert.equal(liveArch.rounds.length, 0, '局中總結不可含未結束的局');
  assert.equal((snap.hist.ready || []).length, 0);
  assert.equal((snap.hist.rounds || []).length, 0, '局中快照不可含未結束局的分數差');
  assert.ok(Array.isArray(snap.hist.stats) && snap.hist.stats.length === 4);

  await runTo(table, users, tb => tb.G.ph === PH.end, 5000);
  assert.equal(table.G.ph, PH.end, '應打完第一局');
  assert.equal(table.hist.rounds.length, 1, '應寫入第一局紀錄');
  const rec = table.hist.rounds[0];
  assert.ok(rec.outcome === 'hu' || rec.outcome === 'zimo' || rec.outcome === 'draw' || rec.outcome === 'multi');
  assert.equal(rec.scores.length, 4);
  assert.ok(rec.packed.n >= 1, '結束後應有回放幀');
  assert.equal(rec.kinds.length, 144);
  assert.ok(rec.dealt[0].length >= 16, '應記下發到各家的牌');
  assert.equal(table.replayPayload(1).ok, true, '該局結束後可以看回放');
  const after = table.snapshot(users[0].id);
  assert.equal(JSON.stringify(after).includes('"blob"'), false, '快照仍不直接塞回放，改走專用接口');
  assert.deepEqual(after.hist.ready, [1]);
  assert.equal(after.hist.rounds.length, 1, '局末快照應帶該局正負點數');
  assert.deepEqual(after.hist.rounds[0].deltas, rec.deltas);
  assert.equal(after.hist.stats[0].win + after.hist.stats[1].win + after.hist.stats[2].win + after.hist.stats[3].win >= 0, true);
  assert.equal(leakScan(after.hist).hasKinds, false);
  assert.equal(leakScan(after.hist).hasBlob, false);

  const host = users[0].id;
  assert.equal(table.intent(host, { k: 'endroom' }).ok, true);
  assert.equal(table.roomEnded, true);
  const arch = table.archivePayload();
  assert.equal(arch.ended, 1);
  assert.equal(arch.rounds.length, 1);
  assert.equal(arch.standings.length, 4);
  assert.equal(table.replayPayload(1).ok, true);
}

{
  let t = 5_000_000;
  const clock = { t };
  const table = new Table(X, '3882', { fast: true, now: () => clock.t });
  table._clock = clock;
  const users = makeUsers(1, 'm');
  table.join(users[0], '局中');
  for (let i = 0; i < 3; i++) table.intent(users[0].id, { k: 'ab', i: -1 });
  await runTo(table, users, tb => tb.G.ph === PH.wash, 2000);
  for (let n = 0; n < 8; n++) { clock.t += 50; table.tick(1 / 20); }
  assert.equal(table.replayPayload(1).ok, false);
  table.intent(users[0].id, { k: 'endroom' });
  assert.equal(table.roomEnded, true);
  assert.equal(table.replayPayload(1).ok, true, '房間結束後可看未打完那局的洗牌軌跡');
  assert.ok(table.hist.rounds[0].frames.length >= 1);
}

const PORT = 3944;
const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
  env: { ...process.env, PORT, MJ_FAST: '1' }
});
sv.stderr.on('data', d => process.stderr.write(d));
const nap = ms => new Promise(r => setTimeout(r, ms));
try {
  await nap(900);
  const miss = await fetch(`http://127.0.0.1:${PORT}/api/archive/0000`);
  assert.equal(miss.status, 404);
  const { default: WebSocket } = await import('ws');
  const client = () => new Promise((ok, bad) => {
    const w = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    const c = { w, send: m => w.send(JSON.stringify(m)), last: null };
    w.on('error', bad);
    w.on('open', () => c.send({ t: 'hello' }));
    w.on('message', d => {
      if (typeof d !== 'string' && d[0] !== 0x7b) return;
      const m = JSON.parse(d);
      if (m.t === 'hi') { Object.assign(c, m); ok(c); }
      else if (m.t === 'st') c.last = m;
    });
  });
  const a = await client();
  a.send({ t: 'join', r: 'table-3883', n: '測' });
  await nap(200);
  a.send({ t: 'in', k: 'ab', i: -1 });
  a.send({ t: 'in', k: 'ab', i: -1 });
  a.send({ t: 'in', k: 'ab', i: -1 });
  await nap(150);
  a.send({ t: 'in', k: 'rd', on: 1 });
  const t0 = Date.now();
  while (Date.now() - t0 < 20000 && a.last?.g?.ph !== 2) {
    if (a.last?.g?.ph === 8) {
      const s = a.last, picker = (() => { for (let k = 0; k < 4; k++) { const seat = ((s.g.po || 0) + k) % 4; if (s.g.pk[seat] < 0 && s.g.seats[seat]) return seat; } return -1; })();
      if (picker === a.last.seat) {
        const w = [0, 1, 2, 3].find(x => !s.g.pk.includes(x));
        a.send({ t: 'in', k: 'pt', w });
      }
    }
    if ([0, 10, 2].includes(a.last?.g?.ph)) a.send({ t: 'in', k: 'rd', on: 1 });
    await nap(40);
  }
  assert.equal(a.last?.g?.ph, 2, '伺服器應進入洗牌');
  const mid = await fetch(`http://127.0.0.1:${PORT}/api/archive/3883/replay/1`);
  assert.equal(mid.status, 403, '局中 HTTP 不可拿回放');
  const midArch = await (await fetch(`http://127.0.0.1:${PORT}/api/archive/3883`)).json();
  assert.equal((midArch.rounds || []).length, 0);
  assert.equal(JSON.stringify(a.last).includes('"blob"'), false);
  a.send({ t: 'in', k: 'endroom' });
  await nap(200);
  const endArch = await (await fetch(`http://127.0.0.1:${PORT}/api/archive/3883`)).json();
  assert.equal(endArch.ended, 1);
  const endRep = await fetch(`http://127.0.0.1:${PORT}/api/archive/3883/replay/1`);
  assert.equal(endRep.status, 200);
  const body = await endRep.json();
  assert.ok(body.replay?.packed?.blob, '房間結束後應能下載回放');
  a.w.close();
} finally { sv.kill(); }

console.log('history ok');
