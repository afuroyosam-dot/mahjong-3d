import { createServer } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import type { ClientMsg, ServerMsg } from "../src/shared/protocol.js";
import { RoomHub } from "../src/server/rooms.js";

function waitMsg(ws: WebSocket, pred: (m: ServerMsg) => boolean, ms = 4000): Promise<ServerMsg> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout")), ms);
    const on = (data: WebSocket.RawData) => {
      const msg = JSON.parse(String(data)) as ServerMsg;
      if (pred(msg)) {
        clearTimeout(t);
        ws.off("message", on);
        resolve(msg);
      }
    };
    ws.on("message", on);
  });
}

describe("multiplayer room lifecycle and websocket sync", () => {
  const hub = new RoomHub();
  const sockets = new Map<string, WebSocket>();
  let port = 0;
  let server: ReturnType<typeof createServer>;

  beforeAll(async () => {
    server = createServer();
    const wss = new WebSocketServer({ server });
    wss.on("connection", (ws) => {
      const playerId = `p-${sockets.size}-${Math.random()}`;
      sockets.set(playerId, ws);
      ws.send(JSON.stringify({ t: "hello", playerId } satisfies ServerMsg));
      ws.on("message", (raw) => {
        const msg = JSON.parse(String(raw)) as ClientMsg;
        if (msg.t === "create") {
          const game = hub.create(playerId, msg.nickname, msg.seat, msg.di, msg.tai);
          ws.send(JSON.stringify({ t: "state", state: game.publicState(playerId) } satisfies ServerMsg));
        } else if (msg.t === "join") {
          const game = hub.join(playerId, msg.room, msg.nickname, msg.seat);
          for (const [id, sock] of sockets) {
            const g = hub.getByPlayer(id);
            if (g?.room === game.room) {
              sock.send(JSON.stringify({ t: "state", state: g.publicState(id) } satisfies ServerMsg));
            }
          }
        } else if (msg.t === "fillBots") {
          const game = hub.getByPlayer(playerId)!;
          game.fillBots();
          ws.send(JSON.stringify({ t: "state", state: game.publicState(playerId) } satisfies ServerMsg));
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
    const addr = server.address();
    port = typeof addr === "object" && addr ? addr.port : 0;
  });

  afterAll(() => {
    server.close();
  });

  it("creates a room, joins by code, fills bots, and syncs seat state", async () => {
    const a = new WebSocket(`ws://127.0.0.1:${port}`);
    const helloA = (await waitMsg(a, (m) => m.t === "hello")) as Extract<ServerMsg, { t: "hello" }>;
    expect(helloA.playerId).toBeTruthy();
    a.send(JSON.stringify({ t: "create", nickname: "阿東", di: 50, tai: 20 } satisfies ClientMsg));
    const created = (await waitMsg(a, (m) => m.t === "state")) as Extract<ServerMsg, { t: "state" }>;
    expect(created.state.room).toHaveLength(4);
    expect(created.state.seats.some((s) => s.nickname === "阿東")).toBe(true);
    expect(created.state.seatsDrawn).toBe(false);
    expect(created.state.stakes).toEqual({ di: 50, tai: 20 });

    const b = new WebSocket(`ws://127.0.0.1:${port}`);
    await waitMsg(b, (m) => m.t === "hello");
    b.send(JSON.stringify({ t: "join", room: created.state.room, nickname: "阿南" } satisfies ClientMsg));
    const joined = (await waitMsg(b, (m) => m.t === "state" && m.state.seats.filter((s) => s.occupied).length === 2)) as Extract<
      ServerMsg,
      { t: "state" }
    >;
    expect(joined.state.seats.some((s) => s.nickname === "阿南")).toBe(true);

    a.send(JSON.stringify({ t: "fillBots" } satisfies ClientMsg));
    const filled = (await waitMsg(a, (m) => m.t === "state" && m.state.seats.every((s) => s.occupied))) as Extract<
      ServerMsg,
      { t: "state" }
    >;
    expect(filled.state.seats.filter((s) => s.bot)).toHaveLength(2);
    a.close();
    b.close();
  });
});
