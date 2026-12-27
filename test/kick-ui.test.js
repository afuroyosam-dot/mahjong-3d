// 對局中牌桌名牌不可出現踢人 ×；大廳座位仍可顯示
import assert from 'node:assert';
import { lobbySeatKickVisible, tableSeatKickVisible, drawerKickVisible } from '../src/kickui.js';

const playPhases = [1, 2, 3, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];
for (const ph of playPhases) {
  assert.equal(tableSeatKickVisible(ph), false, '對局名牌不該出現踢人按鈕 ph=' + ph);
  assert.equal(lobbySeatKickVisible(ph, true, 'p2', 'p1'), false, '非等人階段不該在大廳座位顯示踢人 ph=' + ph);
}
assert.equal(tableSeatKickVisible(0), false, '等人時桌面名牌本來就隱藏，也不該放踢人鈕');
assert.equal(lobbySeatKickVisible(0, true, 'p2', 'p1'), true, '等人時房主可在大廳座位踢人');
assert.equal(lobbySeatKickVisible(0, false, 'p2', 'p1'), false);
assert.equal(lobbySeatKickVisible(0, true, 'p1', 'p1'), false, '不能踢自己');
assert.equal(drawerKickVisible(13, true, 'p2', 'p1'), true, '對局中房主可在房間資訊裡移出玩家');
assert.equal(drawerKickVisible(2, true, 'p2', 'p1'), true);
assert.equal(drawerKickVisible(13, false, 'p2', 'p1'), false);
assert.equal(drawerKickVisible(0, true, 'p2', 'p1'), false);

console.log('kick ui ok');
