// 抽位與蓋牌過程：144 張牌都要一直看得到，蓋牌不得把牌面漏給客戶端
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';

const X = await loadEngine();
const N = 144;
const PH = { look: 0, turn: 1, wash: 2, clear: 5, stir: 6, line: 7, pick: 8, open: 9, seated: 10, dice: 11 };

let clock = 2_000_000;
const table = new Table(X, '8642', { fast: true, now: () => clock });
const users = [0, 1, 2, 3].map(i => ({ id: 'u' + i, token: 'tok' + i, ws: { readyState: 1 } }));
users.forEach((u, i) => table.join(u, 'V' + i));

function makeClient() {
  const shown = X.freshLayout();
  const target = shown.slice();
  let instOf = new Map();
  const poseById = new Map();
  let tilesReady = false;
  return {
    apply(tiles, ph) {
      if (ph === 3 || tiles.some(x => x.g)) return { gathering: true };
      const live = new Set(tiles.map(t => t.id));
      let remapped = 0;
      for (const [id] of [...instOf]) if (!live.has(id)) { instOf.delete(id); remapped++; }
      const taken = new Set(instOf.values()), free = [];
      for (let i = 0; i < N; i++) if (!taken.has(i)) free.push(i);
      const fresh = tiles.filter(tile => !instOf.has(tile.id) && tile.p);
      const pairs = [];
      for (const tile of fresh) for (const inst of free) {
        pairs.push([(shown[inst * 7] - tile.p[0]) ** 2 + (shown[inst * 7 + 2] - tile.p[2]) ** 2, tile.id, inst]);
      }
      pairs.sort((a, b) => a[0] - b[0]);
      const claimed = new Set();
      for (const [, id, inst] of pairs) {
        if (instOf.has(id) || claimed.has(inst)) continue;
        instOf.set(id, inst); claimed.add(inst);
      }
      for (let i = free.length - 1; i >= 0; i--) if (claimed.has(free[i])) free.splice(i, 1);
      const prev = shown.slice();
      const rematch = [];
      for (const tile of tiles) {
        let inst = instOf.get(tile.id);
        if (tile.p && tilesReady && !poseById.has(tile.id)) {
          if (inst !== undefined) instOf.delete(tile.id);
          rematch.push(tile); continue;
        }
        if (inst === undefined) { inst = free.pop(); if (inst === undefined) continue; instOf.set(tile.id, inst); }
        if (tile.p) { target.set(tile.p, inst * 7); poseById.set(tile.id, tile.p); }
        else if (poseById.has(tile.id)) target.set(poseById.get(tile.id), inst * 7);
        else if (tilesReady && shown[inst * 7 + 1] > 0) target.set(shown.subarray(inst * 7, inst * 7 + 7), inst * 7);
        else target[inst * 7 + 1] = -20;
      }
      if (rematch.length) {
        const held = new Map();
        for (const tile of tiles) if (!tile.p) { const inst = instOf.get(tile.id); if (inst !== undefined) held.set(inst, tile.id); }
        const taken = new Set(instOf.values()), pool = [];
        for (let i = 0; i < N; i++) if (!taken.has(i) || held.has(i)) pool.push(i);
        const pairs = [];
        for (const tile of rematch) for (const inst of pool) pairs.push([(shown[inst * 7] - tile.p[0]) ** 2 + (shown[inst * 7 + 2] - tile.p[2]) ** 2, tile.id, inst]);
        pairs.sort((a, b) => a[0] - b[0]);
        const claimed = new Set();
        for (const [, id, inst] of pairs) {
          if (instOf.has(id) || claimed.has(inst)) continue;
          const prevId = held.get(inst); if (prevId) instOf.delete(prevId);
          instOf.set(id, inst); claimed.add(inst);
        }
        const used = new Set(instOf.values());
        for (const tile of tiles) {
          if (tile.p || instOf.has(tile.id)) continue;
          let inst = -1; for (let i = 0; i < N; i++) if (!used.has(i)) { inst = i; break; }
          if (inst < 0) continue;
          instOf.set(tile.id, inst); used.add(inst);
        }
        for (const tile of rematch) {
          const inst = instOf.get(tile.id); if (inst === undefined) continue;
          target.set(tile.p, inst * 7); poseById.set(tile.id, tile.p);
        }
        for (const tile of tiles) {
          if (tile.p) continue;
          const inst = instOf.get(tile.id); if (inst === undefined) continue;
          if (poseById.has(tile.id)) target.set(poseById.get(tile.id), inst * 7);
          else if (shown[inst * 7 + 1] > 0) target.set(shown.subarray(inst * 7, inst * 7 + 7), inst * 7);
        }
      }
      for (const id of [...poseById.keys()]) if (!live.has(id)) poseById.delete(id);
      shown.set(target); tilesReady = true;
      return { gathering: false, remapped, prev, shown, instOf };
    }
  };
}

const client = makeClient();
const seen = new Set();
let washFrames = 0, turnFrames = 0, stirFrames = 0;
let maxJump = 0, maxJumpAt = '';
let prevIds = new Map();

function readyIfNeeded() {
  if ([PH.look, PH.seated].includes(table.G.ph) || (table.G.ph === PH.wash && washFrames >= 30)) {
    users.forEach(u => { if (table.rdOf(u.id) !== table.G.k) table.intent(u.id, { k: 'rd' }); });
  }
}

