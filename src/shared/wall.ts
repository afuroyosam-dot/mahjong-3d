import { SEAT_COUNT, TILE_COUNT, TILE_D, TILE_H, TILE_W, WALL_STACKS, WALL_TILES } from "./constants.js";

export interface TilePose {
  bodyId: number;
  x: number;
  y: number;
  z: number;
}

export interface WallSlot {
  bodyId: number;
  wall: number;
  stack: number;
  tier: 0 | 1;
  x: number;
  y: number;
  z: number;
  rotY: number;
}

export interface WallAssignment {
  slots: WallSlot[];
  byBody: Map<number, WallSlot>;
}

/** Neighbors touch on the long edge, so each stack advances by the short side. */
export const WALL_PITCH = TILE_W;
export const WALL_DEPTH = TILE_H;
export const WALL_LEN = WALL_STACKS * WALL_PITCH;
export const WALL_HALF = WALL_LEN / 2;
/** Square is turned like the reference photo, then another 10° counter-clockwise. */
export const WALL_ANGLE = Math.PI / 6 - (10 * Math.PI) / 180;
/** Push each wall outward so the square they enclose is larger, and corners open a gap. */
export const WALL_OUTSET = 0.026;
/** Slide each wall so its right end sticks out farther past the next wall. */
export const WALL_RIGHT_PUSH = 0.020;
/** Short end of each wall stops this far from the neighboring wall. */
export const WALL_CORNER_GAP = WALL_OUTSET + WALL_RIGHT_PUSH;
export const WALL_CENTER = WALL_HALF - WALL_DEPTH / 2 + WALL_OUTSET;

export function rotateWallPoint(x: number, z: number, ang = WALL_ANGLE): { x: number; z: number } {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return { x: x * c - z * s, z: x * s + z * c };
}

function localAnchor(wall: number, stack: number): { x: number; z: number; rotY: number } {
  const along = -WALL_HALF + (stack + 0.5) * WALL_PITCH;
  const h = WALL_HALF;
  const d = WALL_DEPTH;
  const out = WALL_OUTSET;
  const shift = d + WALL_RIGHT_PUSH;
  // Long axis points across the wall. Each wall slides so its right end sticks out farther.
  if (wall === 0) return { x: h - d / 2 + out, z: along - shift, rotY: Math.PI / 2 };
  if (wall === 1) return { x: -along + shift, z: h - d / 2 + out, rotY: 0 };
  if (wall === 2) return { x: -(h - d / 2 + out), z: -along + shift, rotY: -Math.PI / 2 };
  return { x: along - shift, z: -(h - d / 2 + out), rotY: Math.PI };
}

/** Wall index: 0 East(+X), 1 South(+Z), 2 West(-X), 3 North(-Z). Matches seat order. */
export function wallAnchor(wall: number, stack: number): { x: number; z: number; rotY: number } {
  const local = localAnchor(wall, stack);
  const p = rotateWallPoint(local.x, local.z);
  return { x: p.x, z: p.z, rotY: local.rotY + WALL_ANGLE };
}

function distToWall(x: number, z: number, wall: number): number {
  const p = rotateWallPoint(x, z, -WALL_ANGLE);
  const a = localAnchor(wall, 0);
  const b = localAnchor(wall, WALL_STACKS - 1);
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minZ = Math.min(a.z, b.z);
  const maxZ = Math.max(a.z, b.z);
  if (wall === 0 || wall === 2) {
    return Math.abs(p.x - a.x) + Math.max(0, minZ - p.z, p.z - maxZ) * 0.25;
  }
  return Math.abs(p.z - a.z) + Math.max(0, minX - p.x, p.x - maxX) * 0.25;
}

function alongWall(x: number, z: number, wall: number): number {
  const p = rotateWallPoint(x, z, -WALL_ANGLE);
  if (wall === 0) return p.z;
  if (wall === 1) return -p.x;
  if (wall === 2) return -p.z;
  return p.x;
}

/**
 * Assign 144 tiles to 4 walls × 18 stacks × 2 tiers using only physical (x,z,y).
 * Never reorders identities; only chooses slots from current poses.
 */
