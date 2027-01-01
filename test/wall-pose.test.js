// 四面牌牆：左凸風車、逆時針 27°、共用牆位，且不碰手牌／牌河／桌緣；發牌摸牌順序不變
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { wallSlots } from '../src/fog.js';

const X = await loadEngine();

assert.equal(X.WS < 0, true, '風車應改為左凸');
assert.ok(Math.abs(X.WALL_YAW - 27 * Math.PI / 180) < 1e-12, '牌牆應逆時針轉 27°');

const walls = [0, 1, 2, 3].flatMap(s => X.wallTilesForSeat(s));
assert.equal(walls.length, 144);

{
  const bot = X.wallTilesForSeat(0).filter(t => !t.stack);
  const left = bot[0], right = bot[bot.length - 1];
  assert.ok(left.p[0] < right.p[0], '本家牆左端應在右側左方');
  const leftOut = Math.hypot(left.p[0], left.p[2]);
  const rightOut = Math.hypot(right.p[0], right.p[2]);
  assert.ok(left.p[0] < -20, '本家牆左端應凸出，實際 x=' + left.p[0].toFixed(2));
  assert.ok(leftOut > rightOut, '翻轉後應是左端比右端更靠外');
}

{
  for (let s = 0; s < 4; s++) {
    const a = X.wallPose(s, 0, 0), b = X.wallPose((s + 1) % 4, 0, 0);
    const rx = a.p[2], rz = -a.p[0];
    assert.ok(Math.hypot(rx - b.p[0], rz - b.p[2]) < 1e-9, '四面牆應保持 4 摺旋轉對稱');
  }
}

{
  const P = new Float32Array(144 * 7);
  for (const t of walls) P.set([...t.p, ...t.q], t.i * 7);
  const { slot, order } = wallSlots(X, P);
  assert.equal(new Set(order).size, 144);
  for (let s = 0; s < 4; s++) for (let j = 0; j < 18; j++) for (const up of [0, 1]) {
    const i = order[s * 36 + j * 2 + up];
    const pose = X.wallPose(s, j, up);
    assert.ok(Math.hypot(P[i * 7] - pose.p[0], P[i * 7 + 2] - pose.p[2]) < 1e-6, '槽位應回到同一共用牆位');
    assert.equal(slot[i].side, s);
    assert.equal(slot[i].j, j);
    assert.equal(slot[i].up, up);
  }
  for (let i = 0; i < 144; i++) {
    const pose = X.wallPose(slot[i].side, slot[i].j, slot[i].up);
    const [x, y, z] = X.wallPoseOf({ side: slot[i].side, j: slot[i].j, up: slot[i].up });
    assert.ok(Math.hypot(x - pose.p[0], z - pose.p[2]) < 1e-9, 'wallPoseOf 與 wallPose 必須同一來源');
    assert.ok(Math.abs(y - pose.p[1]) < 1e-9);
  }
  const scatter = X.freshLayout();
  const plan = X.wallPlan(scatter);
  const sides = [0, 0, 0, 0];
  for (let i = 0; i < 144; i++) {
    assert.ok(plan[i], '每張牌都要分到牆位');
    sides[plan[i].side]++;
    const [x, y, z, q] = X.wallPoseOf(plan[i]);
    const expect = X.wallPose(plan[i].side, plan[i].j, plan[i].up);
    assert.ok(Math.hypot(x - expect.p[0], z - expect.p[2]) < 1e-9);
    assert.deepEqual(q, expect.q);
  }
  assert.deepEqual(sides, [36, 36, 36, 36]);
}

{
  let maxAbs = 0;
  for (const t of walls) {
    const box = X.tileObb ? null : t;
    void box;
    maxAbs = Math.max(maxAbs, Math.abs(t.p[0]), Math.abs(t.p[2]));
    assert.ok(Math.abs(t.p[0]) < X.HALF - 1 && Math.abs(t.p[2]) < X.HALF - 1, '牌牆中心應在桌內');
  }
  const hits = X.layoutHits(walls);
  assert.equal(hits.length, 0, '四面牆彼此不可插入 ' + hits.length);
  assert.ok(maxAbs < 32.2, '牆端不可伸進手牌列，實際 ' + maxAbs.toFixed(2));
}

function fakeE({ nHand, nMeld, meldN, nFlower, drawn, seat = 0 }) {
  const h = [[], [], [], []], f = [[], [], [], []], m = [[], [], [], []];
  h[seat] = Array.from({ length: nHand + (drawn ? 1 : 0) }, (_, i) => i);
  f[seat] = Array.from({ length: nFlower }, (_, i) => 100 + i);
  m[seat] = Array.from({ length: nMeld }, (_, mi) => ({ t: meldN === 4 ? 'k' : 'p', i: Array.from({ length: meldN }, (_, k) => 200 + mi * 4 + k) }));
  return { h, f, m, t: seat, dr: drawn ? nHand : -1, s: drawn ? 'act' : 'wait', r: null };
}

{
  let wallHits = 0;
  for (const seat of [0, 1, 2, 3]) {
    for (const cs of [
      { nHand: 16, nMeld: 0, meldN: 3, nFlower: 0, drawn: 1 },
      { nHand: 16, nMeld: 0, meldN: 3, nFlower: 8, drawn: 1 },
      { nHand: 4, nMeld: 4, meldN: 3, nFlower: 8, drawn: 1 },
      { nHand: 1, nMeld: 5, meldN: 4, nFlower: 8, drawn: 1 }
    ]) {
      const tiles = X.layoutRow(fakeE({ ...cs, seat }), seat, { sortHand: (a, b) => a - b });
      for (const t of tiles) for (const w of walls) if (X.layoutHits([t, w]).length) wallHits++;
      assert.equal(X.railHits(tiles).length, 0, '座位' + seat + ' 不可超出桌緣或插入牌牆');
    }
  }
  assert.equal(wallHits, 0, '手牌／花牌／副露不可與牌牆重疊');
}

{
  const river = [];
  for (let x = -X.WALL_RIVER; x <= X.WALL_RIVER + 1e-9; x += 2.5) {
    for (let z = -X.WALL_RIVER; z <= X.WALL_RIVER + 1e-9; z += 2.5) {
      river.push({ p: [x, 1, z], q: [0, 0, 0, 1], kind: 'river' });
    }
  }
  let riverHits = 0;
  for (const r of river) for (const w of walls) if (X.layoutHits([r, w]).length) riverHits++;
  assert.equal(riverHits, 0, '牌河不可與牌牆重疊');
}

{
  const slot = [];
  for (let s = 0; s < 4; s++) for (let j = 0; j < 18; j++) for (const up of [0, 1]) {
    slot[s * 36 + j * 2 + up] = { side: s, j, up };
  }
  const order = X.wallOrder(slot, 0, 3);
  assert.equal(order.length, 144);
  assert.equal(order[0], 0 * 100 + 14 * 2 + 1, '從右端跳過 3 墩後應先拿第 14 墩上層');
  assert.equal(order[1], 14 * 2, '同一墩先上後下');
  const head = order[0], tailTop = order[order.length - 1];
  assert.notEqual(head, tailTop);
  const dealt = order.slice(0, 65);
  assert.equal(new Set(dealt).size, 65);
  assert.equal(order[64], dealt[64], '莊家第 17 張仍從牌頭續拿');
}

console.log('wall pose ok', { WD: X.WD, WS: X.WS, yawDeg: 27, river: X.WALL_RIVER });
