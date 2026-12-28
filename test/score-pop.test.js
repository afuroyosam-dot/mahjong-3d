// 名牌正負點數：格式、定位夾住畫面、局中只顯示已結束各局
import assert from 'node:assert';
import fs from 'node:fs';
import { fmtScore, scoreTone, clampPop, popAnchor, seatScoreModel, scorePopHtml } from '../src/scorePop.js';

assert.equal(fmtScore(160), '+160');
assert.equal(fmtScore(-80), '-80');
assert.equal(fmtScore(0), '0');
assert.equal(scoreTone(12), 'pos');
assert.equal(scoreTone(-3), 'neg');
assert.equal(scoreTone(0), 'zero');

assert.deepEqual(clampPop(-20, -10, 200, 160, 800, 400, 8), [8, 8]);
assert.deepEqual(clampPop(900, 500, 200, 160, 800, 400, 8), [592, 232]);
const [ax, ay] = popAnchor({ l: 20, t: 20, r: 90, b: 58 }, 220, 180, 390, 844, 8);
assert.ok(ax >= 8 && ay >= 8 && ax + 220 <= 390 - 8 && ay + 180 <= 844 - 8, '直式旋轉舞台內也要夾住');
const [bx, by] = popAnchor({ l: 700, t: 340, r: 790, b: 380 }, 220, 180, 844, 390, 8);
assert.ok(bx >= 8 && by >= 8 && bx + 220 <= 844 - 8 && by + 180 <= 390 - 8, '橫式也要夾住');

const pending = seatScoreModel(1, { m: { sc: [0, 0, 0, 0], dl: 0 }, names: ['甲', '乙', '丙', '丁'] }, { rounds: [], stats: [{ win: 0, zimo: 0, fang: 0 }, { win: 0, zimo: 0, fang: 0 }, { win: 0, zimo: 0, fang: 0 }, { win: 0, zimo: 0, fang: 0 }], scores: [0, 0, 0, 0] }, { dl: 0 }, '乙');
assert.equal(pending.pending, true);
assert.equal(pending.score, 0);
assert.match(scorePopHtml(pending), /本場尚未結算/);
assert.match(scorePopHtml(pending), /本場正負點數/);

const after = seatScoreModel(0, { m: { sc: [160, -80, -40, -40], dl: 0 } }, {
  scores: [160, -80, -40, -40],
  stats: [{ win: 1, zimo: 1, fang: 0 }, { win: 0, zimo: 0, fang: 1 }, { win: 0, zimo: 0, fang: 0 }, { win: 0, zimo: 0, fang: 0 }],
  rounds: [{ i: 1, deltas: [160, -80, -40, -40], done: true }]
}, { dl: 0 }, '甲');
assert.equal(after.pending, false);
assert.equal(after.dealer, true);
assert.equal(after.score, 160);
assert.equal(after.zimo, 1);
const html = scorePopHtml(after);
assert.match(html, /\+160/);
assert.match(html, /第 1 局/);
assert.match(html, /自摸/);
assert.doesNotMatch(html, /本場尚未結算/);

const src = fs.readFileSync(new URL('../src/head.html', import.meta.url), 'utf8');
assert.match(src, /id="scorepop"/);
assert.match(src, /本場正負點數/);
assert.doesNotMatch(src, /\.seat\.on\{pointer-events:none\}/);
const app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
assert.match(app, /bindScorePop/);
assert.match(app, /resrec/);
assert.match(app, /洗牌回放/);

console.log('score pop ok');
