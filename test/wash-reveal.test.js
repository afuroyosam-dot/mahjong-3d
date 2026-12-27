// 洗牌翻成正面時，伺服器必須立刻公布真實牌面，後續 tick 也不可把已知牌面拿掉
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';
import { decodePose } from '../src/pose.js';

const X = await loadEngine();

async function enterWash(code) {
  let clock = 4_000_000;
  const table = new Table(X, code, { fast: true, now: () => clock });
  const human = { id: 'rv0', token: 'rvtok', ws: { readyState: 1 } };
  table.join(human, '翻牌');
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
  step(2);
  return { table, human, step };
}

function poseKindOf(table, human, real) {
  table.prepareFog();
  const decoded = decodePose(table.binaryPoses().get(human.id));
  const slots = decoded.key ? decoded.slots : decoded.changes;
  const eph = table.fog.eph[real];
  const slot = (slots || []).find(s => s.id === eph || table.fog.of(s.id) === real);
  return { decoded, slot, eph };
}

function revealHas(table, real) {
  const kind = X.kindOf(real);
  const x = Math.round(table.P[real * 7] * 50) / 50;
  const z = Math.round(table.P[real * 7 + 2] * 50) / 50;
  return table.washReveal().some(r => r[2] === kind && Math.hypot(r[0] - x, r[1] - z) < 0.08);
}

{
  const { table, human, step } = await enterWash('7711');
  table.intent(human.id, { k: 'au', on: 0 });
  step(1);
  const real = 5;
  const eph = table.fog.eph[real];
  assert.equal(table.wash.face[real] < 0, true, '翻牌前應蓋著');
  assert.equal(table.intent(human.id, { k: 'fl', id: eph }).ok, true);
  table.stepWash(1 / 60);
  table.syncWashFace();
  assert.equal(table.wash.face[real] > 0, true, '手動翻牌後應正面朝上');
  const { slot } = poseKindOf(table, human, real);
  assert.equal(slot?.k, X.kindOf(real), '翻成正面的當下差分／關鍵幀就要帶真實牌種');
  assert.equal(revealHas(table, real), true, 'wi.rev 應立刻帶上這張正面牌的牌種');
  const pub = table.washPublic();
  assert.ok(Array.isArray(pub.rev) && pub.rev.some(r => r[2] === X.kindOf(real)), 'wash 公開狀態應含正面牌種');
  const full = table.snapshot(human.id, null, false);
  const tile = (full.tiles || []).find(t => table.fog.of(t.id) === real);
  assert.equal(tile?.k, X.kindOf(real), '完整快照也應立刻給牌種');

  for (let n = 0; n < 24; n++) {
    table.stepWash(1 / 60);
    if (table.wash.face[real] <= 0) break;
    table.syncWashFace();
    const again = poseKindOf(table, human, real);
    if (again.decoded.key) assert.equal(again.slot?.k, X.kindOf(real), '後續關鍵幀不可拿掉正面牌種');
    const snap = table.snapshot(human.id, null, false);
    const t = (snap.tiles || []).find(x => table.fog.of(x.id) === real);
    assert.equal(t?.k, X.kindOf(real), '後續 tick 不可丟掉已知正面牌種');
    assert.equal(revealHas(table, real), true, '後續 rev 仍應保留正面牌種');
    for (let i = 0; i < 144; i++) {
      if (table.wash.face[i] > 0) continue;
      const hidden = (snap.tiles || []).find(x => table.fog.of(x.id) === i);
      if (hidden) assert.equal(hidden.k, undefined, '蓋牌不可帶牌種');
    }
  }
}

{
  const { table, human } = await enterWash('7712');
  table.intent(human.id, { k: 'au', on: 1 });
  const prev = Int8Array.from(table.wash.face);
  let found = -1;
  for (let n = 0; n < 900 && found < 0; n++) {
    table.stepWash(1 / 60);
    for (let i = 0; i < 144; i++) {
      if (prev[i] < 0 && table.wash.face[i] > 0) { found = i; break; }
      prev[i] = table.wash.face[i];
    }
  }
  assert.ok(found >= 0, '代搓應偶爾翻開一張');
  table.syncWashFace();
  const { slot } = poseKindOf(table, human, found);
  assert.equal(slot?.k, X.kindOf(found), '代搓翻開的當下就要送出真實牌種');
  assert.equal(revealHas(table, found), true, '代搓翻開應立刻出現在 rev');
  for (let n = 0; n < 12 && table.wash.face[found] > 0; n++) {
    table.stepWash(1 / 60);
    table.syncWashFace();
    const snap = table.snapshot(human.id, null, false);
    const t = (snap.tiles || []).find(x => table.fog.of(x.id) === found);
    if (table.wash.face[found] > 0) {
      assert.equal(t?.k, X.kindOf(found), '代搓翻開後續不可丟掉牌種');
      assert.equal(revealHas(table, found), true);
    }
  }
}

console.log('wash reveal ok');
