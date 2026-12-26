import { describe, expect, it } from "vitest";
import { scoreTaiwan } from "../src/shared/score.js";
import type { TileKind } from "../src/shared/tiles.js";
import { canWin, chiOptions } from "../src/shared/win.js";

const pinghu: TileKind[] = [
  "m1", "m2", "m3",
  "m4", "m5", "m6",
  "p2", "p3", "p4",
  "s7", "s8", "s9",
  "m7", "m8", "m9",
  "p5", "p5",
];

const pengpeng: TileKind[] = [
  "m1", "m1", "m1",
  "p2", "p2", "p2",
  "s3", "s3", "s3",
  "east", "east", "east",
  "zhong", "zhong", "zhong",
  "fa", "fa",
];

describe("Taiwan 16-tile win detection and scoring", () => {
  it("accepts 5 melds + 1 pair (17 tiles)", () => {
    expect(canWin(pinghu, [])).toBe(true);
    expect(canWin(pengpeng, [])).toBe(true);
  });

  it("rejects an incomplete 16-tile hand", () => {
    expect(canWin(pinghu.slice(0, 16), [])).toBe(false);
  });

  it("scores 平胡 and 碰碰胡 with expected tai names", () => {
    const a = scoreTaiwan({
      concealed: pinghu,
      exposed: [],
      flowers: [],
      winnerSeat: 1,
      dealerSeat: 0,
      prevailingWind: 0,
      selfDraw: false,
      lastTile: false,
      afterKong: false,
      robbedKong: false,
      winningTile: "p5",
    });
    expect(a.tai).toBeGreaterThan(0);
    expect(a.items.some((i) => i.name === "平胡")).toBe(true);
    expect(a.items.some((i) => i.name === "門清")).toBe(true);

    const b = scoreTaiwan({
      concealed: pengpeng,
      exposed: [],
      flowers: [],
      winnerSeat: 0,
      dealerSeat: 0,
      prevailingWind: 0,
      selfDraw: true,
      lastTile: false,
      afterKong: false,
      robbedKong: false,
      winningTile: "fa",
    });
    expect(b.items.some((i) => i.name === "碰碰胡")).toBe(true);
    expect(b.items.some((i) => i.name === "莊家")).toBe(true);
    expect(b.items.some((i) => i.name === "門清自摸")).toBe(true);
  });

  it("lists chi combinations for a suited discard", () => {
    const opts = chiOptions(["m1", "m2", "m4", "m5"], "m3");
    expect(opts.length).toBeGreaterThanOrEqual(2);
  });
});
