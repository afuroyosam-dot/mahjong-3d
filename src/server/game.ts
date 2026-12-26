import {
  CLAIM_SECONDS,
  DEALER_HAND,
  DISCARD_SECONDS,
  HAND_SIZE,
  PHYSICS_HZ,
  SEAT_COUNT,
  SHUFFLE_SECONDS,
  TILE_COUNT,
} from "../shared/constants.js";
import { readDieTop } from "../shared/dice.js";
import {
  flowerPosition,
  handRackPosition,
  meldPosition,
  riverPosition,
} from "../shared/layout.js";
import type {
  ClaimKind,
  Phase,
  PublicState,
  RevealedTile,
  RoundResultPublic,
  SeatPublic,
} from "../shared/protocol.js";
import { scoreTaiwan } from "../shared/score.js";
import { DEFAULT_STAKES, settlePoints, type Stakes } from "../shared/stakes.js";
import {
  bindIdentities,
  commitMapping,
  isFlower,
  KIND_LABEL,
  randomSalt,
  sortKinds,
  type TileFace,
  type TileKind,
} from "../shared/tiles.js";
import { GATHER_SECONDS } from "../shared/gather.js";
import { planDeal, type WallSlot } from "../shared/wall.js";
import {
  anGangKinds,
  canMingGang,
  canPeng,
  canWin,
  chiOptions,
  jiaGangKinds,
  type Meld,
} from "../shared/win.js";
import { botChi, botDiscard, botPusher, botShouldHu, botWantsPeng } from "./bots.js";
import {
  clearGatherMarks,
  containDice,
  containTiles,
  createPhysics,
  diceSettled,
  freezeTiles,
  gatherAssignment,
  hideDice,
  lerpTilesToSlots,
  placeTileKinematic,
  setPusherTarget,
  snapshotPhysics,
  stepPhysics,
  stepPushers,
  throwDice,
  tickFlipBack,
  type PhysicsWorld,
} from "./physics.js";

export interface Player {
  id: string;
  nickname: string;
  seat: number;
  bot: boolean;
  connected: boolean;
  ready: boolean;
}

interface HandTile {
  bodyId: number;
  kind: TileKind;
}

interface ClaimChoice {
  kind: ClaimKind;
  chi?: TileKind[];
}

export class MahjongGame {
  room: string;
  hostId: string;
  players: (Player | null)[] = [null, null, null, null];
  phase: Phase = "lobby";
  phys: PhysicsWorld = createPhysics();
  faces: TileFace[] = [];
  salt = "";
  hash = "";
  dealer = 0;
  prevailingWind = 0;
  turn = 0;
  scores = [0, 0, 0, 0];
  message = "等待玩家入座";
  slots: WallSlot[] = [];
  dealOrder: number[] = [];
  head = 0;
  tail = TILE_COUNT - 1;
  hands: HandTile[][] = [[], [], [], []];
  flowers: HandTile[][] = [[], [], [], []];
  rivers: HandTile[][] = [[], [], [], []];
  melds: Meld[][] = [[], [], [], []];
  lastDiscard: { seat: number; tile: HandTile } | null = null;
  dice: [number, number, number] | null = null;
  openWall: number | null = null;
  breakStack: number | null = null;
  shuffleEndsAt: number | null = null;
  gatherT = 0;
  dealT = 0;
  drawn: HandTile | null = null;
  afterKong = false;
  claimDeadline = 0;
  discardDeadline = 0;
  claims = new Map<number, ClaimChoice>();
  pendingJiaGang: { seat: number; kind: TileKind } | null = null;
  result: RoundResultPublic | null = null;
  visibleFaces: Record<number, TileKind> = {};
  stakes: Stakes = { ...DEFAULT_STAKES };
  seatsDrawn = false;
  seatDrawText: string | null = null;
  time = 0;
  sfxQueue: Array<"clack" | "stack" | "dice" | "discard" | "claim"> = [];
  lastClack = 0;

  constructor(room: string, hostId: string, stakes: Stakes = DEFAULT_STAKES) {
    this.room = room;
    this.hostId = hostId;
    this.stakes = { ...stakes };
  }

  occupiedCount(): number {
    return this.players.filter(Boolean).length;
  }

  playerById(id: string): Player | null {
    return this.players.find((p) => p?.id === id) ?? null;
  }

  firstFreeSlot(): number {
    return this.players.findIndex((p) => !p);
  }

  sitOpen(player: Omit<Player, "seat"> & { seat?: number }): string | null {
    const existing = this.playerById(player.id);
    if (existing) return this.sit({ ...existing, nickname: player.nickname, connected: player.connected });
    const slot = this.firstFreeSlot();
    if (slot < 0) return "房間已滿";
    return this.sit({ ...player, seat: slot });
  }

