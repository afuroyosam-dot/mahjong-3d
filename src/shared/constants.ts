export const TILE_COUNT = 144;
export const SEAT_COUNT = 4;
export const WALL_STACKS = 18;
export const WALL_TILES = 36;
export const HAND_SIZE = 16;
export const DEALER_HAND = 17;

export const SEATS = ["east", "south", "west", "north"] as const;
export type Seat = (typeof SEATS)[number];

export const SEAT_LABEL: Record<Seat, string> = {
  east: "東",
  south: "南",
  west: "西",
  north: "北",
};

export const SEAT_INDEX: Record<Seat, number> = {
  east: 0,
  south: 1,
  west: 2,
  north: 3,
};

export const TABLE_HALF = 0.58;
export const RAIL_HEIGHT = 0.16;
export const RAIL_THICK = 0.045;
export const CEILING_Y = 0.22;
export const PUSHER_RADIUS = 0.078;
export const SHUFFLE_LIP_HEIGHT = 0.055;
export const SHUFFLE_LIP_INSET = 0.028;
export const TILE_W = 0.028;
export const TILE_H = 0.038;
export const TILE_D = 0.018;
export const DICE_SIZE = 0.036;

export const PHYSICS_HZ = 60;
export const SNAPSHOT_HZ = 20;
export const SHUFFLE_SECONDS = 40;
export const CLAIM_SECONDS = 6;
export const DISCARD_SECONDS = 16;

export const BOT_NAMES = ["電腦・東", "電腦・南", "電腦・西", "電腦・北"] as const;