export function assignWallsByPosition(poses: TilePose[]): WallAssignment {
  if (poses.length !== TILE_COUNT) {
    throw new Error(`assignWallsByPosition expected ${TILE_COUNT} poses`);
  }
  const remaining = new Set(poses.map((p) => p.bodyId));
  const poseOf = new Map(poses.map((p) => [p.bodyId, p]));
  const groups: number[][] = [[], [], [], []];

  const ranked = poses.map((p) => {
    const dists = [0, 1, 2, 3].map((w) => ({ w, d: distToWall(p.x, p.z, w) }));
    dists.sort((a, b) => a.d - b.d);
    return { bodyId: p.bodyId, nearest: dists[0]!.w, margin: dists[1]!.d - dists[0]!.d, dists };
  });

  ranked.sort((a, b) => b.margin - a.margin);
  for (const item of ranked) {
    if (groups[item.nearest]!.length < WALL_TILES) {
      groups[item.nearest]!.push(item.bodyId);
      remaining.delete(item.bodyId);
    }
  }

  const leftovers = [...remaining];
  leftovers.sort((a, b) => a - b);
  for (const bodyId of leftovers) {
    const p = poseOf.get(bodyId)!;
    const order = [0, 1, 2, 3]
      .map((w) => ({ w, d: distToWall(p.x, p.z, w), n: groups[w]!.length }))
      .filter((x) => x.n < WALL_TILES)
      .sort((a, b) => a.d - b.d);
    const pick = order[0];
    if (!pick) throw new Error("no wall capacity left");
    groups[pick.w]!.push(bodyId);
  }

  for (let w = 0; w < SEAT_COUNT; w++) {
    if (groups[w]!.length !== WALL_TILES) {
      throw new Error(`wall ${w} has ${groups[w]!.length} tiles`);
    }
  }

  const slots: WallSlot[] = [];
  for (let wall = 0; wall < SEAT_COUNT; wall++) {
    const ids = groups[wall]!;
    ids.sort((a, b) => {
      const pa = poseOf.get(a)!;
      const pb = poseOf.get(b)!;
      const da = alongWall(pa.x, pa.z, wall);
      const db = alongWall(pb.x, pb.z, wall);
      if (da !== db) return da - db;
      return pa.y - pb.y;
    });
    for (let stack = 0; stack < WALL_STACKS; stack++) {
      const a = ids[stack * 2]!;
      const b = ids[stack * 2 + 1]!;
      const pa = poseOf.get(a)!;
      const pb = poseOf.get(b)!;
      const lower = pa.y <= pb.y ? a : b;
      const upper = lower === a ? b : a;
      const anchor = wallAnchor(wall, stack);
      for (const [tier, bodyId] of [
        [0, lower],
        [1, upper],
      ] as const) {
        slots.push({
          bodyId,
          wall,
          stack,
          tier,
          x: anchor.x,
          y: TILE_D / 2 + tier * TILE_D,
          z: anchor.z,
          rotY: anchor.rotY,
        });
      }
    }
  }

  const byBody = new Map(slots.map((s) => [s.bodyId, s]));
  return { slots, byBody };
}

export interface DealPlan {
  openWall: number;
  breakStack: number;
  diceSum: number;
  /** Body ids in dealing order from the break, wrapping around the square. */
  order: number[];
}

/**
 * Open wall: count dice sum counter-clockwise starting at dealer.
 * Break: count `sum` stacks from the right end of that wall.
 * Deal order walks stacks, taking top then bottom, continuing around walls.
 */
export function planDeal(slots: WallSlot[], dealer: number, dice: [number, number, number]): DealPlan {
  const diceSum = dice[0] + dice[1] + dice[2];
  const openWall = (dealer + ((diceSum - 1) % 4) + 4) % 4;
  const breakStack = (diceSum - 1) % WALL_STACKS;

  const grid: (WallSlot | undefined)[][][] = Array.from({ length: 4 }, () =>
    Array.from({ length: WALL_STACKS }, () => [undefined, undefined]),
  );
  for (const s of slots) grid[s.wall]![s.stack]![s.tier] = s;

  const order: number[] = [];
  let wall = openWall;
  let stack = breakStack;
  for (let i = 0; i < WALL_STACKS * 4; i++) {
    const top = grid[wall]![stack]![1];
    const bot = grid[wall]![stack]![0];
    if (!top || !bot) throw new Error("incomplete wall stack");
    order.push(top.bodyId, bot.bodyId);
    stack -= 1;
    if (stack < 0) {
      stack = WALL_STACKS - 1;
      wall = (wall + 1) % 4;
    }
  }
  if (order.length !== TILE_COUNT) throw new Error("deal order length");
  return { openWall, breakStack, diceSum, order };
}

export function wallSlotPosition(slot: WallSlot): { x: number; y: number; z: number } {
  return { x: slot.x, y: slot.y, z: slot.z };
}
