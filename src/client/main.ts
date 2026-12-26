import { KIND_LABEL, sortKinds, verifyMapping, type TileKind } from "../shared/tiles.js";
import type { ClientMsg, PublicState, RevealedTile, ServerMsg } from "../shared/protocol.js";
import { SEAT_LABEL } from "../shared/constants.js";
import { DEFAULT_STAKES, STAKE_PRESETS, formatStakes, isValidEmail, normalizeStakes } from "../shared/stakes.js";
import { GameAudio } from "./audio.js";
import { TableScene } from "./scene.js";
import { clearSession, guestEmail, loadSession, saveSession, type Session } from "./session.js";

const canvas = document.getElementById("scene") as HTMLCanvasElement;
const hud = document.getElementById("hud") as HTMLDivElement;
const scene = new TableScene(canvas);
const audio = new GameAudio();

let ws: WebSocket | null = null;
let playerId = "";
let state: PublicState | null = null;
let hand: RevealedTile[] = [];
let session: Session | null = loadSession();
let nickname = session?.nickname || localStorage.getItem("mj-nick") || "";
let stakes = session?.stakes ?? { ...DEFAULT_STAKES };
let joinCode = new URLSearchParams(location.search).get("room")?.toUpperCase() ?? "";
let cameraMode: "play" | "shuffle" = "play";
let shuffleCamArmed = false;
let verifyText = "";
let lastHud = "";
let selectedBody: number | null = null;
let emailDraft = session?.email ?? "";

scene.onPusher = (x, z) => send({ t: "pusher", x, z });
scene.onDiscard = (bodyId) => {
  if (state?.phase === "play" && state.yourSeat === state.turn) send({ t: "discard", bodyId });
};

