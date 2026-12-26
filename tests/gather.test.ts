import { describe, expect, it } from "vitest";
import { TILE_COUNT, TILE_D } from "../src/shared/constants.js";
import {
  BOTTOM_PHASE_END,
  TOP_CLEARANCE_Y,
  TOP_PHASE_START,
  assignmentDistance,
  buildGatherPlan,
  gatherMinBottomSeparation,
  sampleGatherPlan,
} from "../src/shared/gather.js";
import { cameraForSeat } from "../src/shared/layout.js";
import { assignWallsByPosition, wallSlotTemplates, type TilePose } from "../src/shared/wall.js";

function clusteredPoses(): TilePose[] {
  return Array.from({ length: TILE_COUNT }, (_, bodyId) => ({
    bodyId,
    x: ((bodyId % 12) - 5.5) * 0.036,
    y: 0.01 + (bodyId % 3) * 0.002,
    z: (Math.floor(bodyId / 12) - 5.5) * 0.036,
  }));
}

function sequentialSlots(poses: TilePose[]) {
  const templates = wallSlotTemplates();
  return templates.map((slot, i) => ({ ...slot, bodyId: poses[i]!.bodyId }));
}

describe("nearest wall-slot assignment and gather paths", () => {
  it("assigns every tile to a unique nearby slot and shortens total travel", () => {
    const poses = clusteredPoses();
    const { slots } = assignWallsByPosition(poses);
    expect(slots).toHaveLength(TILE_COUNT);
    expect(new Set(slots.map((s) => s.bodyId)).size).toBe(TILE_COUNT);
    expect(new Set(slots.map((s) => `${s.wall}:${s.stack}:${s.tier}`)).size).toBe(TILE_COUNT);

    const optimized = assignmentDistance(poses, slots);
    const sequential = assignmentDistance(poses, sequentialSlots(poses));
    const reversed = assignmentDistance(
      poses,
      sequentialSlots(poses).map((slot, i, all) => ({ ...slot, bodyId: all[all.length - 1 - i]!.bodyId })),
    );
    expect(optimized).toBeLessThan(sequential);
    expect(optimized).toBeLessThan(reversed);
    expect(optimized / TILE_COUNT).toBeLessThan(0.28);

    const poseOf = new Map(poses.map((p) => [p.bodyId, p]));
    const local = slots.filter((slot) => {
      const p = poseOf.get(slot.bodyId)!;
      return Math.hypot(p.x - slot.x, p.z - slot.z) < 0.34;
    });
    expect(local.length).toBeGreaterThan(120);
  });

  it("keeps gather paths from overlapping and lifts top-tier tiles above the bottom layer", () => {
    const poses = clusteredPoses();
    const { slots } = assignWallsByPosition(poses);
    const starts = poses.map((p) => ({ bodyId: p.bodyId, x: p.x, y: p.y, z: p.z }));
    const plan = buildGatherPlan(starts, slots);

    for (const alpha of [0.12, 0.28, 0.44, 0.55]) {
      const sample = sampleGatherPlan(plan, alpha);
      const minSep = gatherMinBottomSeparation(sample, plan, alpha);
      expect(minSep).toBeGreaterThan(0.024);
      const bottoms = sample.filter((p) => plan.byBody.get(p.bodyId)?.slot.tier === 0);
      expect(bottoms.every((p) => p.y < TILE_D * 1.2)).toBe(true);
    }

    for (const alpha of [0.66, 0.74, 0.82, 0.88]) {
      const sample = sampleGatherPlan(plan, alpha);
      const tops = sample.filter((p) => plan.byBody.get(p.bodyId)?.slot.tier === 1);
      expect(tops.every((p) => p.y > TOP_CLEARANCE_Y)).toBe(true);
    }

    const midBottom = sampleGatherPlan(plan, BOTTOM_PHASE_END);
    const earlyTop = sampleGatherPlan(plan, TOP_PHASE_START - 0.02);
    for (const slot of slots.filter((s) => s.tier === 1)) {
      const partner = slots.find((s) => s.wall === slot.wall && s.stack === slot.stack && s.tier === 0)!;
      const bottom = midBottom.find((p) => p.bodyId === partner.bodyId)!;
      const top = earlyTop.find((p) => p.bodyId === slot.bodyId)!;
      expect(Math.hypot(bottom.x - partner.x, bottom.z - partner.z)).toBeLessThan(0.04);
      expect(top.y).toBeGreaterThan(TOP_CLEARANCE_Y);
    }

    const done = sampleGatherPlan(plan, 1);
    for (const slot of slots) {
      const pose = done.find((p) => p.bodyId === slot.bodyId)!;
      expect(pose.x).toBeCloseTo(slot.x, 6);
      expect(pose.y).toBeCloseTo(slot.y, 6);
      expect(pose.z).toBeCloseTo(slot.z, 6);
    }
  });

  it("keeps shuffle camera in the seated playing perspective", () => {
    for (let seat = 0; seat < 4; seat++) {
      const play = cameraForSeat(seat, "play");
      const shuffle = cameraForSeat(seat, "shuffle");
      expect(shuffle.pos[1]).toBeGreaterThan(play.pos[1]);
      expect(shuffle.pos[1]).toBeLessThan(1.05);
      const playHoriz = Math.hypot(play.pos[0], play.pos[2]);
      const shuffleHoriz = Math.hypot(shuffle.pos[0], shuffle.pos[2]);
      expect(shuffleHoriz).toBeGreaterThan(playHoriz);
      expect(Math.abs(shuffle.pos[0]) + Math.abs(shuffle.pos[2])).toBeGreaterThan(1);
    }
  });
});
