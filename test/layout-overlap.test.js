// 手牌、摸牌、吃碰槓（含四張槓）、花牌與四面牌牆：3D 包圍盒不可互相插入
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';

const X = await loadEngine();

function fakeE({ nHand, nMeld, meldN, nFlower, drawn, seat = 0 }) {
  const h = [[], [], [], []], f = [[], [], [], []], m = [[], [], [], []];
  h[seat] = Array.from({ length: nHand + (drawn ? 1 : 0) }, (_, i) => i);
  f[seat] = Array.from({ length: nFlower }, (_, i) => 100 + i);
  m[seat] = Array.from({ length: nMeld }, (_, mi) => ({ t: meldN === 4 ? 'k' : 'p', i: Array.from({ length: meldN }, (_, k) => 200 + mi * 4 + k) }));
  return {
    h, f, m, t: seat, dr: drawn ? nHand : -1, s: drawn ? 'act' : 'wait',
    r: null
  };
}

function rowTiles(E, seat) {
  return X.layoutRow(E, seat, { sortHand: (a, b) => a - b }).map(t => ({ ...t }));
}

function visualTiles(tiles, boost, uLim) {
  const hand = tiles.filter(t => t.kind === 'hand' || t.kind === 'drawn');
  const drawn = hand.some(t => t.kind === 'drawn');
  const vis = X.stableHandVisual(hand.length, drawn, boost, uLim);
  const out = tiles.map(t => ({ ...t, p: t.p.slice(), q: t.q.slice() }));
  let k = 0;
  for (const t of out) {
    if (t.kind !== 'hand' && t.kind !== 'drawn') continue;
    const sl = vis.tiles[k++];
    const side = t.seat;
    const c = Math.cos(side * Math.PI / 2), n = Math.sin(side * Math.PI / 2);
    t.u = sl.u; t.o = Math.min(t.o, 34.92 - 1.22 * vis.scale);
    t.p = [t.u * c + t.o * n, t.p[1], -t.u * n + t.o * c];
    t.scale = vis.scale;
  }
  return { tiles: out, scale: vis.scale };
}

const cases = [];
for (const nMeld of [0, 1, 2, 3, 4, 5]) {
  const nHand = Math.max(0, 16 - 3 * nMeld);
  for (const meldN of nMeld ? [3, 4] : [3]) {
    for (const nFlower of [0, 1, 4, 8]) {
      for (const drawn of [0, 1]) {
        if (!drawn && nHand === 0) continue;
        cases.push({ nHand, nMeld, meldN, nFlower, drawn });
      }
    }
  }
}

const allWalls = [0, 1, 2, 3].flatMap(s => X.wallTilesForSeat(s));
let checked = 0;
for (const seat of [0, 1, 2, 3]) {
  for (const cs of cases) {
    const E = fakeE({ ...cs, seat });
    const tiles = rowTiles(E, seat);
    const hits = X.layoutHits(tiles);
    assert.equal(hits.length, 0, `座位${seat} ${JSON.stringify(cs)} 桌上牌互相插入 ${hits.slice(0, 2).map(h => h[0].kind + '/' + h[1].kind)}`);
    const wallHits = [];
    for (const t of tiles) {
      for (const w of allWalls) {
        if (X.layoutHits([t, w]).length) wallHits.push([t.kind, w.seat, w.i]);
      }
    }
    assert.equal(wallHits.length, 0, `座位${seat} ${JSON.stringify(cs)} 與牌牆重疊 ${JSON.stringify(wallHits.slice(0, 3))}`);
    const rail = X.railHits(tiles);
    assert.equal(rail.length, 0, `座位${seat} ${JSON.stringify(cs)} 超出桌緣或貼牆 ${rail.map(t => t.kind + '@' + t.u.toFixed(2) + ',' + t.o.toFixed(2)).slice(0, 4)}`);
    const flowers = tiles.filter(t => t.kind === 'flower');
    const melds = tiles.filter(t => t.kind === 'meld' || t.kind === 'ankong');
    const hands = tiles.filter(t => t.kind === 'hand' || t.kind === 'drawn');
    for (const t of [...flowers, ...melds]) {
      for (const h of hands) {
        assert.ok(Math.abs(t.o - h.o) > 3.1, `座位${seat} 花牌／副露應與手牌分屬不同縱深`);
      }
    }
    if (seat === 0) {
      for (const [boost, uLim] of [[X.LAY_HAND_BOOST, X.LAY_U_LIM], [1.32, 34.15]]) {
        const vis = visualTiles(tiles, boost, uLim);
        const scaled = vis.tiles.map(t => ({ ...t }));
        const scaleOf = t => (t.kind === 'hand' || t.kind === 'drawn') ? vis.scale : 1;
        const vHits = X.layoutHits(scaled, scaleOf);
        assert.equal(vHits.length, 0, `本家放大後仍不可插牌 ${JSON.stringify(cs)} scale=${vis.scale.toFixed(3)} ${vHits.slice(0, 2).map(h => h[0].kind + '/' + h[1].kind)}`);
        const vRail = X.railHits(scaled);
        assert.equal(vRail.length, 0, `本家放大後不可超出桌緣 ${JSON.stringify(cs)} boost=${boost}`);
        let vWall = 0;
        for (const t of scaled) for (const w of allWalls) if (X.layoutHits([t, w], scaleOf).length) vWall++;
        assert.equal(vWall, 0, `本家放大後不可插入牌牆 ${JSON.stringify(cs)}`);
      }
    }
    checked++;
  }
}

{
  const E = fakeE({ nHand: 13, nMeld: 1, meldN: 3, nFlower: 0, drawn: 1, seat: 0 });
  const tiles = rowTiles(E, 0);
  const drawn = tiles.find(t => t.kind === 'drawn');
  const meld = tiles.find(t => t.kind === 'meld');
  assert.ok(drawn && meld, '應同時有摸牌與副露');
  assert.ok(Math.abs(drawn.o - meld.o) > 3.2, '站立摸牌與平放副露應分屬不同縱深區');
}

{
  const E = fakeE({ nHand: 16, nMeld: 0, meldN: 3, nFlower: 3, drawn: 1, seat: 0 });
  const tiles = rowTiles(E, 0);
  const vis = visualTiles(tiles, 1.32, 34.15);
  assert.ok(vis.scale >= 1.32, '手機本家手牌應能放到 1.32，實際 ' + vis.scale.toFixed(3));
}

{
  const tiles = [];
  for (const seat of [0, 1, 2, 3]) {
    const E = fakeE({ nHand: 4, nMeld: 4, meldN: 3, nFlower: 8, drawn: 1, seat });
    tiles.push(...rowTiles(E, seat));
  }
  const packed = [...tiles, ...allWalls];
  const hits = X.layoutHits(packed);
  assert.equal(hits.length, 0, '四家花牌／副露／手牌必須同時避開四面牌牆 ' + hits.slice(0, 3).map(h => h[0].kind + '/' + h[1].kind + '@' + h[0].seat + '/' + h[1].seat));
  const rail = X.railHits(tiles);
  assert.equal(rail.length, 0, '四家花牌／副露不可插入鄰座牌牆末端或桌緣 ' + rail.slice(0, 3).map(t => t.kind + '@' + t.seat));
}

console.log('layout overlap ok', { checked, cases: cases.length });