function assertVisible(snap, label) {
  assert.equal(snap.tiles.length, 144, label + ' 應有 144 張牌');
  const ids = new Set();
  for (const tile of snap.tiles) {
    assert.ok(tile.id > 0, label + ' 代號無效');
    assert.ok(!ids.has(tile.id), label + ' 代號重複');
    ids.add(tile.id);
    const real = table.fog.of(tile.id);
    assert.ok(real >= 0, label + ' 代號對不到牌');
    if (tile.p) {
      assert.equal(tile.p.length, 7, label + ' 座標長度不對');
      assert.ok(tile.p[1] > 0, label + ' 牌不在桌上 y=' + tile.p[1] + ' id=' + tile.id);
      const prev = prevIds.get(tile.id);
      if (prev) {
        const jump = Math.hypot(prev[0] - tile.p[0], prev[1] - tile.p[2]);
        assert.ok(jump < 36, label + ' 同一代號不該瞬移到桌面另一側 jump=' + jump.toFixed(2));
      }
    } else {
      assert.equal(tile.o, 1, label + ' 沒座標時應是遮住中的牌');
    }
    const faceDown = X.upY(table.P, real) <= -0.25;
    const faceUp = X.upY(table.P, real) > 0.35;
    const openedWind = (table.G.ph === PH.open || table.G.ph === PH.seated) && X.WINDS.includes(real);
    if (faceDown && table.G.ph !== PH.look && !openedWind) {
      assert.equal(tile.k, undefined, label + ' 蓋牌漏了牌面 id=' + tile.id);
    }
    if (faceUp && table.G.ph === PH.dice) {
      assert.equal(tile.k, X.kindOf(real), label + ' 抽位擲骰時翻開的牌應看得到牌面');
    }
  }
}

function assertClient(tiles, ph, label) {
  const before = client.apply(tiles, ph);
  if (before.gathering) return;
  let vanished = 0;
  for (let i = 0; i < N; i++) if (before.shown[i * 7 + 1] < 0) vanished++;
  assert.equal(vanished, 0, label + ' 客戶端有牌消失');
  for (const tile of tiles) {
    const inst = before.instOf.get(tile.id);
    assert.ok(inst !== undefined, label + ' 客戶端沒接上這張牌');
    assert.ok(before.shown[inst * 7 + 1] > 0, label + ' 客戶端牌不在桌上');
    if (tile.p) {
      assert.ok(Math.abs(before.shown[inst * 7] - tile.p[0]) < 0.03, label + ' 客戶端 x 沒對上');
      assert.ok(Math.abs(before.shown[inst * 7 + 2] - tile.p[2]) < 0.03, label + ' 客戶端 z 沒對上');
    }
    const jump = tile.p ? Math.hypot(before.prev[inst * 7] - tile.p[0], before.prev[inst * 7 + 2] - tile.p[2]) : 0;
    if (before.remapped && before.prev[inst * 7 + 1] > 0 && jump > maxJump) {
      maxJump = jump;
      maxJumpAt = label + ' remap=' + before.remapped + ' id=' + tile.id + ' from=' + before.prev[inst * 7].toFixed(2) + ',' + before.prev[inst * 7 + 2].toFixed(2) + ' to=' + tile.p[0] + ',' + tile.p[2];
    }
  }
}

for (let n = 0; n < 4000; n++) {
  readyIfNeeded();
  if (table.G.ph === PH.stir || table.G.ph === PH.wash) {
    for (let s = 0; s < 4; s++) {
      table.intent(users[s].id, { k: 'h', h: [
        [12 * Math.sin(n / 3 + s), 11 * Math.cos(n / 4 + s), 0],
        [-9 * Math.cos(n / 5 + s), 8 * Math.sin(n / 6 + s), 0]
      ] });
    }
  }
  if (table.G.ph === PH.pick) {
    const b = table.picker();
    if (b >= 0) {
      const w = [0, 1, 2, 3].find(x => !table.G.pk.includes(x));
      const uid = table.G.seats[b];
      if (uid && !String(uid).startsWith('bot')) table.intent(uid, { k: 'pt', w });
    }
  }
  clock += 50;
  table.tick(1 / 20);
  const snap = table.snapshot(users[0].id);
  const ph = snap.g.ph;
  seen.add(ph);
  if (ph === PH.stir) stirFrames++;
  if (ph === PH.turn) turnFrames++;
  if (ph === PH.wash) washFrames++;
  if ([PH.clear, PH.stir, PH.line, PH.dice, PH.pick, PH.open, PH.seated, PH.turn, PH.wash].includes(ph)) {
    const tag = 'ph=' + ph + ' n=' + n;
    assertVisible(snap, tag);
    assertClient(snap.tiles, ph, tag);
    const live = new Set(snap.tiles.map(t => t.id));
    for (const t of snap.tiles) if (t.p) prevIds.set(t.id, t.p);
    for (const id of [...prevIds.keys()]) if (!live.has(id)) prevIds.delete(id);
  }
  if (ph === PH.wash && washFrames >= 30) break;
}

for (const ph of [PH.clear, PH.stir, PH.line, PH.dice, PH.pick, PH.open, PH.seated, PH.turn, PH.wash]) {
  assert.ok(seen.has(ph), '應經過階段 ' + ph);
}
assert.ok(stirFrames > 0 && turnFrames > 0 && washFrames >= 30);
assert.ok(maxJump < 36, '換代號或蓋牌時牌不該橫越桌面，最大位移 ' + maxJump.toFixed(2) + ' @ ' + maxJumpAt);
console.log('tile visible ok', { stirFrames, turnFrames, washFrames, maxJump: +maxJump.toFixed(2), maxJumpAt });
