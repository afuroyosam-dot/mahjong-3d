// 二進位差分牌位同步、防作弊代號、洗牌桌緣回彈
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';
import { encodeKeyframe, encodeDelta, decodePose, poseMoved } from '../src/pose.js';

const X = await loadEngine();

{
  const slots = [];
  for (let i = 0; i < 144; i++) slots.push({ id: 1000 + i, p: [i * 0.1, 1, -i * 0.05, 0, 0, 0, 1], k: i < 3 ? i : undefined });
  const key = encodeKeyframe(slots, 7, 2, 0);
  const decoded = decodePose(key);
  assert.equal(decoded.key, true);
  assert.equal(decoded.slots.length, 144);
  assert.equal(decoded.slots[5].id, 1005);
  assert.ok(Math.abs(decoded.slots[5].p[0] - 0.5) < 0.02);
  const delta = encodeDelta([{ slot: 5, p: [1.25, 1.1, -2.5, 0, 0.1, 0, 0.995] }, { slot: 9, o: 1 }], 8, 2, 0);
  const d = decodePose(delta);
  assert.equal(d.key, false);
  assert.equal(d.changes.length, 2);
  assert.equal(d.changes[0].slot, 5);
  assert.ok(delta.byteLength < key.byteLength / 4, '差分幀應明顯小於關鍵幀');
  const P = new Float32Array(144 * 7);
  P.set([0, 1, 0, 0, 0, 0, 1], 0);
  const last = new Int16Array(144 * 7);
  assert.equal(poseMoved(P, 0, null), true);
}

{
  const table = new Table(X, '4242', { fast: true });
  const users = [0, 1, 2, 3].map(i => ({ id: 'p' + i, token: 't' + i, ws: { readyState: 1 } }));
  users.forEach((u, i) => table.join(u, 'P' + i));
  table.G.ph = 2;
  table.sim.release();
  table.sim.setEdgePush(true);
  table.sim.read(table.P);
  table.prepareFog();
  const json = JSON.stringify(table.snapshot(users[0].id)).length;
  const bins = table.binaryPoses();
  const key = bins.get(users[0].id);
  const decoded = decodePose(key);
  assert.equal(decoded.key, true, '第一幀應為關鍵幀');
  assert.equal(decoded.slots.length, 144);
  const ids = new Set(decoded.slots.map(s => s.id));
  assert.equal(ids.size, 144);
  for (const s of decoded.slots) {
    const real = table.fog.of(s.id);
    assert.ok(real >= 0, '關鍵幀只能出現臨時代號');
    if (s.p && X.upY(table.P, real) <= -0.25) assert.equal(s.k, undefined, '蓋牌不該帶牌面');
  }
  for (let i = 0; i < 144; i++) table.P[i * 7] += 0.2;
  table.sim.load(table.P); table.sim.release(); table.sim.setEdgePush(true);
  for (let n = 0; n < 4; n++) table.tick(1 / 20);
  table.prepareFog();
  const bins2 = table.binaryPoses();
  const second = decodePose(bins2.get(users[0].id));
  assert.ok(second, '應能解第二幀');
  const payload = second.key ? bins2.get(users[0].id).byteLength : bins2.get(users[0].id).byteLength;
  assert.ok(payload < json * 0.55, `二進位幀應明顯小於 JSON 快照 ${payload} vs ${json}`);
  const lite = table.snapshot(users[0].id, table._hide, true);
  assert.equal(lite.tiles, undefined);
  assert.equal(lite.bin, 1);
  assert.ok(lite.g);
}

{
  const s = X.makeSim(X.R), P = X.freshLayout();
  s.load(P); s.release(); s.setEdgePush(true);
  const i = 0;
  for (let j = 1; j < 144; j++) { s.B[j].setBodyType(X.R.RigidBodyType.Fixed, true); s.B[j].setTranslation({ x: 0, y: -20, z: 0 }, true); }
  s.B[i].setTranslation({ x: 33.2, y: 1.0, z: 0 }, true);
  s.B[i].setLinvel({ x: 0, y: 0, z: 0 }, true);
  const x0 = s.B[i].translation().x;
  for (let n = 0; n < 36; n++) s.step(1 / 40);
  const x1 = s.B[i].translation().x;
  assert.ok(x1 < x0 - 0.4, `洗牌時靠緣的牌應被輕輕推回，${x0} -> ${x1}`);
  assert.ok(Math.abs(x1) < 36, '回彈後仍應在桌上');

  s.setEdgePush(false);
  s.B[i].setTranslation({ x: 33.2, y: 1.0, z: 0 }, true);
  s.B[i].setLinvel({ x: 0, y: 0, z: 0 }, true);
  const y0 = s.B[i].translation().x;
  for (let n = 0; n < 36; n++) s.step(1 / 40);
  const y1 = s.B[i].translation().x;
  assert.ok(Math.abs(y1 - y0) < 0.35, `關閉回彈後牌不該被推回，${y0} -> ${y1}`);
}

