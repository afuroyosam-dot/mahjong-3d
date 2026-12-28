// 聽牌引擎：台灣 16 張、公開牌剩餘張數、打牌後聽牌
import assert from 'node:assert';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const M = require('./load.cjs')(
  ['sim.js', 'rules.js', 'shared/tingHelper.js'],
  'kindOf,wins,waits,cnt,findTenpaiWaits,findDiscardToTing,publicSeenCounts,localSeenCounts,remainingOf,tingTileName,formatDiscardTingHint,autoWaitDecision,tingDockVisible,nextAutoWaitOn,discardDrawnKeepsTenpai,standingTileCount,isStandingTenpai'
);

function idsFor(kinds) {
  const used = Array(34).fill(0);
  return kinds.map(k => {
    const n = used[k]++;
    if (n > 3) throw new Error('too many ' + k);
    return k < 34 ? k * 4 + n : 136 + (k - 34);
  });
}
const seq = (a, b, c) => [a, b, c];
const trip = k => [k, k, k];

// 0 副露：16 張聽 6條／9條
const tenpai0 = [...seq(0, 1, 2), ...seq(3, 4, 5), ...seq(6, 7, 8), ...seq(9, 10, 11), 13, 13, 24, 25];
assert.equal(tenpai0.length, 16);
assert.equal(M.standingTileCount(idsFor(tenpai0), []), 16);
const waits0 = M.findTenpaiWaits(idsFor(tenpai0), []);
assert.deepEqual(waits0, [23, 26], '0 副露應聽 6條、9條');
assert.equal(M.isStandingTenpai(idsFor(tenpai0), []), true);
{
  const c = M.cnt(idsFor(tenpai0));
  assert.deepEqual(M.waits(c, 5), waits0, '聽牌結果必須與規則引擎 waits 一致');
}

// 花牌不列入聽牌
const withFlower = [...idsFor(tenpai0), 136, 137];
assert.deepEqual(M.findTenpaiWaits(withFlower, []), waits0, '花牌應忽略');

// 4 副露單吊：手上 4 張＝一組順子＋單張，聽那張做眼
const melds4 = [
  { t: 'c', i: idsFor(seq(0, 1, 2)) },
  { t: 'p', i: idsFor(trip(9)) },
  { t: 'p', i: idsFor(trip(18)) },
  { t: 'k', i: idsFor([27, 27, 27, 27]) }
];
const tanki4 = idsFor([...seq(3, 4, 5), 31]);
assert.equal(tanki4.length, 4);
assert.deepEqual(M.findTenpaiWaits(tanki4, melds4), [31], '4 副露單吊應聽紅中');

// 5 副露單吊：只剩 1 張
const melds5 = [
  { t: 'c', i: idsFor(seq(0, 1, 2)) },
  { t: 'c', i: idsFor(seq(3, 4, 5)) },
  { t: 'p', i: idsFor(trip(9)) },
  { t: 'p', i: idsFor(trip(18)) },
  { t: 'p', i: idsFor(trip(27)) }
];
assert.deepEqual(M.findTenpaiWaits(idsFor([32]), melds5), [32], '5 副露單吊應聽青發');

// 多面聽：23萬聽 1萬／4萬
const multi = [...seq(9, 10, 11), ...seq(12, 13, 14), ...seq(18, 19, 20), ...seq(21, 22, 23), 31, 31, 1, 2];
assert.equal(multi.length, 16);
assert.deepEqual(M.findTenpaiWaits(idsFor(multi), []), [0, 3], '應兩面聽 1萬、4萬');

// 非聽牌
const noten = [...seq(0, 1, 2), ...seq(3, 4, 5), ...seq(9, 10, 11), 18, 20, 22, 27, 28, 31, 32];
assert.equal(noten.length, 16);
assert.deepEqual(M.findTenpaiWaits(idsFor(noten), []), []);

