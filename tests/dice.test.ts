import { describe, expect, it } from "vitest";
import { identityQuat, quatFromAxisAngle, readDieTop } from "../src/shared/dice.js";

describe("dice top-face orientation", () => {
  it("reads 1 when the die is identity-oriented", () => {
    expect(readDieTop(identityQuat())).toBe(1);
  });

  it("reads 6 after a 180 degree flip around X", () => {
    expect(readDieTop(quatFromAxisAngle({ x: 1, y: 0, z: 0 }, Math.PI))).toBe(6);
  });

  it("reads 2 after pitching +Z upward", () => {
    expect(readDieTop(quatFromAxisAngle({ x: 1, y: 0, z: 0 }, -Math.PI / 2))).toBe(2);
  });

  it("reads 5 after pitching -Z upward", () => {
    expect(readDieTop(quatFromAxisAngle({ x: 1, y: 0, z: 0 }, Math.PI / 2))).toBe(5);
  });

  it("reads 3 after rolling +X upward", () => {
    expect(readDieTop(quatFromAxisAngle({ x: 0, y: 0, z: 1 }, Math.PI / 2))).toBe(3);
  });

  it("reads 4 after rolling -X upward", () => {
    expect(readDieTop(quatFromAxisAngle({ x: 0, y: 0, z: 1 }, -Math.PI / 2))).toBe(4);
  });
});