  sit(player: Player): string | null {
    if (this.phase !== "lobby" && this.phase !== "roundEnd") return "牌局進行中，無法換座";
    if (player.seat < 0 || player.seat > 3) return "座位無效";
    const existing = this.players.find((p) => p?.id === player.id);
    if (existing) {
      if (this.players[player.seat] && this.players[player.seat]!.id !== player.id) {
        return "該座位已有人";
      }
      this.players[existing.seat] = null;
      existing.seat = player.seat;
      existing.nickname = player.nickname;
      this.players[player.seat] = existing;
      return null;
    }
    if (this.players[player.seat]) return "該座位已有人";
    this.players[player.seat] = player;
    return null;
  }

  leave(playerId: string): void {
    const p = this.playerById(playerId);
    if (!p) return;
    if (this.phase === "lobby") this.players[p.seat] = null;
    else p.connected = false;
    if (this.hostId === playerId) {
      const next = this.players.find((x) => x && !x.bot && x.connected);
      if (next) this.hostId = next.id;
    }
  }

  fillBots(): void {
    if (this.phase !== "lobby" && this.phase !== "roundEnd") return;
    for (let s = 0; s < 4; s++) {
      if (!this.players[s]) {
        this.players[s] = {
          id: `bot-${this.room}-${s}`,
          nickname: `電腦・${["甲", "乙", "丙", "丁"][s]}`,
          seat: s,
          bot: true,
          connected: true,
          ready: true,
        };
      }
    }
    this.message = "已補滿電腦玩家，請準備開始洗牌";
  }

  setReady(playerId: string, ready: boolean): void {
    const p = this.playerById(playerId);
    if (!p || p.bot) return;
    p.ready = ready;
    if (this.phase === "lobby" && this.occupiedCount() === 4 && this.players.every((x) => x?.ready)) {
      void this.beginRound();
    }
  }

  drawWindSeats(): void {
    const seated = this.players.filter((p): p is Player => Boolean(p));
    if (seated.length !== 4) throw new Error("需要四位玩家才能抽座位");
    for (let i = seated.length - 1; i > 0; i--) {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      const j = buf[0]! % (i + 1);
      const tmp = seated[i]!;
      seated[i] = seated[j]!;
      seated[j] = tmp;
    }
    this.players = [null, null, null, null];
    seated.forEach((player, seat) => {
      player.seat = seat;
      this.players[seat] = player;
    });
    this.dealer = 0;
    this.seatsDrawn = true;
    const labels = ["東", "南", "西", "北"] as const;
    this.seatDrawText = labels
      .map((wind, seat) => `${wind}${seat === 0 ? "（莊）" : ""} ${this.players[seat]?.nickname ?? ""}`)
      .join(" · ");
  }

  async beginRound(): Promise<void> {
    if (this.occupiedCount() !== 4) {
      this.message = "需要四位玩家才能開局";
      return;
    }
    if (this.phase === "lobby" || !this.seatsDrawn) this.drawWindSeats();
    this.phys = createPhysics();
    this.faces = bindIdentities();
    this.salt = randomSalt();
    this.hash = await commitMapping(this.faces, this.salt);
    this.hands = [[], [], [], []];
    this.flowers = [[], [], [], []];
    this.rivers = [[], [], [], []];
    this.melds = [[], [], [], []];
    this.lastDiscard = null;
    this.dice = null;
    this.openWall = null;
    this.breakStack = null;
    this.result = null;
    this.visibleFaces = {};
    this.drawn = null;
    this.afterKong = false;
    this.slots = [];
    this.dealOrder = [];
    this.head = 0;
    this.tail = TILE_COUNT - 1;
    this.phase = "shuffle";
    this.shuffleEndsAt = Date.now() + SHUFFLE_SECONDS * 1000;
    this.message = "請同時搓牌洗牌。牌面身分已承諾雜湊，洗牌只改變位置。";
    for (const p of this.players) if (p && !p.bot) p.ready = false;
  }

  faceOf(bodyId: number): TileKind {
    return this.faces[bodyId]!.kind;
  }

  startGather(playerId: string): void {
    if (this.phase !== "shuffle") return;
    const p = this.playerById(playerId);
    if (!p) return;
    if (p.id !== this.hostId && !p.bot) {
      p.ready = true;
      const humans = this.players.filter((x) => x && !x.bot);
      if (!humans.every((x) => x!.ready)) {
        this.message = `${p.nickname} 已準備收牌`;
        return;
      }
    }
    this.doGather();
  }

  doGather(): void {
    freezeTiles(this.phys);
    this.slots = gatherAssignment(this.phys);
    clearGatherMarks(this.phys);
    this.gatherT = 0;
    this.phase = "gather";
    this.message = "依實際位置收攏成牌牆，沒有重新洗牌。";
    this.sfxQueue.push("stack");
  }

