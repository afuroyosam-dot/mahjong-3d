// 別人摸打或無關快照到來時，本家手牌目標不可跳動、也不可重啟動畫
import assert from 'node:assert';
import { createRequire } from 'node:module';
import { loadEngine } from '../src/engine.js';

const require = createRequire(import.meta.url);
const H = require('./load.cjs')(['hand.js'], 'handPoseSignature,pinRestingTiles,handTileFlying,handApproach,handKeepFlight,lerpHandValue,viewportChanged');
const X = await loadEngine();

const ids = [11, 22, 33, 44];
const kinds = { 11: 1, 22: 2, 33: 3, 44: 4 };
const sig = H.handPoseSignature(ids, id => kinds[id]);
assert.equal(H.handPoseSignature(ids.slice(), id => kinds[id]), sig, '相同手牌應得到相同簽名');
assert.notEqual(H.handPoseSignature([11, 22, 33, 55], id => kinds[id] || 5), sig);

const shown = new Float32Array(14);
const target = new Float32Array(14);
shown.set([1, 2.2, 33.35, 0, 0, 0, 1], 0);
target.set([1.04, 2.2, 33.35, 0, 0, 0, 1], 0);
shown.set([4, 2.2, 33.35, 0, 0, 0, 1], 7);
target.set([8, 2.2, 33.35, 0, 0, 0, 1], 7);
assert.equal(H.pinRestingTiles(shown, target, [0, 1], 0.16), 1);
assert.ok(Math.abs(shown[0] - 1.04) < 1e-5, '已接近目標的手牌應貼齊，避免內插抖動');
assert.equal(shown[7], 4, '還在飛的牌不可被瞬間釘死');

function fakeE(extra) {
  return {
    h: [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], [16, 17, 18], [], []],
    f: [[100], [], [], []],
    m: [[], [], [], []],
    t: 1, dr: -1, s: 'act', r: null, ...extra
  };
}
const a = X.layoutRow(fakeE(), 0, { sortHand: (x, y) => x - y });
const b = X.layoutRow(fakeE({ t: 2, s: 'draw', l: 20, lf: 1 }), 0, { sortHand: (x, y) => x - y });
const handA = a.filter(t => t.kind === 'hand' || t.kind === 'drawn').map(t => t.p.map(v => +v.toFixed(4)).join(','));
const handB = b.filter(t => t.kind === 'hand' || t.kind === 'drawn').map(t => t.p.map(v => +v.toFixed(4)).join(','));
assert.deepEqual(handA, handB, '別人摸牌或換階段不可改變本家手牌目標位置');

{
  const s16 = X.stableHandVisual(16, false, 1.32, 34.15);
  const s17 = X.stableHandVisual(17, true, 1.32, 34.15);
  assert.equal(s16.scale, s17.scale, '摸牌前後手牌大小應鎖定，不可突然縮小');
  const mid16 = (s16.tiles[0].u + s16.tiles[s16.tiles.length - 1].u) / 2;
  const mid17 = (s17.tiles[0].u + s17.tiles[s17.tiles.length - 1].u) / 2;
  assert.ok(Math.abs(mid16) < 0.02 && Math.abs(mid17) < 0.02, '手牌應固定錨在正中央');
  const again = X.stableHandVisual(16, false, 1.32, 34.15);
  assert.deepEqual(again.tiles.map(t => t.u), s16.tiles.map(t => t.u), '無關狀態更新不可讓整組手牌左右跳');
}

{
  const base = {
    h: [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], [], [], []],
    f: [[], [], [], []], m: [[], [], [], []], t: 0, dr: -1, s: 'act', r: null
  };
  const withFlats = {
    ...base,
    f: [[100, 101, 102, 103, 104, 105, 106, 107], [], [], []],
    m: [[{ t: 'p', i: [20, 21, 22] }, { t: 'k', i: [24, 25, 26, 27] }], [], [], []]
  };
  const handU = E => X.layoutRow(E, 0, { sortHand: (a, b) => a - b }).filter(t => t.kind === 'hand' || t.kind === 'drawn').map(t => +t.u.toFixed(4));
  assert.deepEqual(handU(base), handU(withFlats), '補花或吃碰槓不可讓整組手牌左右跳');
  const vis0 = X.localHandVisual(X.layoutRow(base, 0).filter(t => t.kind === 'hand'), [], 1.32, 34.15);
  const vis1 = X.localHandVisual(X.layoutRow(withFlats, 0).filter(t => t.kind === 'hand'), [{ u: 12, half: 4 }], 1.32, 34.15);
  assert.equal(vis0.scale, vis1.scale, '花牌或副露不可讓本家手牌突然縮小');
  assert.deepEqual(vis0.tiles.map(t => +t.u.toFixed(4)), vis1.tiles.map(t => +t.u.toFixed(4)), '花牌或副露不可推動本家手牌錨點');
}

{
  assert.equal(H.handTileFlying(20, 2.2, 33.35), true, '還在牌牆附近的摸牌應視為飛行中');
  assert.equal(H.handTileFlying(33.35, 2.2, 33.35), false, '已到手牌列的牌不可再當成飛行');
  assert.equal(H.handKeepFlight(20, 4.1, 33.35), true, '從牌牆浮起的摸牌不可被手牌層提前吸走');
  assert.equal(H.handKeepFlight(26, 3.8, 33.35), true, '飛過桌面途中仍應保持飛行姿勢');
  assert.equal(H.handKeepFlight(33.2, 2.2, 33.35), false, '落到自己手牌列後才接手視覺槽位');
  assert.ok(H.handApproach(33.2, 2.2, 33.35) > 0.9, '接近手牌列時應幾乎完全接手視覺槽位');
  const mid = H.lerpHandValue(0, 10, 1 / 60, 16);
  assert.ok(mid > 0 && mid < 10, '理牌位移應逐幀靠近目標，不可瞬間跳過去');
  assert.equal(H.viewportChanged(680, 390, 684, 392, 10), false, 'Safari 網址列造成的微小尺寸變化不可重鎖手牌');
  assert.equal(H.viewportChanged(680, 390, 844, 390, 10), true);
}

{
  const span1 = 560;
  const fitted = X.fitHandScaleToView(1.32, span1, 680, 18);
  assert.ok(fitted < 1.32, '窄螢幕應縮小手牌以留出左右邊距');
  assert.ok(fitted * span1 <= 680 - 36 + 1e-6, '縮小後 17 張手牌應落在可視寬度內');
  const wide = X.fitHandScaleToView(1.32, 560, 1100, 18);
  assert.equal(wide, 1.32, '夠寬的畫面應保持原本放大倍率');
  const s16 = X.stableHandVisual(16, false, 1.32, 34.15, fitted);
  const s17 = X.stableHandVisual(17, true, 1.32, 34.15, fitted);
  assert.equal(s16.scale, s17.scale, '視口鎖定後摸牌不可改變手牌大小');
}

console.log('hand steady ok');
