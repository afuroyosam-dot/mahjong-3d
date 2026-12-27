// 固定點洗牌：決定性、回滾、四邊四角覆蓋、防作弊翻面、完整牌局流程
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';
import {
  makeWashSim, makeWashLockstep, emptyFrame, emptyInput, WASH_N, WASH_HZ
} from '../shared/wash-physics.js';
import { decodePose } from '../src/pose.js';

function layout(faceDown = true) {
  const P = new Float32Array(WASH_N * 7);
  for (let i = 0; i < WASH_N; i++) {
    const b = Math.floor(i / 36), n = i % 36, c = n % 4;
    const col = 2 * (n >> 2) + (c & 1), row = 2 * b + (c >> 1);
    P.set([(col - 8.5) * 2.95, 1, (row - 3.5) * 3.95, faceDown ? 0 : 0, 0, faceDown ? 1 : 0, faceDown ? 0 : 1], i * 7);
  }
  return P;
}

function humanFrame(tick, seatsActive) {
  const frame = emptyFrame(0b1111, 9, 1);
  for (let s = 0; s < 4; s++) {
    if (!seatsActive[s]) continue;
    const inp = emptyInput();
    const x = Math.round(Math.sin(tick / 11 + s) * 12 * 4096);
    const z = Math.round(Math.cos(tick / 13 + s) * 11 * 4096);
    inp.active = 1; inp.x = x; inp.z = z;
    inp.vx = Math.round(Math.cos(tick / 11 + s) * 18 * 4096);
    inp.vz = Math.round(-Math.sin(tick / 13 + s) * 16 * 4096);
    if (s & 1) {
      inp.active2 = 1; inp.x2 = -x; inp.z2 = -z; inp.vx2 = -inp.vx; inp.vz2 = -inp.vz;
    }
    frame.seats[s] = inp;
  }
  return frame;
}

{
  const P = layout();
  const a = makeWashSim(), b = makeWashSim();
  a.loadPose(P); b.loadPose(P);
  a.setMeta(9, 1, 15); b.setMeta(9, 1, 15);
  for (let t = 0; t < 640; t++) {
    const f = humanFrame(t, [1, 1, 1, 0]);
    a.step(f); b.step(f);
  }
  assert.equal(a.checksum(), b.checksum(), '伺服器與客戶端固定點模擬 640 tick 應完全一致');
  assert.equal(a.tick, 640);
  let autoOn = 0; for (let p = 8; p < 16; p++) if (a.palms[p].on) autoOn++;
  assert.equal(autoOn, 2, '即使舊遮罩寫 15，也只該有一對代搓掌');
  const one = makeWashSim(), many = makeWashSim();
  one.loadPose(P); many.loadPose(P);
  one.setMeta(9, 1, 1); many.setMeta(9, 1, 15);
  for (let t = 0; t < 120; t++) { one.step(emptyFrame(1, 9, 1)); many.step(emptyFrame(15, 9, 1)); }
  assert.equal(one.checksum(), many.checksum(), 'autoMask 1 與 15 應跑同一條全桌代搓軌跡');
}

{
  const P = layout();
  const lockstep = makeWashSim();
  lockstep.loadPose(P); lockstep.setMeta(9, 1, 15);
  const delayed = makeWashSim();
  delayed.loadPose(P); delayed.setMeta(9, 1, 15);
  const net = makeWashLockstep(delayed);
  const history = [];
  for (let t = 0; t < 640; t++) {
    const truth = humanFrame(t, [1, 1, 0, 1]);
    lockstep.step(truth);
    history.push(truth);
    const predicted = humanFrame(t, [1, 0, 0, 0]);
    predicted.autoMask = 15; predicted.seed = 9; predicted.gen = 1;
    if (t >= 6) {
      const late = history[t - 6];
      predicted.seats[1] = late.seats[1];
      predicted.seats[3] = late.seats[3];
    }
    net.step(predicted);
    if (t >= 6) net.applyCanonical(t - 6, history[t - 6]);
  }
  for (let t = 634; t < 640; t++) net.applyCanonical(t, history[t]);
  assert.equal(delayed.checksum(), lockstep.checksum(), '延遲 6 tick 的遠端輸入回滾後應與 lockstep 相同');
}

