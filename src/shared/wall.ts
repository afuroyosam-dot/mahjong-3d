import { SEAT_COUNT, TILE_COUNT, TILE_D, TILE_H, TILE_W, WALL_STACKS } from "./constants.js";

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

export function wallSlotTemplates(): Omit<WallSlot, "bodyId">[] {
  const slots: Omit<WallSlot, "bodyId">[] = [];
  for (let wall = 0; wall < SEAT_COUNT; wall++) {
    for (let stack = 0; stack < WALL_STACKS; stack++) {
      const anchor = wallAnchor(wall, stack);
      for (const tier of [0, 1] as const) {
        slots.push({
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
  return slots;
}

function slotDistance(pose: TilePose, slot: { x: number; y: number; z: number }): number {
  return Math.hypot(pose.x - slot.x, pose.z - slot.z) + Math.abs(pose.y - slot.y) * 0.2;
}

function greedyNearestAssign(poses: TilePose[], templates: Omit<WallSlot, "bodyId">[]): number[] {
  const pairs: { pose: number; slot: number; d: number }[] = [];
  for (let i = 0; i < poses.length; i++) {
    for (let j = 0; j < templates.length; j++) {
      pairs.push({ pose: i, slot: j, d: slotDistance(poses[i]!, templates[j]!) });
    }
  }
  pairs.sort((a, b) => a.d - b.d || a.pose - b.pose || a.slot - b.slot);
  const poseToSlot = Array(poses.length).fill(-1);
  const slotTaken = Array(templates.length).fill(false);
  let assigned = 0;
  for (const pair of pairs) {
    if (poseToSlot[pair.pose] !== -1 || slotTaken[pair.slot]) continue;
    poseToSlot[pair.pose] = pair.slot;
    slotTaken[pair.slot] = true;
    assigned += 1;
    if (assigned === poses.length) break;
  }
  if (assigned !== poses.length) throw new Error("nearest-slot assignment incomplete");
  return poseToSlot;
}

function twoOptAssign(poses: TilePose[], templates: Omit<WallSlot, "bodyId">[], poseToSlot: number[]): void {
  let improved = true;
  let rounds = 0;
  while (improved && rounds < 28) {
    improved = false;
    rounds += 1;
    for (let i = 0; i < poses.length; i++) {
      for (let j = i + 1; j < poses.length; j++) {
        const si = poseToSlot[i]!;
        const sj = poseToSlot[j]!;
        const current = slotDistance(poses[i]!, templates[si]!) + slotDistance(poses[j]!, templates[sj]!);
        const swapped = slotDistance(poses[i]!, templates[sj]!) + slotDistance(poses[j]!, templates[si]!);
        if (swapped + 1e-9 < current) {
          poseToSlot[i] = sj;
          poseToSlot[j] = si;
          improved = true;
        }
      }
    }
  }
}

/**
 * Assign 144 tiles to 4 walls × 18 stacks × 2 tiers using only physical (x,z,y).
 * Never reorders identities; only chooses slots from current poses.
 * Uses greedy nearest-slot matching, then iterative 2-opt swaps to shorten travel.
 */
export function assignWallsByPosition(poses: TilePose[]): WallAssignment {
  if (poses.length !== TILE_COUNT) {
    throw new Error(`assignWallsByPosition expected ${TILE_COUNT} poses`);
  }
  const templates = wallSlotTemplates();
  const poseToSlot = greedyNearestAssign(poses, templates);
  twoOptAssign(poses, templates, poseToSlot);

  const slots: WallSlot[] = templates.map((slot, index) => {
    const poseIndex = poseToSlot.findIndex((s) => s === index);
    if (poseIndex < 0) throw new Error("unassigned wall slot");
    return { ...slot, bodyId: poses[poseIndex]!.bodyId };
  });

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
