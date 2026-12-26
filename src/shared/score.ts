import { SEAT_LABEL, type Seat, SEATS } from "./constants.js";
import { isFlower, isHonor, KIND_LABEL, kindSuit, seatFlowerKinds, type TileKind } from "./tiles.js";
import { canWin, decomposeWin, type Meld, type WinDecomp } from "./win.js";

export interface TaiItem {
  name: string;
  tai: number;
}

export interface ScoreInput {
  concealed: TileKind[];
  exposed: Meld[];
  flowers: TileKind[];
  winnerSeat: number;
  dealerSeat: number;
  prevailingWind: number;
  selfDraw: boolean;
  lastTile: boolean;
  afterKong: boolean;
  robbedKong: boolean;
  winningTile: TileKind;
}

export interface ScoreResult {
  tai: number;
  items: TaiItem[];
  decomp: WinDecomp | null;
}

function allTiles(concealed: TileKind[], exposed: Meld[]): TileKind[] {
  return [...concealed, ...exposed.flatMap((m) => m.tiles)];
}

function isAllPungs(decomp: WinDecomp, exposed: Meld[]): boolean {
  const sets = [
    ...decomp.melds,
    ...exposed.map((m) => m.tiles.slice(0, 3)),
  ];
  return sets.every((m) => m[0] === m[1] && m[1] === m[2]);
}

function isAllChows(decomp: WinDecomp, exposed: Meld[]): boolean {
  if (exposed.some((m) => m.type !== "chi")) return false;
  return decomp.melds.every((m) => m[0] !== m[1]);
}

function suitSet(tiles: TileKind[]): Set<string> {
  const s = new Set<string>();
  for (const t of tiles) {
    const suit = kindSuit(t);
    if (suit === "flower") continue;
    s.add(suit);
  }
  return s;
}

function pickDecomp(concealed: TileKind[], exposed: Meld[]): WinDecomp | null {
  const all = decomposeWin(concealed, 5 - exposed.length);
  if (!all.length) return null;
  all.sort((a, b) => {
    const pa = a.melds.filter((m) => m[0] === m[1]).length;
    const pb = b.melds.filter((m) => m[0] === m[1]).length;
    return pb - pa;
  });
  return all[0]!;
}

export function scoreTaiwan(input: ScoreInput): ScoreResult {
  const items: TaiItem[] = [];
  const concealed = input.concealed;
  if (!canWin(concealed, input.exposed)) {
    return { tai: 0, items: [], decomp: null };
  }
  const decomp = pickDecomp(concealed, input.exposed);
  if (!decomp) return { tai: 0, items: [], decomp: null };

  const menqing = input.exposed.every((m) => m.type === "angang");
  const tiles = allTiles(concealed, input.exposed);

  if (input.winnerSeat === input.dealerSeat) items.push({ name: "莊家", tai: 1 });

  if (menqing && input.selfDraw) items.push({ name: "門清自摸", tai: 3 });
  else {
    if (menqing) items.push({ name: "門清", tai: 1 });
    if (input.selfDraw) items.push({ name: "自摸", tai: 1 });
  }

  const seatWind = (["east", "south", "west", "north"] as TileKind[])[input.winnerSeat]!;
  const roundWind = (["east", "south", "west", "north"] as TileKind[])[input.prevailingWind]!;
  const pungKinds = [
    ...decomp.melds.filter((m) => m[0] === m[1]).map((m) => m[0]!),
    ...input.exposed.filter((m) => m.type !== "chi").map((m) => m.tiles[0]!),
  ];
  if (pungKinds.includes(seatWind)) items.push({ name: `風牌・${SEAT_LABEL[SEATS[input.winnerSeat] as Seat]}`, tai: 1 });
  if (roundWind !== seatWind && pungKinds.includes(roundWind)) {
    items.push({ name: `圈風・${SEAT_LABEL[SEATS[input.prevailingWind] as Seat]}`, tai: 1 });
  }
  if (pungKinds.includes("zhong")) items.push({ name: "三元・中", tai: 1 });
  if (pungKinds.includes("fa")) items.push({ name: "三元・發", tai: 1 });
  if (pungKinds.includes("bai")) items.push({ name: "三元・白", tai: 1 });

  const seatFlowers = seatFlowerKinds(input.winnerSeat);
  for (const f of input.flowers) {
    items.push({ name: `花牌・${KIND_LABEL[f]}`, tai: 1 });
    if (seatFlowers.includes(f)) items.push({ name: "正花", tai: 1 });
  }
  const seasons = ["chun", "xia", "qiu", "dong"] as TileKind[];
  const plants = ["mei", "lan", "zhu", "ju"] as TileKind[];
  if (seasons.every((f) => input.flowers.includes(f))) items.push({ name: "花槓・四季", tai: 2 });
  if (plants.every((f) => input.flowers.includes(f))) items.push({ name: "花槓・四君子", tai: 2 });

  const suits = suitSet(tiles);
  const numbered = [...suits].filter((s) => s === "wan" || s === "tong" || s === "tiao");
  const hasHonor = [...suits].some((s) => s === "wind" || s === "dragon");
  if (numbered.length === 1 && !hasHonor) items.push({ name: "清一色", tai: 8 });
  else if (numbered.length === 1 && hasHonor) items.push({ name: "混一色", tai: 4 });

  if (isAllPungs(decomp, input.exposed)) items.push({ name: "碰碰胡", tai: 4 });
  else if (
    isAllChows(decomp, input.exposed) &&
    !isHonor(decomp.pair) &&
    input.flowers.length === 0
  ) {
    items.push({ name: "平胡", tai: 2 });
  }

  const fullyExposed =
    input.exposed.filter((m) => m.type !== "angang").length === 5 && concealed.length === 2;
  if (fullyExposed && !input.selfDraw) items.push({ name: "全求人", tai: 2 });

  if (input.afterKong && input.selfDraw) items.push({ name: "槓上開花", tai: 1 });
  if (input.lastTile && input.selfDraw) items.push({ name: "海底撈月", tai: 1 });
  if (input.robbedKong) items.push({ name: "搶槓", tai: 1 });

  if (items.length === 0) items.push({ name: "底台", tai: 1 });

  const tai = items.reduce((s, i) => s + i.tai, 0);
  return { tai, items, decomp };
}

export function flowerLabel(kind: TileKind): string {
  return isFlower(kind) ? kind : kind;
}
