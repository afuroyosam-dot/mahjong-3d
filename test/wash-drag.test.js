// 手動搓牌要跟手：閒置手位不可變成桌心幽靈掌，單指掃過應推動一大片牌，代搓仍可運作
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';
import {
  makeWashSim, makeStirSim, emptyFrame, emptyInput, frameFromHands,
  WASH_N, STIR_WINDS, toQ, handSlotActive
} from '../shared/wash-physics.js';

function layout() {
  const P = new Float32Array(WASH_N * 7);
  for (let i = 0; i < WASH_N; i++) {
    const b = Math.floor(i / 36), n = i % 36, c = n % 4;
    const col = 2 * (n >> 2) + (c & 1), row = 2 * b + (c >> 1);
    P.set([(col - 8.5) * 2.95, 1, (row - 3.5) * 3.95, 0, 0, 1, 0], i * 7);
  }
  return P;
}

function displacement(sim, before, ids) {
  let n = 0, max = 0, cluster = 0, out = 0;
  for (const i of ids) {
    const p = sim.pos(i);
    const d = Math.hypot(p[0] - before[i][0], p[2] - before[i][2]);
    if (d > 1.4) n++;
    max = Math.max(max, d);
    if (Math.hypot(before[i][0], before[i][2]) < 14 && d > 2.2) cluster++;
    if (Math.abs(p[0]) > 34.7 || Math.abs(p[2]) > 34.7) out++;
  }
  return { n, max, cluster, out };
}

assert.equal(handSlotActive(0), false);
assert.equal(handSlotActive([0, 0]), true);
{
  const seats = frameFromHands([[0, 0], [0, 0], [0, 0], [0, 0]], null);
  assert.ok(seats.every(s => !s.active && !s.active2), '閒置手位 [0,0] 不可變成桌心手掌');
  const one = frameFromHands([[[6, -4, 0], 0], [0, 0], [0, 0], [0, 0]], null);
  assert.equal(one[0].active, 1);
  assert.equal(one[1].active, 0);
}

{
  const sim = makeWashSim();
  const P = layout();
  sim.loadPose(P);
  sim.setMeta(3, 1, 0);
  const before = Array.from({ length: WASH_N }, (_, i) => sim.pos(i));
  for (let t = 0; t < 42; t++) {
    const f = emptyFrame(0, 3, 1);
    const inp = emptyInput();
    const x = -11 + t * 0.72, z = Math.sin(t / 4) * 3.4;
    inp.active = 1; inp.x = toQ(x); inp.z = toQ(z);
    inp.vx = toQ(43); inp.vz = toQ(Math.cos(t / 4) * 18);
    f.seats[0] = inp;
    if (t % 2 === 1) { inp.vx = 0; inp.vz = 0; } // 模擬 30Hz 輸入、60Hz 物理
    sim.step(f);
  }
  const ids = Array.from({ length: WASH_N }, (_, i) => i);
  const d = displacement(sim, before, ids);
  assert.ok(d.n >= 48, '單手掃過應推動大量牌，移動張數 ' + d.n);
  assert.ok(d.max > 8, '單手掃過應有明顯位移，最大 ' + d.max);
  assert.ok(d.cluster >= 18, '桌心牌堆應被搓散，散開張數 ' + d.cluster);
  assert.equal(d.out, 0, '手動洗牌後牌不可離開木框');
}

{
  const sim = makeWashSim();
  const P = layout();
  sim.loadPose(P);
  sim.setMeta(4, 1, 1);
  const before = Array.from({ length: WASH_N }, (_, i) => sim.pos(i));
  for (let t = 0; t < 90; t++) {
    const f = emptyFrame(1, 4, 1);
    const seats = frameFromHands([[0, 0], [0, 0], [0, 0], [0, 0]], null);
    f.seats = seats;
    sim.step(f);
  }
  let on = 0;
  for (let p = 0; p < 8; p++) if (sim.palms[p].on) on++;
  assert.equal(on, 0, '沒人按桌時不可留下幽靈掌');
  const ids = Array.from({ length: WASH_N }, (_, i) => i);
  const d = displacement(sim, before, ids);
  assert.ok(d.n >= 40, '沒有幽靈掌時自動代搓仍應推動牌，移動張數 ' + d.n);
}