{
  const P = layout();
  const sim = makeWashSim();
  sim.loadPose(P);
  const spots = [[0, 31.2], [0, -31.2], [31.2, 0], [-31.2, 0], [-30.2, -30.2], [30.2, -30.2], [30.2, 30.2], [-30.2, 30.2]];
  for (let i = 8; i < WASH_N; i++) sim.setTile(i, ((i % 12) - 5.5) * 3.1, (Math.floor(i / 12) - 5.5) * 3.1);
  spots.forEach((s, i) => sim.setTile(i, s[0], s[1]));
  sim.setMeta(3, 1, 1);
  const start = spots.map(s => ({ x: s[0], z: s[1], r: Math.hypot(s[0], s[1]) }));
  const minR = start.map(s => s.r);
  for (let t = 0; t < 8 * WASH_HZ; t++) {
    sim.step(emptyFrame(1, 3, 1));
    for (let i = 0; i < 8; i++) {
      const p = sim.pos(i);
      minR[i] = Math.min(minR[i], Math.hypot(p[0], p[2]));
    }
  }
  let edge = 0;
  for (let i = 0; i < WASH_N; i++) {
    const p = sim.pos(i);
    if (Math.abs(p[0]) > 28.8 || Math.abs(p[2]) > 28.8) edge++;
  }
  spots.forEach((s, i) => {
    const p = sim.pos(i);
    const d = Math.hypot(p[0] - s[0], p[2] - s[1]);
    const inward = start[i].r - Math.hypot(p[0], p[2]);
    const scooped = start[i].r - minR[i];
    assert.ok(d > 4, `邊角 ${i} 應被推動，位移 ${d}`);
    assert.ok(scooped > 4, `邊角 ${i} 應曾被舀向桌心，最近內移 ${scooped}`);
    assert.ok(inward > 2.2 || Math.hypot(p[0], p[2]) < 28.2, `邊角 ${i} 洗完不該停在木框，內移 ${inward} r=${Math.hypot(p[0], p[2])}`);
  });
  assert.ok(edge <= 14, `不該留下邊角牌堆，外圈張數 ${edge}`);
}

{
  const X = await loadEngine();
  let clock = 8_000_000;
  const table = new Table(X, '1357', { fast: true, now: () => clock });
  const users = [0, 1, 2, 3].map(i => ({ id: 'w' + i, token: 'wt' + i, ws: { readyState: 1 } }));
  users.forEach((u, i) => table.join(u, 'W' + i));
  const step = (n = 1) => { for (let i = 0; i < n; i++) { clock += 50; table.tick(1 / 20); } };
  users.forEach(u => table.intent(u.id, { k: 'rd' }));
  for (let n = 0; n < 900 && table.G.ph !== 10; n++) {
    if (table.G.ph === 8) {
      const b = table.picker();
      if (b >= 0) {
        const w = [0, 1, 2, 3].find(x => !table.G.pk.includes(x));
        table.intent(table.G.seats[b], { k: 'pt', w });
      }
    }
    step();
  }
  assert.equal(table.G.ph, 10, '應完成抽位');
  users.forEach(u => table.intent(u.id, { k: 'rd' }));
  for (let n = 0; n < 500 && table.G.ph !== 2; n++) step();
  assert.equal(table.G.ph, 2, '應進入洗牌');
  step(2);
  assert.ok(table.wash, '洗牌應啟動固定點物理');
  const snap = table.snapshot(users[0].id);
  assert.ok(snap.wash && snap.wash.start, '進入洗牌應送出起始快照');
  assert.equal(snap.wash.start.tiles.length, 144 * 8);
  const rawStart = JSON.stringify(snap.wash.start);
  assert.ok(!/"kind"/.test(rawStart) && !/"k":/.test(rawStart), '起始快照不該帶牌種');

  const packets = [];
  const faceHist = Array.from({ length: 144 }, () => []);
  for (let f = 0; f < 36; f++) {
    for (let s = 0; s < 4; s++) {
      table.intent(users[s].id, { k: 'h', h: [[9 * Math.sin(f / 4 + s), 8 * Math.cos(f / 5 + s), 0]] });
      table.intent(users[s].id, { k: 'wi', tick: table.washTick, h: [[9 * Math.sin(f / 4 + s), 8 * Math.cos(f / 5 + s), 0]] });
    }
    if (f === 4) {
      const tile = (table.snapshot(users[0].id).tiles || []).find(t => t.p);
      if (tile) table.intent(users[0].id, { k: 'fl', id: tile.id });
    }
    if (f === 10) table.intent(users[1].id, { k: 'sl', x: 2, z: -1 });
    step();
    const s0 = table.snapshot(users[0].id);
    packets.push(s0);
    const bins = table.binaryPoses();
    const decoded = decodePose(bins.get(users[0].id));
    const slots = decoded.key ? decoded.slots : decoded.changes;
    for (const tile of s0.tiles || []) {
      const real = table.fog.of(tile.id);
      const faceDown = real >= 0 && table.wash.face[real] < 0;
      if (faceDown) assert.equal(tile.k, undefined, '蓋牌封包不可帶牌種');
      if (!faceDown && real >= 0) assert.equal(tile.k, X.kindOf(real), '翻開的牌應立刻給固定牌種');
    }
    for (const slot of slots || []) {
      if (slot.k === undefined) continue;
      const real = table.fog.of(slot.id);
      if (real >= 0 && table.wash.face[real] < 0) throw new Error('二進位蓋牌洩漏牌種');
    }
    for (let i = 0; i < 144; i++) faceHist[i].push(table.wash.face[i] > 0 ? 1 : 0);
    const raw = JSON.stringify(s0);
    for (let i = 0; i < 144; i++) {
      if (table.wash.face[i] < 0) {
        const kind = X.kindOf(i);
        const eph = table.fog.eph[i];
        if (raw.includes(`"id":${eph}`) && raw.includes(`"k":${kind}`)) {
          const tile = (s0.tiles || []).find(t => t.id === eph);
          if (tile && tile.k !== undefined) throw new Error('JSON 蓋牌洩漏');
        }
      }
    }
  }
  for (let i = 0; i < 144; i++) {
    let flips = 0;
    for (let k = 1; k < faceHist[i].length; k++) if (faceHist[i][k] !== faceHist[i][k - 1]) flips++;
    assert.ok(flips <= 4, `牌 ${i} 翻面不該閃爍，變化 ${flips}`);
  }

  users.forEach(u => table.intent(u.id, { k: 'rd' }));
  for (let n = 0; n < 800 && table.G.ph === 2; n++) step();
  assert.notEqual(table.G.ph, 2, '洗牌後應離開');
  for (let n = 0; n < 1200 && !table.hash; n++) step();
  assert.ok(table.hash, '砌牌後應有牌牆雜湊');
  for (let n = 0; n < 1600 && table.G.ph !== 13; n++) step();
  assert.equal(table.G.ph, 13, '應進入打牌');
  table.G.m = table.G.m || { re: 0 };
  table.E = table.E || { r: {} };
  table.nextHand();
  assert.equal(table.G.ph, 2, '下一局應就地推倒重洗');
  step(4);
  assert.ok(table.wash, '重洗也應使用固定點物理');
}

