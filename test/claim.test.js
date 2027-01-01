// 打牌：別人打出可吃碰槓胡的牌時，伺服器進入 claim，把選項留給真人，並接受真人的喊牌
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';

const X = await loadEngine();
let clock = 3_000_000;
const table = new Table(X, '1357', { now: () => clock });
const users = [0, 1, 2, 3].map(i => ({ id: 'u' + i, token: 'tok' + i, ws: { readyState: 1 } }));
users.forEach((u, i) => table.join(u, 'P' + i));
users.forEach(u => table.intent(u.id, { k: 'rd' }));

const step = (n = 1) => { for (let i = 0; i < n; i++) { clock += 25; table.tick(1 / 40); } };
const readyIfNeeded = () => {
  if ([0, 10, 2, 14].includes(table.G.ph)) users.forEach(u => { if (table.rdOf(u.id) !== table.G.k) table.intent(u.id, { k: 'rd' }); });
};

for (let n = 0; n < 30000 && table.G.ph !== 13; n++) {
  readyIfNeeded();
  if (table.G.ph === 6 || table.G.ph === 2) {
    for (let s = 0; s < 4; s++) table.intent(users[s].id, { k: 'h', h: [[12 * Math.sin(n / 3 + s), 11 * Math.cos(n / 4 + s), 0], [-9 * Math.cos(n / 5 + s), 8 * Math.sin(n / 6 + s), 0]] });
  }
  if (table.G.ph === 8) {
    const b = table.picker();
    if (b >= 0) {
      const w = [0, 1, 2, 3].find(x => !table.G.pk.includes(x));
      const uid = table.G.seats[b];
      if (uid && !String(uid).startsWith('bot')) table.intent(uid, { k: 'pt', w });
    }
  }
  step();
}
assert.equal(table.G.ph, 13, '應進入打牌');
assert.ok(table.E, '應有牌局');

function claimChance() {
  const E = table.E;
  if (!E || E.s !== 'act') return null;
  const seat = E.t;
  for (const tile of E.h[seat]) {
    const k = X.kindOf(tile);
    for (let p = 0; p < 4; p++) {
      if (p === seat) continue;
      const c = Array(34).fill(0);
      for (const i of E.h[p]) { const kk = X.kindOf(i); if (kk < 34) c[kk]++; }
      const pon = c[k] >= 2, kong = c[k] >= 3;
      let chi = false;
      if (p === (seat + 1) % 4 && k < 27) {
        const r = k % 9;
        chi = [[-2, -1], [-1, 1], [1, 2]].some(([a, b]) => r + a >= 0 && r + b < 9 && c[k + a] && c[k + b]);
      }
      const hu = (() => { c[k]++; const ok = X.options({ ...E, s: 'claim', l: tile, lf: seat, rs: {}, ms: E.ms }, p)?.hu; c[k]--; return !!ok; })();
      if (pon || kong || chi || hu) return { seat, tile, p, pon, kong, chi, hu };
    }
  }
  return null;
}

let found = null;
for (let n = 0; n < 500 && !found; n++) {
  const E = table.E;
  if (E.r) break;
  if (E.s === 'draw') { table.perform(E.t, 'draw'); step(2); continue; }
  if (E.s === 'hua' || E.s === 'flower') { step(30); continue; }
  if (E.s === 'claim' || E.s === 'rob') {
    for (let p = 0; p < 4; p++) if (X.options(E, p)) X.act(E, p, 'pass');
    X.resolve(E, true); step(3); continue;
  }
  if (E.s === 'act') {
    found = claimChance();
    if (found) break;
    const choice = X.bot(E, E.t);
    if (choice) table.perform(E.t, ...choice);
    step(6);
  } else step(4);
}
assert.ok(found, '應找到可喊牌的出牌');

const discarder = users.find(u => table.G.seats[found.seat] === u.id);
const claimerId = table.G.seats[found.p];
assert.ok(discarder && claimerId && !String(claimerId).startsWith('bot'));
assert.equal(table.perform(found.seat, 'd', found.tile), true);
assert.equal(table.E.s, 'claim');

const snap = table.snapshot(claimerId);
assert.equal(snap.view.s, 'claim');
assert.ok(Array.isArray(snap.view.ms), '客戶端需要 ms 才能計算吃碰槓胡');
const view = { ...snap.view, rule: table.G.rule, w: Array(snap.view.wlen || 0).fill(0) };
const opt = X.options(view, snap.seat);
assert.ok(opt, '真人座位應收到喊牌選項');
assert.ok(opt.pon || opt.kan || opt.chi || opt.hu, '選項應包含吃碰槓胡之一');

clock += 800;
table.tick(1 / 40);
assert.equal(table.E.s, 'claim', '真人尚未決定前不可立刻跳過');
assert.ok(X.options(table.E, found.p), '等待期間選項仍在');

const action = opt.hu ? 'hu' : opt.kan ? 'kan' : opt.pon ? 'pon' : 'chi';
const payload = { k: 'a', q: table.E.q, a: action, v: action === 'chi' ? 0 : undefined };
const result = table.intent(claimerId, payload);
assert.equal(result.ok, true, '真人喊牌應被接受: ' + (result.why || ''));
assert.ok(table.E.rs[found.p], '應記下真人的喊牌');
for (let p = 0; p < 4; p++) {
  if (p === found.p) continue;
  const other = X.options(table.E, p);
  if (!other) continue;
  const uid = table.G.seats[p];
  if (uid && !String(uid).startsWith('bot')) table.intent(uid, { k: 'a', q: table.E.q, a: 'pass' });
}
clock += 900;
table.tick(1 / 40);
if (action === 'pon') assert.ok(table.E.m[found.p].some(m => m.t === 'p'), '碰之後應出現明刻');
if (action === 'chi') assert.ok(table.E.m[found.p].some(m => m.t === 'c'), '吃之後應出現順子');
if (action === 'hu') assert.ok(table.E.r, '胡之後應進入結算');
console.log('claim flow ok', action, 'seat', found.p);