  rollDice(playerId: string, dx: number, dz: number, power: number): void {
    if (this.phase !== "dice") return;
    const p = this.playerById(playerId);
    if (!p || p.seat !== this.dealer) return;
    const wobble = (Date.now() % 997) / 997;
    throwDice(this.phys, dx + Math.sin(wobble * 6.2) * 0.35, dz + Math.cos(wobble * 5.1) * 0.35, power);
    this.message = "莊家擲出三顆實體骰子";
    this.sfxQueue.push("dice");
  }

  tick(dt: number): void {
    this.time += dt;
    if (this.phase === "shuffle") {
      for (const p of this.players) {
        if (p?.bot) {
          const pos = botPusher(p.seat, this.time);
          setPusherTarget(this.phys, p.seat, pos.x, pos.z, this.time);
        }
      }
      stepPushers(this.phys, this.time);
      stepPhysics(this.phys, dt);
      containTiles(this.phys);
      tickFlipBack(this.phys, this.time);
      if (this.time - this.lastClack > 0.12) {
        const moving = this.phys.tiles.some((b) => b.velocity.length() > 0.28);
        if (moving) {
          this.sfxQueue.push("clack");
          this.lastClack = this.time;
        }
      }
      if (this.shuffleEndsAt && Date.now() >= this.shuffleEndsAt) this.doGather();
    } else if (this.phase === "gather") {
      this.gatherT += dt;
      lerpTilesToSlots(this.phys, this.slots, this.gatherT / GATHER_SECONDS);
      if (this.gatherT >= GATHER_SECONDS) {
        this.phase = "dice";
        this.message = `請莊家 ${this.players[this.dealer]?.nickname ?? ""} 擲骰`;
        if (this.players[this.dealer]?.bot) {
          const wobble = (Date.now() % 997) / 997;
          throwDice(this.phys, 0.4 + Math.sin(wobble * 6.2) * 0.4, 0.8 + Math.cos(wobble * 5.1) * 0.4, 0.95);
          this.sfxQueue.push("dice");
        }
      }
    } else if (this.phase === "dice") {
      stepPhysics(this.phys, dt);
      containDice(this.phys);
      if (this.dice === null && this.phys.dice[0]!.collisionFilterMask !== 0 && diceSettled(this.phys)) {
        const vals = this.phys.dice.map((d) =>
          readDieTop({
            x: d.quaternion.x,
            y: d.quaternion.y,
            z: d.quaternion.z,
            w: d.quaternion.w,
          }),
        ) as [number, number, number];
        this.dice = vals;
        const plan = planDeal(this.slots, this.dealer, vals);
        this.dealOrder = plan.order;
        this.openWall = plan.openWall;
        this.breakStack = plan.breakStack;
        this.head = 0;
        this.tail = TILE_COUNT - 1;
        this.phase = "deal";
        this.dealT = 0;
        this.message = `骰子 ${vals.join("、")}，點數和 ${plan.diceSum}，開${["東", "南", "西", "北"][plan.openWall]}家牌牆`;
        hideDice(this.phys);
        this.finishDeal();
      }
    } else if (this.phase === "play" || this.phase === "claim") {
      this.tickPlay();
    }
  }

  takeHead(): HandTile {
    const bodyId = this.dealOrder[this.head++]!;
    return { bodyId, kind: this.faceOf(bodyId) };
  }

  takeTail(): HandTile {
    const bodyId = this.dealOrder[this.tail--]!;
    return { bodyId, kind: this.faceOf(bodyId) };
  }

  wallLeft(): number {
    return Math.max(0, this.tail - this.head + 1);
  }

  finishDeal(): void {
    for (let n = 0; n < HAND_SIZE; n++) {
      for (let k = 0; k < SEAT_COUNT; k++) {
        const seat = (this.dealer + k) % 4;
        this.hands[seat]!.push(this.takeHead());
      }
    }
    this.hands[this.dealer]!.push(this.takeHead());
    this.replaceFlowersAll();
    this.turn = this.dealer;
    this.drawn = this.hands[this.dealer]!.at(-1) ?? null;
    this.phase = "play";
    this.discardDeadline = Date.now() + DISCARD_SECONDS * 1000;
    this.message = "發牌完成，請莊家打牌";
    this.layoutTable();
    this.maybeBotTurn();
  }

  replaceFlowersAll(): void {
    let changed = true;
    while (changed) {
      changed = false;
      for (let k = 0; k < 4; k++) {
        const seat = (this.dealer + k) % 4;
        while (this.hands[seat]!.some((t) => isFlower(t.kind))) {
          const idx = this.hands[seat]!.findIndex((t) => isFlower(t.kind));
          const flower = this.hands[seat]!.splice(idx, 1)[0]!;
          this.flowers[seat]!.push(flower);
          this.visibleFaces[flower.bodyId] = flower.kind;
          if (this.wallLeft() <= 0) break;
          this.hands[seat]!.push(this.takeTail());
          changed = true;
        }
      }
    }
  }