{
  const X = await loadEngine();
  let clock = 9_000_000;
  const table = new Table(X, '2468', { fast: true, now: () => clock });
  const human = { id: 'face0', token: 'facetok', ws: { readyState: 1 } };
  table.join(human, '阿芳');
  table.intent(human.id, { k: 'ab', i: -1 });
  table.intent(human.id, { k: 'ab', i: -1 });
  table.intent(human.id, { k: 'ab', i: -1 });
  const step = (n = 1) => { for (let i = 0; i < n; i++) { clock += 50; table.tick(1 / 20); } };
  table.intent(human.id, { k: 'rd' });
  for (let n = 0; n < 900 && table.G.ph !== 10; n++) {
    if (table.G.ph === 8) {
      const b = table.picker();
      if (b >= 0) {
        const w = [0, 1, 2, 3].find(x => !table.G.pk.includes(x));
        table.intent(table.G.seats[b], { k: 'pt', w });
      }
    }
    step();
  }
  table.intent(human.id, { k: 'rd' });
  for (let n = 0; n < 500 && table.G.ph !== 2; n++) step();
  assert.equal(table.G.ph, 2, '應進入洗牌');
  step(3);
  table.intent(human.id, { k: 'au', on: 0 });
  step(1);
  const snap0 = table.snapshot(human.id);
  const flipped = [];
  for (const tile of (snap0.tiles || []).filter(t => t.p).slice(0, 8)) {
    table.intent(human.id, { k: 'fl', id: tile.id });
    flipped.push(tile.id);
  }
  step(4);
  const before = table.snapshot(human.id);
  const faceUp = [];
  for (let i = 0; i < 144; i++) {
    if (table.wash.face[i] > 0) faceUp.push(i);
  }
  assert.ok(faceUp.length >= 1, '翻牌後桌上應有正面朝上的牌');
  const kindAt = new Int16Array(144).fill(-1);
  const apply = snap => {
    for (const tile of snap.tiles || []) {
      const real = table.fog.of(tile.id);
      if (real < 0) continue;
      if (tile.k !== undefined) kindAt[real] = tile.k;
      else if (table.wash.face[real] > 0 && kindAt[real] >= 0) { /* 正面朝上保留牌面 */ }
      else kindAt[real] = -1;
    }
  };
  apply(before);
  for (const i of faceUp) {
    const tile = (before.tiles || []).find(t => table.fog.of(t.id) === i);
    assert.ok(tile && tile.k === X.kindOf(i), '停止代搓前正面牌應有牌種');
    assert.equal(tile.o, undefined, '正面朝上的牌不該被手掌遮住');
    assert.ok(tile.p, '正面朝上的牌應持續傳送座標');
  }

  assert.equal(table.intent(human.id, { k: 'au', on: 0 }).ok, true);
  step(3);
  const after = table.snapshot(human.id);
  apply(after);
  table.prepareFog();
  const bins = table.binaryPoses();
  const decoded = decodePose(bins.get(human.id));
  const slots = decoded.key ? decoded.slots : decoded.changes;
  for (const i of faceUp) {
    if (table.wash.face[i] <= 0) continue;
    const tile = (after.tiles || []).find(t => table.fog.of(t.id) === i);
    assert.ok(tile, '停止代搓後正面牌仍應出現在快照');
    assert.equal(tile.k, X.kindOf(i), '停止代搓不可拿掉正面牌的牌種');
    assert.notEqual(kindAt[i], -1, '停止代搓不可把正面牌 kindAt 設成 -1');
    assert.equal(kindAt[i], X.kindOf(i));
    assert.ok(tile.p, '停止代搓後正面牌仍應有座標');
    const slot = (slots || []).find(s => table.fog.of(s.id) === i);
    if (slot) {
      assert.notEqual(slot.c, 1, '差分不可清除正面牌面');
      if (slot.k !== undefined) assert.equal(slot.k, X.kindOf(i));
    }
  }

  table.intent(human.id, { k: 'au', on: 1 });
  step(2);
  table.intent(human.id, { k: 'au', on: 0 });
  step(2);
  const again = table.snapshot(human.id);
  for (const i of faceUp) {
    if (table.wash.face[i] <= 0) continue;
    const tile = (again.tiles || []).find(t => table.fog.of(t.id) === i);
    assert.equal(tile?.k, X.kindOf(i), '反覆開關代搓仍應保留正面牌種');
  }
}

