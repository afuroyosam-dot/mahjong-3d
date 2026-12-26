import { describe, expect, it } from "vitest";
import { MahjongGame } from "../src/server/game.js";
import { isFaceDown, isFaceUp } from "../src/shared/flip.js";
import { identityQuat, quatFromAxisAngle } from "../src/shared/dice.js";
import {
  formatStakes,
  isValidEmail,
  normalizeStakes,
  settlePoints,
} from "../src/shared/stakes.js";

describe("stakes, login helpers, and shuffle faces", () => {
  it("settles 底 + 台數 × 每台 and clamps custom stakes", () => {
    expect(settlePoints({ di: 30, tai: 10 }, 3)).toBe(60);
    expect(settlePoints({ di: 50, tai: 20 }, 0)).toBe(50);
    expect(settlePoints({ di: 300, tai: 100 }, 5)).toBe(800);
    expect(normalizeStakes(0, 99999)).toEqual({ di: 1, tai: 10000 });
    expect(formatStakes({ di: 100, tai: 20 })).toBe("100 / 20");
  });

  it("accepts any valid-looking email for the placeholder login", () => {
    expect(isValidEmail("player@example.com")).toBe(true);
    expect(isValidEmail("guest@demo.local")).toBe(true);
    expect(isValidEmail("not-an-email")).toBe(false);
  });

  it("detects face-up and face-down tile orientations", () => {
    expect(isFaceUp(identityQuat())).toBe(true);
    expect(isFaceDown(quatFromAxisAngle({ x: 1, y: 0, z: 0 }, Math.PI))).toBe(true);
  });

  it("stores room stakes and reveals shuffle faces after the commitment hash", async () => {
    const game = new MahjongGame("TEST", "host", { di: 100, tai: 20 });
    for (let s = 0; s < 4; s++) {
      game.sit({
        id: s === 0 ? "host" : `p${s}`,
        nickname: `P${s}`,
        seat: s,
        bot: s > 0,
        connected: true,
        ready: true,
      });
    }
    await game.beginRound();
    const state = game.publicState("host");
    expect(state.stakes).toEqual({ di: 100, tai: 20 });
    expect(state.commitmentHash).toHaveLength(64);
    expect(Object.keys(state.shuffleFaces)).toHaveLength(144);
    expect(state.phase).toBe("shuffle");
  });
});