  replaceFlowerOne(seat: number): void {
    while (this.hands[seat]!.some((t) => isFlower(t.kind)) && this.wallLeft() > 0) {
      const idx = this.hands[seat]!.findIndex((t) => isFlower(t.kind));
      const flower = this.hands[seat]!.splice(idx, 1)[0]!;
      this.flowers[seat]!.push(flower);
      this.visibleFaces[flower.bodyId] = flower.kind;
      const rep = this.takeTail();
      this.hands[seat]!.push(rep);
      this.drawn = rep;
    }
  }

  sortHand(seat: number): void {
    this.hands[seat]!.sort((a, b) => sortKinds(a.kind, b.kind));
  }

  drawForTurn(): void {
    if (this.wallLeft() <= 0) {
      this.endDraw();
      return;
    }
    const tile = this.takeHead();
    this.hands[this.turn]!.push(tile);
    this.drawn = tile;
    this.afterKong = false;
    this.replaceFlowerOne(this.turn);
    this.discardDeadline = Date.now() + DISCARD_SECONDS * 1000;
    this.layoutTable();
    this.message = `${this.players[this.turn]?.nickname ?? ""} 摸牌`;
    this.maybeBotTurn();
  }

  discard(playerId: string, bodyId: number): void {
    if (this.phase !== "play") return;
    const p = this.playerById(playerId);
    if (!p || p.seat !== this.turn) return;
    this.doDiscard(p.seat, bodyId);
  }

  doDiscard(seat: number, bodyId: number): void {
    const hand = this.hands[seat]!;
    const idx = hand.findIndex((t) => t.bodyId === bodyId);
    if (idx < 0) return;
    const tile = hand.splice(idx, 1)[0]!;
    this.rivers[seat]!.push(tile);
    this.visibleFaces[tile.bodyId] = tile.kind;
    this.lastDiscard = { seat, tile };
    this.drawn = null;
    this.sortHand(seat);
    this.sfxQueue.push("discard");
    this.phase = "claim";
    this.claims.clear();
    this.claimDeadline = Date.now() + CLAIM_SECONDS * 1000;
    this.message = `${this.players[seat]?.nickname ?? ""} 打出 ${KIND_LABEL[tile.kind]}`;
    this.layoutTable();
    this.collectBotClaims();
    this.tryResolveClaims();
  }

  claim(playerId: string, kind: ClaimKind, chi?: TileKind[]): void {
    if (this.phase !== "claim") return;
    const p = this.playerById(playerId);
    if (!p || !this.lastDiscard || p.seat === this.lastDiscard.seat) return;
    this.claims.set(p.seat, { kind, chi });
    this.tryResolveClaims();
  }

  collectBotClaims(): void {
    if (!this.lastDiscard) return;
    for (const p of this.players) {
      if (!p?.bot || p.seat === this.lastDiscard.seat) continue;
      const hand = this.hands[p.seat]!.map((t) => t.kind);
      const d = this.lastDiscard.tile.kind;
      if (botShouldHu(hand, this.melds[p.seat]!, d, false)) {
        this.claims.set(p.seat, { kind: "hu" });
      } else if (canMingGang(hand, d) && this.wallLeft() > 0) {
        this.claims.set(p.seat, { kind: "minggang" });
      } else if (botWantsPeng(hand, d, this.melds[p.seat]!)) {
        this.claims.set(p.seat, { kind: "peng" });
      } else if ((this.lastDiscard.seat + 1) % 4 === p.seat) {
        const chi = botChi(hand, d);
        if (chi) this.claims.set(p.seat, { kind: "chi", chi });
        else this.claims.set(p.seat, { kind: "pass" });
      } else {
        this.claims.set(p.seat, { kind: "pass" });
      }
    }
  }

