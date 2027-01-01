// 牌河：維持甩牌散落，停穩後若疊住、側躺或蓋牌，就近擺平；位置保持自然、不是格子
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';

const X = await loadEngine();
const walls = [0, 1, 2, 3].flatMap(s => X.wallTilesForSeat(s));

function riverTiles(P, ids) {
  return ids.map(i => X.discardFromPose(P, i));
}

function assertReadableRiver(P, ids, label) {
  assert.ok(ids.length >= 6, label + ' 應有足夠棄牌');
  const tiles = riverTiles(P, ids);
  for (const t of tiles) {
    assert.ok(t.p[1] > 0.72 && t.p[1] < 1.35, label + ' 棄牌應平放，實際 y=' + t.p[1].toFixed(3));
    assert.ok(X.discardFaceUp(P, t.i) > 0.96, label + ' 棄牌應正面朝上');
    assert.ok(Math.abs(t.p[0]) <= X.WALL_RIVER_STAY + 0.05 && Math.abs(t.p[2]) <= X.WALL_RIVER_STAY + 0.05, label + ' 棄牌應留在中間方塊');
  }
  assert.equal(X.layoutHits(tiles).length, 0, label + ' 棄牌不可互相重疊');
  let wallHits = 0;
  for (const t of tiles) for (const w of walls) if (X.layoutHits([t, w]).length) wallHits++;
  assert.equal(wallHits, 0, label + ' 棄牌不可插入牌牆');
}

function assertVaried(P, ids, label) {
  const tiles = riverTiles(P, ids);
  const xs = tiles.map(t => t.p[0]), zs = tiles.map(t => t.p[2]);
  const uniqX = new Set(xs.map(v => v.toFixed(1))).size;
  const uniqZ = new Set(zs.map(v => v.toFixed(1))).size;
  assert.ok(uniqX >= Math.min(6, ids.length - 1), label + ' x 位置應分散，不是固定欄');
  assert.ok(uniqZ >= Math.min(6, ids.length - 1), label + ' z 位置應分散，不是固定列');

  const nn = tiles.map((t, i) => {
    let best = Infinity;
    for (let j = 0; j < tiles.length; j++) if (j !== i) best = Math.min(best, Math.hypot(t.p[0] - tiles[j].p[0], t.p[2] - tiles[j].p[2]));
    return best;
  });
  const mean = nn.reduce((a, b) => a + b, 0) / nn.length;
  const variance = nn.reduce((a, b) => a + (b - mean) ** 2, 0) / nn.length;
  assert.ok(variance > 0.04, label + ' 鄰距應有變化，不是等距格子，variance=' + variance.toFixed(3));

  const yaws = tiles.map(t => X.discardYawFromQ(t.q));
  const uniqYaw = new Set(yaws.map(y => y.toFixed(2))).size;
  assert.ok(uniqYaw >= 3, label + ' 轉角應有變化，不是全部同一方向，uniqYaw=' + uniqYaw);

  const pitch = 2.74;
  const onGrid = tiles.filter(t => {
    const rx = Math.abs(t.p[0] / pitch - Math.round(t.p[0] / pitch));
    const rz = Math.abs(t.p[2] / pitch - Math.round(t.p[2] / pitch));
    return rx < 0.04 && rz < 0.04;
  }).length;
  assert.ok(onGrid < tiles.length * 0.45, label + ' 位置不應排成格子，onGrid=' + onGrid);
}

function applySettle(P, ids) {
  for (let pass = 0; pass < 8; pass++) {
    let moved = 0;
    for (const i of ids) {
      const pose = X.settleDiscardPose(P, i, ids, walls, X.WALL_RIVER, X.WALL_RIVER_STAY);
      if (!pose) continue;
      const o = i * 7;
      P[o] = pose.p[0]; P[o + 1] = pose.p[1]; P[o + 2] = pose.p[2];
      P[o + 3] = pose.q[0]; P[o + 4] = pose.q[1]; P[o + 5] = pose.q[2]; P[o + 6] = pose.q[3];
      moved++;
    }
    if (!moved) return;
  }
}

{
  const P = new Float32Array(144 * 7);
  const ids = [0, 1, 2, 3, 4, 5];
  const qy = X.qy;
  const side = [Math.SQRT1_2, 0, 0, Math.SQRT1_2];
  const down = [0, 0, 1, 0];
  P.set([0.2, 1.0, 0.1, ...qy(0.37)], 0);
  P.set([0.4, 1.0, 0.2, ...qy(-0.51)], 7);
  P.set([3.1, 1.35, -2.4, ...side], 14);
  P.set([-2.8, 1.0, 2.2, ...down], 21);
  P.set([1.6, 2.9, 1.5, ...qy(0.22)], 28);
  P.set([8.8, 1.0, -7.4, ...qy(1.17)], 35);
  applySettle(P, ids);
  assertReadableRiver(P, ids, '壞姿勢修正');
}

