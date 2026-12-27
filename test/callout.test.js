// 自己有吃碰槓胡提示時，不可再顯示會擋住按鈕的打牌字卡
import assert from 'node:assert';
import { localClaimPromptActive, shouldShowDiscardCallout, shouldShowTableCallout } from '../src/callout.js';

const claim = { s: 'claim', l: 9, lf: 1, r: null };
const rob = { s: 'rob', l: 9, lf: 1, r: null };
const act = { s: 'act', l: 9, lf: 1, r: null };

assert.equal(localClaimPromptActive(claim, 0, { pon: 1 }), true);
assert.equal(shouldShowDiscardCallout(claim, 0, { pon: 1 }), false, '有碰的提示時應隱藏打牌字卡');
assert.equal(shouldShowDiscardCallout(claim, 0, { chi: [[1, 2]] }), false);
assert.equal(shouldShowDiscardCallout(claim, 0, { kan: 1 }), false);
assert.equal(shouldShowDiscardCallout(rob, 0, { hu: 1 }), false);
assert.equal(shouldShowTableCallout('discard', claim, 0, { pon: 1 }), false);
assert.equal(shouldShowTableCallout('claim', claim, 0, { pon: 1 }), false, '喊牌提示期間其他字卡也不可蓋住按鈕');
assert.equal(shouldShowTableCallout('flower', claim, 0, { pon: 1 }), false);

assert.equal(shouldShowDiscardCallout(claim, 0, null), true, '自己不能喊時仍應顯示別人打牌字卡');
assert.equal(shouldShowDiscardCallout(act, 0, { d: 1 }), true);
assert.equal(shouldShowDiscardCallout(claim, -1, { pon: 1 }), true, '未入座不應當成有喊牌提示');
assert.equal(shouldShowDiscardCallout({ ...claim, r: { k: 'hu' } }, 0, { pon: 1 }), true);
assert.equal(shouldShowTableCallout('claim', act, 0, null), true, '碰牌成立後仍可顯示吃碰字卡');
assert.equal(shouldShowTableCallout('flower', act, 0, null), true);

console.log('callout ok');