  tryResolveClaims(): void {
    if (this.phase !== "claim" || !this.lastDiscard) return;
    const needed = [0, 1, 2, 3].filter((s) => s !== this.lastDiscard!.seat);
    const timedOut = Date.now() >= this.claimDeadline;
    if (!timedOut && !needed.every((s) => this.claims.has(s))) return;
    for (const s of needed) if (!this.claims.has(s)) this.claims.set(s, { kind: "pass" });

    const hu = needed.filter((s) => this.claims.get(s)?.kind === "hu" && this.canHuSeat(s));
    if (hu.length) {
      hu.sort((a, b) => this.claimDistance(a) - this.claimDistance(b));
      this.winOnDiscard(hu[0]!);
      return;
    }
    const gang = needed.find((s) => this.claims.get(s)?.kind === "minggang" && canMingGang(this.kinds(s), this.lastDiscard!.tile.kind));
    if (gang !== undefined) {
      this.applyMingGang(gang);
      return;
    }
    const peng = needed.find((s) => this.claims.get(s)?.kind === "peng" && canPeng(this.kinds(s), this.lastDiscard!.tile.kind));
    if (peng !== undefined) {
      this.applyPeng(peng);
      return;
    }
    const chiSeat = (this.lastDiscard.seat + 1) % 4;
    const chi = this.claims.get(chiSeat);
    if (chi?.kind === "chi") {
      const opts = chiOptions(this.kinds(chiSeat), this.lastDiscard.tile.kind);
      const pick = chi.chi && opts.some((o) => o.join() === chi.chi!.join()) ? chi.chi : opts[0];
      if (pick) {
        this.applyChi(chiSeat, pick);
        return;
      }
    }
    this.lastDiscard = null;
    this.turn = (this.turn + 1) % 4;
    this.phase = "play";
    this.drawForTurn();
  }

  claimDistance(seat: number): number {
    return (seat - this.lastDiscard!.seat + 4) % 4;
  }

  kinds(seat: number): TileKind[] {
    return this.hands[seat]!.map((t) => t.kind);
  }

  canHuSeat(seat: number): boolean {
    if (!this.lastDiscard) return false;
    return canWin([...this.kinds(seat), this.lastDiscard.tile.kind], this.melds[seat]!);
  }

  takeFromHand(seat: number, kind: TileKind, n: number): HandTile[] {
    const taken: HandTile[] = [];
    for (let i = 0; i < n; i++) {
      const idx = this.hands[seat]!.findIndex((t) => t.kind === kind);
      if (idx < 0) throw new Error("hand missing tile");
      taken.push(this.hands[seat]!.splice(idx, 1)[0]!);
    }
    return taken;
  }

  applyChi(seat: number, combo: TileKind[]): void {
    const discard = this.lastDiscard!.tile;
    const need = combo.filter((k) => k !== discard.kind);
    const taken = need.flatMap((k) => this.takeFromHand(seat, k, 1));
    this.rivers[this.lastDiscard!.seat]!.pop();
    this.melds[seat]!.push({ type: "chi", tiles: combo, from: this.lastDiscard!.seat });
    for (const t of [...taken, discard]) this.visibleFaces[t.bodyId] = t.kind;
    this.turn = seat;
    this.phase = "play";
    this.lastDiscard = null;
    this.discardDeadline = Date.now() + DISCARD_SECONDS * 1000;
    this.sfxQueue.push("claim");
    this.layoutTable();
    this.maybeBotTurn();
  }

  applyPeng(seat: number): void {
    const discard = this.lastDiscard!.tile;
    this.takeFromHand(seat, discard.kind, 2);
    this.rivers[this.lastDiscard!.seat]!.pop();
    this.melds[seat]!.push({ type: "peng", tiles: [discard.kind, discard.kind, discard.kind], from: this.lastDiscard!.seat });
    this.visibleFaces[discard.bodyId] = discard.kind;
    this.turn = seat;
    this.phase = "play";
    this.lastDiscard = null;
    this.discardDeadline = Date.now() + DISCARD_SECONDS * 1000;
    this.sfxQueue.push("claim");
    this.layoutTable();
    this.maybeBotTurn();
  }

  applyMingGang(seat: number): void {
    const discard = this.lastDiscard!.tile;
    this.takeFromHand(seat, discard.kind, 3);
    this.rivers[this.lastDiscard!.seat]!.pop();
    this.melds[seat]!.push({
      type: "minggang",
      tiles: [discard.kind, discard.kind, discard.kind, discard.kind],
      from: this.lastDiscard!.seat,
    });
    this.turn = seat;
    this.phase = "play";
    this.lastDiscard = null;
    this.kongDraw(seat);
  }

  kongDraw(seat: number): void {
    if (this.wallLeft() <= 0) {
      this.endDraw();
      return;
    }
    const tile = this.takeTail();
    this.hands[seat]!.push(tile);
    this.drawn = tile;
    this.afterKong = true;
    this.replaceFlowerOne(seat);
    this.discardDeadline = Date.now() + DISCARD_SECONDS * 1000;
    this.layoutTable();
    this.maybeBotTurn();
  }

  zimo(playerId: string): void {
    const p = this.playerById(playerId);
    if (!p || this.phase !== "play" || p.seat !== this.turn) return;
    if (!canWin(this.kinds(p.seat), this.melds[p.seat]!)) return;
    this.winSelf(p.seat);
  }

  ankan(playerId: string, kind: TileKind): void {
    const p = this.playerById(playerId);
    if (!p || this.phase !== "play" || p.seat !== this.turn) return;
    if (!anGangKinds(this.kinds(p.seat)).includes(kind)) return;
    this.takeFromHand(p.seat, kind, 4);
    this.melds[p.seat]!.push({ type: "angang", tiles: [kind, kind, kind, kind] });
    this.kongDraw(p.seat);
  }