{
  const P = layout(false);
  const sim = makeWashSim();
  sim.loadPose(P);
  for (let i = 0; i < WASH_N; i++) sim.face[i] = 1;
  sim.setMeta(5, 1, 1);
  for (let t = 0; t < 8 * WASH_HZ; t++) sim.step(emptyFrame(1, 5, 1));
  let stillUp = 0;
  for (let i = 0; i < WASH_N; i++) if (sim.face[i] > 0) stillUp++;
  assert.ok(stillUp <= 8, `代搓掃過後正面牌應被蓋回，仍朝上 ${stillUp}`);
}

{
  const P = layout(true);
  const a = makeWashSim(), b = makeWashSim();
  a.loadPose(P); b.loadPose(P);
  a.setMeta(11, 1, 1); b.setMeta(11, 1, 1);
  const upEvents = [];
  let maxUp = 0, sawDownAfterUp = 0;
  const seenUp = new Set();
  for (let t = 0; t < 10 * WASH_HZ; t++) {
    const prev = [];
    for (let i = 0; i < WASH_N; i++) prev[i] = a.face[i];
    a.step(emptyFrame(1, 11, 1));
    b.step(emptyFrame(1, 11, 1));
    let up = 0, newly = 0;
    for (let i = 0; i < WASH_N; i++) {
      if (a.face[i] > 0) up++;
      if (prev[i] < 0 && a.face[i] > 0) { newly++; upEvents.push({ t, i }); seenUp.add(i); }
      if (seenUp.has(i) && prev[i] > 0 && a.face[i] < 0) sawDownAfterUp++;
      assert.equal(a.face[i], b.face[i], `同一 tick 兩端應翻同一張牌 t=${t} i=${i}`);
    }
    assert.ok(newly <= 1, `一次只該偶爾翻開一張，實際 ${newly}`);
    maxUp = Math.max(maxUp, up);
  }
  assert.ok(upEvents.length >= 3, `10 秒代搓應偶爾翻開幾張，實際 ${upEvents.length}`);
  assert.ok(upEvents.length <= 8, `翻開次數應自然，不可整桌翻面，實際 ${upEvents.length}`);
  if (upEvents.length >= 2) {
    const gap = upEvents[1].t - upEvents[0].t;
    assert.ok(gap >= 80 && gap <= 200, `翻開間隔應約 1.5–3 秒，實際 ${gap} tick`);
  }
  assert.ok(maxUp <= 4, `同時朝上的牌不該太多，最多 ${maxUp}`);
  assert.ok(sawDownAfterUp >= 1, '翻開的牌之後應再被蓋回');
  assert.equal(a.checksum(), b.checksum());
}

console.log('wash lockstep ok');
