// 抽位：伺服器只給四張風牌的臨時代號，點中畫面上的牌後 {k:'pt'} 要寫進 G.pk
import assert from 'node:assert';
import fs from 'node:fs';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';

const app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
assert.match(app, /table\.view\?\.windIds\?\.\[w\]/);
assert.match(app, /instOf\.get\(id\)/);
assert.doesNotMatch(app, /shown\[i\*7\]-x/);

const X = await loadEngine();
const PH = { pick: 8 };
let clock = 6_000_000;
const table = new Table(X, '8648', { fast: true, now: () => clock });
const users = [0, 1, 2, 3].map(i => ({ id: 'w' + i, token: 'wtok' + i, ws: { readyState: 1 } }));
users.forEach((u, i) => table.join(u, '抽' + i));
for (const u of users) table.intent(u.id, { k: 'rd' });

const step = () => { clock += 50; table.tick(1 / 20); };
for (let n = 0; n < 800 && table.G.ph !== PH.pick; n++) step();
assert.equal(table.G.ph, PH.pick, '應進入抽位');

const seat = table.picker();
assert.ok(seat >= 0, '應有人正在抽位');
const uid = table.G.seats[seat];
const snap = table.snapshot(uid);
assert.equal(snap.g.ph, PH.pick);
assert.ok(Array.isArray(snap.view?.windIds) && snap.view.windIds.length === 4, '抽位畫面應帶四張風牌的臨時代號');
assert.equal(snap.view.h, undefined, '抽位不該送出打牌用的手牌視野');

const tiles = new Map((snap.tiles || []).map(t => [t.id, t]));
for (let w = 0; w < 4; w++) {
  const id = snap.view.windIds[w];
  assert.equal(table.fog.of(id), X.WINDS[w], '臨時代號應對回第 ' + w + ' 張風牌');
  const tile = tiles.get(id);
  assert.ok(tile, '風牌代號應出現在牌姿裡');
  assert.equal(tile.k, undefined, '抽位時風牌必須維持蓋牌');
  assert.ok(tile.p, '蓋著的風牌仍要有位置，才能點到');
  const real = X.WINDS[w];
  assert.ok(Math.hypot(tile.p[0] - table.P[real * 7], tile.p[2] - table.P[real * 7 + 2]) < 0.2, '代號位置應是這張風牌');
}

// 模擬客戶端：用臨時代號找到畫面上的牌，點它的位置，再送出抽位
const w = [0, 1, 2, 3].find(x => !table.G.pk.includes(x));
const id = snap.view.windIds[w];
const tile = tiles.get(id);
let best = -1, d = 7;
for (let i = 0; i < 4; i++) {
  const p = tiles.get(snap.view.windIds[i]).p;
  const k = Math.hypot(p[0] - tile.p[0], p[2] - tile.p[2]);
  if (k < d) { d = k; best = i; }
}
assert.equal(best, w, '點在風牌上應選中這張');
const before = table.G.pk[seat];
const res = table.intent(uid, { k: 'pt', w: best });
assert.equal(res.ok, true, res.why || '伺服器應接受抽位');
assert.equal(table.G.pk[seat], w, '抽中的風牌應寫進 G.pk');
assert.equal(before, -1);
console.log('wind pick ok', { seat, w, id });
