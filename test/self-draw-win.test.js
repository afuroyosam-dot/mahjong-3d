// 自摸：伺服器提供胡牌選項，過濾後的客戶端視圖仍看得到自摸；補花與槓上開花也要提示
import assert from 'node:assert';
import { createRequire } from 'node:module';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';
import { filterGame } from '../src/fog.js';

const X = await loadEngine();
const require = createRequire(import.meta.url);
const Ting = require('./load.cjs')(['sim.js', 'rules.js', 'shared/tingHelper.js'], 'findTenpaiWaits,standingTileCount');

function inflateView(v, rule) {
  if (!v || !v.h) return null;
  const E = { ...v, rule, w: Array(v.wlen || 0).fill(0), h: v.h, f: v.f, m: v.m, d: v.d, dw: Array.isArray(v.dw) ? v.dw : (v.d || []).map(() => 0), ms: Array.isArray(v.ms) ? v.ms : [0, 0, 0, 0] };
  if (v.head >= 0) E.w[0] = v.head;
  E.dr = v.dr; E.l = v.l; E.lf = v.lf;
  return E;
}

function bag() {
  const used = new Set();
  const take = (k, n = 1) => {
    const o = [];
    for (let i = 0; i < 144 && o.length < n; i++) if (X.kindOf(i) === k && !used.has(i)) { used.add(i); o.push(i); }
    if (o.length < n) throw new Error('missing kind ' + k);
    return o;
  };
  return { used, take };
}

function others(used) {
  const pool = [...Array(144).keys()].filter(i => !used.has(i) && X.kindOf(i) < 34);
  return [pool.slice(0, 16), pool.slice(16, 32), pool.slice(32, 48)];
}

function baseE(hand, drawn, used, extra = {}) {
  const [h1, h2, h3] = others(used);
  return {
    q: 21, s: 'act', t: 0, dl: 0, lian: 0, wind: 0,
    rule: { q: 1, b: 100, t: 20, s: 12, f: 0b0011111101 },
    w: [...Array(144).keys()].filter(i => !used.has(i)).slice(0, 36),
    h: [hand.slice(), h1, h2, h3],
    f: [[], [], [], []],
    m: [[], [], [], []],
    d: [], dw: [], dr: drawn, l: -1, lf: -1, tt: 0, kc: 0,
    ms: [0, 0, 0, 0], nd: -1, nz: 0, ak: 0, fst: 0, fd: [0, 0, 0, 0], rs: {}, r: null,
    ...extra
  };
}

{
  const { used, take } = bag();
  const realWin = [
    ...take(0), ...take(1), ...take(2),
    ...take(3), ...take(4), ...take(5),
    ...take(6), ...take(7), ...take(8),
    ...take(9), ...take(10), ...take(11),
    ...take(18), ...take(19), ...take(20),
    ...take(13, 2)
  ];
  assert.equal(realWin.length, 17);
  const E = baseE(realWin, realWin[realWin.length - 1], used);
  E.f[0] = [136];
  used.add(136);

  const server = X.options(E, 0);
  assert.ok(server?.hu, '自摸完成牌型時伺服器應提供胡');
  assert.ok(server?.d, '自摸提示出現時仍可選擇不胡而打牌');

  const table = new Table(X, '8811', { fast: true });
  const view = filterGame(X, { ph: 13, rule: E.rule, seats: ['a', 'b', 'c', 'd'] }, E, 0, table.fog).view;
  const client = inflateView(view, E.rule);
  assert.ok(X.options(client, 0)?.hu, '客戶端還原視圖後仍應看到自摸');

  table.G.ph = 13;
  table.G.m = { dl: 0, first: 0, n: 0, q: 0, sc: [0, 0, 0, 0] };
  for (const [id, name] of [['human', '玩家'], ['u1', '乙'], ['u2', '丙'], ['u3', '丁']]) {
    table.join({ id, token: 't-' + id, ws: { readyState: 1 } }, name);
  }
  table.G.seats = ['human', 'u1', 'u2', 'u3'];
  table.G.seats.forEach((id, i) => { table.players.get(id).seat = i; });
  table.E = E;
  const snap = table.snapshot('human');
  assert.ok(X.options(inflateView(snap.view, E.rule), 0)?.hu, '座位快照也應把自摸選項交給該玩家');
  const hu = table.intent('human', { k: 'a', q: E.q, a: 'hu' });
  assert.equal(hu.ok, true, '按自摸應被接受: ' + (hu.why || ''));
  assert.ok(table.E.r && table.E.r.k === 'hu', '自摸後應進入胡牌');
}

{
  const { used, take } = bag();
  const tenpai = [
    ...take(0), ...take(1), ...take(2),
    ...take(3), ...take(4), ...take(5),
    ...take(6), ...take(7), ...take(8),
    ...take(9), ...take(10), ...take(11),
    ...take(18), ...take(19), ...take(20),
    ...take(13)
  ];
  const flower = 136; used.add(flower);
  const drawn = take(13, 1)[0];
  const E = baseE([...tenpai, flower], flower, used, { s: 'hua' });
  E.w = [...Array(144).keys()].filter(i => !used.has(i) && i !== drawn).slice(0, 36);
  E.w[34] = drawn;
  E.tt = 0;
  assert.equal(X.options(E, 0), null, '補花停拍期間還不能自摸');
  assert.equal(X.flowerStep(E)?.[0], 'show');
  assert.equal(X.flowerStep(E)?.[0], 'take');
  assert.equal(E.s, 'act');
  assert.ok(X.options(E, 0)?.hu, '補花後摸到胡張應提示自摸');
}

{
  const { used, take } = bag();
  const hand = [
    ...take(0), ...take(1), ...take(2),
    ...take(3), ...take(4), ...take(5),
    ...take(6), ...take(7), ...take(8),
    ...take(9), ...take(10), ...take(11),
    ...take(18), ...take(19), ...take(20),
    ...take(13)
  ];
  const winTile = take(13, 1)[0];
  const E = baseE([...hand, winTile], winTile, used, { nz: 1, ak: 1, kc: 1 });
  assert.ok(X.options(E, 0)?.hu, '槓上開花應允許自摸，不可被 nz 擋住');
}

{
  const { take } = bag();
  const tenpai = [
    ...take(0), ...take(1), ...take(2),
    ...take(3), ...take(4), ...take(5),
    ...take(6), ...take(7), ...take(8),
    ...take(9), ...take(10), ...take(11),
    ...take(18), ...take(19), ...take(20),
    ...take(13)
  ];
  assert.equal(tenpai.length, 16);
  assert.equal(Ting.standingTileCount(tenpai, []), 16);
  assert.ok(Ting.findTenpaiWaits(tenpai, []).length > 0, '打出後聽牌應算得出聽張');
}

console.log('self-draw win ok');