  jiagang(playerId: string, kind: TileKind): void {
    const p = this.playerById(playerId);
    if (!p || this.phase !== "play" || p.seat !== this.turn) return;
    if (!jiaGangKinds(this.kinds(p.seat), this.melds[p.seat]!).includes(kind)) return;
    this.pendingJiaGang = { seat: p.seat, kind };
    this.takeFromHand(p.seat, kind, 1);
    this.phase = "claim";
    this.claims.clear();
    this.claimDeadline = Date.now() + CLAIM_SECONDS * 1000;
    this.lastDiscard = { seat: p.seat, tile: { bodyId: -1, kind } };
    this.message = `${p.nickname} 加槓 ${KIND_LABEL[kind]}，可搶槓`;
    for (const o of this.players) {
      if (!o || o.seat === p.seat) continue;
      if (o.bot && canWin([...this.kinds(o.seat), kind], this.melds[o.seat]!)) {
        this.claims.set(o.seat, { kind: "hu" });
      } else if (o.bot) this.claims.set(o.seat, { kind: "pass" });
    }
    this.tryResolveJiaGang();
  }

  tryResolveJiaGang(): void {
    if (!this.pendingJiaGang) return;
    const needed = [0, 1, 2, 3].filter((s) => s !== this.pendingJiaGang!.seat);
    const timedOut = Date.now() >= this.claimDeadline;
    if (!timedOut && !needed.every((s) => this.claims.has(s))) return;
    for (const s of needed) if (!this.claims.has(s)) this.claims.set(s, { kind: "pass" });
    const hu = needed.filter(
      (s) => this.claims.get(s)?.kind === "hu" && canWin([...this.kinds(s), this.pendingJiaGang!.kind], this.melds[s]!),
    );
    if (hu.length) {
      const winner = hu[0]!;
      this.hands[winner]!.push({ bodyId: -2, kind: this.pendingJiaGang.kind });
      this.winOnDiscard(winner, true);
      this.pendingJiaGang = null;
      return;
    }
    const meld = this.melds[this.pendingJiaGang.seat]!.find(
      (m) => m.type === "peng" && m.tiles[0] === this.pendingJiaGang!.kind,
    );
    if (meld) {
      meld.type = "jiagang";
      meld.tiles = [meld.tiles[0]!, meld.tiles[0]!, meld.tiles[0]!, meld.tiles[0]!];
    }
    const seat = this.pendingJiaGang.seat;
    this.pendingJiaGang = null;
    this.lastDiscard = null;
    this.phase = "play";
    this.kongDraw(seat);
  }

  winSelf(seat: number): void {
    this.finishWin(seat, true, false, this.drawn?.kind ?? this.hands[seat]!.at(-1)!.kind);
  }

  winOnDiscard(seat: number, robbed = false): void {
    const tile = this.lastDiscard!.tile;
    if (tile.bodyId >= 0) this.hands[seat]!.push(tile);
    this.finishWin(seat, false, robbed, tile.kind);
  }

  finishWin(seat: number, selfDraw: boolean, robbed: boolean, winningTile: TileKind): void {
    const concealed = this.kinds(seat);
    const scored = scoreTaiwan({
      concealed,
      exposed: this.melds[seat]!,
      flowers: this.flowers[seat]!.map((f) => f.kind),
      winnerSeat: seat,
      dealerSeat: this.dealer,
      prevailingWind: this.prevailingWind,
      selfDraw,
      lastTile: this.wallLeft() === 0,
      afterKong: this.afterKong,
      robbedKong: robbed,
      winningTile,
    });
    const payments = [0, 0, 0, 0];
    const base = settlePoints(this.stakes, scored.tai);
    if (selfDraw) {
      for (let s = 0; s < 4; s++) {
        if (s === seat) continue;
        payments[s] -= base;
        payments[seat] += base;
      }
    } else {
      const loser = this.lastDiscard?.seat ?? (seat + 3) % 4;
      payments[loser] -= base;
      payments[seat] += base;
    }
    for (let s = 0; s < 4; s++) this.scores[s]! += payments[s]!;
    this.result = {
      winnerSeat: seat,
      loserSeat: selfDraw ? null : (this.lastDiscard?.seat ?? null),
      selfDraw,
      drawGame: false,
      winningTile,
      tai: scored.tai,
      items: scored.items,
      concealed,
      exposed: this.melds[seat]!,
      flowers: this.flowers[seat]!.map((f) => f.kind),
      payments,
      mapping: this.faces,
      salt: this.salt,
      hash: this.hash,
      verifiedHint: "請用 SHA-256(salt + bodyId:kind) 核對承諾雜湊",
    };
    this.phase = "roundEnd";
    this.message = `${this.players[seat]?.nickname ?? ""} ${selfDraw ? "自摸" : "胡牌"} ${scored.tai} 台 · ${base} 點（${this.stakes.di}底 ${this.stakes.tai}台）`;
    this.revealAll();
  }

