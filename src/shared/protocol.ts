import type { Seat } from "./constants.js";
import type { TileFace, TileKind } from "./tiles.js";
import type { Meld } from "./win.js";
import type { TaiItem } from "./score.js";
import type { Stakes } from "./stakes.js";

export type Phase =
  | "lobby"
  | "shuffle"
  | "gather"
  | "dice"
  | "deal"
  | "play"
  | "claim"
  | "roundEnd";

export type ClaimKind = "hu" | "peng" | "minggang" | "chi" | "pass";

export interface SeatPublic {
  seat: number;
  seatName: Seat;
  nickname: string;
  bot: boolean;
  connected: boolean;
  ready: boolean;
  occupied: boolean;
}

export interface BodySnap {
  id: number;
  x: number;
  y: number;
  z: number;
  qx: number;
  qy: number;
  qz: number;
  qw: number;
}

export interface RevealedTile {
  bodyId: number;
  kind: TileKind;
}

export interface PublicMeld {
  type: Meld["type"];
  tiles: TileKind[];
  from?: number;
}

export interface ClaimPrompt {
  canHu: boolean;
  canPeng: boolean;
  canMingGang: boolean;
  chi: TileKind[][];
  discard: TileKind;
  fromSeat: number;
  deadline: number;
}

export interface SelfTurnPrompt {
  canZimo: boolean;
  anGang: TileKind[];
  jiaGang: TileKind[];
  drawnBodyId: number | null;
  deadline: number;
}

export interface RoundResultPublic {
  winnerSeat: number | null;
  loserSeat: number | null;
  selfDraw: boolean;
  drawGame: boolean;
  winningTile: TileKind | null;
  tai: number;
  items: TaiItem[];
  concealed: TileKind[];
  exposed: PublicMeld[];
  flowers: TileKind[];
  payments: number[];
  mapping: TileFace[];
  salt: string;
  hash: string;
  verifiedHint: string;
}

export interface PublicState {
  room: string;
  phase: Phase;
  hostId: string;
  you: string;
  yourSeat: number | null;
  seats: SeatPublic[];
  dealer: number;
  prevailingWind: number;
  turn: number;
  wallLeft: number;
  rivers: TileKind[][];
  flowers: TileKind[][];
  melds: PublicMeld[][];
  handCounts: number[];
  lastDiscard: { seat: number; kind: TileKind } | null;
  dice: [number, number, number] | null;
  diceSum: number | null;
  openWall: number | null;
  breakStack: number | null;
  commitmentHash: string | null;
  shuffleEndsAt: number | null;
  claim: ClaimPrompt | null;
  selfTurn: SelfTurnPrompt | null;
  result: RoundResultPublic | null;
  scores: number[];
  message: string;
  visibleFaces: Record<number, TileKind>;
  shuffleFaces: Record<number, TileKind>;
  stakes: Stakes;
  seatsDrawn: boolean;
  seatDrawText: string | null;
}

export type ClientMsg =
  | { t: "create"; nickname: string; seat?: number; di?: number; tai?: number }
  | { t: "join"; room: string; nickname: string; seat?: number }
  | { t: "fillBots" }
  | { t: "ready"; ready: boolean }
  | { t: "pusher"; x: number; z: number }
  | { t: "startGather" }
  | { t: "rollDice"; dx: number; dz: number; power: number }
  | { t: "discard"; bodyId: number }
  | { t: "claim"; kind: ClaimKind; chi?: TileKind[] }
  | { t: "zimo" }
  | { t: "ankan"; kind: TileKind }
  | { t: "jiagang"; kind: TileKind }
  | { t: "rematch" }
  | { t: "ping" };

export type ServerMsg =
  | { t: "hello"; playerId: string }
  | { t: "error"; message: string }
  | { t: "state"; state: PublicState }
  | { t: "hand"; tiles: RevealedTile[] }
  | { t: "phys"; bodies: BodySnap[]; dice: BodySnap[]; pushers: BodySnap[] }
  | { t: "sfx"; name: "clack" | "stack" | "dice" | "discard" | "claim" }
  | { t: "pong" };
