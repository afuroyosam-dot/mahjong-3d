import { TILE_D, TILE_H } from "./constants.js";

const HAND_RING = 0.48;
const FLOWER_RING = 0.455;
const MELD_RING = 0.45;

/** Seat 0 East +X, 1 South +Z, 2 West -X, 3 North -Z. Matches wall indices. */
export function riverPosition(seat: number, index: number): { x: number; y: number; z: number; rotY: number } {
  const col = index % 6;
  const row = Math.floor(index / 6);
  const along = (col - 2.5) * 0.032;
  const depth = 0.09 + row * 0.036;
  if (seat === 0) return { x: depth, y: TILE_D / 2, z: -along, rotY: Math.PI / 2 };
  if (seat === 1) return { x: along, y: TILE_D / 2, z: depth, rotY: 0 };
  if (seat === 2) return { x: -depth, y: TILE_D / 2, z: along, rotY: -Math.PI / 2 };
  return { x: -along, y: TILE_D / 2, z: -depth, rotY: Math.PI };
}

export function flowerPosition(seat: number, index: number): { x: number; y: number; z: number; rotY: number } {
  const along = 0.18 + index * 0.03;
  if (seat === 0) return { x: FLOWER_RING, y: TILE_D / 2, z: -along, rotY: Math.PI / 2 };
  if (seat === 1) return { x: along, y: TILE_D / 2, z: FLOWER_RING, rotY: 0 };
  if (seat === 2) return { x: -FLOWER_RING, y: TILE_D / 2, z: along, rotY: -Math.PI / 2 };
  return { x: -along, y: TILE_D / 2, z: -FLOWER_RING, rotY: Math.PI };
}

export function meldPosition(
  seat: number,
  meldIndex: number,
  tileIndex: number,
): { x: number; y: number; z: number; rotY: number } {
  const along = -0.24 + meldIndex * 0.11 + tileIndex * 0.028;
  if (seat === 0) return { x: MELD_RING, y: TILE_D / 2, z: -along, rotY: Math.PI / 2 };
  if (seat === 1) return { x: along, y: TILE_D / 2, z: MELD_RING, rotY: 0 };
  if (seat === 2) return { x: -MELD_RING, y: TILE_D / 2, z: along, rotY: -Math.PI / 2 };
  return { x: -along, y: TILE_D / 2, z: -MELD_RING, rotY: Math.PI };
}

export function handRackPosition(
  seat: number,
  index: number,
  total: number,
): { x: number; y: number; z: number; rotY: number; faceUp: boolean } {
  const span = Math.max(total - 1, 1) * 0.028;
  const along = -span / 2 + index * 0.028;
  const y = TILE_H / 2;
  if (seat === 0) return { x: HAND_RING, y, z: -along, rotY: -Math.PI / 2, faceUp: true };
  if (seat === 1) return { x: along, y, z: HAND_RING, rotY: 0, faceUp: true };
  if (seat === 2) return { x: -HAND_RING, y, z: along, rotY: Math.PI / 2, faceUp: true };
  return { x: -along, y, z: -HAND_RING, rotY: Math.PI, faceUp: true };
}

export function cameraForSeat(seat: number, mode: "play" | "shuffle"): {
  pos: [number, number, number];
  look: [number, number, number];
} {
  if (mode === "shuffle") return { pos: [0, 1.18, 0.02], look: [0, 0, 0] };
  if (seat === 0) return { pos: [1.05, 0.66, 0], look: [0.04, 0.02, 0] };
  if (seat === 1) return { pos: [0, 0.66, 1.05], look: [0, 0.02, 0.04] };
  if (seat === 2) return { pos: [-1.05, 0.66, 0], look: [-0.04, 0.02, 0] };
  return { pos: [0, 0.66, -1.05], look: [0, 0.02, -0.04] };
}