  endDraw(): void {
    this.result = {
      winnerSeat: null,
      loserSeat: null,
      selfDraw: false,
      drawGame: true,
      winningTile: null,
      tai: 0,
      items: [],
      concealed: [],
      exposed: [],
      flowers: [],
      payments: [0, 0, 0, 0],
      mapping: this.faces,
      salt: this.salt,
      hash: this.hash,
      verifiedHint: "流局。請核對承諾雜湊。",
    };
    this.phase = "roundEnd";
    this.message = "流局";
    this.revealAll();
  }

  revealAll(): void {
    for (const f of this.faces) this.visibleFaces[f.bodyId] = f.kind;
  }

  async rematch(playerId: string): Promise<void> {
    if (this.phase !== "roundEnd") return;
    const p = this.playerById(playerId);
    if (!p) return;
    if (this.result?.winnerSeat !== this.dealer) {
      this.dealer = (this.dealer + 1) % 4;
      if (this.dealer === 0) this.prevailingWind = (this.prevailingWind + 1) % 4;
    }
    await this.beginRound();
  }

  tickPlay(): void {
    if (this.phase === "claim") {
      if (this.pendingJiaGang) this.tryResolveJiaGang();
      else this.tryResolveClaims();
      return;
    }
    if (this.phase === "play" && Date.now() >= this.discardDeadline) {
      const hand = this.hands[this.turn]!;
      const tile = this.drawn && hand.some((t) => t.bodyId === this.drawn!.bodyId) ? this.drawn : hand.at(-1);
      if (tile) this.doDiscard(this.turn, tile.bodyId);
    }
    this.maybeBotTurn();
  }

  maybeBotTurn(): void {
    if (this.phase !== "play") return;
    const p = this.players[this.turn];
    if (!p?.bot) return;
    const handKinds = this.kinds(p.seat);
    if (botShouldHu(handKinds, this.melds[p.seat]!, null, true)) {
      this.winSelf(p.seat);
      return;
    }
    const an = anGangKinds(handKinds);
    if (an.length && this.wallLeft() > 0) {
      this.takeFromHand(p.seat, an[0]!, 4);
      this.melds[p.seat]!.push({ type: "angang", tiles: [an[0]!, an[0]!, an[0]!, an[0]!] });
      this.kongDraw(p.seat);
      return;
    }
    const discardKind = botDiscard(handKinds, this.drawn?.kind ?? null);
    const tile = this.hands[p.seat]!.find((t) => t.kind === discardKind) ?? this.hands[p.seat]!.at(-1);
    if (tile) this.doDiscard(p.seat, tile.bodyId);
  }

  layoutTable(): void {
    for (let s = 0; s < 4; s++) {
      this.sortHand(s);
      this.hands[s]!.forEach((t, i) => {
        const pos = handRackPosition(s, i, this.hands[s]!.length);
        placeTileKinematic(this.phys, t.bodyId, pos.x, pos.y, pos.z, pos.rotY, true, true);
      });
      this.rivers[s]!.forEach((t, i) => {
        const pos = riverPosition(s, i);
        placeTileKinematic(this.phys, t.bodyId, pos.x, pos.y, pos.z, pos.rotY, true);
      });
      this.flowers[s]!.forEach((t, i) => {
        const pos = flowerPosition(s, i);
        placeTileKinematic(this.phys, t.bodyId, pos.x, pos.y, pos.z, pos.rotY, true);
      });
      this.melds[s]!.forEach((m, mi) => {
        m.tiles.forEach((_, ti) => {
          const body = this.findMeldBody(s, m, ti);
          if (body === null) return;
          const pos = meldPosition(s, mi, ti);
          placeTileKinematic(this.phys, body, pos.x, pos.y, pos.z, pos.rotY, m.type !== "angang");
        });
      });
    }
    for (let i = this.head; i <= this.tail; i++) {
      const bodyId = this.dealOrder[i];
      if (bodyId === undefined) continue;
      const slot = this.slots.find((x) => x.bodyId === bodyId);
      if (slot) placeTileKinematic(this.phys, bodyId, slot.x, slot.y, slot.z, slot.rotY, false);
    }
  }

  findMeldBody(seat: number, meld: Meld, tileIndex: number): number | null {
    const kind = meld.tiles[tileIndex]!;
    const pool = [
      ...this.faces.filter((f) => f.kind === kind).map((f) => f.bodyId),
    ];
    const used = new Set<number>([
      ...this.hands.flat().map((t) => t.bodyId),
      ...this.rivers.flat().map((t) => t.bodyId),
      ...this.flowers.flat().map((t) => t.bodyId),
    ]);
    const candidates = pool.filter((id) => !used.has(id));
    return candidates[tileIndex] ?? candidates[0] ?? null;
  }

