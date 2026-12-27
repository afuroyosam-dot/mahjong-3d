// 代搓不顯示手、四角牌被耙回、洗牌不狂轉、平洗不離桌
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';
import { visibleWashHands } from '../src/autoshuffle.js';

const X = await loadEngine();
const PH = { wash: 2, seated: 10 };

let clock = 6_000_000;
const table = new Table(X, '8642', { fast: true, now: () => clock });
const human = { id: 'u0', token: 'tok0', ws: { readyState: 1 } };
table.join(human, '阿明');
table.intent(human.id, { k: 'ab', i: -1 });
table.intent(human.id, { k: 'ab', i: -1 });
table.intent(human.id, { k: 'ab', i: -1 });
const step = (n = 1) => { for (let i = 0; i < n; i++) { clock += 50; table.tick(1 / 20); } };

table.intent(human.id, { k: 'rd' });
for (let n = 0; n < 800 && table.G.ph !== PH.seated; n++) {
  if (table.G.ph === 8) {
    const b = table.picker();
    if (b >= 0) {
      const w = [0, 1, 2, 3].find(x => !table.G.pk.includes(x));
      const uid = table.G.seats[b];
      if (uid === human.id) table.intent(uid, { k: 'pt', w });
    }
  }
  step();
}
assert.equal(table.G.ph, PH.seated, '應完成抽位');
table.intent(human.id, { k: 'rd' });
for (let n = 0; n < 400 && table.G.ph !== PH.wash; n++) step();
assert.equal(table.G.ph, PH.wash, '應進入洗牌');
step(2);
assert.equal(table.players.get(human.id).autoStir, true, '洗牌應自動代搓');

const snap0 = table.snapshot(human.id);
assert.ok(snap0.bh && Object.keys(snap0.bh).length, '代搓手位仍可供預測');
assert.ok(!snap0.hh || !Object.keys(snap0.hh).length, '沒人按桌時不該送出真人手');
assert.deepEqual(visibleWashHands([0, 0], snap0.hh), [], '代搓期間畫面不該出現手');

table.intent(human.id, { k: 'h', h: [[8, -6, 0]] });
step(1);
const snap1 = table.snapshot(human.id);
assert.ok(snap1.hh && snap1.hh[table.G.seats.indexOf(human.id)], '真人搓牌應送出手位');
assert.ok(visibleWashHands([0, 0], snap1.hh).length >= 1, '真人搓牌才顯示手');
table.intent(human.id, { k: 'h', h: 0 });
step(1);

const spots = [[-30.2, -30.2], [30.2, -30.2], [30.2, 30.2], [-30.2, 30.2]];
for (let i = 4; i < 144; i++) {
  const col = i % 12, row = Math.floor(i / 12);
  table.sim.B[i].setTranslation({ x: (col - 5.5) * 3.1, y: 1, z: (row - 5.5) * 3.1 }, true);
  table.sim.B[i].setLinvel({ x: 0, y: 0, z: 0 }, true);
  table.sim.B[i].setAngvel({ x: 0, y: 0, z: 0 }, true);
}
for (let k = 0; k < 4; k++) {
  table.sim.B[k].setTranslation({ x: spots[k][0], y: 1, z: spots[k][1] }, true);
  table.sim.B[k].setLinvel({ x: 0, y: 0, z: 0 }, true);
  table.sim.B[k].setAngvel({ x: 0, y: 0, z: 0 }, true);
}
table.sim.read(table.P);
const start = spots.map((_, i) => ({ x: table.P[i * 7], z: table.P[i * 7 + 2], r: Math.hypot(table.P[i * 7], table.P[i * 7 + 2]) }));
const minR = start.map(s => s.r), maxMove = [0, 0, 0, 0];

let maxWy = 0, maxY = 0, hops = 0, yJitter = 0;
const prevY = new Float32Array(144);
table.sim.read(table.P);
for (let i = 0; i < 144; i++) prevY[i] = table.P[i * 7 + 1];
for (let n = 0; n < 120; n++) {
  step();
  table.sim.read(table.P);
  for (let i = 0; i < 4; i++) {
    const r = Math.hypot(table.P[i * 7], table.P[i * 7 + 2]);
    minR[i] = Math.min(minR[i], r);
    maxMove[i] = Math.max(maxMove[i], Math.hypot(table.P[i * 7] - start[i].x, table.P[i * 7 + 2] - start[i].z));
  }
  for (let i = 0; i < 144; i++) {
    const w = table.sim.B[i].angvel();
    maxWy = Math.max(maxWy, Math.abs(w.y));
    const y = table.P[i * 7 + 1], up = X.upY(table.P, i);
    if (Math.abs(up) > 0.85) {
      maxY = Math.max(maxY, y);
      if (Math.abs(y - 1) > 0.12) hops++;
      yJitter += Math.abs(y - prevY[i]);
    }
    prevY[i] = y;
  }
}
assert.ok(maxWy <= 2.7, `洗牌偏航角速度應受限，最大 ${maxWy}`);
assert.ok(hops < 8, `平放的牌不該微跳，離桌次數 ${hops} 最高 ${maxY}`);
assert.ok(yJitter < 8, `平洗高度應穩定，抖動 ${yJitter}`);

const inward = start.map((s, i) => s.r - minR[i]);
inward.forEach((d, i) => {
  assert.ok(maxMove[i] > 3.2, `角落 ${i} 的牌應被代搓推開，位移 ${maxMove[i]}`);
  assert.ok(d > 2.4, `角落 ${i} 的牌應被耙向桌心，內移 ${d}`);
});

console.log('wash fix ok', { maxWy: +maxWy.toFixed(2), hops, yJitter: +yJitter.toFixed(2), corners: inward.map(d => +d.toFixed(2)) });
