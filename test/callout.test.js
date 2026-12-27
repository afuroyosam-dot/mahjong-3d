// 自己有吃碰槓胡提示時，不可再顯示會擋住按鈕的打牌字卡；字卡有最短／最長顯示時間
import assert from 'node:assert';
import {
  localClaimPromptActive, shouldShowDiscardCallout, shouldShowTableCallout,
  CALLOUT_MIN_MS, CALLOUT_MAX_MS, makeCalloutClock, calloutRequestShow, calloutRequestHide, calloutTick
} from '../src/callout.js';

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

assert.equal(CALLOUT_MIN_MS, 900);
assert.equal(CALLOUT_MAX_MS, 2200);

{
  const clock = makeCalloutClock();
  const a = { kind: 'discard', seat: 1, kinds: [3] };
  const b = { kind: 'discard', seat: 2, kinds: [8] };
  const c = { kind: 'claim', seat: 0, kinds: [1] };
  assert.equal(calloutRequestShow(clock, 1000, a).action, 'show');
  assert.equal(clock.visible, true);
  assert.equal(calloutRequestHide(clock, 1400, 'state').action, 'hold', '未滿最短時間不可因普通狀態更新提早收掉');
  assert.equal(clock.visible, true);
  assert.equal(calloutTick(clock, 1899).action, 'none');
  assert.equal(clock.visible, true, '未滿最短時間仍應顯示');
  const hid = calloutTick(clock, 1900);
  assert.equal(hid.action, 'hide', '滿最短時間後才可收掉先前排程的隱藏');
  assert.equal(clock.visible, false);
}

{
  const clock = makeCalloutClock();
  calloutRequestShow(clock, 0, { kind: 'discard', seat: 1, kinds: [3] });
  const held = calloutRequestShow(clock, 200, { kind: 'discard', seat: 2, kinds: [8] });
  assert.equal(held.action, 'hold', '最短時間內新字卡應排隊，不可立刻蓋掉');
  assert.equal(clock.current.seat, 1);
  calloutRequestShow(clock, 400, { kind: 'claim', seat: 3, kinds: [9] });
  assert.equal(clock.pending.seat, 3, '只保留最新一張排隊字卡');
  const sw = calloutTick(clock, 900);
  assert.equal(sw.action, 'show');
  assert.equal(sw.payload.seat, 3, '最短時間到了才換成最新字卡');
}

{
  const clock = makeCalloutClock();
  calloutRequestShow(clock, 0, { kind: 'discard', seat: 1, kinds: [3] });
  const hide = calloutRequestHide(clock, 120, 'claim');
  assert.equal(hide.action, 'hide', '自己有吃碰槓胡提示時應立刻藏字卡');
  assert.equal(clock.visible, false);
}

{
  const clock = makeCalloutClock();
  calloutRequestShow(clock, 0, { kind: 'discard', seat: 1, kinds: [3] });
  assert.equal(calloutTick(clock, 2199).action, 'none');
  assert.equal(clock.visible, true);
  const end = calloutTick(clock, 2200);
  assert.equal(end.action, 'hide', '超過最長時間必須自動收掉');
  assert.equal(clock.visible, false);
}

console.log('callout ok');
