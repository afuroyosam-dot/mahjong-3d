import { kindIndex, type TileKind } from "./tiles.js";

export type MeldType = "chi" | "peng" | "minggang" | "angang" | "jiagang";

export interface Meld {
  type: MeldType;
  tiles: TileKind[];
  from?: number;
}

export interface WinDecomp {
  pair: TileKind;
  melds: TileKind[][];
}

function countsOf(tiles: TileKind[]): number[] {
  const c = Array(34).fill(0);
  for (const t of tiles) {
    const i = kindIndex(t);
    if (i < 0) throw new Error(`flower in winning tiles: ${t}`);
    c[i] += 1;
  }
  return c;
}

function cloneCounts(c: number[]): number[] {
  return c.slice();
}

function findMelds(counts: number[], need: number, acc: TileKind[][], out: TileKind[][][]): void {
  if (need === 0) {
    if (counts.every((n) => n === 0)) out.push(acc.map((m) => m.slice()));
    return;
  }
  let i = 0;
  while (i < 34 && counts[i] === 0) i++;
  if (i >= 34) return;

  if (counts[i]! >= 3) {
    counts[i]! -= 3;
    acc.push([indexToKind(i), indexToKind(i), indexToKind(i)]);
    findMelds(counts, need - 1, acc, out);
    acc.pop();
    counts[i]! += 3;
  }

  if (i < 27 && i % 9 <= 6 && counts[i + 1]! > 0 && counts[i + 2]! > 0) {
    counts[i]! -= 1;
    counts[i + 1]! -= 1;
    counts[i + 2]! -= 1;
    acc.push([indexToKind(i), indexToKind(i + 1), indexToKind(i + 2)]);
    findMelds(counts, need - 1, acc, out);
    acc.pop();
    counts[i]! += 1;
    counts[i + 1]! += 1;
    counts[i + 2]! += 1;
  }
}

function indexToKind(i: number): TileKind {
  if (i < 9) return `m${(i + 1) as 1}` as TileKind;
  if (i < 18) return `p${(i - 8) as 1}` as TileKind;
  if (i < 27) return `s${(i - 17) as 1}` as TileKind;
  return (["east", "south", "west", "north", "zhong", "fa", "bai"] as TileKind[])[i - 27]!;
}

/** All decompositions of concealed tiles into `needMelds` sets + 1 pair. */
export function decomposeWin(concealed: TileKind[], needMelds: number): WinDecomp[] {
  const total = needMelds * 3 + 2;
  if (concealed.length !== total) return [];
  const base = countsOf(concealed);
  const results: WinDecomp[] = [];
  for (let p = 0; p < 34; p++) {
    if (base[p]! < 2) continue;
    const counts = cloneCounts(base);
    counts[p]! -= 2;
    const found: TileKind[][][] = [];
    findMelds(counts, needMelds, [], found);
    for (const melds of found) {
      results.push({ pair: indexToKind(p), melds });
    }
  }
  return results;
}

export function canWin(concealed: TileKind[], exposed: Meld[]): boolean {
  const need = 5 - exposed.length;
  if (need < 0) return false;
  return decomposeWin(concealed, need).length > 0;
}

export function isTenpai(concealed: TileKind[], exposed: Meld[]): boolean {
  const kinds: TileKind[] = [];
  for (let i = 0; i < 34; i++) kinds.push(indexToKind(i));
  for (const k of kinds) {
    if (canWin([...concealed, k], exposed)) return true;
  }
  return false;
}

export function winningTiles(concealed: TileKind[], exposed: Meld[]): TileKind[] {
  const out: TileKind[] = [];
  for (let i = 0; i < 34; i++) {
    const k = indexToKind(i);
    if (canWin([...concealed, k], exposed)) out.push(k);
  }
  return out;
}

export function chiOptions(hand: TileKind[], discard: TileKind): TileKind[][] {
  const i = kindIndex(discard);
  if (i < 0 || i >= 27) return [];
  const r = i % 9;
  const have = (idx: number) => hand.filter((t) => kindIndex(t) === idx).length;
  const opts: TileKind[][] = [];
  if (r >= 2 && have(i - 2) && have(i - 1)) {
    opts.push([indexToKind(i - 2), indexToKind(i - 1), discard]);
  }
  if (r >= 1 && r <= 7 && have(i - 1) && have(i + 1)) {
    opts.push([indexToKind(i - 1), discard, indexToKind(i + 1)]);
  }
  if (r <= 6 && have(i + 1) && have(i + 2)) {
    opts.push([discard, indexToKind(i + 1), indexToKind(i + 2)]);
  }
  return opts;
}

export function canPeng(hand: TileKind[], discard: TileKind): boolean {
  return hand.filter((t) => t === discard).length >= 2;
}

export function canMingGang(hand: TileKind[], discard: TileKind): boolean {
  return hand.filter((t) => t === discard).length >= 3;
}

export function anGangKinds(hand: TileKind[]): TileKind[] {
  const map = new Map<TileKind, number>();
  for (const t of hand) map.set(t, (map.get(t) ?? 0) + 1);
  return [...map.entries()].filter(([, n]) => n >= 4).map(([k]) => k);
}

export function jiaGangKinds(hand: TileKind[], exposed: Meld[]): TileKind[] {
  const pengs = exposed.filter((m) => m.type === "peng").map((m) => m.tiles[0]!);
  return pengs.filter((k) => hand.includes(k));
}

export function removeTiles(hand: TileKind[], tiles: TileKind[]): TileKind[] {
  const next = hand.slice();
  for (const t of tiles) {
    const i = next.indexOf(t);
    if (i < 0) throw new Error(`missing tile ${t}`);
    next.splice(i, 1);
  }
  return next;
}

export function counts34(tiles: TileKind[]): number[] {
  return countsOf(tiles);
}
