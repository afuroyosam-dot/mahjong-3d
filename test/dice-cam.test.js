// 擲骰特寫取景、俯視還原，以及洗風牌近鏡不影響 144 張洗牌鏡頭
import assert from 'node:assert';
import { diceCloseupShot, diceCloseupWanted, diceFramed, stirCloseShot, washCamUntouched, DICE_HOLD_MS } from '../src/dice-cam.js';
import { DICE_ARENA } from '../src/dice-physics.js';

const pack = (pts) => pts.flatMap(([x, y, z]) => [x * 50, y * 50, z * 50, 0, 0, 0, 999]);

{
  assert.equal(diceCloseupWanted({ ph: 11, rolling: true, settledMs: -1, topView: false }), true);
  assert.equal(diceCloseupWanted({ ph: 11, rolling: false, settledMs: 200, topView: false }), true);
  assert.equal(diceCloseupWanted({ ph: 11, rolling: false, settledMs: DICE_HOLD_MS + 500, topView: false }), false);
  assert.equal(diceCloseupWanted({ ph: 11, rolling: true, settledMs: -1, topView: true }), false, '俯視時應回到玩家鏡頭');
  assert.equal(diceCloseupWanted({ ph: 12, rolling: true, settledMs: -1, topView: false }), false, '進入發牌應結束特寫');
}

const views = [
  { W: 1280, H: 720, land: true, name: 'desktop' },
  { W: 844, H: 390, land: true, name: 'mobile-land' },
  { W: 390, H: 844, land: false, name: 'mobile-portrait-rotated' }
];
const clusters = [
  pack([[0, 1.1, 0], [1.6, 1.2, -0.8], [-1.4, 1.0, 1.1]]),
  pack([[8, 2.4, -6], [10.2, 1.6, -4.1], [6.4, 3.1, -7.4]]),
  pack([[-12, 1.0, 11], [-10.5, 1.1, 12.2], [-13.1, 0.9, 9.8]])
];

for (const view of views) {
  for (const dc of clusters) {
    const shot = diceCloseupShot({ dc, ...view, seat: 1, rolling: true, settledMs: -1 });
    assert.ok(shot && shot.close, view.name + ' 應產生特寫');
    assert.ok(shot.dist >= 72, view.name + ' 骰子鏡頭應拉遠到接近一般桌距，dist=' + shot.dist);
    assert.ok(shot.dist <= 90, view.name + ' 骰子鏡頭不可遠到看不清，dist=' + shot.dist);
    assert.ok(Math.sin(shot.el) * shot.dist > 8.2, view.name + ' 鏡頭不可鑽進桌布');
    assert.equal(shot.tx, 0, view.name + ' 骰子鏡頭應穩定看桌心，不可跟著骰子猛追');
    assert.equal(shot.tz, 0, view.name + ' 骰子鏡頭應穩定看桌心，不可跟著骰子猛追');
    assert.ok(Math.abs(shot.tx) < DICE_ARENA && Math.abs(shot.tz) < DICE_ARENA);
    assert.ok(diceFramed(shot, dc, view.W, view.H), view.name + ' 三顆骰子應留在畫面內');
  }
  const stir = stirCloseShot({ ...view, seat: 2, topView: false });
  assert.ok(stir.dist <= 50, view.name + ' 洗風牌應拉近');
  assert.ok(stir.dist < 58, '洗風牌近鏡應近過一般入座距離');
  assert.equal(stirCloseShot({ ...view, seat: 0, topView: true }), null);
  assert.ok(washCamUntouched(stir, 72), '144 張洗牌鏡頭距離應維持較遠');
}

{
  const dc = clusters[0];
  const shot = diceCloseupShot({ dc, W: 1280, H: 720, land: true, seat: 0, rolling: false, settledMs: 100 });
  const restored = diceCloseupWanted({ ph: 11, rolling: false, settledMs: DICE_HOLD_MS + 500, topView: false });
  assert.equal(restored, false);
  assert.ok(shot.dist >= 72);
}

console.log('dice cam ok');
