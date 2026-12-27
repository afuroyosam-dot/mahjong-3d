// 砌牌完成後換代號時，客戶端必須依位置接回原本的牌墩，不能再交換一次
import assert from 'node:assert';

const N = 4;
function assign(shown, prevIds, tiles) {
  const instOf = new Map(prevIds.map((id, inst) => [id, inst]));
  const live = new Set(tiles.map(t => t.id));
  for (const [id, inst] of [...instOf]) if (!live.has(id)) instOf.delete(id);
  const taken = new Set(instOf.values()), free = [];
  for (let i = 0; i < N; i++) if (!taken.has(i)) free.push(i);
  const fresh = tiles.filter(tile => !instOf.has(tile.id) && tile.p);
  const pairs = [];
  for (const tile of fresh) for (const inst of free) pairs.push([(shown[inst * 7] - tile.p[0]) ** 2 + (shown[inst * 7 + 2] - tile.p[2]) ** 2, tile.id, inst]);
  pairs.sort((a, b) => a[0] - b[0]);
  const claimed = new Set();
  for (const [, id, inst] of pairs) {
    if (instOf.has(id) || claimed.has(inst)) continue;
    instOf.set(id, inst); claimed.add(inst);
  }
  const target = shown.slice();
  for (const tile of tiles) {
    const inst = instOf.get(tile.id);
    if (tile.p) target.set(tile.p, inst * 7);
  }
  return { instOf, target };
}

// 牌墩已排好：四張牌停在固定位置
const shown = new Float32Array(N * 7);
const walls = [[-8, 1, 20], [8, 1, 20], [-8, 1, -20], [8, 1, -20]];
walls.forEach((p, i) => shown.set([p[0], p[1], p[2], 0, 0, 0, 1], i * 7));

// 伺服器換了全新代號，但位置仍是同一座牌墩；舊寫法用 free.pop() 會對錯格子
const tiles = [
  { id: 91, p: [8, 1, -20, 0, 0, 0, 1] },
  { id: 17, p: [-8, 1, 20, 0, 0, 0, 1] },
  { id: 44, p: [8, 1, 20, 0, 0, 0, 1] },
  { id: 63, p: [-8, 1, -20, 0, 0, 0, 1] }
];
const { instOf, target } = assign(shown, [1, 2, 3, 4], tiles);
for (const tile of tiles) {
  const inst = instOf.get(tile.id);
  assert.equal(target[inst * 7], tile.p[0]);
  assert.equal(target[inst * 7 + 2], tile.p[2]);
  assert.equal(shown[inst * 7], tile.p[0], '換代號後不該把別的牌墩位置套到這張牌上');
  assert.equal(shown[inst * 7 + 2], tile.p[2]);
}
console.log('wall stable ok');
