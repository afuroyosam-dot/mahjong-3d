import { kindIndex, kindSuit, type TileKind } from "../shared/tiles.js";
import { canWin, chiOptions, type Meld } from "../shared/win.js";

export function botPusher(seat: number, t: number): { x: number; z: number } {
  const phase = seat * 1.7;
  const sweep = 0.18 + 0.42 * (0.5 + 0.5 * Math.sin(t * 1.35 + phase));
  const a = t * (1.85 + seat * 0.18) + phase;
  return {
    x: Math.cos(a) * sweep + Math.sin(t * 2.6 + seat) * 0.12,
    z: Math.sin(a * 1.22) * sweep + Math.cos(t * 2.1 + seat) * 0.1,
  };
}

function isolationScore(hand: TileKind[], tile: TileKind): number {
  const i = kindIndex(tile);
  if (i < 0) return 100;
  const same = hand.filter((t) => t === tile).length;
  if (same >= 2) return -8;
  if (i >= 27) return 6;
  const suitBase = Math.floor(i / 9) * 9;
  const r = i % 9;
  let neighbors = 0;
  for (const d of [-2, -1, 1, 2]) {
    const rr = r + d;
    if (rr < 0 || rr > 8) continue;
    if (hand.some((t) => kindIndex(t) === suitBase + rr)) neighbors += d === -1 || d === 1 ? 2 : 1;
  }
  return 4 - neighbors - (r === 0 || r === 8 ? 0 : 1);
}

export function botDiscard(hand: TileKind[], drawn: TileKind | null): TileKind {
  const pool = hand.slice();
  let best = pool[0]!;
  let bestScore = -Infinity;
  for (const t of pool) {
    const s = isolationScore(pool, t) + (drawn === t ? 0.2 : 0);
    if (s > bestScore) {
      bestScore = s;
      best = t;
    }
  }
  return best;
}

export function botWantsPeng(hand: TileKind[], discard: TileKind, exposed: Meld[]): boolean {
  if (canWin([...hand.filter((t) => t !== discard), discard], exposed)) return false;
  return hand.filter((t) => t === discard).length >= 2;
}

export function botChi(hand: TileKind[], discard: TileKind): TileKind[] | null {
  const opts = chiOptions(hand, discard);
  if (!opts.length) return null;
  const suit = kindSuit(discard);
  if (suit === "wind" || suit === "dragon") return null;
  return opts[0]!;
}

export function botShouldHu(hand: TileKind[], exposed: Meld[], tile: TileKind | null, selfDraw: boolean): boolean {
  if (selfDraw) return canWin(hand, exposed);
  if (!tile) return false;
  return canWin([...hand, tile], exposed);
}