  pusher(playerId: string, x: number, z: number): void {
    if (this.phase !== "shuffle") return;
    const p = this.playerById(playerId);
    if (!p || p.bot) return;
    setPusherTarget(this.phys, p.seat, x, z, this.time);
  }

  seatsPublic(): SeatPublic[] {
    return [0, 1, 2, 3].map((seat) => {
      const p = this.players[seat];
      return {
        seat,
        seatName: (["east", "south", "west", "north"] as const)[seat]!,
        nickname: p?.nickname ?? "",
        bot: p?.bot ?? false,
        connected: p?.connected ?? false,
        ready: p?.ready ?? false,
        occupied: Boolean(p),
      };
    });
  }

  publicState(playerId: string): PublicState {
    const you = this.playerById(playerId);
    const yourSeat = you?.seat ?? null;
    let claim = null;
    if (this.phase === "claim" && you && this.lastDiscard && you.seat !== this.lastDiscard.seat) {
      const hand = this.kinds(you.seat);
      const d = this.lastDiscard.tile.kind;
      claim = {
        canHu: this.pendingJiaGang
          ? canWin([...hand, d], this.melds[you.seat]!)
          : this.canHuSeat(you.seat),
        canPeng: !this.pendingJiaGang && canPeng(hand, d),
        canMingGang: !this.pendingJiaGang && canMingGang(hand, d),
        chi:
          !this.pendingJiaGang && (this.lastDiscard.seat + 1) % 4 === you.seat
            ? chiOptions(hand, d)
            : [],
        discard: d,
        fromSeat: this.lastDiscard.seat,
        deadline: this.claimDeadline,
      };
    }
    let selfTurn = null;
    if (this.phase === "play" && you && you.seat === this.turn) {
      selfTurn = {
        canZimo: canWin(this.kinds(you.seat), this.melds[you.seat]!),
        anGang: anGangKinds(this.kinds(you.seat)),
        jiaGang: jiaGangKinds(this.kinds(you.seat), this.melds[you.seat]!),
        drawnBodyId: this.drawn?.bodyId ?? null,
        deadline: this.discardDeadline,
      };
    }
    const visible: Record<number, TileKind> = { ...this.visibleFaces };
    if (this.phase === "roundEnd") {
      for (const f of this.faces) visible[f.bodyId] = f.kind;
    }
    const shuffleFaces: Record<number, TileKind> = {};
    if (this.phase === "shuffle" || this.phase === "gather") {
      for (const f of this.faces) shuffleFaces[f.bodyId] = f.kind;
    }
    return {
      room: this.room,
      phase: this.phase,
      hostId: this.hostId,
      you: playerId,
      yourSeat,
      seats: this.seatsPublic(),
      dealer: this.dealer,
      prevailingWind: this.prevailingWind,
      turn: this.turn,
      wallLeft: this.phase === "lobby" ? TILE_COUNT : this.wallLeft(),
      rivers: this.rivers.map((r) => r.map((t) => t.kind)),
      flowers: this.flowers.map((r) => r.map((t) => t.kind)),
      melds: this.melds.map((ms) => ms.map((m) => ({ type: m.type, tiles: m.tiles, from: m.from }))),
      handCounts: this.hands.map((h) => h.length),
      lastDiscard: this.lastDiscard && this.lastDiscard.tile.bodyId >= 0
        ? { seat: this.lastDiscard.seat, kind: this.lastDiscard.tile.kind }
        : null,
      dice: this.dice,
      diceSum: this.dice ? this.dice[0] + this.dice[1] + this.dice[2] : null,
      openWall: this.openWall,
      breakStack: this.breakStack,
      commitmentHash: this.hash || null,
      shuffleEndsAt: this.shuffleEndsAt,
      claim,
      selfTurn,
      result: this.result,
      scores: this.scores.slice(),
      message: this.message,
      visibleFaces: visible,
      shuffleFaces,
      stakes: { ...this.stakes },
      seatsDrawn: this.seatsDrawn,
      seatDrawText: this.seatDrawText,
    };
  }

  privateHand(playerId: string): RevealedTile[] {
    const p = this.playerById(playerId);
    if (!p) return [];
    return this.hands[p.seat]!.map((t) => ({ bodyId: t.bodyId, kind: t.kind }));
  }

  physSnap() {
    return snapshotPhysics(this.phys);
  }

  drainSfx() {
    const q = this.sfxQueue;
    this.sfxQueue = [];
    return q;
  }
}

export const TICK_DT = 1 / PHYSICS_HZ;
