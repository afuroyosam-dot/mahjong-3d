import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { WebSocketServer, type WebSocket } from "ws";
import { PHYSICS_HZ, SNAPSHOT_HZ } from "../shared/constants.js";
import type { ClientMsg, ServerMsg } from "../shared/protocol.js";
import { TICK_DT } from "./game.js";
import { RoomHub } from "./rooms.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT ?? 3000);
const isProd = process.env.NODE_ENV === "production";

const hub = new RoomHub();
const sockets = new Map<string, WebSocket>();

function send(ws: WebSocket, msg: ServerMsg): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
}

function broadcastRoom(room: string, build: (playerId: string) => ServerMsg[]): void {
  for (const [playerId, ws] of sockets) {
    const game = hub.getByPlayer(playerId);
    if (!game || game.room !== room) continue;
    for (const msg of build(playerId)) send(ws, msg);
  }
}

function pushState(room: string): void {
  const game = hub.rooms.get(room);
  if (!game) return;
  broadcastRoom(room, (playerId) => [
    { t: "state", state: game.publicState(playerId) },
    { t: "hand", tiles: game.privateHand(playerId) },
  ]);
}

async function handle(playerId: string, ws: WebSocket, raw: ClientMsg): Promise<void> {
  try {
    if (raw.t === "ping") {
      send(ws, { t: "pong" });
      return;
    }
    if (raw.t === "create") {
      hub.leave(playerId);
      const game = hub.create(playerId, raw.nickname, raw.seat, raw.di, raw.tai);
      pushState(game.room);
      return;
    }
    if (raw.t === "join") {
      hub.leave(playerId);
      const game = hub.join(playerId, raw.room, raw.nickname, raw.seat);
      pushState(game.room);
      return;
    }
    const game = hub.getByPlayer(playerId);
    if (!game) {
      send(ws, { t: "error", message: "尚未加入房間" });
      return;
    }
    if (raw.t === "fillBots") game.fillBots();
    else if (raw.t === "ready") {
      game.setReady(playerId, raw.ready);
      if (game.phase === "lobby" && game.occupiedCount() === 4 && game.players.every((p) => p?.ready)) {
        await game.beginRound();
      }
    } else if (raw.t === "pusher") game.pusher(playerId, raw.x, raw.z);
    else if (raw.t === "startGather") game.startGather(playerId);
    else if (raw.t === "rollDice") game.rollDice(playerId, raw.dx, raw.dz, raw.power);
    else if (raw.t === "discard") game.discard(playerId, raw.bodyId);
    else if (raw.t === "claim") game.claim(playerId, raw.kind, raw.chi);
    else if (raw.t === "zimo") game.zimo(playerId);
    else if (raw.t === "ankan") game.ankan(playerId, raw.kind);
    else if (raw.t === "jiagang") game.jiagang(playerId, raw.kind);
    else if (raw.t === "rematch") await game.rematch(playerId);
    if (raw.t !== "pusher") pushState(game.room);
  } catch (err) {
    send(ws, { t: "error", message: err instanceof Error ? err.message : "發生錯誤" });
  }
}

async function main(): Promise<void> {
  const app = express();
  app.get("/health", (_req, res) => {
    res.json({ ok: true, rooms: hub.rooms.size });
  });

  if (!isProd) {
    const { createServer: createVite } = await import("vite");
    const vite = await createVite({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const dist = path.resolve(__dirname, "../dist");
    app.use(express.static(dist));
    app.use((_req, res) => {
      res.sendFile(path.join(dist, "index.html"));
    });
  }

  const server = createServer(app);
  const wss = new WebSocketServer({ server, path: "/ws" });

  wss.on("connection", (ws) => {
    const playerId = randomUUID();
    sockets.set(playerId, ws);
    send(ws, { t: "hello", playerId });
    ws.on("message", (data) => {
      let msg: ClientMsg;
      try {
        msg = JSON.parse(String(data)) as ClientMsg;
      } catch {
        send(ws, { t: "error", message: "訊息格式錯誤" });
        return;
      }
      void handle(playerId, ws, msg);
    });
    ws.on("close", () => {
      sockets.delete(playerId);
      const game = hub.leave(playerId);
      if (game) pushState(game.room);
    });
  });

  let lastSnap = 0;
  setInterval(() => {
    hub.tickAll(TICK_DT);
    const now = Date.now();
    const snapDue = now - lastSnap >= 1000 / SNAPSHOT_HZ;
    if (snapDue) lastSnap = now;
    for (const game of hub.rooms.values()) {
      const sfx = game.drainSfx();
      if (snapDue || sfx.length) {
        broadcastRoom(game.room, (playerId) => {
          const msgs: ServerMsg[] = [];
          if (snapDue && game.phase !== "lobby") {
            const snap = game.physSnap();
            msgs.push({ t: "phys", bodies: snap.bodies, dice: snap.dice, pushers: snap.pushers });
          }
          if (game.phase !== "lobby") {
            msgs.push({ t: "state", state: game.publicState(playerId) });
            msgs.push({ t: "hand", tiles: game.privateHand(playerId) });
          }
          for (const name of sfx) msgs.push({ t: "sfx", name });
          return msgs;
        });
      }
    }
  }, 1000 / PHYSICS_HZ);

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Taiwan physics mahjong listening on http://127.0.0.1:${PORT}`);
  });
}

void main();