{
  const sim = X.makeSim(X.R);
  const P = X.freshLayout();
  sim.load(P);
  for (let s = 0; s < 4; s++) for (let j = 0; j < 18; j++) for (const up of [0, 1]) {
    const i = s * 36 + j * 2 + up, pose = X.wallPose(s, j, up);
    P.set([pose.p[0], pose.p[1], pose.p[2], pose.q[0], pose.q[1], pose.q[2], pose.q[3]], i * 7);
  }
  sim.load(P);
  const ids = Array.from({ length: 28 }, (_, n) => n);
  sim.table();
  ids.forEach((i, n) => {
    const s = n % 4;
    const yaw = s * Math.PI / 2 + ((n % 7) - 3) * 0.11;
    const [x, , z] = X.spot(s, ((n % 5) - 2) * 1.4, X.WALL_RIVER);
    const v = 22 + (n % 6) * 5;
    const dir = [Math.sin(s * Math.PI / 2), Math.cos(s * Math.PI / 2)];
    sim.toss(i, x, z, yaw, -dir[0] * v, -dir[1] * v);
  });
  for (let k = 0; k < 180; k++) sim.step(1 / 60);
  sim.read(P);
  applySettle(P, ids);
  assertReadableRiver(P, ids, '物理甩牌');
  assertVaried(P, ids, '物理甩牌');
}

{
  const clock = { t: 1_700_000_000_000 };
  const table = new Table(X, '7373', { fast: true, now: () => clock.t });
  const host = { id: 'host', token: 'th', ws: { readyState: 1 } };
  table.join(host, '房主');
  table.intent(host.id, { k: 'ab', i: -1 });
  table.intent(host.id, { k: 'ab', i: -1 });
  table.intent(host.id, { k: 'ab', i: -1 });
  const step = (n = 1) => { for (let i = 0; i < n; i++) { clock.t += 25; table.tick(1 / 40); } };
  table.intent(host.id, { k: 'rd' });
  for (let n = 0; n < 30000 && table.G.ph !== 13; n++) {
    if ([0, 10, 2, 14].includes(table.G.ph) && table.rdOf(host.id) !== table.G.k) table.intent(host.id, { k: 'rd' });
    if (table.G.ph === 6 || table.G.ph === 2) {
      table.intent(host.id, { k: 'h', h: [[12 * Math.sin(n / 3), 11 * Math.cos(n / 4), 0], [-9 * Math.cos(n / 5), 8 * Math.sin(n / 6), 0]] });
    }
    if (table.G.ph === 8) {
      const b = table.picker();
      if (b >= 0) {
        const w = [0, 1, 2, 3].find(x => !table.G.pk.includes(x));
        const uid = table.G.seats[b];
        if (uid === host.id) table.intent(uid, { k: 'pt', w });
      }
    }
    step();
  }
  assert.equal(table.G.ph, 13, '應進入打牌');
  for (let n = 0; n < 8000 && (table.E?.d?.length || 0) < 16 && table.G.ph === 13; n++) {
    const E = table.E;
    if (E && E.s === 'act' && table.G.seats[E.t] === host.id) {
      const tile = E.dr >= 0 ? E.dr : E.h[E.t][0];
      table.perform(E.t, 'd', tile);
    }
    step(3);
  }
  for (let n = 0; n < 360; n++) {
    step();
    const idsNow = table.E?.d || [];
    if (idsNow.length >= 12 && !Object.keys(table.loose).length && !table.sim.busy()) {
      const tiles = idsNow.map(i => X.discardFromPose(table.P, i));
      if (X.layoutHits(tiles).length === 0 && tiles.every(t => t.p[1] > 0.72 && t.p[1] < 1.35 && X.discardFaceUp(table.P, t.i) > 0.96)) break;
    }
  }
  const ids = (table.E?.d || []).slice();
  assert.ok(ids.length >= 12, '對局應打出多張牌，實際 ' + ids.length);
  assertReadableRiver(table.P, ids, '對局牌河');
  assertVaried(table.P, ids, '對局牌河');
}

console.log('discard river ok', { river: X.WALL_RIVER });