{
  const sim = makeStirSim();
  const P = layout();
  for (let i = 0; i < WASH_N; i++) {
    if (STIR_WINDS.includes(i)) P.set([(STIR_WINDS.indexOf(i) - 1.5) * 4.2, 1, 0, 0, 0, 1, 0], i * 7);
  }
  sim.loadPose(P);
  const before = STIR_WINDS.map(i => sim.pos(i));
  for (let t = 0; t < 36; t++) {
    const seats = [0, 1, 2, 3].map(() => emptyInput());
    const x = Math.sin(t / 5) * 5.2, z = Math.cos(t / 5) * 5.2;
    seats[0] = emptyInput();
    seats[0].active = 1; seats[0].x = toQ(x); seats[0].z = toQ(z);
    seats[0].vx = toQ(Math.cos(t / 5) * 36); seats[0].vz = toQ(-Math.sin(t / 5) * 36);
    if (t % 2 === 1) { seats[0].vx = 0; seats[0].vz = 0; }
    sim.step({ autoMask: 0, seed: 5, seats });
  }
  let n = 0, max = 0;
  STIR_WINDS.forEach((id, k) => {
    const p = sim.pos(id);
    const d = Math.hypot(p[0] - before[k][0], p[2] - before[k][2]);
    if (d > 1.1) n++;
    max = Math.max(max, d);
    assert.ok(Math.hypot(p[0], p[2]) <= 8.4, '搓風手動掃過後風牌仍須留在桌心');
  });
  assert.ok(n >= 3, '手動搓風應推動多數風牌，移動張數 ' + n);
  assert.ok(max > 2.2, '手動搓風位移應明顯，最大 ' + max);
}

const X = await loadEngine();
const PH = { wash: 2, stir: 6, seated: 10 };

async function seatedTable(code) {
  let clock = 6_400_000;
  const table = new Table(X, code, { fast: true, now: () => clock });
  const human = { id: 'd0', token: 'dtok', ws: { readyState: 1 } };
  table.join(human, '阿搓');
  table.intent(human.id, { k: 'ab', i: -1 });
  table.intent(human.id, { k: 'ab', i: -1 });
  table.intent(human.id, { k: 'ab', i: -1 });
  const step = (n = 1, dt = 1 / 40) => { for (let i = 0; i < n; i++) { clock += dt * 1000; table.tick(dt); } };
  table.intent(human.id, { k: 'rd' });
  for (let n = 0; n < 500 && table.G.ph !== PH.stir; n++) step();
  return { table, human, step, bump: ms => { clock += ms; } };
}

{
  const { table, human, step } = await seatedTable('6401');
  assert.equal(table.G.ph, PH.stir, '應進入搓風');
  table.intent(human.id, { k: 'h', h: 0 });
  step(2);
  const seats = frameFromHands([0, 1, 2, 3].map(s => table.stirHandsForSeat(s)), null);
  assert.ok(seats.every(s => !s.active), '搓風閒置手位不可啟用桌心掌');
  const winds = X.WINDS;
  table.intent(human.id, { k: 'au', on: 1 });
  const auto0 = winds.map(i => [table.P[i * 7], table.P[i * 7 + 2]]);
  let autoMax = 0;
  for (let i = 0; i < 8 && table.G.ph === PH.stir; i++) {
    step();
    winds.forEach((id, k) => {
      autoMax = Math.max(autoMax, Math.hypot(table.P[id * 7] - auto0[k][0], table.P[id * 7 + 2] - auto0[k][1]));
    });
  }
  assert.ok(autoMax > 0.6, '搓風代搓在沒有幽靈掌干擾時仍應推動風牌，位移 ' + autoMax);

  if (table.G.ph === PH.stir) {
    table.intent(human.id, { k: 'au', on: 0 });
    const before = winds.map(i => [table.P[i * 7], table.P[i * 7 + 2]]);
    for (let t = 0; t < 40 && table.G.ph === PH.stir; t++) {
      const x = Math.sin(t / 5) * 5.4, z = Math.cos(t / 5) * 5.4;
      table.intent(human.id, { k: 'h', h: [[x, z, 0], 0] });
      step(1, 1 / 30);
    }
    let n = 0, max = 0;
    winds.forEach((id, k) => {
      const d = Math.hypot(table.P[id * 7] - before[k][0], table.P[id * 7 + 2] - before[k][1]);
      if (d > 1.0) n++;
      max = Math.max(max, d);
    });
    assert.ok(n >= 2 || max > 1.6, '伺服器手動搓風應推動風牌，移動張數 ' + n + ' 最大 ' + max);
  }
}

