// 真人可碰時，電腦先過或先吃都不可關掉碰牌窗；舊計時也不可誤過新的一窗
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';

const X = await loadEngine();

function craft() {
  const used = new Set();
  const take = (k, n = 1) => {
    const o = [];
    for (let i = 0; i < 144 && o.length < n; i++) if (X.kindOf(i) === k && !used.has(i)) { used.add(i); o.push(i); }
    if (o.length < n) throw new Error('missing ' + k);
    return o;
  };
  const discard = take(4)[0]; // 五萬
  const fill = (n, banned) => {
    const h = [];
    for (let k = 0; k < 34 && h.length < n; k++) {
      if (banned.includes(k)) continue;
      const id = [...Array(144).keys()].find(i => X.kindOf(i) === k && !used.has(i));
      if (id == null) continue;
      used.add(id); h.push(id);
    }
    if (h.length < n) throw new Error('fill short ' + h.length);
    return h;
  };
  const h = [[], [], [], []];
  h[0] = fill(16, [4]);
  h[1] = [...take(3, 1), ...take(5, 1), ...fill(14, [3, 4, 5])]; // 下家可吃 四萬六萬
  h[2] = [...take(4, 2), ...fill(14, [4])]; // 真人可碰
  h[3] = fill(16, [4]);
  return {
    q: 12, s: 'claim', t: 1, dl: 0, lian: 0, wind: 0,
    rule: { q: 1, b: 100, t: 20, s: 12, f: 0b0011111101 },
    w: [...Array(144).keys()].filter(i => !used.has(i)),
    h, f: [[], [], [], []], m: [[], [], [], []],
    d: [discard], dr: -1, l: discard, lf: 0, tt: 0, kc: 0,
    ms: [0, 0, 0, 0], nd: -1, nz: 0, ak: 0, fst: 0, fd: [0, 0, 0, 0], rs: {}, r: null
  };
}

{
  const E = craft();
  assert.ok(X.options(E, 2)?.pon, '真人應可碰');
  const chi = X.options(E, 1)?.chi;
  assert.ok(chi?.length, '下家應可吃');
  const chiAt = chi.findIndex(c => c[0] === 3 && c[1] === 5);
  assert.ok(chiAt >= 0, '應有四萬六萬吃五萬');
  assert.equal(X.act(E, 1, 'chi', chiAt), true);
  assert.equal(X.resolve(E, false), false, '真人還沒決定碰時，下家先吃不可結算');
  assert.equal(E.s, 'claim');
  assert.ok(X.options(E, 2)?.pon, '真人碰牌窗仍在');
  assert.equal(X.act(E, 2, 'pon'), true);
  assert.equal(X.resolve(E, false), true);
  assert.ok(E.m[2].some(m => m.t === 'p'), '真人應能完成碰牌');
}

{
  const E = craft();
  E.ms[2] = 1;
  assert.ok(X.options(E, 2)?.pon, '過水只擋胡，不可擋碰');
}

{
  let clock = 9_000_000;
  const table = new Table(X, '1122', { now: () => clock });
  table.join({ id: 'human', token: 'th', ws: { readyState: 1 } }, '真人');
  table.G.ph = 13;
  table.G.seats = ['bot0', 'bot1', 'human', 'bot3'];
  table.players.get('human').seat = 2;
  table.E = craft();
  table.claimKey = '';
  table.claimT = 0;
  table.stepT = clock - 20000;
  table.hostPlay(clock + 900);
  assert.equal(table.E.s, 'claim', '舊的 stepT 不可讓新的碰牌窗立刻逾時');
  assert.ok(X.options(table.E, 2)?.pon);
  clock += 1000;
  table.hostPlay(clock);
  assert.equal(table.E.s, 'claim', '電腦先表態後真人仍應看得到碰');
  const r = table.intent('human', { k: 'a', q: table.E.q, a: 'pon' });
  assert.equal(r.ok, true, r.why || '');
  clock += 40;
  table.hostPlay(clock);
  assert.ok(table.E.m[2].some(m => m.t === 'p'), '真人點碰後應吃進那張牌');
}

{
  let clock = 9_500_000;
  const table = new Table(X, '3344', { now: () => clock });
  table.join({ id: 'human', token: 'th', ws: { readyState: 1 } }, '真人');
  table.G.ph = 13;
  table.G.seats = ['bot0', 'bot1', 'human', 'bot3'];
  table.players.get('human').seat = 2;
  table.E = craft();
  table.claimKey = 'claim:99:0';
  table.claimT = clock - 9000;
  table.hostPlay(clock);
  const key = table.E.s + ':' + table.E.l + ':' + table.E.lf;
  assert.equal(table.claimKey, key);
  clock += 800;
  table.hostPlay(clock);
  assert.equal(table.E.s, 'claim', '新的一窗不可沿用上一窗的逾時計時');
}

console.log('claim window ok');
