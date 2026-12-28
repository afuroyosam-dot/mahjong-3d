// 本機手牌排序：新摸的牌放最右邊，既有相對順序保留；新局與理牌回到標準排序
import assert from 'node:assert';
import fs from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const M = require('./load.cjs')(['sim.js', 'hand.js'], 'kindOf,stdHandOrder,autoSortedHand,syncHandOrder,moveHandTile,slotFromU,handDragKind,handAreaHit,handTileHit,handTileDist,handSwipeDiscard,handAutoSignature');
const kindOfId = id => M.kindOf(id);

const wan1 = 0, wan2 = 4, tong1 = 36, tiao9 = 104, dong = 108, zhong = 124;
const dealt = [zhong, wan2, tiao9, dong, wan1, tong1];
assert.deepEqual(M.stdHandOrder(dealt, kindOfId), [wan1, wan2, tong1, tiao9, dong, zhong]);

let order = M.syncHandOrder([], dealt, { reset: true, kindOfId });
assert.deepEqual(order, [wan1, wan2, tong1, tiao9, dong, zhong]);

order = M.moveHandTile(order, zhong, 0);
assert.deepEqual(order, [zhong, wan1, wan2, tong1, tiao9, dong]);

const drawn = 8; // 三萬
const afterDraw = [...dealt, drawn];
order = M.syncHandOrder(order, afterDraw, { kindOfId, drawn });
assert.equal(order[order.length - 1], drawn, '新摸的牌應在最右邊');
assert.deepEqual(order.slice(0, -1), [zhong, wan1, wan2, tong1, tiao9, dong], '既有手牌相對順序應保留');

const afterDiscard = order.filter(id => id !== wan1);
order = M.syncHandOrder(order, afterDiscard, { kindOfId, drawn: -1 });
assert.deepEqual(order, [zhong, wan2, tong1, tiao9, dong, drawn]);

order = M.syncHandOrder(order, afterDiscard, { reset: true, kindOfId });
assert.deepEqual(order, M.stdHandOrder(afterDiscard, kindOfId), '理牌或新局應回到標準排序');

assert.equal(M.slotFromU(0, [-6, -3, 0, 3, 6]), 2);
assert.equal(M.handDragKind(20, 4, 1), 'horiz');
assert.equal(M.handDragKind(4, 22, 1), 'up');
assert.equal(M.handDragKind(1, 1, 0), 'tap');
assert.equal(M.handDragKind(18, 16, 1, false), 'up', '斜向上滑應優先當成出牌');
assert.equal(M.handDragKind(22, 8, 1, false), 'horiz', '手動理牌時明顯橫滑才重排');
assert.equal(M.handDragKind(18, 16, 1, true), 'up', '自動理牌時不可把斜上滑判成橫移');
assert.equal(M.handDragKind(30, 6, 1, true), 'up', '自動理牌時橫滑也不可進入 horiz');
assert.equal(M.handAreaHit(12), true);
assert.equal(M.handAreaHit(-1), false);
assert.equal(M.handTileHit(M.handTileDist(40, 40), false), true, '放大手牌邊緣也應抓得到');
assert.equal(M.handTileHit(90, false), false);
assert.equal(M.handSwipeDiscard({ moved: 1, mode: 'up', upPx: 34, out: 40, fwd: 0 }), true, '上滑 34px 應可出牌');
assert.equal(M.handSwipeDiscard({ moved: 1, mode: 'up', upPx: 20, out: 30.5, fwd: 0 }), true, '拖上桌面即可出牌');
assert.equal(M.handSwipeDiscard({ moved: 1, mode: 'up', upPx: 18, out: 40, fwd: 23 }), true, '向上輕甩即可出牌');
assert.equal(M.handSwipeDiscard({ moved: 1, mode: 'up', upPx: 20, out: 40, fwd: 10 }), false, '太短的上滑不該出牌');
assert.equal(M.handSwipeDiscard({ moved: 1, mode: 'horiz', upPx: 40, out: 20, fwd: 30 }), false);
assert.equal(M.handSwipeDiscard({ moved: 0, mode: '', upPx: 0, out: 99, fwd: 0, was: 1 }), true, '再點一次應出牌');
assert.equal(M.handSwipeDiscard({ moved: 0, mode: '', upPx: 0, out: 99, fwd: 0, was: 0 }), false);

const drawn2 = 8;
assert.deepEqual(M.autoSortedHand([...dealt, drawn2], drawn2, kindOfId), [...M.stdHandOrder(dealt, kindOfId), drawn2], '自動理牌應標準排序且新摸的牌在最右邊');
assert.deepEqual(M.autoSortedHand(dealt, -1, kindOfId), M.stdHandOrder(dealt, kindOfId));
assert.equal(M.handAutoSignature(dealt, -1, kindOfId), M.handAutoSignature(dealt.slice().reverse(), -1, kindOfId), '自動理牌簽名不可因伺服器手牌順序改變');
assert.deepEqual(M.autoSortedHand([zhong, wan1, wan2], -1, kindOfId, id => id), M.autoSortedHand([wan2, zhong, wan1], -1, kindOfId, id => id), '自動理牌結果不可因輸入順序抖動');

const app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
const head = fs.readFileSync(new URL('../src/head.html', import.meta.url), 'utf8');
assert.match(app, /handTileHit\(bd, isMobile\(\)\)/);
assert.match(app, /handSwipeDiscard\(/);
assert.match(app, /handDragKind\(px - drag.px, drag.py - py, 1, autoSort\)/);
assert.match(app, /if \(handAreaHit\(b\)\) \{ drag = \{ i: b/);
assert.match(app, /drag = \{ peek: 1, px, py, b \}/);
assert.doesNotMatch(app, /if \(b < 0 \|\| !myTurn\(\)\) \{ drag = \{ peek: 1/);
assert.match(app, /id="sortb"|sortb/);
assert.match(app, /let handOrder = \[\], handManual = false, handRound = '', autoSort = true/, '自動理牌預設應開啟');
assert.match(app, /if \(!autoSort\) \{/);
assert.match(app, /handKeepFlight\(oPhys, y0, LAY_HAND_O\)/, '本家摸牌飛行中不可被手牌層改寫座標');
assert.match(app, /setAutoSort\(!autoSort\)/);
assert.match(head, /id="sortb"[^>]*aria-pressed="true"/);
assert.match(head, /自動理牌/);
console.log('hand order ok');
