// 自動等胡：非胡自動打出摸牌、自摸／榮和不自動過、關閉後全手動、離聽即關
import assert from 'node:assert';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const M = require('./load.cjs')(
  ['sim.js', 'rules.js', 'shared/tingHelper.js'],
  'autoWaitDecision,tingDockVisible,nextAutoWaitOn,discardDrawnKeepsTenpai,findTenpaiWaits'
);

assert.equal(M.autoWaitDecision({ on: false, phase: 'act', myTurn: true, options: { d: 1 } }), null, '關閉時不自動動作');
assert.deepEqual(
  M.autoWaitDecision({ on: true, phase: 'act', myTurn: true, options: { d: 1 } }),
  { type: 'discard-drawn' },
  '開著且摸到非胡牌應自動打出摸牌'
);
assert.deepEqual(
  M.autoWaitDecision({ on: true, phase: 'act', myTurn: true, options: { d: 1, hu: 1 } }),
  { type: 'stop', reason: 'zimo' },
  '自摸不可自動打牌'
);
assert.deepEqual(
  M.autoWaitDecision({ on: true, phase: 'hua', myTurn: true, options: {}, isFlower: true }),
  { type: 'flower' },
  '摸到花應走正常補花'
);
assert.deepEqual(
  M.autoWaitDecision({ on: true, phase: 'claim', options: { hu: 1, pon: 1 } }),
  { type: 'stop', reason: 'hu' },
  '可榮和時不可自動過'
);
assert.deepEqual(
  M.autoWaitDecision({ on: true, phase: 'claim', options: { pon: 1 } }),
  { type: 'pass' },
  '開著時非胡的碰應自動過'
);
assert.deepEqual(
  M.autoWaitDecision({ on: true, phase: 'claim', options: { chi: [[1, 2]] } }),
  { type: 'pass' }
);
assert.deepEqual(
  M.autoWaitDecision({ on: true, phase: 'claim', options: { kan: 1 } }),
  { type: 'pass' }
);
assert.equal(M.autoWaitDecision({ on: true, phase: 'claim', options: {} }), null);
assert.equal(M.autoWaitDecision({ on: true, phase: 'act', myTurn: false, options: { d: 1 } }), null);

assert.equal(M.tingDockVisible(true, false), true);
assert.equal(M.tingDockVisible(true, true), false, '局結束應隱藏開關');
assert.equal(M.tingDockVisible(false, false), false, '離聽應隱藏開關');

assert.equal(M.nextAutoWaitOn(true, true, false), true);
assert.equal(M.nextAutoWaitOn(true, false, false), false, '離聽應自動關掉');
assert.equal(M.nextAutoWaitOn(true, true, true), false, '局結束應自動關掉');
assert.equal(M.nextAutoWaitOn(false, true, false), false, '預設保持關閉');

function idsFor(kinds) {
  const used = Array(34).fill(0);
  return kinds.map(k => k * 4 + used[k]++);
}
const tenpai0 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 13, 24, 25];
const drawn = idsFor([...tenpai0, 27]);
assert.equal(M.discardDrawnKeepsTenpai(drawn, drawn[drawn.length - 1], []), true);
const broken = idsFor([...tenpai0.slice(0, 15), 30, 27]);
assert.equal(M.findTenpaiWaits(broken.slice(0, 16), []).length, 0);

console.log('ting-autowait ok');
