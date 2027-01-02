// 搓東南西北：其餘 140 張完全不動，四張風牌全程蓋牌，代搓只在桌心
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';
import { makeStirSim, STIR_WINDS, stirAutoHandTick } from '../shared/wash-physics.js';
import { stirAutoHand } from '../src/autoshuffle.js';
import { decodePose } from '../src/pose.js';

const X = await loadEngine();
const PH = { stir: 6, line: 7, pick: 8, open: 9 };
const faceUp = (P, i) => X.upY(P, i) > -0.25;
const radius = (P, i) => Math.hypot(P[i * 7], P[i * 7 + 2]);

{
  const sim = makeStirSim();
  const P = X.freshLayout();
  for (let i = 0; i < 144; i++) {
    if (STIR_WINDS.includes(i)) P.set([(STIR_WINDS.indexOf(i) - 1.5) * 5, 1, 0, 0, 0, 0, 1], i * 7); // 故意正面朝上
    else {
      const a = i * 0.37, r = 28;
      P.set([Math.cos(a) * r, 1, Math.sin(a) * r, 0, 0, 1, 0], i * 7);
    }
  }
  sim.loadPose(P);
  sim.writePose(P);
  for (const i of STIR_WINDS) assert.ok(X.upY(P, i) <= -0.25, '載入時風牌必須立刻蓋回');
  const before = STIR_WINDS.map(i => sim.pos(i));
  const outer0 = [];
  for (let i = 0; i < 144; i++) if (!STIR_WINDS.includes(i)) outer0[i] = sim.pos(i);
  for (let t = 0; t < 90; t++) {
    const seats = [0, 1, 2, 3].map(() => ({ active: 0 }));
    seats[0] = {
      active: 1,
      x: Math.round(Math.sin(t / 6) * 6 * 4096),
      z: Math.round(Math.cos(t / 6) * 6 * 4096),
      vx: Math.round(Math.cos(t / 6) * 40 * 4096),
      vz: Math.round(-Math.sin(t / 6) * 40 * 4096)
    };
    sim.step({ autoMask: 1, seed: 3, seats });
    sim.writePose(P);
    for (const i of STIR_WINDS) assert.ok(X.upY(P, i) <= -0.25, '搓風過程風牌不可翻開 t=' + t);
  }
  let movedOther = 0, maxOther = 0, movedWind = 0;
  for (let i = 0; i < 144; i++) {
    const p = sim.pos(i);
    if (STIR_WINDS.includes(i)) {
      const b = before[STIR_WINDS.indexOf(i)];
      if (Math.hypot(p[0] - b[0], p[2] - b[2]) > 1.2) movedWind++;
      assert.ok(Math.hypot(p[0], p[2]) <= 8.4, '風牌應留在縮小後的桌心搓牌區');
    } else {
      const d = Math.hypot(p[0] - outer0[i][0], p[2] - outer0[i][2]);
      if (d > 1e-9) movedOther++;
      maxOther = Math.max(maxOther, d);
    }
  }
  assert.equal(movedOther, 0, '固定點搓風時非風牌位移必須是 0，最大 ' + maxOther);
  assert.equal(movedWind, 4, '四張風牌都應被搓動');
  const order0 = STIR_WINDS.slice().sort((a, b) => before[STIR_WINDS.indexOf(a)][0] - before[STIR_WINDS.indexOf(b)][0]);
  const order1 = STIR_WINDS.slice().sort((a, b) => sim.pos(a)[0] - sim.pos(b)[0]);
  assert.notDeepEqual(order0, order1, '搓動後風牌左右順序應能互換');
}

{
  // 客戶端畫面是 instance 索引，風牌不一定落在 108/112/116/120
  const instWinds = [3, 17, 88, 141];
  const sim = makeStirSim(instWinds);
  const P = X.freshLayout();
  for (let i = 0; i < 144; i++) {
    if (instWinds.includes(i)) P.set([(instWinds.indexOf(i) - 1.5) * 5, 1, 0, 0, 0, 1, 0], i * 7);
    else {
      const a = i * 0.41, r = 28;
      P.set([Math.cos(a) * r, 1, Math.sin(a) * r, 0, 0, 1, 0], i * 7);
    }
  }
  sim.loadPose(P);
  sim.writePose(P);
  const outer0 = [];
  for (let i = 0; i < 144; i++) if (!instWinds.includes(i)) outer0[i] = [P[i * 7], P[i * 7 + 2]];
  for (let t = 0; t < 60; t++) {
    sim.step({
      autoMask: 1, seed: 9,
      seats: [{ active: 1, x: Math.round(Math.cos(t / 5) * 30 * 4096), z: Math.round(Math.sin(t / 5) * 30 * 4096), vx: Math.round(40 * 4096), vz: Math.round(-20 * 4096) }, { active: 0 }, { active: 0 }, { active: 0 }]
    });
  }
  sim.writePose(P);
  let movedOther = 0;
  for (let i = 0; i < 144; i++) {
    if (instWinds.includes(i)) {
      assert.ok(X.upY(P, i) <= -0.25, '自訂風牌索引也必須蓋牌');
      continue;
    }
    if (Math.hypot(P[i * 7] - outer0[i][0], P[i * 7 + 2] - outer0[i][1]) > 1e-9) movedOther++;
  }
  assert.equal(movedOther, 0, '就算手掃過外圈，非指定風牌也不可被推動');
}