const PORT = 3922;
const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
  env: { ...process.env, PORT, GRACE: 800, AWAY: 200, MJ_FAST: '1' }
});
sv.stderr.on('data', d => process.stderr.write(d));
const nap = ms => new Promise(r => setTimeout(r, ms));

function client() {
  return new Promise((ok, bad) => {
    const w = new WebSocket(`ws://localhost:${PORT}/ws`);
    const c = { w, send: m => w.readyState === 1 && w.send(JSON.stringify(m)), last: null, bin: 0, keys: 0, deltas: 0 };
    w.on('error', bad);
    w.on('open', () => c.send({ t: 'hello' }));
    w.on('message', d => {
      if (typeof d !== 'string' && d[0] !== 0x7b) {
        c.bin++;
        const f = decodePose(d);
        if (f?.key) c.keys++; else if (f) c.deltas++;
        return;
      }
      const m = JSON.parse(d);
      if (m.t === 'hi') { Object.assign(c, m); ok(c); }
      else if (m.t === 'st') c.last = m;
    });
  });
}

async function waitFor(c, pred, ms = 20000, label = 'state') {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (c.last && pred(c.last)) return c.last; await nap(40); }
  throw new Error('timeout ' + label + ' ph=' + c.last?.g?.ph);
}

try {
  await nap(900);
  const cs = [];
  for (let i = 0; i < 4; i++) cs.push(await client());
  for (let i = 0; i < 4; i++) cs[i].send({ t: 'join', r: 'table-1357', n: 'B' + i });
  await waitFor(cs[0], s => s.g.seats.filter(Boolean).length === 4, 8000, 'seat');
  for (const c of cs) c.send({ t: 'in', k: 'rd' });
  await waitFor(cs[0], s => s.g.ph === 6 || s.g.ph === 5, 10000, 'stir');
  await waitFor(cs[0], s => s.g.ph === 8 || s.g.ph === 11, 15000, 'pick');
  for (let n = 0; n < 40; n++) {
    const s = cs[0].last; if (s.g.ph !== 8) break;
    const picker = (() => { for (let k = 0; k < 4; k++) { const seat = ((s.g.po || 0) + k) % 4; if (s.g.pk[seat] < 0 && s.g.seats[seat]) return seat; } return -1; })();
    const c = cs.find(x => x.last?.seat === picker);
    if (c) { const w = [0, 1, 2, 3].find(w => !c.last.g.pk.includes(w)); c.send({ t: 'in', k: 'pt', w }); }
    await nap(80);
  }
  await waitFor(cs[0], s => s.g.ph === 10, 15000, 'seated');
  for (const c of cs) c.send({ t: 'in', k: 'rd' });
  await waitFor(cs[0], s => s.g.ph === 2, 15000, 'wash');
  const before = cs[0].bin;
  for (let f = 0; f < 18; f++) {
    for (let i = 0; i < 4; i++) cs[i].send({ t: 'in', k: 'h', h: [[12 * Math.sin(f / 3 + i), 11 * Math.cos(f / 4 + i), 0]] });
    await nap(40);
  }
  await nap(200);
  assert.ok(cs[0].bin > before, '洗牌時應收到二進位牌位幀');
  assert.ok(cs[0].keys >= 1, '應收到關鍵幀');
  assert.ok(cs[0].last?.g?.ph === 2 || cs[0].last?.g, 'JSON 狀態仍應更新 HUD');
  for (const c of cs) c.send({ t: 'in', k: 'rd' });
  await waitFor(cs[0], s => s.g.ph === 3 || s.hash, 15000, 'build');
  await waitFor(cs[0], s => !!s.hash, 20000, 'hash');
  await waitFor(cs[0], s => s.g.ph === 13 && s.view, 40000, 'play');
  console.log('pose-sync ok', 'bin', cs[0].bin, 'keys', cs[0].keys, 'deltas', cs[0].deltas);
  for (const c of cs) c.w.close();
} finally { sv.kill(); }
