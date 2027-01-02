// 自己有吃碰槓胡提示時，不可再顯示會擋住按鈕的打牌字卡；字卡要短、可立刻換掉或收掉
import assert from 'node:assert';
import {
  localClaimPromptActive, shouldShowDiscardCallout, shouldShowTableCallout,
  CALLOUT_MIN_MS, CALLOUT_MAX_MS, CALLOUT_TYPICAL_MS, makeCalloutClock, calloutRequestShow, calloutRequestHide, calloutTick,
  discardCalloutKey, calloutReset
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
assert.equal(discardCalloutKey({ l: 12, lf: 3, q: 9 }), 'd:12:3');
assert.equal(discardCalloutKey({ l: 12, lf: 3, q: 10 }), 'd:12:3', '同一張打出後局面序號變了仍是同一張字卡');
assert.equal(discardCalloutKey({ l: -1, lf: 3, q: 11 }), '');

assert.ok(CALLOUT_MIN_MS >= 650 && CALLOUT_MIN_MS <= 850);
assert.ok(CALLOUT_TYPICAL_MS >= 650 && CALLOUT_TYPICAL_MS <= 850);
assert.ok(CALLOUT_MAX_MS >= 1100 && CALLOUT_MAX_MS <= 1200);
assert.ok(CALLOUT_MAX_MS < 2000, '字卡不可再停留數秒');

{
  const clock = makeCalloutClock();
  const a = { kind: 'discard', seat: 1, kinds: [3] };
  assert.equal(calloutRequestShow(clock, 1000, a).action, 'show');
  assert.equal(clock.visible, true);
  assert.equal(calloutRequestHide(clock, 1100, 'state').action, 'hide', '狀態轉換應立刻收掉字卡');
  assert.equal(clock.visible, false);
  assert.equal(clock.pending, null);
  assert.equal(clock.pendingHide, false);
}

{
  const clock = makeCalloutClock();
  calloutRequestShow(clock, 0, { kind: 'discard', seat: 1, kinds: [3] });
  const sw = calloutRequestShow(clock, 200, { kind: 'discard', seat: 2, kinds: [8] });
  assert.equal(sw.action, 'show', '新字卡應立刻取代舊字卡');
  assert.equal(clock.current.seat, 2);
  assert.equal(clock.shownAt, 200);
  const stale = clock.timer;
  calloutRequestShow(clock, 260, { kind: 'claim', seat: 3, kinds: [9] });
  assert.equal(clock.current.seat, 3);
  assert.ok(clock.timer > stale, '換字卡時應清掉舊計時');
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
  assert.equal(calloutTick(clock, CALLOUT_TYPICAL_MS - 1).action, 'none');
  assert.equal(clock.visible, true);
  const end = calloutTick(clock, CALLOUT_TYPICAL_MS);
  assert.equal(end.action, 'hide', '典型顯示時間到了應自動收掉');
  assert.equal(clock.visible, false);
}

{
  const clock = makeCalloutClock();
  calloutRequestShow(clock, 0, { kind: 'discard', seat: 1, kinds: [3] });
  clock.hideAt = CALLOUT_MAX_MS;
  const end = calloutTick(clock, CALLOUT_MAX_MS);
  assert.equal(end.action, 'hide', '超過最長時間必須自動收掉');
}

{
  const clock = makeCalloutClock();
  const a = { kind: 'discard', seat: 1, kinds: [3], id: 12, key: 'd:12:1' };
  assert.equal(calloutRequestShow(clock, 0, a).action, 'show');
  const again = calloutRequestShow(clock, 180, { ...a });
  assert.equal(again.action, 'none', '同一張打牌字卡不可重開動畫或重計時');
  assert.equal(clock.visible, true);
  assert.equal(clock.shownAt, 0);
  assert.equal(clock.current.id, 12);
}

{
  const clock = makeCalloutClock();
  const a = { kind: 'discard', seat: 1, kinds: [3], id: 12, key: 'd:12:1' };
  calloutRequestShow(clock, 0, a);
  assert.equal(calloutTick(clock, CALLOUT_TYPICAL_MS).action, 'hide');
  const replay = calloutRequestShow(clock, CALLOUT_TYPICAL_MS + 40, { ...a });
  assert.equal(replay.action, 'none', '同一張打出收起後不可再跳出一次');
  assert.equal(clock.visible, false);
  const next = calloutRequestShow(clock, CALLOUT_TYPICAL_MS + 80, { kind: 'discard', seat: 2, kinds: [8], id: 40, key: 'd:40:2' });
  assert.equal(next.action, 'show', '下一張打出仍要顯示新字卡');
  assert.equal(clock.current.id, 40);
}

{
  const clock = makeCalloutClock();
  calloutRequestShow(clock, 0, { kind: 'discard', seat: 0, kinds: [1], id: 5, key: 'd:5:0' });
  calloutRequestHide(clock, 50, 'claim');
  calloutReset(clock);
  const again = calloutRequestShow(clock, 90, { kind: 'discard', seat: 0, kinds: [1], id: 5, key: 'd:5:0' });
  assert.equal(again.action, 'show', '新的一局要能再顯示同一編號的牌');
}

console.log('callout ok');
