// 台灣規則：下家不可以槓上家打出的牌。下家仍可吃、碰、胡，自己回合仍可暗槓、加槓；對家、上家仍可明槓。
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';

const X = await loadEngine();
const RULE = { q: 1, b: 100, t: 20, s: 12, f: 0b0011111101 };

function pool() {
  const used = new Set();
  const take = (k, n = 1) => {
    const o = [];
    for (let i = 0; i < 144 && o.length < n; i++) if (X.kindOf(i) === k && !used.has(i)) { used.add(i); o.push(i); }
    if (o.length < n) throw new Error('missing kind ' + k + ' x' + n);
    return o;
  };
  const fill = (n, banned = []) => {
    const h = [];
    for (let k = 0; k < 34 && h.length < n; k++) {
      if (banned.includes(k)) continue;
      while (h.length < n) {
        const id = [...Array(144).keys()].find(i => X.kindOf(i) === k && !used.has(i));
        if (id == null) break;
        used.add(id); h.push(id);
      }
    }
    if (h.length < n) throw new Error('fill short ' + h.length);
    return h;
  };
  const rest = () => [...Array(144).keys()].filter(i => !used.has(i));
  return { take, fill, rest, used };
}

function claimState({ lf, hands, discard, melds }) {
  const used = new Set([...hands.flat(), discard, ...(melds || []).flatMap(ms => ms.flatMap(m => m.i))]);
  return {
    q: 20, s: 'claim', t: (lf + 1) % 4, dl: 0, lian: 0, wind: 0, rule: RULE,
    w: [...Array(144).keys()].filter(i => !used.has(i)),
    h: hands, f: [[], [], [], []], m: melds || [[], [], [], []],
    d: [discard], dr: -1, l: discard, lf, tt: 0, kc: 0,
    ms: [0, 0, 0, 0], nd: -1, nz: 0, ak: 0, fst: 0, fd: [0, 0, 0, 0], rs: {}, r: null
  };
}

function actState({ seat, hands, drawn, melds }) {
  const used = new Set([...hands.flat(), ...(melds || []).flatMap(ms => ms.flatMap(m => m.i))]);
  return {
    q: 21, s: 'act', t: seat, dl: 0, lian: 0, wind: 0, rule: RULE,
    w: [...Array(144).keys()].filter(i => !used.has(i)),
    h: hands, f: [[], [], [], []], m: melds || [[], [], [], []],
    d: [], dr: drawn, l: -1, lf: -1, tt: 0, kc: 0,
    ms: [0, 0, 0, 0], nd: -1, nz: 0, ak: 0, fst: 0, fd: [0, 0, 0, 0], rs: {}, r: null
  };
}

const KIND = 31; // 紅中，方便湊三張／四張

for (let lf = 0; lf < 4; lf++) {
  const xia = (lf + 1) % 4, dui = (lf + 2) % 4, shang = (lf + 3) % 4;
  const P = pool();
  const discard = P.take(KIND)[0];
  const hands = [[], [], [], []];
  hands[lf] = P.fill(16, [KIND]);
  hands[xia] = [...P.take(KIND, 3), ...P.fill(13, [KIND])];
  hands[dui] = P.fill(16, [KIND]);
  hands[shang] = P.fill(16, [KIND]);
  const E = claimState({ lf, hands, discard });

  const xiaOpt = X.options(E, xia);
  assert.ok(xiaOpt, `lf=${lf} 下家應仍有喊牌選項`);
  assert.ok(xiaOpt.pon, `lf=${lf} 下家持有三張仍應可碰`);
  assert.equal(xiaOpt.kan, undefined, `lf=${lf} 下家不可明槓上家的牌`);
  assert.equal(X.act(E, xia, 'kan'), false, `lf=${lf} 下家喊明槓應被拒絕`);
  const botXia = X.bot(E, xia);
  assert.ok(!botXia || botXia[0] !== 'kan', `lf=${lf} 電腦下家不可明槓上家的牌`);
}

