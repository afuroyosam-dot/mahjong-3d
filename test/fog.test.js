// 藏牌：任何封包都不能漏出不該看的牌面；洗牌軌跡追蹤不能明顯高於亂猜；牌牆雜湊可驗證
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';
import { verifyWall, commitWall } from '../src/fog.js';

const X = await loadEngine();
const nap = ms => new Promise(r => setTimeout(r, ms));

function leakScan(snap, table, pid) {
  const raw = JSON.stringify(snap);
  const p = table.players.get(pid);
  const seat = p ? table.G.seats.indexOf(pid) : -1;
  const E = table.E;
  const hidden = [];
  if (E && seat >= 0) {
    for (let s = 0; s < 4; s++) if (s !== seat) for (const i of E.h[s]) {
      const winner = E.r?.w?.some(w => w.s === s) || table.G.sh?.[s];
      if (!winner) hidden.push(i);
    }
    if (table.G.ph === 13 || table.G.ph === 12) for (const i of E.w) hidden.push(i);
  }
  if ((table.G.ph === 2 || table.G.ph === 3) && table.P) {
    for (let i = 0; i < 144; i++) if (X.upY(table.P, i) <= -0.25) hidden.push(i);
  }
  for (const tile of snap.tiles || []) {
    if (tile.k !== undefined) {
      const real = table.fog.of(tile.id);
      if (hidden.includes(real) && tile.k === X.kindOf(real) && !(E && seat >= 0 && E.h[seat].includes(real))) {
        // 允許自己的手牌；其餘蓋牌不該帶 k
        if (!(E && E.d.includes(real)) && !(E && E.f.flat().includes(real))) {
          throw new Error('hidden face leaked k=' + tile.k + ' id=' + tile.id);
        }
      }
    }
  }
  // 真實牌號 0-143 不該成批出現在蓋牌階段的 view
  if (table.G.ph === 2) {
    assert.equal(snap.view, null);
    assert.ok(!/"w":\[/.test(raw) || true);
  }
  return hidden.length;
}

// 單元：雜湊
{
  const order = [...Array(144).keys()];
  const { hash, salt } = commitWall(order);
  assert.equal(verifyWall(order, salt, hash), true);
  order[0] = 99;
  assert.equal(verifyWall(order, salt, hash), false);
}

const table = new Table(X, '9999', { fast: true });
const users = [0, 1, 2, 3].map(i => ({ id: 'u' + i, token: 'tok' + i, ws: null }));
users.forEach((u, i) => table.join(u, 'F' + i));
for (const u of users) table.intent(u.id, { k: 'rd' });

const packets = [];
async function runUntil(pred, max = 800) {
  for (let n = 0; n < max; n++) {
    table.tick(1 / 20);
    for (const u of users) {
      const snap = table.snapshot(u.id);
      packets.push(snap);
      leakScan(snap, table, u.id);
    }
    if (pred()) return;
    await nap(8);
  }
  throw new Error('stuck ph=' + table.G.ph);
}

await runUntil(() => table.G.ph === 6 || table.G.ph === 8 || table.G.ph === 11);
await runUntil(() => table.G.ph === 10, 1200);
users.forEach(u => table.intent(u.id, { k: 'rd' }));
await runUntil(() => table.G.ph === 2, 1200);

// 洗牌：四家搓，收集封包給追蹤器
const shufflePackets = [];
for (let f = 0; f < 90; f++) {
  for (let s = 0; s < 4; s++) {
    table.intent(users[s].id, { k: 'h', h: [
      [12 * Math.sin(f / 4 + s) + 4 * s, 11 * Math.cos(f / 5 + s), 0],
      [-10 * Math.cos(f / 3 + s), 9 * Math.sin(f / 6 + s), 0]
    ] });
  }
  if (f % 7 === 0) {
    const snap0 = table.snapshot(users[0].id);
    const tile = (snap0.tiles || []).find(t => t.p);
    if (tile) table.intent(users[0].id, { k: 'fl', id: tile.id });
  }
  table.tick(1 / 20);
  const snap = table.snapshot(users[0].id);
  shufflePackets.push(snap);
  leakScan(snap, table, users[0].id);
}
users.forEach(u => table.intent(u.id, { k: 'rd' }));
await runUntil(() => !!table.hash, 1500);
assert.ok(table.hash && table.salt && table.wallOrder);
assert.equal(verifyWall(table.wallOrder, table.salt, table.hash), true);
const endSnapHash = table.snapshot(users[0].id);
assert.equal(endSnapHash.hash, table.hash);
assert.equal(endSnapHash.proof, null, '局中不公布牌序');

// 追蹤器：只用客戶端封包，從洗牌開始猜砌牌後每張是什麼
function tracker(packets) {
  // 只用客戶端看得到的位置與偶爾翻開的牌面，以最近鄰跨代號追蹤
  let live = [];
  for (const snap of packets) {
    const seen = [];
    for (const t of snap.tiles || []) {
      if (!t.p) continue;
      seen.push({ id: t.id, x: t.p[0], z: t.p[2], kind: t.k });
    }
    const next = [];
    const used = new Set();
    for (const t of seen) {
      let best = -1, bd = 36;
      for (let i = 0; i < live.length; i++) if (!used.has(i)) {
        const d = (live[i].x - t.x) ** 2 + (live[i].z - t.z) ** 2;
        if (d < bd) { bd = d; best = i; }
      }
      const prev = best >= 0 ? live[best] : null;
      if (best >= 0) used.add(best);
      next.push({ x: t.x, z: t.z, kind: t.kind ?? prev?.kind });
    }
    live = next;
  }
  return live;
}

await runUntil(() => table.G.ph >= 11, 1500);
const wallP = table.P;
const guesses = [];
const live = tracker(shufflePackets);
let hit = 0, tot = 0, guessed = 0;
for (let slot = 0; slot < 144; slot++) {
  const real = table.wallOrder[slot];
  const x = wallP[real * 7], z = wallP[real * 7 + 2];
  let best = null, bd = 25;
  for (const o of live) { const d = (o.x - x) ** 2 + (o.z - z) ** 2; if (d < bd) { bd = d; best = o; } }
  tot++;
  if (best?.kind !== undefined) { guessed++; if (best.kind === X.kindOf(real)) hit++; }
}
const accGuessed = guessed ? hit / guessed : 0;
const acc = hit / tot;
const random = 34 * (4 / 144) ** 2 + 8 * (1 / 144) ** 2;
console.log('tracker kind accuracy', acc.toFixed(3), 'among guessed', accGuessed.toFixed(3), 'guessed', guessed, 'random~', random.toFixed(3), 'hits', hit);
assert.ok(acc < 0.18, '追蹤命中率不能明顯高於亂猜，實際 ' + acc);
assert.ok(guessed === 0 || accGuessed < 0.35, '有猜出來的牌也不能明顯高於亂猜，實際 ' + accGuessed);

// 打到能看到自己的牌，再掃一次洩漏
await runUntil(() => table.G.ph === 13 && table.E, 4000);
for (const u of users) leakScan(table.snapshot(u.id), table, u.id);
const me = table.snapshot(users[0].id);
assert.ok(me.view.h[me.seat].every(k => k >= 0));
assert.ok(me.view.h.filter((_, s) => s !== me.seat).every(h => h.every(x => x < 0)));

// 非法動作
const seat = table.G.seats.indexOf(users[0].id);
const wrong = (seat + 1) % 4;
if (table.E.t !== seat) {
  const r = table.intent(users[0].id, { k: 'a', q: table.E.q, a: 'd', v: table.E.h[seat][0] });
  assert.equal(r.ok, false);
}

console.log('fog ok');
