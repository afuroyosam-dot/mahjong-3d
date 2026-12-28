// 極端甩骰仍須留在牌牆內的桌心，且點數仍由物理靜止朝上面決定
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { clampDiceThrow, containDiceState, diceHoldPose, diceInArena, DICE_ARENA, DICE_THROW_MAX } from '../src/dice-physics.js';
import { Table } from '../src/table.js';

const X = await loadEngine();
const sim = X.makeSim(X.R);
sim.load(X.freshLayout());
sim.release();
for (let f = 0; f < 30; f++) sim.step(1 / 60);
sim.buildWalls();
while (!sim.step(1 / 60));
sim.table();

const flicks = [];
for (const mobile of [false, true]) {
  for (const rot of [false, true]) {
    for (const sign of [-1, 1]) {
      const speed = mobile ? 420 : 260;
      let vx = sign * speed, vz = -sign * speed * 0.85;
      if (rot) { const t = vx; vx = vz; vz = -t; } // 直拿手機畫面轉 90 度後的甩向
      flicks.push({ x: sign * 18, z: -sign * 17, vx, vz, mobile, rot });
    }
  }
}
flicks.push({ x: 0, z: 12, vx: 0, vz: -400, mobile: true, rot: true });
flicks.push({ x: -15, z: 15, vx: 380, vz: 380, mobile: false, rot: false });
flicks.push({ x: 15, z: -15, vx: -500, vz: 20, mobile: true, rot: false });

let maxAbs = 0, settled = 0, invalid = 0;
for (let n = 0; n < flicks.length; n++) {
  const f = flicks[n], c = clampDiceThrow(f.x, f.z, f.vx, f.vz);
  assert.ok(Math.hypot(c.vx, c.vz) <= DICE_THROW_MAX + 1e-6, '甩速應被夾在合理範圍');
  assert.ok(Math.abs(c.x) <= 13 && Math.abs(c.z) <= 13, '出手點應在桌心');
  sim.throwDice(f.x, f.z, f.vx, f.vz, 1000 + n * 97);
  let r = null;
  for (let k = 0; k < 720; k++) {
    sim.step(1 / 60);
    for (const b of sim.dice) {
      const t = b.translation();
      maxAbs = Math.max(maxAbs, Math.abs(t.x), Math.abs(t.z));
      assert.ok(diceInArena(t.x, t.z, 0.08), `骰子飛出桌心圍欄 n=${n} k=${k} x=${t.x} z=${t.z}`);
      assert.ok(t.y > 0.4 && t.y < 14.2, `骰子高度異常 y=${t.y}`);
    }
    if (k > 24) r = sim.readDice();
    if (r) break;
  }
  if (Array.isArray(r)) {
    settled++;
    assert.equal(r.length, 3);
    for (const v of r) assert.ok(v >= 1 && v <= 6);
    for (const b of sim.dice) {
      const t = b.translation();
      assert.ok(diceInArena(t.x, t.z, 0.08), '靜止後仍應在桌心');
      assert.ok(t.y > 0.5 && t.y < 1.15, '靜止後應平貼桌心絨布');
    }
  } else invalid++;
}
assert.ok(settled >= flicks.length - 2, `極端甩骰應大多能停穩，settled=${settled} invalid=${invalid}`);
assert.ok(maxAbs <= DICE_ARENA + 0.08, '全程最大偏移 ' + maxAbs);

{
  const hit = containDiceState({ x: 19.4, y: 1.2, z: -18.8 }, { x: 80, y: -4, z: -70 }, { x: 6, y: 3, z: -5 });
  assert.ok(hit.t.x <= DICE_ARENA && hit.t.z >= -DICE_ARENA);
  assert.ok(hit.v.x < 0 && hit.v.z > 0, '撞牆後速度應反射回桌心');
  assert.ok(Math.hypot(hit.w.x, hit.w.y, hit.w.z) < Math.hypot(6, 3, 5), '撞牆後轉速應衰減');
}

{
  const a = diceHoldPose(2, 11, 40, -30, 120);
  const b = diceHoldPose(2, 11, 40, -30, 280);
  assert.equal(a.length, 3);
  for (let k = 0; k < 3; k++) {
    assert.ok(Math.hypot(a[k].p[0] - 2, a[k].p[2] - 11) < 2.2, '手中骰子應聚在掌心');
    assert.ok(a[k].p[1] > 3.6, '手中骰子應離桌');
  }
  const moved = a.some((p, k) => Math.hypot(p.p[0] - b[k].p[0], p.p[1] - b[k].p[1], p.p[2] - b[k].p[2]) > 0.08
    || p.q.some((v, i) => Math.abs(v - b[k].q[i]) > 0.02));
  assert.ok(moved, '搖動時骰子應在手中滾動');
  const qdot = Math.abs(a[0].q[0] * b[0].q[0] + a[0].q[1] * b[0].q[1] + a[0].q[2] * b[0].q[2] + a[0].q[3] * b[0].q[3]);
  const ang = 2 * Math.acos(Math.min(1, qdot));
  assert.ok(ang < 0.28, '手中骰子 160ms 內轉角應再放慢，實際 ' + ang.toFixed(3));
  assert.ok(ang > 0.04, '手中骰子仍應看得出在轉，實際 ' + ang.toFixed(3));
}

{
  let clock = 5_000_000;
  const table = new Table(X, '2468', { fast: true, now: () => clock });
  const users = [0, 1, 2, 3].map(i => ({ id: 'd' + i, token: 'dt' + i, ws: { readyState: 1 } }));
  users.forEach((u, i) => table.join(u, 'D' + i));
  const step = (n = 1) => { for (let i = 0; i < n; i++) { clock += 50; table.tick(1 / 20); } };
  users.forEach(u => table.intent(u.id, { k: 'rd' }));
  for (let n = 0; n < 900 && table.G.ph !== 11; n++) {
    if (table.G.ph === 8) {
      const b = table.picker();
      if (b >= 0) {
        const w = [0, 1, 2, 3].find(x => !table.G.pk.includes(x));
        table.intent(table.G.seats[b], { k: 'pt', w });
      }
    }
    if (table.G.ph === 6) table.intent(users[0].id, { k: 'au', on: 1 });
    step();
  }
  assert.equal(table.G.ph, 11, '應進入擲骰');
  const thrower = table.G.seats[table.G.ds];
  table.intent(thrower, { k: 'dh', v: [1, 12, 55, -40, clock] });
  step(2);
  const held = table.G.dc;
  assert.ok(Array.isArray(held) && held.length === 21, '搖骰姿勢應同步給全桌');
  const y0 = held[1] / 50;
  assert.ok(y0 > 3.4, '手中骰子應被拿起');
  table.intent(thrower, { k: 'dice', v: [0, 12, 400, -380, clock] });
  let peak = 0;
  for (let n = 0; n < 80 && !table.G.dv; n++) {
    step();
    const dc = table.G.dc;
    if (!Array.isArray(dc)) continue;
    for (let k = 0; k < 3; k++) {
      peak = Math.max(peak, Math.abs(dc[k * 7] / 50), Math.abs(dc[k * 7 + 2] / 50));
      assert.ok(diceInArena(dc[k * 7] / 50, dc[k * 7 + 2] / 50, 0.12), '同步中的骰子也不可出界');
    }
  }
  assert.ok(table.G.dv, '極端甩骰後仍應讀到物理點數');
  assert.ok(peak <= DICE_ARENA + 0.12);
}

console.log('dice bounds ok', { flicks: flicks.length, settled, invalid, maxAbs: +maxAbs.toFixed(3) });
