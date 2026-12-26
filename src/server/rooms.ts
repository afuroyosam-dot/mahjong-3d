import { normalizeStakes } from "../shared/stakes.js";
import { MahjongGame } from "./game.js";

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export class RoomHub {
  rooms = new Map<string, MahjongGame>();
  playerRoom = new Map<string, string>();

  makeCode(): string {
    for (let n = 0; n < 50; n++) {
      let code = "";
      const buf = new Uint32Array(4);
      crypto.getRandomValues(buf);
      for (let i = 0; i < 4; i++) code += ALPHABET[buf[i]! % ALPHABET.length];
      if (!this.rooms.has(code)) return code;
    }
    throw new Error("無法產生房號");
  }

  create(playerId: string, nickname: string, _seat?: number, di?: number, tai?: number): MahjongGame {
    const code = this.makeCode();
    const game = new MahjongGame(code, playerId, normalizeStakes(di, tai));
    const err = game.sitOpen({
      id: playerId,
      nickname: sanitizeName(nickname),
      bot: false,
      connected: true,
      ready: false,
    });
    if (err) throw new Error(err);
    this.rooms.set(code, game);
    this.playerRoom.set(playerId, code);
    return game;
  }

  join(playerId: string, room: string, nickname: string, _seat?: number): MahjongGame {
    const game = this.rooms.get(room.toUpperCase());
    if (!game) throw new Error("找不到這個房間");
    const existing = game.playerById(playerId);
    if (existing) {
      existing.nickname = sanitizeName(nickname);
      existing.connected = true;
      const err = game.sit(existing);
      if (err) throw new Error(err);
    } else {
      const err = game.sitOpen({
        id: playerId,
        nickname: sanitizeName(nickname),
        bot: false,
        connected: true,
        ready: false,
      });
      if (err) throw new Error(err);
    }
    this.playerRoom.set(playerId, game.room);
    return game;
  }

  getByPlayer(playerId: string): MahjongGame | null {
    const code = this.playerRoom.get(playerId);
    if (!code) return null;
    return this.rooms.get(code) ?? null;
  }

  leave(playerId: string): MahjongGame | null {
    const game = this.getByPlayer(playerId);
    if (!game) return null;
    game.leave(playerId);
    this.playerRoom.delete(playerId);
    const humans = game.players.filter((p) => p && !p.bot && p.connected);
    if (humans.length === 0 && game.phase === "lobby") this.rooms.delete(game.room);
    return game;
  }

  tickAll(dt: number): void {
    for (const game of this.rooms.values()) game.tick(dt);
  }
}

export function sanitizeName(name: string): string {
  const trimmed = name.replace(/[<>&]/g, "").trim().slice(0, 16);
  return trimmed || "玩家";
}
