import type { Quat } from "./dice.js";
import { rotateVec } from "./dice.js";

/** Local +Y is the tile face. Returns how upward that face is, from -1 to 1. */
export function faceUpDot(q: Quat): number {
  return rotateVec(q, { x: 0, y: 1, z: 0 }).y;
}

export function isFaceUp(q: Quat, threshold = 0.45): boolean {
  return faceUpDot(q) > threshold;
}

export function isFaceDown(q: Quat, threshold = -0.45): boolean {
  return faceUpDot(q) < threshold;
}