function wsUrl(): string {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${location.host}/ws`;
}

function connect(): void {
  ws = new WebSocket(wsUrl());
  ws.onmessage = (ev) => {
    const msg = JSON.parse(String(ev.data)) as ServerMsg;
    if (msg.t === "hello") playerId = msg.playerId;
    else if (msg.t === "error") {
      verifyText = msg.message;
      render();
    } else if (msg.t === "state") {
      state = msg.state;
      if (state.yourSeat !== null) scene.setSeat(state.yourSeat);
      const shuffling = state.phase === "shuffle" || state.phase === "gather";
      if (shuffling && !shuffleCamArmed) {
        cameraMode = "shuffle";
        shuffleCamArmed = true;
      } else if (!shuffling) {
        shuffleCamArmed = false;
      }
      scene.setMode(cameraMode);
      scene.applyFaces(state, hand);
      if (state.result) void checkHash();
      render();
    } else if (msg.t === "hand") {
      hand = msg.tiles;
      if (state) scene.applyFaces(state, hand);
    } else if (msg.t === "phys") {
      scene.applyPhys(msg.bodies, msg.dice, msg.pushers, state?.phase ?? "lobby");
    } else if (msg.t === "sfx") audio.play(msg.name);
  };
  ws.onclose = () => {
    setTimeout(connect, 800);
  };
}

function send(msg: ClientMsg): void {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

async function checkHash(): Promise<void> {
  if (!state?.result) return;
  const ok = await verifyMapping(state.result.mapping, state.result.salt, state.result.hash);
  verifyText = ok ? "雜湊驗證成功：牌身分從未被調換。" : "雜湊驗證失敗。";
  render();
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

function remain(deadline: number | null | undefined): string {
  if (!deadline) return "";
  return `${Math.max(0, Math.ceil((deadline - Date.now()) / 1000))} 秒`;
}

function persistSession(): void {
  if (!session) return;
  session.nickname = nickname;
  session.stakes = stakes;
  saveSession(session);
}

const rotateHint = document.getElementById("rotate-hint") as HTMLDivElement;
let rotateHintDismissed = sessionStorage.getItem("mj-rotate-ok") === "1";
let landscapeLockTried = false;

function isMobileLike(): boolean {
  return matchMedia("(pointer: coarse)").matches || Math.min(window.innerWidth, window.innerHeight) <= 500;
}

function updateRotateHint(): void {
  const portrait = window.innerHeight > window.innerWidth;
  rotateHint.hidden = !(isMobileLike() && portrait && !rotateHintDismissed);
}

async function tryLockLandscape(): Promise<void> {
  if (landscapeLockTried && document.fullscreenElement) return;
  landscapeLockTried = true;
  try {
    const root = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    if (isMobileLike() && !document.fullscreenElement) {
      if (root.requestFullscreen) await root.requestFullscreen();
      else root.webkitRequestFullscreen?.();
    }
  } catch {
    /* fullscreen is optional */
  }
  try {
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
    };
    await orientation.lock?.("landscape");
  } catch {
    /* lock is unsupported on many browsers */
  }
}

function bindMobileChrome(): void {
  updateRotateHint();
  window.addEventListener("resize", updateRotateHint);
  window.addEventListener("orientationchange", updateRotateHint);
  document.getElementById("rotate-dismiss")?.addEventListener("click", () => {
    rotateHintDismissed = true;
    sessionStorage.setItem("mj-rotate-ok", "1");
    updateRotateHint();
  });
  const onFirstGesture = () => {
    void tryLockLandscape();
    window.removeEventListener("pointerdown", onFirstGesture);
    window.removeEventListener("touchend", onFirstGesture);
  };
  window.addEventListener("pointerdown", onFirstGesture, { passive: true });
  window.addEventListener("touchend", onFirstGesture, { passive: true });
}

function render(): void {
  document.body.classList.toggle("shuffle-phase", Boolean(state && (state.phase === "shuffle" || state.phase === "gather")));
  if (!session) {
    const html = loginHtml();
    if (html !== lastHud) {
      hud.innerHTML = html;
      bindLogin();
      lastHud = html;
    }
    return;
  }
  if (!state || state.phase === "lobby") {
    const html = lobbyHtml();
    if (html !== lastHud) {
      hud.innerHTML = html;
      bindLobby();
      lastHud = html;
    }
    return;
  }
  const html = gameHtml();
  if (html !== lastHud) {
    hud.innerHTML = html;
    bindGame();
    lastHud = html;
  } else {
    hud.querySelectorAll<HTMLElement>(".timer").forEach((el) => {
      const deadline = state?.selfTurn?.deadline ?? state?.claim?.deadline ?? state?.shuffleEndsAt;
      if (el.textContent?.includes("洗牌")) el.textContent = `洗牌剩餘 ${remain(deadline)}`;
      else if (el.textContent?.includes("打牌")) el.textContent = `打牌 ${remain(deadline)}`;
      else el.textContent = remain(deadline);
    });
  }
}

function loginHtml(): string {
  return `<div class="lobby panel">
    <div class="lobby-head">
      <h1>台灣物理麻將</h1>
      <p>信箱登入 · 目前為免驗證快速登入，之後可加上信箱驗證。</p>
    </div>
    <div class="lobby-main">
      <label>電子信箱</label>
      <input id="email" type="email" inputmode="email" autocomplete="email" value="${escapeHtml(emailDraft)}" placeholder="you@example.com" />
      <div class="row" style="margin-top:12px">
        <button id="enter">進入遊戲</button>
        <button id="guest" class="ghost">訪客快速進入</button>
      </div>
      ${joinCode ? `<p class="hint">邀請連結已帶入房號 ${escapeHtml(joinCode)}，登入後即可加入。</p>` : ""}
      ${verifyText ? `<p class="hint">${escapeHtml(verifyText)}</p>` : ""}
    </div>
  </div>`;
}

function bindLogin(): void {
  const email = hud.querySelector<HTMLInputElement>("#email");
  const enter = (guest: boolean) => {
    const value = guest ? guestEmail() : (email?.value.trim() ?? "");
    if (!guest && !isValidEmail(value)) {
      verifyText = "請輸入有效的電子信箱，或使用訪客快速進入。";
      emailDraft = email?.value ?? "";
      lastHud = "";
      render();
      return;
    }
    session = {
      email: value,
      nickname: nickname || (guest ? "訪客" : value.split("@")[0]!.slice(0, 16)),
      guest,
      stakes,
    };
    nickname = session.nickname;
    persistSession();
    verifyText = "";
    lastHud = "";
    render();
  };
  hud.querySelector("#enter")?.addEventListener("click", () => enter(false));
  hud.querySelector("#guest")?.addEventListener("click", () => enter(true));
  email?.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") enter(false);
  });
}

function lobbyHtml(): string {
  const roomBlock = state
    ? `<div class="panel" id="room-panel" style="margin-top:12px">
        <div>房號 <strong>${escapeHtml(state.room)}</strong> · 底／台 <strong>${formatStakes(state.stakes)}</strong></div>
        <div class="row" style="margin-top:8px">
          <button id="copy">複製邀請連結</button>
          <button id="bots" class="ghost">補滿電腦玩家</button>
          <button id="ready">${state.seats[state.yourSeat ?? 0]?.ready ? "取消準備" : "準備洗牌"}</button>
        </div>
        <p class="hint">入座後不選風位。四人準備後會抽出東、南、西、北，東家為起莊。</p>
        <div class="seats">${state.seats
          .map(
            (s, i) =>
              `<div class="seat"><strong>${state!.seatsDrawn ? SEAT_LABEL[s.seatName] : `待抽座位 ${i + 1}`}</strong><div>${s.occupied ? escapeHtml(s.nickname) : "空位"}${s.bot ? "（電腦）" : ""}${s.ready ? " · 已準備" : ""}</div></div>`,
          )
          .join("")}</div>
      </div>`
    : "";
  const presets = STAKE_PRESETS.map(
    (p) =>
      `<button class="ghost stake-pick ${stakes.di === p.di && stakes.tai === p.tai ? "clickable" : ""}" data-di="${p.di}" data-tai="${p.tai}">${p.di} / ${p.tai}</button>`,
  ).join("");
  const setupBlock = state
    ? ""
    : `<label>遊戲內暱稱</label>
    <input id="nick" maxlength="16" value="${escapeHtml(nickname)}" placeholder="請輸入暱稱" />
    <label style="margin-top:8px">要打的大小（底／台）</label>
    <div class="row">${presets}</div>
    <div class="row stake-custom">
      <label>底<input id="di" type="number" min="1" max="10000" value="${stakes.di}" aria-label="底" placeholder="底" /></label>
      <label>每台<input id="taiStake" type="number" min="1" max="10000" value="${stakes.tai}" aria-label="每台" placeholder="每台" /></label>
    </div>
    <p class="hint">自訂底與每台。入座後開局再抽風位。</p>
    <div class="row lobby-cta">
      <button id="create">建立房間</button>
    </div>
    <label>加入房號</label>
    <div class="row lobby-cta">
      <input id="code" maxlength="4" value="${escapeHtml(joinCode)}" placeholder="例如 A3K9" />
      <button id="join">加入房間</button>
    </div>`;
  return `<div class="lobby panel">
    <div class="lobby-head">
      <h1>台灣物理麻將</h1>
      <p>144 張牌在洗牌前綁定實體剛體。伺服器先公布 SHA-256 承諾雜湊，四家同時以立體物理搓牌，再依實際位置收成牌牆。</p>
      <div class="account-row">
        <span class="hint">${escapeHtml(session?.email ?? "")}${session?.guest ? " · 訪客" : " · 免驗證"}</span>
        <button id="switch" class="ghost">切換帳號</button>
      </div>
    </div>
    <div class="lobby-main">
      ${roomBlock}
      ${setupBlock}
      ${verifyText ? `<p class="hint">${escapeHtml(verifyText)}</p>` : ""}
    </div>
  </div>`;
}

function readSetup(): void {
  nickname = hud.querySelector<HTMLInputElement>("#nick")?.value.trim() || nickname || "玩家";
  stakes = normalizeStakes(
    hud.querySelector<HTMLInputElement>("#di")?.value,
    hud.querySelector<HTMLInputElement>("#taiStake")?.value,
  );
  persistSession();
}

function bindLobby(): void {
  hud.querySelectorAll<HTMLButtonElement>(".stake-pick").forEach((btn) => {
    btn.onclick = () => {
      readSetup();
      stakes = normalizeStakes(btn.dataset.di, btn.dataset.tai);
      persistSession();
      lastHud = "";
      render();
    };
  });
  hud.querySelector("#switch")?.addEventListener("click", () => {
    clearSession();
    session = null;
    emailDraft = "";
    lastHud = "";
    render();
  });
  hud.querySelector("#create")?.addEventListener("click", () => {
    readSetup();
    send({ t: "create", nickname, di: stakes.di, tai: stakes.tai });
    setTimeout(() => hud.querySelector("#room-panel")?.scrollIntoView({ block: "nearest" }), 50);
  });
  hud.querySelector("#join")?.addEventListener("click", () => {
    readSetup();
    joinCode = hud.querySelector<HTMLInputElement>("#code")?.value.trim().toUpperCase() ?? "";
    send({ t: "join", room: joinCode, nickname });
  });
  hud.querySelector("#copy")?.addEventListener("click", async () => {
    if (!state) return;
    const url = `${location.origin}${location.pathname}?room=${state.room}`;
    await navigator.clipboard.writeText(url);
    verifyText = "已複製邀請連結";
    lastHud = "";
    render();
  });
  hud.querySelector("#bots")?.addEventListener("click", () => send({ t: "fillBots" }));
  hud.querySelector("#ready")?.addEventListener("click", () => {
    const ready = !(state?.yourSeat !== null && state?.seats[state.yourSeat]?.ready);
    send({ t: "ready", ready: Boolean(ready) });
  });
}

function gameHtml(): string {
  if (!state) return "";
  const hash = state.commitmentHash ? `承諾雜湊 ${state.commitmentHash.slice(0, 16)}…` : "";
  const stakeText = state.stakes ? `底／台 ${formatStakes(state.stakes)}` : "";
  const drawBanner =
    state.seatsDrawn && state.seatDrawText && (state.phase === "shuffle" || state.phase === "gather")
      ? `<div class="draw-banner panel">抽座位結果：${escapeHtml(state.seatDrawText)}。東家為起莊。</div>`
      : "";
  const actions: string[] = [];
  if (state.phase === "shuffle") {
    actions.push(`<button id="gather">開始收牌</button>`);
    actions.push(`<span class="timer">洗牌剩餘 ${remain(state.shuffleEndsAt)}</span>`);
    actions.push(`<span class="hint shuffle-hint">拖曳搓牌</span>`);
  }
  if (state.phase === "dice" && state.yourSeat === state.dealer) {
    actions.push(`<button id="roll">擲骰</button>`);
  }
  if (state.selfTurn) {
    if (state.selfTurn.canZimo) actions.push(`<button id="zimo">自摸</button>`);
    for (const k of state.selfTurn.anGang) actions.push(`<button class="ankan" data-kind="${k}">暗槓 ${KIND_LABEL[k]}</button>`);
    for (const k of state.selfTurn.jiaGang) actions.push(`<button class="jiagang" data-kind="${k}">加槓 ${KIND_LABEL[k]}</button>`);
    actions.push(`<span class="timer">打牌 ${remain(state.selfTurn.deadline)}</span>`);
    actions.push(`<button id="discardSel">打出選取的牌</button>`);
    actions.push(`<span class="hint play-hint">點選手牌後再點一次即可打出</span>`);
  }
  if (state.claim) {
    if (state.claim.canHu) actions.push(`<button id="hu">胡</button>`);
    if (state.claim.canPeng) actions.push(`<button id="peng">碰</button>`);
    if (state.claim.canMingGang) actions.push(`<button id="gang">明槓</button>`);
    state.claim.chi.forEach((combo, i) => {
      actions.push(`<button class="chi" data-i="${i}">吃 ${combo.map((k) => KIND_LABEL[k]).join("")}</button>`);
    });
    actions.push(`<button id="pass" class="ghost">過</button>`);
    actions.push(`<span class="timer">${remain(state.claim.deadline)}</span>`);
  }
  actions.push(`<button id="cam" class="ghost">${cameraMode === "play" ? "洗牌視角" : "打牌視角"}</button>`);
  actions.push(`<button id="mute" class="ghost">${audio.muted ? "開啟音效" : "靜音"}</button>`);

  const unit = state.result && !state.result.drawGame ? state.stakes.di + state.result.tai * state.stakes.tai : 0;
  const result = state.result
    ? `<div class="overlay"><div class="panel result">
        <h2>${state.result.drawGame ? "流局" : `${escapeHtml(state.seats[state.result.winnerSeat ?? 0]?.nickname ?? "")} ${state.result.selfDraw ? "自摸" : "胡牌"}`}</h2>
        <p>台數 ${state.result.tai}${state.result.winningTile ? ` · 胡 ${KIND_LABEL[state.result.winningTile]}` : ""} · ${escapeHtml(stakeText)}</p>
        ${state.result.drawGame ? "" : `<p>每家結算 ${unit} 點（底 ${state.stakes.di} + ${state.result.tai} × ${state.stakes.tai}）</p>`}
        ${state.result.items.map((i) => `<div class="tai"><span>${escapeHtml(i.name)}</span><span>${i.tai} 台</span></div>`).join("")}
        <p>手牌 ${state.result.concealed.map((k) => KIND_LABEL[k]).join(" ")}</p>
        <p class="${verifyText.includes("成功") ? "ok" : ""}">${escapeHtml(verifyText || "正在驗證雜湊…")}</p>
        <p class="hint">雜湊 ${escapeHtml(state.result.hash)}</p>
        <p class="hint">鹽 ${escapeHtml(state.result.salt)}</p>
        <button id="rematch">再來一局</button>
      </div></div>`
    : "";

  return `<div class="topbar">
      <div class="panel">
        <div class="brand">台灣物理麻將 · ${escapeHtml(state.room)}</div>
        <div class="msg">${escapeHtml(state.message)}</div>
        <div class="hash">${escapeHtml(hash)}${stakeText ? ` · ${escapeHtml(stakeText)}` : ""}</div>
      </div>
      <div class="panel seats-hud">
        ${state.seats
          .map(
            (s) =>
              `<div>${SEAT_LABEL[s.seatName]} ${escapeHtml(s.nickname || "空")} · ${state!.handCounts[s.seat]} 張 · ${state!.scores[s.seat]}</div>`,
          )
          .join("")}
        <div>牌牆剩餘 ${state.wallLeft}${state.dice ? ` · 骰 ${state.dice.join("-")}` : ""} · ${escapeHtml(stakeText)}</div>
      </div>
    </div>
    ${drawBanner}
    <div class="actions">${actions.join("")}</div>
    ${state.phase === "play" || state.phase === "claim" ? handBarHtml() : ""}
    ${result}`;
}

function handBarHtml(): string {
  const tiles = [...hand].sort((a, b) => sortKinds(a.kind, b.kind));
  return `<div class="handbar">${tiles
    .map(
      (t) =>
        `<button data-body="${t.bodyId}" class="${selectedBody === t.bodyId ? "sel" : ""}">${KIND_LABEL[t.kind]}</button>`,
    )
    .join("")}</div>`;
}

function bindGame(): void {
  hud.querySelector("#discardSel")?.addEventListener("click", () => {
    const id = selectedBody ?? scene.selectedBody;
    if (id !== null) send({ t: "discard", bodyId: id });
  });
  hud.querySelectorAll<HTMLButtonElement>(".handbar button").forEach((btn) => {
    btn.onclick = () => {
      const id = Number(btn.dataset.body);
      if (selectedBody === id && state?.phase === "play" && state.yourSeat === state.turn) {
        send({ t: "discard", bodyId: id });
        selectedBody = null;
      } else {
        selectedBody = id;
        scene.selectedBody = id;
        lastHud = "";
        render();
      }
    };
    btn.ondblclick = () => {
      const id = Number(btn.dataset.body);
      if (state?.phase === "play" && state.yourSeat === state.turn) send({ t: "discard", bodyId: id });
    };
  });
  hud.querySelector("#gather")?.addEventListener("click", () => send({ t: "startGather" }));
  hud.querySelector("#roll")?.addEventListener("click", () => send({ t: "rollDice", dx: 0.3, dz: 0.9, power: 1 }));
  hud.querySelector("#zimo")?.addEventListener("click", () => send({ t: "zimo" }));
  hud.querySelector("#hu")?.addEventListener("click", () => send({ t: "claim", kind: "hu" }));
  hud.querySelector("#peng")?.addEventListener("click", () => send({ t: "claim", kind: "peng" }));
  hud.querySelector("#gang")?.addEventListener("click", () => send({ t: "claim", kind: "minggang" }));
  hud.querySelector("#pass")?.addEventListener("click", () => send({ t: "claim", kind: "pass" }));
  hud.querySelector("#rematch")?.addEventListener("click", () => send({ t: "rematch" }));
  hud.querySelector("#mute")?.addEventListener("click", () => {
    audio.toggle();
    render();
  });
  hud.querySelector("#cam")?.addEventListener("click", () => {
    cameraMode = cameraMode === "play" ? "shuffle" : "play";
    scene.setMode(cameraMode);
    if (state) scene.applyFaces(state, hand);
    lastHud = "";
    render();
  });
  hud.querySelectorAll<HTMLButtonElement>(".chi").forEach((btn) => {
    btn.onclick = () => {
      const i = Number(btn.dataset.i);
      const combo = state?.claim?.chi[i];
      if (combo) send({ t: "claim", kind: "chi", chi: combo });
    };
  });
  hud.querySelectorAll<HTMLButtonElement>(".ankan").forEach((btn) => {
    btn.onclick = () => send({ t: "ankan", kind: btn.dataset.kind as TileKind });
  });
  hud.querySelectorAll<HTMLButtonElement>(".jiagang").forEach((btn) => {
    btn.onclick = () => send({ t: "jiagang", kind: btn.dataset.kind as TileKind });
  });
}

function loop(): void {
  scene.update();
  requestAnimationFrame(loop);
}

bindMobileChrome();
connect();
render();
loop();
setInterval(() => {
  if (state && state.phase !== "lobby" && state.phase !== "roundEnd") render();
}, 500);