{
  for (let t = 0; t < 240; t++) {
    const h = stirAutoHandTick(0, 11, t);
    assert.ok(Math.hypot(h[0], h[1]) < 6.6, '搓風代搓軌跡應留在縮小後的桌心');
    const g = stirAutoHand(0, 11, t / 60);
    assert.ok(Math.hypot(g[0], g[1]) < 6.6, '客戶端搓風代搓也應留在縮小後的桌心');
  }
}

let clock = 3_000_000;
const table = new Table(X, '7788', { fast: true, now: () => clock });
const human = { id: 's0', token: 'stok', ws: { readyState: 1 } };
table.join(human, '阿風');
table.intent(human.id, { k: 'ab', i: -1 });
table.intent(human.id, { k: 'ab', i: -1 });
table.intent(human.id, { k: 'ab', i: -1 });
const step = (n = 1) => { for (let i = 0; i < n; i++) { clock += 50; table.tick(1 / 20); } };
table.intent(human.id, { k: 'rd' });
for (let n = 0; n < 500 && table.G.ph !== PH.stir; n++) step();
assert.equal(table.G.ph, PH.stir, '應進入搓風牌');
step(1);
assert.ok(table.stir, '搓風應使用固定點引擎');
assert.equal(table.intent(human.id, { k: 'fl', id: table.fog.eph[X.WINDS[0]] }).ok, false, '搓風時不可翻牌');
assert.equal(table.intent(human.id, { k: 'au', on: 1 }).ok, true, '搓風時應可代搓');

const before = table.P.slice();
const winds = new Set(X.WINDS);
const peri0 = [];
for (let i = 0; i < 144; i++) {
  if (winds.has(i)) assert.ok(!faceUp(table.P, i), '搓風開始時風牌必須蓋牌');
  else peri0[i] = [table.P[i * 7], table.P[i * 7 + 1], table.P[i * 7 + 2]];
}

let movedWind = 0, maxWind = 0, leaked = 0, autoOuter = 0;
const windMoved = new Set();
for (let f = 0; f < 80 && table.G.ph === PH.stir; f++) {
  table.intent(human.id, {
    k: 'h',
    h: [
      [32 * Math.sin(f / 3), 32 * Math.cos(f / 3), 0],
      [-30 * Math.cos(f / 4), 30 * Math.sin(f / 4), 0]
    ]
  });
  if (f % 5 === 0) table.intent(human.id, { k: 'fl', id: table.fog.eph[X.WINDS[f % 4]] });
  step();
  if (table.G.ph !== PH.stir) break;
  for (let i = 0; i < 144; i++) {
    if (winds.has(i)) {
      assert.ok(!faceUp(table.P, i), '搓風全程風牌不可翻開');
      assert.ok(Math.hypot(table.P[i * 7], table.P[i * 7 + 2]) <= 8.4, '風牌不可離開縮小後的搓牌區');
      const d = Math.hypot(table.P[i * 7] - before[i * 7], table.P[i * 7 + 2] - before[i * 7 + 2]);
      maxWind = Math.max(maxWind, d);
      if (d > 0.8) windMoved.add(i);
    } else {
      const d = Math.hypot(table.P[i * 7] - peri0[i][0], table.P[i * 7 + 1] - peri0[i][1], table.P[i * 7 + 2] - peri0[i][2]);
      assert.ok(d <= 1e-6, '外圈非風牌必須完全不動，位移 ' + d);
    }
  }
  const snap = table.snapshot(human.id);
  assert.ok(Array.isArray(snap.view?.windIds) && snap.view.windIds.length === 4, '搓風應只給風牌臨時代號');
  for (const t of snap.tiles || []) {
    const real = table.fog.of(t.id);
    if (winds.has(real) && t.k !== undefined) leaked++;
  }
  const hands = table.bh?.[0];
  const list = Array.isArray(hands?.[0]) ? hands : hands ? [hands] : [];
  for (const h of list) if (Math.hypot(h[0], h[1]) > 16) autoOuter++;
}
assert.equal(leaked, 0, '搓風期間不可露出風牌身份');
assert.equal(autoOuter, 0, '搓風代搓手不可掃到外圈');
movedWind = windMoved.size;
assert.ok(movedWind >= 3, '風牌應容易被搓動，移動張數 ' + movedWind);
assert.ok(maxWind > 0.4, '風牌應在桌心被搓開，最大位移 ' + maxWind);