for (let lf = 0; lf < 4; lf++) {
  const shang = (lf + 3) % 4;
  const P = pool();
  const discard = P.take(KIND)[0];
  const hands = [[], [], [], []];
  for (let s = 0; s < 4; s++) hands[s] = s === shang ? [...P.take(KIND, 3), ...P.fill(13, [KIND])] : P.fill(16, [KIND]);
  const E = claimState({ lf, hands, discard });
  assert.ok(X.options(E, shang)?.kan, `lf=${lf} 上家應可明槓`);
  assert.equal(X.act(E, shang, 'kan'), true, `lf=${lf} 上家明槓應被接受`);
}

for (let lf = 0; lf < 4; lf++) {
  const dui = (lf + 2) % 4;
  const P = pool();
  const discard = P.take(KIND)[0];
  const hands = [[], [], [], []];
  for (let s = 0; s < 4; s++) hands[s] = s === dui ? [...P.take(KIND, 3), ...P.fill(13, [KIND])] : P.fill(16, [KIND]);
  const E = claimState({ lf, hands, discard });
  assert.equal(X.act(E, dui, 'kan'), true, `lf=${lf} 對家明槓應被接受`);
  assert.equal(X.resolve(E, false), true);
  assert.ok(E.m[dui].some(m => m.t === 'k'), `lf=${lf} 對家明槓後應出現明槓副露`);
}

{
  const lf = 0, xia = 1;
  const P = pool();
  const discard = P.take(4)[0]; // 五萬
  const hands = [[], [], [], []];
  hands[0] = P.fill(16, [3, 4, 5]);
  hands[1] = [...P.take(3), ...P.take(5), ...P.fill(14, [3, 4, 5])]; // 四萬六萬可吃五萬
  hands[2] = P.fill(16, [3, 4, 5]);
  hands[3] = P.fill(16, [3, 4, 5]);
  const E = claimState({ lf, hands, discard });
  const chi = X.options(E, xia)?.chi;
  assert.ok(chi?.length, '下家應仍可吃上家的牌');
  const chiAt = chi.findIndex(c => c[0] === 3 && c[1] === 5);
  assert.ok(chiAt >= 0, '應有四萬六萬吃五萬');
  assert.equal(X.act(E, xia, 'chi', chiAt), true);
  assert.equal(X.resolve(E, true), true);
  assert.ok(E.m[xia].some(m => m.t === 'c'), '下家吃之後應出現順子');
}

{
  const lf = 2, xia = 3;
  const P = pool();
  const discard = P.take(KIND)[0];
  const hands = [[], [], [], []];
  hands[0] = P.fill(16, [KIND]);
  hands[1] = P.fill(16, [KIND]);
  hands[2] = P.fill(16, [KIND]);
  hands[3] = [...P.take(KIND, 2), ...P.fill(14, [KIND])];
  const E = claimState({ lf, hands, discard });
  assert.ok(X.options(E, xia)?.pon, '下家應仍可碰上家的牌');
  assert.equal(X.options(E, xia)?.kan, undefined);
  assert.equal(X.act(E, xia, 'pon'), true);
  assert.equal(X.resolve(E, true), true);
  assert.ok(E.m[xia].some(m => m.t === 'p'), '下家碰之後應出現明刻');
}

{
  const lf = 1, xia = 2;
  const P = pool();
  // 123萬 456萬 789萬 123筒 45筒 東東，聽 3筒／6筒
  const winKinds = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 27, 27];
  const discard = P.take(11)[0]; // 三筒
  const hands = [[], [], [], []];
  hands[xia] = winKinds.map(k => P.take(k)[0]);
  for (const s of [0, 1, 3]) hands[s] = P.fill(16, [11]);
  const E = claimState({ lf, hands, discard });
  assert.ok(X.options(E, xia)?.hu, '下家應仍可胡上家的牌');
  assert.equal(X.act(E, xia, 'hu'), true);
  for (const p of [0, 1, 3]) if (X.options(E, p)) X.act(E, p, 'pass');
  assert.equal(X.resolve(E, false), true);
  assert.equal(E.r?.k, 'hu');
  assert.equal(E.r.w[0].s, xia);
}

