// 別人未攤開的手牌必須蓋著：倒牌未亮牌時綠背朝上，不可空白牌面朝上
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';

const X = await loadEngine();
const upY = q => 1 - 2 * (q[0] * q[0] + q[2] * q[2]);

function fakeE(extra = {}) {
  return {
    h: [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], [16, 17, 18, 19], [], []],
    f: [[100], [101], [], []],
    m: [[{ t: 'p', i: [20, 21, 22] }], [], [], []],
    t: 0, dr: -1, s: 'wait', r: null, ...extra
  };
}

{
  const tiles = X.layoutRow(fakeE(), 1, { sortHand: (a, b) => a - b });
  const hands = tiles.filter(t => t.kind === 'hand' || t.kind === 'drawn');
  assert.ok(hands.length >= 4, '對家應有立牌');
  for (const t of hands) {
    const up = upY(t.q);
    assert.ok(up > -0.2 && up < 0.75, '立牌不可整面倒扣或整面朝天 up=' + up.toFixed(3));
  }
  for (const t of tiles.filter(t => t.kind === 'flower' || t.kind === 'meld')) {
    assert.ok(upY(t.q) > 0.9, '花牌與副露應正面朝上');
  }
}

{
  const tiles = X.layoutRow(fakeE({ r: { w: [] } }), 1, { ended: true, show: false, sortHand: (a, b) => a - b });
  const hands = tiles.filter(t => t.kind === 'hand' || t.kind === 'drawn');
  assert.ok(hands.length >= 4);
  for (const t of hands) {
    assert.ok(upY(t.q) < -0.9, '未亮牌的倒牌應綠背朝上，實際 up=' + upY(t.q).toFixed(3));
    assert.ok(t.y < 1.3, '倒牌應平放');
  }
}

{
  const tiles = X.layoutRow(fakeE({ r: { w: [{ s: 1, id: 16, f: -1 }] } }), 1, { ended: true, show: true, sortHand: (a, b) => a - b });
  const hands = tiles.filter(t => t.kind === 'hand' || t.kind === 'drawn');
  assert.ok(hands.length >= 4);
  for (const t of hands) assert.ok(upY(t.q) > 0.9, '已亮牌的倒牌應正面朝上');
}

console.log('concealed backs ok');
