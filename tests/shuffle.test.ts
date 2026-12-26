import { describe, expect, it } from "vitest";
import { TABLE_HALF } from "../src/shared/constants.js";
import { isFaceDown } from "../src/shared/flip.js";
import {
  containTiles,
  createPhysics,
  setPusherTarget,
  stepPhysics,
  stepPushers,
  tickFlipBack,
  tilesOnTable,
} from "../src/server/physics.js";

describe("vigorous shuffle physics", () => {
  it("starts tiles face-down and keeps a dragged pusher moving tiles on the table", () => {
    const phys = createPhysics();
    const startDown = phys.tiles.filter((t) =>
      isFaceDown({ x: t.quaternion.x, y: t.quaternion.y, z: t.quaternion.z, w: t.quaternion.w }),
    );
    expect(startDown.length).toBe(144);

    const before = phys.tiles.map((t) => ({ x: t.position.x, z: t.position.z }));
    for (let i = 0; i < 90; i++) {
      const x = -0.22 + (i / 90) * 0.44;
      const now = i / 60;
      setPusherTarget(phys, 0, x, Math.sin(i * 0.2) * 0.16, now);
      stepPushers(phys, now);
      stepPhysics(phys);
      containTiles(phys);
      tickFlipBack(phys, now);
    }
    for (let i = 90; i < 150; i++) {
      const now = i / 60;
      stepPushers(phys, now);
      stepPhysics(phys);
      containTiles(phys);
      tickFlipBack(phys, now);
    }
    expect(Math.abs(phys.pushers[0]!.position.x)).toBeLessThan(TABLE_HALF);
    expect(Math.abs(phys.pushers[0]!.position.z)).toBeLessThan(TABLE_HALF);
    const moved = phys.tiles.filter((t, i) => Math.hypot(t.position.x - before[i]!.x, t.position.z - before[i]!.z) > 0.03);
    expect(moved.length).toBeGreaterThan(8);
    expect(tilesOnTable(phys)).toBe(true);
    expect(phys.tiles.every((t) => Math.abs(t.position.x) <= TABLE_HALF + 0.06)).toBe(true);
    const faceDown = phys.tiles.filter((t) =>
      isFaceDown({ x: t.quaternion.x, y: t.quaternion.y, z: t.quaternion.z, w: t.quaternion.w }),
    );
    expect(faceDown.length).toBeGreaterThan(110);
    const edgeBand = TABLE_HALF - 0.08;
    const pinned = phys.tiles.filter((t) => Math.abs(t.position.x) > edgeBand || Math.abs(t.position.z) > edgeBand);
    expect(pinned.length).toBeLessThan(48);
  });

  it("contains tiles even after a violent launch impulse", () => {
    const phys = createPhysics();
    for (const t of phys.tiles) {
      t.velocity.set(18, 9, -16);
      t.angularVelocity.set(20, 12, -18);
    }
    for (let i = 0; i < 120; i++) {
      stepPhysics(phys);
      containTiles(phys);
    }
    expect(tilesOnTable(phys)).toBe(true);
  });
});