{
  const seat = 1;
  const P = pool();
  const four = P.take(KIND, 4);
  const hands = [[], [], [], []];
  hands[seat] = [...four, ...P.fill(13, [KIND])];
  for (const s of [0, 2, 3]) hands[s] = P.fill(16, [KIND]);
  const E = actState({ seat, hands, drawn: four[0] });
  const o = X.options(E, seat);
  assert.ok(o?.kong?.includes(KIND), '下家自己回合應仍可暗槓');
  assert.equal(X.act(E, seat, 'kong', KIND), true);
  assert.ok(E.m[seat].some(m => m.t === 'a'), '暗槓後應出現暗槓副露');
}

{
  const seat = 3;
  const P = pool();
  const pong = P.take(KIND, 3);
  const fourth = P.take(KIND)[0];
  const hands = [[], [], [], []];
  hands[seat] = [fourth, ...P.fill(13, [KIND])];
  for (const s of [0, 1, 2]) hands[s] = P.fill(16, [KIND]);
  const E = actState({ seat, hands, drawn: fourth, melds: [[], [], [], [{ t: 'p', i: pong }]] });
  const o = X.options(E, seat);
  assert.ok(o?.kong?.includes(KIND), '下家自己回合應仍可加槓');
  assert.equal(X.act(E, seat, 'kong', KIND), true);
  assert.equal(E.s, 'rob');
}

{
  let clock = 4_000_000;
  const table = new Table(X, '7788', { now: () => clock });
  table.join({ id: 'xia', token: 'tx', ws: { readyState: 1 } }, '下家');
  table.join({ id: 'dui', token: 'td', ws: { readyState: 1 } }, '對家');
  table.G.ph = 13;
  table.G.seats = ['bot0', 'xia', 'dui', 'bot3'];
  table.players.get('xia').seat = 1;
  table.players.get('dui').seat = 2;
  const P = pool();
  const discard = P.take(KIND)[0];
  const hands = [[], [], [], []];
  hands[0] = P.fill(16, [KIND]);
  hands[1] = [...P.take(KIND, 3), ...P.fill(13, [KIND])];
  hands[2] = P.fill(16, [KIND]);
  hands[3] = P.fill(16, [KIND]);
  table.E = claimState({ lf: 0, hands, discard });
  const snap = table.snapshot('xia');
  const view = { ...snap.view, rule: table.G.rule, w: Array(snap.view.wlen || 0).fill(0) };
  const clientOpt = X.options(view, snap.seat);
  assert.ok(clientOpt?.pon, '客戶端下家仍應看到碰');
  assert.equal(clientOpt?.kan, undefined, '客戶端下家不可看到明槓');
  const denied = table.intent('xia', { k: 'a', q: table.E.q, a: 'kan' });
  assert.equal(denied.ok, false, '伺服器應拒絕下家明槓上家的牌');
  const pong = table.intent('xia', { k: 'a', q: table.E.q, a: 'pon' });
  assert.equal(pong.ok, true, pong.why || '下家碰應被接受');
}

{
  let clock = 4_100_000;
  const table = new Table(X, '8899', { now: () => clock });
  table.join({ id: 'dui', token: 'td', ws: { readyState: 1 } }, '對家');
  table.G.ph = 13;
  table.G.seats = ['bot0', 'bot1', 'dui', 'bot3'];
  table.players.get('dui').seat = 2;
  const P = pool();
  const discard = P.take(KIND)[0];
  const hands = [[], [], [], []];
  hands[0] = P.fill(16, [KIND]);
  hands[1] = P.fill(16, [KIND]);
  hands[2] = [...P.take(KIND, 3), ...P.fill(13, [KIND])];
  hands[3] = P.fill(16, [KIND]);
  table.E = claimState({ lf: 0, hands, discard });
  const snap = table.snapshot('dui');
  const view = { ...snap.view, rule: table.G.rule, w: Array(snap.view.wlen || 0).fill(0) };
  assert.ok(X.options(view, snap.seat)?.kan, '客戶端對家仍應看到明槓');
  const ok = table.intent('dui', { k: 'a', q: table.E.q, a: 'kan' });
  assert.equal(ok.ok, true, ok.why || '對家明槓應被接受');
}

console.log('no xiajia open-kong ok');
