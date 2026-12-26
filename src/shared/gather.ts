import { TILE_COUNT, TILE_D, TILE_H, TILE_W } from "./constants.js";
import type { TilePose, WallSlot } from "./wall.js";

export const GATHER_SECONDS = 2.8;
export const BOTTOM_PHASE_END = 0.6;
export const TOP_LIFT_START = 0.42;
export const TOP_PHASE_START = 0.62;
export const TOP_CLEARANCE_Y = TILE_D * 1.35;
export const GATHER_MIN_SEP = Math.max(TILE_W, TILE_H) * 0.82;

export interface GatherStart {
  bodyId: number;
  x: number;
  y: number;
  z: number;
}

export interface GatherPose {
  bodyId: number;
  x: number;
  y: number;
  z: number;
  u: number;
}

export interface GatherPlan {
  starts: GatherStart[];
  slots: WallSlot[];
  byBody: Map<number, { start: GatherStart; slot: WallSlot; delay: number }>;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function ease(t: number): number {
  const a = clamp01(t);
  return a * a * (3 - 2 * a);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function hypot2(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

function localProgress(alpha: number, delay: number, start: number, end: number): number {
  const span = Math.max(1e-4, end - start - delay);
  return clamp01((alpha - start - delay) / span);
}

export function assignmentDistance(poses: TilePose[], slots: WallSlot[]): number {
  const poseOf = new Map(poses.map((p) => [p.bodyId, p]));
  let total = 0;
  for (const slot of slots) {
    const p = poseOf.get(slot.bodyId);
    if (!p) continue;
    total += Math.hypot(p.x - slot.x, p.z - slot.z);
  }
  return total;
}

export function buildGatherPlan(starts: GatherStart[], slots: WallSlot[]): GatherPlan {
  if (starts.length !== TILE_COUNT || slots.length !== TILE_COUNT) {
    throw new Error("buildGatherPlan expected 144 starts and slots");
  }
  const startOf = new Map(starts.map((s) => [s.bodyId, s]));
  const travels = slots.map((slot) => {
    const start = startOf.get(slot.bodyId);
    if (!start) throw new Error(`missing gather start ${slot.bodyId}`);
    return Math.hypot(start.x - slot.x, start.z - slot.z);
  });
  const maxTravel = Math.max(...travels, 1e-4);
  const byBody = new Map<number, { start: GatherStart; slot: WallSlot; delay: number }>();
  for (const slot of slots) {
    const start = startOf.get(slot.bodyId)!;
    const travel = Math.hypot(start.x - slot.x, start.z - slot.z);
    const delay = 0.012 * (slot.stack / 17) + 0.05 * (travel / maxTravel) + (slot.tier === 1 ? 0.01 : 0);
    byBody.set(slot.bodyId, { start, slot, delay });
  }
  return { starts, slots, byBody };
}

function separateBottomTiles(
  poses: GatherPose[],
  plan: GatherPlan,
  alpha: number,
): void {
  const bottoms = poses.filter((p) => plan.byBody.get(p.bodyId)?.slot.tier === 0);
  for (let iter = 0; iter < 6; iter++) {
    for (let i = 0; i < bottoms.length; i++) {
      for (let j = i + 1; j < bottoms.length; j++) {
        const a = bottoms[i]!;
        const b = bottoms[j]!;
        const slotA = plan.byBody.get(a.bodyId)!.slot;
        const slotB = plan.byBody.get(b.bodyId)!.slot;
        const aHome = hypot2(a.x, a.z, slotA.x, slotA.z) < 0.03 && alpha > 0.5;
        const bHome = hypot2(b.x, b.z, slotB.x, slotB.z) < 0.03 && alpha > 0.5;
        if (aHome && bHome) continue;
        let dx = a.x - b.x;
        let dz = a.z - b.z;
        let dist = Math.hypot(dx, dz);
        if (dist < 1e-5) {
          dx = a.bodyId > b.bodyId ? 1 : -1;
          dz = ((a.bodyId + b.bodyId) % 2 === 0 ? 1 : -1) * 0.35;
          dist = Math.hypot(dx, dz);
        }
        if (dist >= GATHER_MIN_SEP) continue;
        const push = (GATHER_MIN_SEP - dist) * 0.52;
        const nx = dx / dist;
        const nz = dz / dist;
        const aWeight = aHome ? 0.12 : 1;
        const bWeight = bHome ? 0.12 : 1;
        a.x += nx * push * aWeight;
        a.z += nz * push * aWeight;
        b.x -= nx * push * bWeight;
        b.z -= nz * push * bWeight;
      }
    }
  }
}

export function sampleGatherPlan(plan: GatherPlan, alpha: number): GatherPose[] {
  const t = clamp01(alpha);
  const poses: GatherPose[] = [];
  for (const slot of plan.slots) {
    const item = plan.byBody.get(slot.bodyId)!;
    const start = item.start;
    if (slot.tier === 0) {
      const u = ease(localProgress(t, item.delay, 0, BOTTOM_PHASE_END));
      poses.push({
        bodyId: slot.bodyId,
        x: lerp(start.x, slot.x, u),
        y: lerp(Math.max(start.y, TILE_D / 2), slot.y, u),
        z: lerp(start.z, slot.z, u),
        u,
      });
    } else {
      const liftU = ease(localProgress(t, 0, TOP_LIFT_START, TOP_PHASE_START));
      const flyU = ease(localProgress(t, item.delay, TOP_PHASE_START, 1));
      const liftedY = Math.max(start.y, TOP_CLEARANCE_Y + 0.006);
      let x = start.x;
      let y = lerp(start.y, liftedY, liftU);
      let z = start.z;
      let u = liftU * 0.35;
      if (t >= TOP_PHASE_START) {
        x = lerp(start.x, slot.x, flyU);
        z = lerp(start.z, slot.z, flyU);
        const arc = Math.sin(Math.PI * flyU) * 0.02;
        y = lerp(liftedY, slot.y, flyU) + arc;
        if (flyU < 0.9) y = Math.max(y, TOP_CLEARANCE_Y + 0.002);
        u = 0.35 + flyU * 0.65;
      }
      poses.push({ bodyId: slot.bodyId, x, y, z, u });
    }
  }
  if (t < 1) separateBottomTiles(poses, plan, t);
  if (t >= 1) {
    for (const pose of poses) {
      const slot = plan.byBody.get(pose.bodyId)!.slot;
      pose.x = slot.x;
      pose.y = slot.y;
      pose.z = slot.z;
      pose.u = 1;
    }
  }
  return poses;
}

export function gatherMinBottomSeparation(poses: GatherPose[], plan: GatherPlan, alpha: number): number {
  const bottoms = poses.filter((p) => plan.byBody.get(p.bodyId)?.slot.tier === 0);
  let min = Infinity;
  for (let i = 0; i < bottoms.length; i++) {
    for (let j = i + 1; j < bottoms.length; j++) {
      const a = bottoms[i]!;
      const b = bottoms[j]!;
      const slotA = plan.byBody.get(a.bodyId)!.slot;
      const slotB = plan.byBody.get(b.bodyId)!.slot;
      const settled =
        hypot2(a.x, a.z, slotA.x, slotA.z) < 0.02 && hypot2(b.x, b.z, slotB.x, slotB.z) < 0.02 && alpha > 0.52;
      if (settled) continue;
      min = Math.min(min, hypot2(a.x, a.z, b.x, b.z));
    }
  }
  return min;
}