// 打牌聽：摸到東風後打東可聽
const hand17 = idsFor([...tenpai0, 27]);
assert.equal(hand17.length, 17);
const pub0 = Array(34).fill(0);
const disc = M.findDiscardToTing(hand17, [], pub0);
assert.ok(disc[27], '打東應可聽');
assert.deepEqual(disc[27].waits.map(w => w.kind), [23, 26]);
assert.equal(disc[27].totalRemaining, 8, '未見牌時 6條、9條各剩 4 張');
assert.equal(disc[0], undefined, '拆掉完整順子不應誤報聽');

// 公開剩餘張數：自己手牌＋公開牌，不算隱藏牌
const seenPub = Array(34).fill(0);
seenPub[23] = 2; // 桌上已見 2 張 6條
seenPub[26] = 1;
const disc2 = M.findDiscardToTing(hand17, [], seenPub);
const w6 = disc2[27].waits.find(w => w.kind === 23);
const w9 = disc2[27].waits.find(w => w.kind === 26);
assert.equal(w6.remaining, 2, '6條公開見 2 張應剩 2');
assert.equal(w9.remaining, 3, '9條公開見 1 張應剩 3');
assert.equal(disc2[27].totalRemaining, 5);

// 自己手上已有的聽牌也算已見
function take(kind, n, bag) {
  const id = kind * 4 + bag[kind]; bag[kind]++; return id;
}
const bag = Array(42).fill(0);
const h16 = [...seq(0, 1, 2), ...seq(3, 4, 5), ...seq(6, 7, 8), ...seq(9, 10, 11), 13, 13, 23, 24, 25].map(k => take(k, 1, bag));
const h17 = [...h16, take(27, 1, bag)];
const dHold = M.findDiscardToTing(h17, [], Array(34).fill(0));
assert.ok(dHold[27]);
assert.equal(dHold[27].waits.find(w => w.kind === 23).remaining, 3, '自己拿著 1 張 6條，剩餘應為 3');

// 四張都見光 remaining＝0，但仍列出聽牌
const allSeen = Array(34).fill(0); allSeen[23] = 4; allSeen[26] = 4;
const dZero = M.findDiscardToTing(hand17, [], allSeen);
assert.equal(dZero[27].waits.find(w => w.kind === 23).remaining, 0);
assert.equal(dZero[27].totalRemaining, 0);

assert.equal(M.remainingOf(5, [0, 0, 0, 0, 0, 9]), 0);
assert.equal(M.tingTileName(6), '七萬');
assert.equal(M.tingTileName(16), '八筒');
assert.equal(M.formatDiscardTingHint(6, { waits: [{ kind: 16 }, { kind: 17 }], totalRemaining: 5 }), '打 七萬 → 聽 八筒、九筒（共 5 張）');

// 防作弊：publicSeenCounts 只算牌河與亮出的副露，不算別人蓋牌與暗槓
const fakeE = {
  h: [idsFor(tenpai0), idsFor([0, 0, 0, 1]), idsFor([2, 2, 2, 3]), idsFor([4, 4, 4, 5])],
  d: idsFor([23, 23]),
  m: [
    [],
    [{ t: 'p', i: idsFor(trip(26)) }],
    [{ t: 'a', i: idsFor([8, 8, 8, 8]) }],
    []
  ],
  l: -1
};
const pub = M.publicSeenCounts(fakeE, 0);
assert.equal(pub[23], 2, '牌河 6條應計入');
assert.equal(pub[26], 3, '別人碰的 9條應計入');
assert.equal(pub[8], 0, '別人暗槓不可計入');
assert.equal(pub[0], 0, '別人蓋牌不可計入');
const local = M.localSeenCounts(fakeE, 0);
assert.equal(local[13], 2, '自己手牌應計入');
assert.equal(local[23], 2);

assert.equal(M.discardDrawnKeepsTenpai(hand17, hand17[hand17.length - 1], []), true);

console.log('ting-helper ok');
