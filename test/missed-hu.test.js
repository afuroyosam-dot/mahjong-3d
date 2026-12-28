// 截圖手牌：四筒五筒六筒八筒＋四組副露，別人打八筒必須能胡，且真人按胡前不可被跳過
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';

const X = await loadEngine();
const used = new Set();
const take = (k, n = 1) => {
  const o = [];
  for (let i = 0; i < 144 && o.length < n; i++) if (X.kindOf(i) === k && !used.has(i)) { used.add(i); o.push(i); }
  if (o.length < n) throw new Error('missing kind ' + k);
  return o;
};

const east = take(27, 3);
const chiS = [...take(23), ...take(24), ...take(25)];
const chiP = [...take(13), ...take(14), ...take(15)];
const pong2s = take(19, 3);
const hand = [...take(12), ...take(13), ...take(14), ...take(16)];
const discard = take(16)[0];
const other = k => take(k, 1)[0];

const E = {
  q: 40, s: 'claim', t: 0, dl: 0, lian: 0, wind: 0,
  rule: { q: 1, b: 100, t: 20, s: 12, f: 0b0011111101 },
  w: [...Array(144).keys()].filter(i => !used.has(i) && i !== discard),
  h: [
    [other(0), other(1), other(2), other(3), other(4), other(5), other(6), other(7), other(8), other(9), other(10), other(11), other(17), other(18), other(20), other(21)],
    hand,
    [other(0), other(1), other(2), other(3), other(4), other(5), other(6), other(7), other(8), other(9), other(10), other(11), other(17), other(18), other(20), other(21)],
    [other(0), other(1), other(2), other(3), other(4), other(5), other(6), other(7), other(8), other(9), other(10), other(11), other(17), other(18), other(20), other(21)]
  ],
  f: [[], [136, 137], [], []],
  m: [[], [
    { t: 'p', i: east },
    { t: 'c', i: chiS },
    { t: 'c', i: chiP },
    { t: 'p', i: pong2s }
  ], [], []],
  d: [discard], dr: -1, l: discard, lf: 0, tt: 0, kc: 0,
  ms: [0, 0, 0, 0], nd: -1, nz: 0, ak: 0, fst: 0, fd: [0, 0, 0, 0], rs: {}, r: null
};

assert.equal(E.h[1].map(X.kindOf).join(','), '12,13,14,16');
assert.equal(X.kindOf(discard), 16);
const opt = X.options(E, 1);
assert.ok(opt?.hu, '四筒五筒六筒＋單吊八筒應可胡');
assert.equal(X.options(E, 2), null);
assert.equal(X.resolve(E, false), false, '真人尚未決定前不可結算');
assert.equal(E.s, 'claim');

assert.equal(X.act(E, 2, 'pass'), false, '沒有選項的座位不必也不能亂喊');
assert.equal(X.resolve(E, false), false, '其他家沒得喊時仍要等真人按胡');
assert.ok(X.options(E, 1)?.hu, '等待期間胡牌選項仍在');

assert.equal(X.act(E, 1, 'hu'), true);
assert.equal(X.resolve(E, false), true);
assert.ok(E.r && E.r.k === 'hu', '真人按胡後應成立');
assert.equal(E.r.w[0].s, 1);

{
  const E2 = { ...E, s: 'claim', r: null, rs: {}, ms: [0, 1, 0, 0], q: 41, h: E.h.map(h => h.slice()), m: E.m.map(ms => ms.map(m => ({ t: m.t, i: m.i.slice() }))), d: [discard], l: discard, lf: 0 };
  assert.equal(X.options(E2, 1), null, '過水期間不可再榮和');
  E2.ms[1] = 0;
  assert.ok(X.options(E2, 1)?.hu, '過水解除後應恢復胡牌');
}

{
  const ponHand = [take(16, 1)[0], take(16, 1)[0], ...hand.slice(0, 2)];
  void ponHand;
}

let clock = 8_000_000;
const table = new Table(X, '2468', { now: () => clock });
const users = [
  { id: 'human', token: 'tokh', ws: { readyState: 1 } },
  { id: 'u1', token: 'tok1', ws: { readyState: 1 } },
  { id: 'u2', token: 'tok2', ws: { readyState: 1 } },
  { id: 'u3', token: 'tok3', ws: { readyState: 1 } }
];
users.forEach((u, i) => table.join(u, 'P' + i));
table.G.ph = 13;
table.G.m = { dl: 0, first: 0, n: 0, q: 0, sc: [0, 0, 0, 0] };
table.G.seats = users.map(u => u.id);
users.forEach((u, i) => { const p = table.players.get(u.id); p.seat = i; });
table.E = {
  ...E,
  s: 'claim', r: null, rs: {}, ms: [0, 0, 0, 0],
  h: E.h.map(h => h.slice()),
  m: E.m.map(ms => ms.map(m => ({ t: m.t, i: m.i.slice() }))),
  f: E.f.map(a => a.slice()),
  d: [discard], l: discard, lf: 0, q: 50
};
table.claimKey = '';
table.claimT = 0;
table.stepT = clock;
table.hostPlay(clock + 900);
assert.equal(table.E.s, 'claim', '電腦先決定後仍不可關掉真人的胡牌窗');
assert.ok(X.options(table.E, 1)?.hu, '真人應仍看得到胡');
clock += 1200;
table.hostPlay(clock);
assert.equal(table.E.s, 'claim', '舒適等待時間內不可自動跳過胡牌');
const hu = table.intent('u1', { k: 'a', q: table.E.q, a: 'hu' });
assert.equal(hu.ok, true, '真人按胡應被接受: ' + (hu.why || ''));
clock += 50;
table.hostPlay(clock);
assert.ok(table.E.r && table.E.r.k === 'hu', '按胡後應進入胡牌結算');

console.log('missed hu ok');
