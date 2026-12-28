// 莊家確定後，洗牌、砌牌、擲骰、發牌、打牌、結算都要在名牌旁顯示「莊」
import assert from 'node:assert';
import fs from 'node:fs';
import { knownDealerSeat, dealerBadgeOn } from '../src/dealerBadge.js';

const PH = { look: 0, turn: 1, wash: 2, build: 3, done: 4, clear: 5, stir: 6, line: 7, pick: 8, open: 9, seated: 10, dice: 11, deal: 12, play: 13, end: 14 };
const phases = [PH.wash, PH.build, PH.dice, PH.deal, PH.play, PH.end, PH.turn, PH.seated];

assert.equal(knownDealerSeat({ ph: PH.wash, m: 0 }, null), -1, '尚未起莊時不可顯示莊');
assert.equal(knownDealerSeat({ ph: PH.wash, m: { dl: -1 } }, null), -1, '重新抽位後莊家未定');
assert.equal(knownDealerSeat({ ph: PH.play, m: { dl: 2 } }, { dl: 2 }), 2);
assert.equal(knownDealerSeat({ ph: PH.wash, m: { dl: 1 } }, null), 1, '下一局洗牌仍記得莊家');

for (const ph of phases) {
  const G = { ph, m: { dl: 3, first: 3, n: 0, q: 0, sc: [0, 0, 0, 0] } };
  const E = ph >= PH.deal ? { dl: 3 } : null;
  assert.equal(dealerBadgeOn(G, E, 3), true, '階段 ' + ph + ' 莊家名牌應顯示莊');
  for (const s of [0, 1, 2]) assert.equal(dealerBadgeOn(G, E, s), false, '階段 ' + ph + ' 非莊家不可顯示莊');
}

const app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
assert.match(app, /dealerBadgeOn\(G, t\.E, i\)/);
assert.doesNotMatch(app, /P5\(G\.ph\) && \(t\.E \? t\.E\.dl : G\.m\.dl\) === i/);

console.log('dealer badge ok');
