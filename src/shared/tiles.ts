import { TILE_COUNT } from "./constants.js";

export type Suit = "wan" | "tong" | "tiao" | "wind" | "dragon" | "flower";

export type TileKind =
  | `m${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`
  | `p${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`
  | `s${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`
  | "east"
  | "south"
  | "west"
  | "north"
  | "zhong"
  | "fa"
  | "bai"
  | "chun"
  | "xia"
  | "qiu"
  | "dong"
  | "mei"
  | "lan"
  | "zhu"
  | "ju";

export interface TileFace {
  bodyId: number;
  kind: TileKind;
  suit: Suit;
  rank: number;
  label: string;
}

const WINDS: TileKind[] = ["east", "south", "west", "north"];
const DRAGONS: TileKind[] = ["zhong", "fa", "bai"];
const FLOWERS: TileKind[] = ["chun", "xia", "qiu", "dong", "mei", "lan", "zhu", "ju"];

export const KIND_LABEL: Record<TileKind, string> = {
  m1: "一萬",
  m2: "二萬",
  m3: "三萬",
  m4: "四萬",
  m5: "五萬",
  m6: "六萬",
  m7: "七萬",
  m8: "八萬",
  m9: "九萬",
  p1: "一筒",
  p2: "二筒",
  p3: "三筒",
  p4: "四筒",
  p5: "五筒",
  p6: "六筒",
  p7: "七筒",
  p8: "八筒",
  p9: "九筒",
  s1: "一條",
  s2: "二條",
  s3: "三條",
  s4: "四條",
  s5: "五條",
  s6: "六條",
  s7: "七條",
  s8: "八條",
  s9: "九條",
  east: "東",
  south: "南",
  west: "西",
  north: "北",
  zhong: "中",
  fa: "發",
  bai: "白",
  chun: "春",
  xia: "夏",
  qiu: "秋",
  dong: "冬",
  mei: "梅",
  lan: "蘭",
  zhu: "竹",
  ju: "菊",
};

export function kindSuit(kind: TileKind): Suit {
  if (kind.startsWith("m")) return "wan";
  if (kind.startsWith("p")) return "tong";
  if (kind.startsWith("s")) return "tiao";
  if (WINDS.includes(kind)) return "wind";
  if (DRAGONS.includes(kind)) return "dragon";
  return "flower";
}

export function kindRank(kind: TileKind): number {
  if (kind.length === 2 && "mps".includes(kind[0]!)) return Number(kind[1]);
  if (kind === "east") return 1;
  if (kind === "south") return 2;
  if (kind === "west") return 3;
  if (kind === "north") return 4;
  if (kind === "zhong") return 1;
  if (kind === "fa") return 2;
  if (kind === "bai") return 3;
  return FLOWERS.indexOf(kind) + 1;
}

export function isFlower(kind: TileKind): boolean {
  return kindSuit(kind) === "flower";
}

export function isHonor(kind: TileKind): boolean {
  const s = kindSuit(kind);
  return s === "wind" || s === "dragon";
}

export function isTerminal(kind: TileKind): boolean {
  const s = kindSuit(kind);
  if (s !== "wan" && s !== "tong" && s !== "tiao") return false;
  const r = kindRank(kind);
  return r === 1 || r === 9;
}

export function kindIndex(kind: TileKind): number {
  if (kind.startsWith("m")) return Number(kind[1]) - 1;
  if (kind.startsWith("p")) return 9 + Number(kind[1]) - 1;
  if (kind.startsWith("s")) return 18 + Number(kind[1]) - 1;
  if (kind === "east") return 27;
  if (kind === "south") return 28;
  if (kind === "west") return 29;
  if (kind === "north") return 30;
  if (kind === "zhong") return 31;
  if (kind === "fa") return 32;
  if (kind === "bai") return 33;
  return -1;
}

export function indexKind(i: number): TileKind {
  if (i < 9) return `m${(i + 1) as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`;
  if (i < 18) return `p${(i - 8) as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`;
  if (i < 27) return `s${(i - 17) as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9}`;
  return (["east", "south", "west", "north", "zhong", "fa", "bai"] as TileKind[])[i - 27]!;
}