{
  const { table, human, step } = await seatedTable('6402');
  table.intent(human.id, { k: 'au', on: 1 });
  for (let n = 0; n < 800 && table.G.ph !== PH.seated; n++) {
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
  for (let n = 0; n < 400 && table.G.ph !== PH.wash; n++) step();
  assert.equal(table.G.ph, PH.wash, '應進入洗牌');
  table.intent(human.id, { k: 'au', on: 0 });
  table.intent(human.id, { k: 'h', h: 0 });
  for (let i = 0; i < 50; i++) step();
  const idle = table.buildWashFrame();
  assert.ok(idle.seats.every(s => !s.active && !s.active2), '洗牌閒置座位不可送出桌心掌');
  const before = Array.from({ length: 144 }, (_, i) => [table.P[i * 7], table.P[i * 7 + 2]]);
  for (let t = 0; t < 42; t++) {
    const x = -12 + t * 0.82, z = Math.sin(t / 4) * 3.8;
    table.intent(human.id, { k: 'h', h: [[x, z, 0], 0] });
    table.intent(human.id, { k: 'wi', h: [[x, z, 0], 0], active: 1 });
    step(1, 1 / 30);
  }
  let n = 0, max = 0, cluster = 0, out = 0;
  for (let i = 0; i < 144; i++) {
    const d = Math.hypot(table.P[i * 7] - before[i][0], table.P[i * 7 + 2] - before[i][1]);
    if (d > 1.4) n++;
    max = Math.max(max, d);
    if (Math.hypot(before[i][0], before[i][1]) < 14 && d > 2.2) cluster++;
    if (Math.abs(table.P[i * 7]) > 34.7 || Math.abs(table.P[i * 7 + 2]) > 34.7) out++;
  }
  assert.ok(n >= 48, '伺服器手動洗牌應推動大量牌，移動張數 ' + n);
  assert.ok(max > 8, '伺服器手動洗牌應有明顯位移，最大 ' + max);
  assert.ok(cluster >= 16, '伺服器手動洗牌應搓散桌心牌堆，散開張數 ' + cluster);
  assert.equal(out, 0, '伺服器手動洗牌後牌不可離開木框');

  table.intent(human.id, { k: 'h', h: 0 });
  table.intent(human.id, { k: 'au', on: 1 });
  const autoBefore = Array.from({ length: 144 }, (_, i) => [table.P[i * 7], table.P[i * 7 + 2]]);
  for (let i = 0; i < 40; i++) step();
  let autoN = 0, autoMax = 0;
  for (let i = 0; i < 144; i++) {
    const d = Math.hypot(table.P[i * 7] - autoBefore[i][0], table.P[i * 7 + 2] - autoBefore[i][1]);
    if (d > 0.8) autoN++;
    autoMax = Math.max(autoMax, d);
  }
  assert.ok([...table.sim.hands.keys()].some(k => String(k).startsWith('auto')), '洗牌代搓應重新出手');
  assert.ok(autoN >= 30 && autoMax > 2, '洗牌代搓在閒置手下仍應推動牌');
}

console.log('wash drag ok');
