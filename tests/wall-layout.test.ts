import { describe, expect, it } from "vitest";
import { TILE_D, TILE_H, TILE_W, WALL_STACKS } from "../src/shared/constants.js";
import {
  assignWallsByPosition,
  rotateWallPoint,
  WALL_ANGLE,
  WALL_CORNER_GAP,
  WALL_DEPTH,
  WALL_HALF,
  WALL_OUTSET,
  WALL_PITCH,
  WALL_RIGHT_PUSH,
  wallAnchor,
} from "../src/shared/wall.js";

function localOf(wall: number, stack: number): { x: number; z: number } {
  const a = wallAnchor(wall, stack);
  return rotateWallPoint(a.x, a.z, -WALL_ANGLE);
}

describe("angled two-tier wall layout", () => {
  it("joins long edges, turns the square, and leaves one end of each wall sticking out", () => {
    const poses = Array.from({ length: 144 }, (_, bodyId) => ({
      bodyId,
      x: ((bodyId % 12) - 5.5) * 0.04,
      y: 0.01,
      z: (Math.floor(bodyId / 12) - 5.5) * 0.04,
    }));
    const { slots } = assignWallsByPosition(poses);
    expect(slots).toHaveLength(144);

    for (let wall = 0; wall < 4; wall++) {
      const wallSlots = slots.filter((s) => s.wall === wall);
      expect(wallSlots).toHaveLength(36);
      for (let stack = 0; stack < WALL_STACKS; stack++) {
        const pair = wallSlots.filter((s) => s.stack === stack).sort((a, b) => a.tier - b.tier);
        expect(pair).toHaveLength(2);
        expect(pair[1]!.y - pair[0]!.y).toBeCloseTo(TILE_D, 5);
        expect(pair[0]!.x).toBeCloseTo(pair[1]!.x, 5);
        expect(pair[0]!.z).toBeCloseTo(pair[1]!.z, 5);
      }
      const a = wallAnchor(wall, 0);
      const b = wallAnchor(wall, 1);
      expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeCloseTo(TILE_W, 5);
      expect(a.rotY).toBeCloseTo(wallAnchor(wall, 8).rotY, 5);
    }

    const east0 = wallAnchor(0, 0);
    const east1 = wallAnchor(0, 1);
    expect(Math.abs(east1.x - east0.x)).toBeGreaterThan(TILE_W * 0.3);
    expect(Math.abs(east1.z - east0.z)).toBeGreaterThan(TILE_W * 0.3);
    expect(Math.abs(east0.rotY - Math.PI / 2)).toBeCloseTo(WALL_ANGLE, 5);

    const eastRight = localOf(0, 0);
    const north = localOf(3, 0);
    expect(eastRight.z).toBeLessThan(north.z);
    expect(north.z - eastRight.z).toBeGreaterThan(WALL_DEPTH * 0.7);

    const southRight = localOf(1, 0);
    const east = localOf(0, 0);
    expect(southRight.x).toBeGreaterThan(east.x);

    const inner = localOf(0, 8).x - WALL_DEPTH / 2;
    const southInner = localOf(1, 8).z - WALL_DEPTH / 2;
    const eastLeftOuter = localOf(0, WALL_STACKS - 1).z + WALL_PITCH / 2;
    const cornerGap = southInner - eastLeftOuter;
    expect(inner).toBeGreaterThan(0.23);
    expect(cornerGap).toBeGreaterThan(0.012);
    expect(cornerGap).toBeLessThan(0.055);
    expect(cornerGap).toBeCloseTo(WALL_CORNER_GAP, 5);
    expect(WALL_OUTSET).toBeGreaterThan(0.015);
    expect(WALL_RIGHT_PUSH).toBeGreaterThan(0.012);
    expect(WALL_PITCH).toBeCloseTo(TILE_W, 8);
    expect(WALL_HALF).toBeGreaterThan(0.2);
    expect(TILE_H).toBeGreaterThan(TILE_W);
  });
});
