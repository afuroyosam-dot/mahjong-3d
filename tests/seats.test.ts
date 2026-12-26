import { describe, expect, it } from "vitest";
import { MahjongGame } from "../src/server/game.js";
import { RoomHub } from "../src/server/rooms.js";

describe("open lobby slots and random wind draw", () => {
  it("lets players create and join without choosing a wind seat", () => {
    const hub = new RoomHub();
    const game = hub.create("p0", "阿東");
    expect(game.occupiedCount()).toBe(1);
    expect(game.seatsDrawn).toBe(false);
    hub.join("p1", game.room, "阿南");
    hub.join("p2", game.room, "阿西");
    hub.join("p3", game.room, "阿北");
    expect(game.occupiedCount()).toBe(4);
    expect(new Set(game.players.map((p) => p?.id)).size).toBe(4);
    expect(game.publicState("p0").seatsDrawn).toBe(false);
  });

  it("draws 東南西北 among the four players when the match starts, with 東 as dealer", async () => {
    const game = new MahjongGame("DRAW", "p0");
    for (let i = 0; i < 4; i++) {
      const err = game.sitOpen({
        id: `p${i}`,
        nickname: `P${i}`,
        bot: i > 0,
        connected: true,
        ready: true,
      });
      expect(err).toBeNull();
    }
    const before = game.players.map((p) => p!.id);
    await game.beginRound();
    const after = game.players.map((p) => p!.id);
    expect(after.slice().sort()).toEqual(before.slice().sort());
    expect(game.players.every((p, seat) => p?.seat === seat)).toBe(true);
    expect(game.dealer).toBe(0);
    expect(game.seatsDrawn).toBe(true);
    expect(game.seatDrawText).toContain("東（莊）");
    expect(game.seatDrawText).toContain("南");
    expect(game.seatDrawText).toContain("西");
    expect(game.seatDrawText).toContain("北");
    const state = game.publicState("p0");
    expect(state.phase).toBe("shuffle");
    expect(state.seatsDrawn).toBe(true);
    expect(state.yourSeat).toBe(game.playerById("p0")!.seat);
    expect(state.seatDrawText).toContain("東（莊）");
    expect(state.seats[0]?.seatName).toBe("east");
  });
});
