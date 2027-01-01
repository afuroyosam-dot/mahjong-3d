// 停止／恢復代搓只改旗標：牌從當下位置與速度繼續，不可瞬移或把 tick 清零
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';
import {
  makeWashSim, makeWashLockstep, emptyFrame, WASH_N, WASH_MAX_STEP
} from '../shared/wash-physics.js';

const STEP_CAP = WASH_MAX_STEP / 4096 + 0.04;

function layout() {
  const P = new Float32Array(WASH_N * 7);
  for (let i = 0; i < WASH_N; i++) {
    const b = Math.floor(i / 36), n = i % 36, c = n % 4;
    const col = 2 * (n >> 2) + (c & 1), row = 2 * b + (c >> 1);
    P.set([(col - 8.5) * 2.95, 1, (row - 3.5) * 3.95, 0, 0, 1, 0], i * 7);
  }
  return P;
}

function maxMove(sim, prev) {
  let max = 0;
  for (let i = 0; i < WASH_N; i++) {
    const p = sim.pos(i);
    max = Math.max(max, Math.hypot(p[0] - prev[i][0], p[2] - prev[i][2]));
  }
  return max;
}

function snapshotPos(sim) {
  return Array.from({ length: WASH_N }, (_, i) => sim.pos(i));
}

{
  const P = layout();
  const sim = makeWashSim();
  sim.loadPose(P);
  sim.setMeta(9, 1, 1);
  for (let t = 0; t < 180; t++) sim.step(emptyFrame(1, 9, 1));
  const before = snapshotPos(sim);
  const tick0 = sim.tick;
  let moving = 0;
  for (let i = 0; i < WASH_N; i++) if (Math.hypot(sim.vx[i], sim.vz[i]) > 0) moving++;
  assert.ok(moving > 20, '代搓中應有牌在移動');
  sim.step(emptyFrame(1, 9, 1));
  const natural = maxMove(sim, before);
  const mid = snapshotPos(sim);
  sim.step(emptyFrame(0, 9, 1)); // 停止代搓
  const jump = maxMove(sim, mid);
  assert.equal(sim.tick, tick0 + 2, '停止代搓不可把 tick 清零');
  assert.equal(sim.autoMask, 0);
  assert.ok(jump <= Math.max(STEP_CAP, natural * 3 + 0.15), `停止代搓當下不可瞬移，位移 ${jump} 自然步 ${natural}`);
  let still = 0;
  for (let i = 0; i < WASH_N; i++) if (Math.hypot(sim.vx[i], sim.vz[i]) > 0) still++;
  assert.ok(still > 10, '停止代搓後牌應保留速度繼續滑');
  const afterOff = snapshotPos(sim);
  sim.step(emptyFrame(1, 9, 1)); // 再打開
  const jumpOn = maxMove(sim, afterOff);
  assert.equal(sim.autoMask, 1);
  assert.ok(jumpOn <= Math.max(STEP_CAP, natural * 3 + 0.15), `重新打開代搓不可瞬移，位移 ${jumpOn}`);
}

{
  const P = layout();
  const server = makeWashSim(), client = makeWashSim();
  server.loadPose(P); client.loadPose(P);
  server.setMeta(9, 1, 1); client.setMeta(9, 1, 1);
  const lock = makeWashLockstep(client);
  for (let t = 0; t < 120; t++) {
    const on = emptyFrame(1, 9, 1);
    server.step(on); lock.step(on);
  }
  const off = emptyFrame(0, 9, 1);
  server.step(off);
  for (let t = 0; t < 4; t++) lock.step(emptyFrame(1, 9, 1));
  lock.applyCanonical(120, off);
  assert.equal(client.autoMask, 0, '回滾後應套用停止代搓的遮罩，不可沿用舊預測');
  const before = snapshotPos(client);
  lock.step(emptyFrame(0, 9, 1));
  const jump = maxMove(client, before);
  assert.ok(jump < STEP_CAP, `校正代搓旗標後下一步不可瞬移，位移 ${jump}`);
}

{
  const P = layout();
  const sim = makeWashSim();
  sim.loadPose(P);
  sim.setMeta(4, 2, 1);
  for (let t = 0; t < 90; t++) sim.step(emptyFrame(1, 4, 2));
  const snap = sim.packSnapshot();
  snap.tiles = Array.from(snap.tiles);
  const tick = sim.tick;
  const before = snapshotPos(sim);
  const vx0 = sim.vx[0], vz0 = sim.vz[0];
  sim.loadPose(P); // 舊的錯誤校正會清 tick／速度
  assert.equal(sim.tick, 0);
  sim.loadSnapshot(snap);
  assert.equal(sim.tick, tick, '完整快照校正應保留 tick');
  assert.equal(sim.vx[0], vx0);
  assert.equal(sim.vz[0], vz0);
  const jump = maxMove(sim, before);
  assert.ok(jump < 0.02, `完整快照校正應回到同一物理狀態，位移 ${jump}`);
}

{
  const X = await loadEngine();
  let clock = 8_400_000;
  const table = new Table(X, '8644', { fast: true, now: () => clock });
  const human = { id: 'tg0', token: 'tgtok', ws: { readyState: 1 } };
  table.join(human, '阿強');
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
  step(8);
  assert.ok(table.wash, '洗牌物理應在跑');
  const tickBefore = table.wash.tick;
  const before = table.P.slice();
  let prevMax = 0;
  table.stepWash(1 / 60);
  for (let i = 0; i < 144; i++) prevMax = Math.max(prevMax, Math.hypot(table.P[i * 7] - before[i * 7], table.P[i * 7 + 2] - before[i * 7 + 2]));
  const mid = table.P.slice();
  const vxKeep = table.wash.vx.slice();
  assert.equal(table.intent(human.id, { k: 'au', on: 0 }).ok, true);
  assert.equal(table.wash.tick, tickBefore + 1, '切換代搓當下不可重開物理');
  table.stepWash(1 / 60);
  let jump = 0, velKept = 0;
  for (let i = 0; i < 144; i++) {
    jump = Math.max(jump, Math.hypot(table.P[i * 7] - mid[i * 7], table.P[i * 7 + 2] - mid[i * 7 + 2]));
    if (vxKeep[i] || table.wash.vx[i] || table.wash.vz[i]) velKept++;
  }
  assert.equal(table.washAuto, 0);
  assert.ok(table.wash.tick > tickBefore, '停止代搓後 tick 應繼續前進');
  assert.ok(jump <= Math.max(STEP_CAP, prevMax * 3 + 0.2), `伺服器停止代搓不可瞬移，位移 ${jump} 前一步 ${prevMax}`);
  assert.ok(velKept > 10, '停止代搓後應保留牌的速度');

  const midOn = table.P.slice();
  assert.equal(table.intent(human.id, { k: 'au', on: 1 }).ok, true);
  table.stepWash(1 / 60);
  let jumpOn = 0;
  for (let i = 0; i < 144; i++) jumpOn = Math.max(jumpOn, Math.hypot(table.P[i * 7] - midOn[i * 7], table.P[i * 7 + 2] - midOn[i * 7 + 2]));
  assert.equal(table.washAuto, 1);
  assert.ok(jumpOn <= Math.max(STEP_CAP, prevMax * 3 + 0.2), `伺服器重新打開代搓不可瞬移，位移 ${jumpOn}`);
}

console.log('wash toggle ok');