for (let n = 0; n < 400 && table.G.ph === PH.stir; n++) step();
assert.ok(table.G.ph === PH.line || table.G.ph === PH.pick || table.G.sr >= 1, '搓完應進入排列或抽位');

for (let n = 0; n < 500 && table.G.ph !== PH.pick; n++) step();
assert.equal(table.G.ph, PH.pick, '應進入抽位');
for (const i of X.WINDS) assert.ok(!faceUp(table.P, i), '抽位前風牌仍應蓋牌');
const pickSnap = table.snapshot(human.id);
for (const t of pickSnap.tiles || []) {
  const real = table.fog.of(t.id);
  if (winds.has(real)) assert.equal(t.k, undefined, '抽位時不可露出風牌身份');
}

let movedOther = 0, maxOther = 0;
for (let i = 0; i < 144; i++) {
  if (winds.has(i)) continue;
  const d = Math.hypot(table.P[i * 7] - peri0[i][0], table.P[i * 7 + 2] - peri0[i][2]);
  if (d > 1e-6) movedOther++;
  maxOther = Math.max(maxOther, d);
}
assert.equal(movedOther, 0, '直到抽位，外圈 140 張都應留在原位，最大位移 ' + maxOther);

{
  let clock2 = 8_000_000;
  const cover = new Table(X, '8899', { fast: false, now: () => clock2 });
  const p = { id: 'c0', token: 'ctok', ws: { readyState: 1 } };
  cover.join(p, '搓測');
  cover.intent(p.id, { k: 'ab', i: -1 });
  cover.intent(p.id, { k: 'ab', i: -1 });
  cover.intent(p.id, { k: 'ab', i: -1 });
  const step2 = (n = 1) => { for (let i = 0; i < n; i++) { clock2 += 25; cover.tick(1 / 40); } };
  cover.intent(p.id, { k: 'rd' });
  for (let n = 0; n < 800 && cover.G.ph !== PH.stir; n++) step2();
  assert.equal(cover.G.ph, PH.stir, '遮掌測試應進入搓風');
  step2(1);
  const ids0 = X.WINDS.map(i => cover.fog.eph[i]).join(',');
  let poseFrames = 0, hidden = 0, leakedCover = 0, windPosePkts = 0, frames = 0;
  const startPose = X.WINDS.map(i => [cover.P[i * 7], cover.P[i * 7 + 2]]);
  for (let f = 0; f < 36 && cover.G.ph === PH.stir; f++) {
    cover.intent(p.id, { k: 'h', h: [[4.6 * Math.sin(f / 3), 3.8 * Math.cos(f / 3), 0]] });
    step2();
    if (cover.G.ph !== PH.stir) break;
    frames++;
    cover.prepareFog();
    const hide = cover.fogHide();
    for (const i of X.WINDS) if (hide[i]) hidden++;
    const snap = cover.snapshot(p.id);
    let withPose = 0;
    for (const t of snap.tiles || []) {
      const real = cover.fog.of(t.id);
      if (!winds.has(real)) continue;
      if (t.p) withPose++;
      if (t.k !== undefined) leakedCover++;
    }
    if (withPose === 4) poseFrames++;
    const bins = cover.binaryPoses();
    const decoded = decodePose(bins.get(p.id));
    let windPose = 0;
    if (decoded?.key) {
      for (const s of decoded.slots) {
        const real = cover.fog.of(s.id);
        if (winds.has(real) && s.p) windPose++;
      }
    } else if (decoded) {
      for (const ch of decoded.changes) {
        const id = cover.poseIds[ch.slot];
        const real = cover.fog.of(id);
        if (winds.has(real) && ch.p) windPose++;
      }
    }
    if (windPose > 0) windPosePkts++;
  }
  assert.equal(hidden, 0, '搓風時手掌蓋住風牌也不可藏座標，否則畫面會凍住');
  assert.equal(leakedCover, 0, '搓風蓋掌時仍不可露出風牌身份');
  assert.ok(frames >= 20, '遮掌搓風應持續一段時間');
  assert.equal(poseFrames, frames, '搓風每一幀都應下發四張風牌座標');
  assert.ok(windPosePkts >= Math.floor(frames * 0.7), '搓風差分幀應持續帶風牌位移，實際 ' + windPosePkts + '/' + frames);
  assert.equal(X.WINDS.map(i => cover.fog.eph[i]).join(','), ids0, '搓風過程中風牌代號應保持穩定，避免換代號造成跳動');
  let moved = 0;
  for (let k = 0; k < 4; k++) {
    const i = X.WINDS[k];
    if (Math.hypot(cover.P[i * 7] - startPose[k][0], cover.P[i * 7 + 2] - startPose[k][1]) > 0.6) moved++;
  }
  assert.ok(moved >= 2, '手掌在桌心搓動時風牌應跟著移動，移動張數 ' + moved);
}

console.log('stir winds ok', { movedWind, maxWind: +maxWind.toFixed(2), movedOther, maxOther, leaked });
