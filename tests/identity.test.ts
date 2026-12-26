import { describe, expect, it } from "vitest";
import { TILE_COUNT } from "../src/shared/constants.js";
import {
  assertFullSet,
  bindIdentities,
  canonicalKinds,
  commitMapping,
  mappingPayload,
  randomSalt,
  verifyMapping,
} from "../src/shared/tiles.js";
import { assignWallsByPosition, planDeal } from "../src/shared/wall.js";
import { createPhysics, gatherAssignment, stepPhysics, tilePoses } from "../src/server/physics.js";

describe("144-tile identity conservation", () => {
  it("canonical set has the Taiwan 16-tile multiset", () => {
    const kinds = canonicalKinds();
    expect(kinds).toHaveLength(TILE_COUNT);
    assertFullSet(kinds);
  });

  it("binding keeps a 1-to-1 bodyId map and a verifiable commitment", async () => {
    const faces = bindIdentities();
    expect(new Set(faces.map((f) => f.bodyId)).size).toBe(TILE_COUNT);
    assertFullSet(faces.map((f) => f.kind));
    const salt = randomSalt();
    const hash = await commitMapping(faces, salt);
    expect(hash).toHaveLength(64);
    expect(await verifyMapping(faces, salt, hash)).toBe(true);
    const tampered = faces.map((f, i) => (i === 0 ? { ...f, kind: faces[1]!.kind } : f));
    expect(await verifyMapping(tampered, salt, hash)).toBe(false);
    expect(mappingPayload(faces, salt)).toContain("salt=");
  });

  it("physics shuffle then position-based gather preserves every body and kind", async () => {
    const faces = bindIdentities();
    const original = faces.map((f) => f.kind);
    const phys = createPhysics();
    for (let i = 0; i < 90; i++) {
      phys.pushers[i % 4]!.velocity.set(Math.sin(i / 7), 0, Math.cos(i / 5));
      stepPhysics(phys);
    }
    const poses = tilePoses(phys);
    expect(poses).toHaveLength(TILE_COUNT);
    const slots = gatherAssignment(phys);
    expect(slots).toHaveLength(TILE_COUNT);
    expect(new Set(slots.map((s) => s.bodyId)).size).toBe(TILE_COUNT);
    const assignment = assignWallsByPosition(poses);
    for (let w = 0; w < 4; w++) {
      expect(assignment.slots.filter((s) => s.wall === w)).toHaveLength(36);
    }
    const plan = planDeal(slots, 0, [2, 3, 4]);
    expect(plan.order).toHaveLength(TILE_COUNT);
    expect(new Set(plan.order).size).toBe(TILE_COUNT);
    const dealtKinds = plan.order.map((id) => faces[id]!.kind);
    assertFullSet(dealtKinds);
    expect(dealtKinds.slice().sort().join()).toBe(original.slice().sort().join());
  });
});