export function sortKinds(a: TileKind, b: TileKind): number {
  const ia = kindIndex(a);
  const ib = kindIndex(b);
  if (ia >= 0 && ib >= 0) return ia - ib;
  if (ia >= 0) return -1;
  if (ib >= 0) return 1;
  return FLOWERS.indexOf(a) - FLOWERS.indexOf(b);
}

export function makeFace(bodyId: number, kind: TileKind): TileFace {
  return {
    bodyId,
    kind,
    suit: kindSuit(kind),
    rank: kindRank(kind),
    label: KIND_LABEL[kind],
  };
}

/** Canonical 144-tile multiset before any body binding. */
export function canonicalKinds(): TileKind[] {
  const kinds: TileKind[] = [];
  for (const prefix of ["m", "p", "s"] as const) {
    for (let n = 1; n <= 9; n++) {
      for (let c = 0; c < 4; c++) kinds.push(`${prefix}${n}` as TileKind);
    }
  }
  for (const w of WINDS) for (let c = 0; c < 4; c++) kinds.push(w);
  for (const d of DRAGONS) for (let c = 0; c < 4; c++) kinds.push(d);
  for (const f of FLOWERS) kinds.push(f);
  if (kinds.length !== TILE_COUNT) {
    throw new Error(`canonicalKinds length ${kinds.length}`);
  }
  return kinds;
}

export function countKinds(kinds: TileKind[]): Map<TileKind, number> {
  const map = new Map<TileKind, number>();
  for (const k of kinds) map.set(k, (map.get(k) ?? 0) + 1);
  return map;
}

export function sameMultiset(a: TileKind[], b: TileKind[]): boolean {
  if (a.length !== b.length) return false;
  const ca = countKinds(a);
  const cb = countKinds(b);
  if (ca.size !== cb.size) return false;
  for (const [k, n] of ca) if (cb.get(k) !== n) return false;
  return true;
}

export function expectedCounts(): Map<TileKind, number> {
  return countKinds(canonicalKinds());
}

export function assertFullSet(kinds: TileKind[]): void {
  if (kinds.length !== TILE_COUNT) {
    throw new Error(`expected ${TILE_COUNT} tiles, got ${kinds.length}`);
  }
  const got = countKinds(kinds);
  const exp = expectedCounts();
  for (const [k, n] of exp) {
    if (got.get(k) !== n) {
      throw new Error(`kind ${k}: expected ${n}, got ${got.get(k) ?? 0}`);
    }
  }
  for (const k of got.keys()) {
    if (!exp.has(k)) throw new Error(`unexpected kind ${k}`);
  }
}

/** Seat flower: 東春梅 南夏蘭 西秋竹 北冬菊 */
export function seatFlowerKinds(seatIndex: number): TileKind[] {
  const season: TileKind[] = ["chun", "xia", "qiu", "dong"];
  const plant: TileKind[] = ["mei", "lan", "zhu", "ju"];
  return [season[seatIndex]!, plant[seatIndex]!];
}

export function randomSalt(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return [...arr].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Bind 144 unique faces to bodyIds 0..143.
 * Uses crypto Fisher–Yates so identity is fixed before physics shuffling.
 */
export function bindIdentities(): TileFace[] {
  const kinds = canonicalKinds();
  for (let i = kinds.length - 1; i > 0; i--) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    const j = buf[0]! % (i + 1);
    const tmp = kinds[i]!;
    kinds[i] = kinds[j]!;
    kinds[j] = tmp;
  }
  return kinds.map((kind, bodyId) => makeFace(bodyId, kind));
}

export function mappingPayload(faces: TileFace[], salt: string): string {
  const lines = [`salt=${salt}`];
  const sorted = [...faces].sort((a, b) => a.bodyId - b.bodyId);
  for (const f of sorted) lines.push(`${f.bodyId}:${f.kind}`);
  return lines.join("\n");
}

export async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function commitMapping(faces: TileFace[], salt: string): Promise<string> {
  return sha256Hex(mappingPayload(faces, salt));
}

export async function verifyMapping(
  faces: TileFace[],
  salt: string,
  hash: string,
): Promise<boolean> {
  const got = await commitMapping(faces, salt);
  return got === hash;
}
