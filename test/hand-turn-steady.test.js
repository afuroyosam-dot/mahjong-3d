// 自動理牌開啟時，別人摸打不可改本家手牌目標；自己理牌重排也不可把站著手牌彈起來
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const H = require('./load.cjs')(['hand.js'], 'autoSortedHand,handAutoSignature');
const X = await loadEngine();

let clock = 9_000_000;
const table = new Table(X, '4242', { now: () => clock });
const users = [0, 1, 2, 3].map(i => ({ id: 'h' + i, token: 'ht' + i, ws: { readyState: 1 } }));
users.forEach((u, i) => table.join(u, 'H' + i));
users.forEach(u => table.intent(u.id, { k: 'rd' }));
const step = (n = 1) => { for (let i = 0; i < n; i++) { clock += 25; table.tick(1 / 40); } };
const readyIfNeeded = () => {
  if ([0, 10, 2, 14].includes(table.G.ph)) users.forEach(u => { if (table.rdOf(u.id) !== table.G.k) table.intent(u.id, { k: 'rd' }); });
};

for (let n = 0; n < 40000 && table.G.ph !== 13; n++) {
  readyIfNeeded();
  if (table.G.ph === 6 || table.G.ph === 2) {
    for (let s = 0; s < 4; s++) table.intent(users[s].id, { k: 'h', h: [[12 * Math.sin(n / 3 + s), 11 * Math.cos(n / 4 + s), 0]] });
  }
  if (table.G.ph === 8) {
    const b = table.picker();
    if (b >= 0) {
      const w = [0, 1, 2, 3].find(x => !table.G.pk.includes(x));
      table.intent(table.G.seats[b], { k: 'pt', w });
    }
  }
  if (table.G.ph === 11 && table.G.dv) step(80);
  step();
}
assert.equal(table.G.ph, 13, '應進入打牌');

const me = 0;
function clientOrder() {
  const snap = table.snapshot(users[me].id);
  const hid = snap.view.hid[me], h = snap.view.h[me];
  const kindOfId = id => {
    const i = hid.indexOf(id);
    return i >= 0 && h[i] >= 0 ? X.kindOf(h[i]) : 99;
  };
  const tieOfId = id => {
    const i = hid.indexOf(id);
    return i >= 0 ? h[i] : id;
  };
  let drawn = -1;
  const E = table.E;
  if (E.dr >= 0 && E.t === me && (E.s === 'act' || E.s === 'hua') && hid.length) {
    const syn = X.kindOf(E.dr) < 34 ? X.kindOf(E.dr) * 4 : 136 + (X.kindOf(E.dr) - 34);
    if (h[h.length - 1] === syn) drawn = hid[hid.length - 1];
  }
  return { hid, order: H.autoSortedHand(hid, drawn, kindOfId, tieOfId), sig: H.handAutoSignature(hid, drawn, kindOfId), drawn };
}

function actBot() {
  const E = table.E; if (!E || table.G.ph !== 13) return;
  if (E.s === 'act') {
    if (table.sim.busy()) return; // 等摸牌飛完再打，才看得到從牌牆浮起
    const mv = X.bot(E, E.t); if (mv) table.perform(E.t, ...mv);
  } else if (E.s === 'claim' || E.s === 'rob') {
    for (let s = 0; s < 4; s++) { const o = X.options(E, s); if (o && !E.rs[s]) table.perform(s, 'pass'); }
  }
}

let prev = clientOrder();
let orderFlips = 0, hop = 0, samples = 0, draws = 0, lifted = 0, flew = 0;
let prevY = table.E.h[me].map(i => table.P[i * 7 + 1]);
let prevIds = table.E.h[me].slice();
let drawTrack = null;

for (let n = 0; n < 900 && table.G.ph === 13 && !table.E.r; n++) {
  actBot();
  step(3);
  samples++;
  const cur = clientOrder();
  if (table.E.t !== me && cur.sig === prev.sig && cur.order.join() !== prev.order.join()) orderFlips++;
  const ids = table.E.h[me];
  if (table.E.t !== me && ids.join() === prevIds.join()) {
    for (let k = 0; k < ids.length; k++) {
      const y = table.P[ids[k] * 7 + 1];
      if (prevY[k] > 1.9 && prevY[k] < 2.6 && y > 2.85) hop++;
    }
  }
  if (table.E.t === me && table.E.dr >= 0 && (table.E.s === 'act' || table.E.s === 'hua')) {
    const i = table.E.dr, o = i * 7;
    const y = table.P[o + 1], z = table.P[o + 2], x = table.P[o];
    const depth = x * Math.sin(me * Math.PI / 2) + z * Math.cos(me * Math.PI / 2);
    if (!drawTrack || drawTrack.id !== i) {
      drawTrack = { id: i, minO: depth, maxY: y, startO: depth };
      draws++;
    } else {
      drawTrack.minO = Math.min(drawTrack.minO, depth);
      drawTrack.maxY = Math.max(drawTrack.maxY, y);
    }
    if (drawTrack.maxY > 3.2) lifted++;
    if (depth - drawTrack.minO > 4) flew++;
  } else drawTrack = null;
  prev = cur;
  prevIds = ids.slice();
  prevY = ids.map(i => table.P[i * 7 + 1]);
}

assert.ok(samples > 40, '應能觀察多輪摸打');
assert.equal(orderFlips, 0, '別人回合自動理牌順序不可翻轉');
assert.equal(hop, 0, '別人回合站著手牌不可被彈起 hop=' + hop);
assert.ok(draws >= 1, '應觀察到本家摸牌');
assert.ok(lifted >= 1, '本家摸牌應從牌牆浮起');
assert.ok(flew >= 1, '本家摸牌應從牌牆飛入手牌列');
console.log('hand turn steady ok', { samples, orderFlips, hop, draws, lifted, flew });
