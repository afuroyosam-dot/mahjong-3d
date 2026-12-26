import * as THREE from "three";
import { KIND_LABEL, kindRank, kindSuit, type TileKind } from "../shared/tiles.js";

const FACE_W = 256;
const FACE_H = 352;

function canvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = FACE_W;
  c.height = FACE_H;
  const ctx = c.getContext("2d")!;
  return [c, ctx];
}

function ivory(ctx: CanvasRenderingContext2D): void {
  const g = ctx.createLinearGradient(0, 0, FACE_W, FACE_H);
  g.addColorStop(0, "#f7f0dc");
  g.addColorStop(1, "#e7d7b4");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, FACE_W, FACE_H);
  ctx.strokeStyle = "#cbb892";
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, FACE_W - 16, FACE_H - 16);
}

function tex(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

export function backTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas();
  ctx.fillStyle = "#1f7a4d";
  ctx.fillRect(0, 0, FACE_W, FACE_H);
  ctx.strokeStyle = "#d7b56d";
  ctx.lineWidth = 12;
  ctx.strokeRect(14, 14, FACE_W - 28, FACE_H - 28);
  ctx.strokeStyle = "#145c38";
  ctx.lineWidth = 4;
  for (let i = 0; i < 8; i++) {
    ctx.beginPath();
    ctx.arc(FACE_W / 2, FACE_H / 2, 28 + i * 12, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = "#d7b56d";
  ctx.font = "700 42px 'Noto Serif TC', serif";
  ctx.textAlign = "center";
  ctx.fillText("雀", FACE_W / 2, FACE_H / 2 + 14);
  return tex(c);
}

export function sideTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas();
  ctx.fillStyle = "#efe2c4";
  ctx.fillRect(0, 0, FACE_W, FACE_H);
  return tex(c);
}

function drawDots(ctx: CanvasRenderingContext2D, n: number): void {
  const spots: Record<number, [number, number][]> = {
    1: [[0, 0]],
    2: [[-1, -1], [1, 1]],
    3: [[-1, -1], [0, 0], [1, 1]],
    4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
    5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
    6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
    7: [[-1, -1], [1, -1], [0, -0.35], [-1, 0.2], [1, 0.2], [-1, 1], [1, 1]],
    8: [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]],
    9: [[-1, -1], [0, -1], [1, -1], [-1, 0], [0, 0], [1, 0], [-1, 1], [0, 1], [1, 1]],
  };
  const colors = ["#c0392b", "#1f6aa5", "#1e8449"];
  for (const [x, y] of spots[n] ?? []) {
    const px = FACE_W / 2 + x * 52;
    const py = FACE_H / 2 + y * 62;
    ctx.beginPath();
    ctx.fillStyle = colors[(Math.abs(x) + Math.abs(y) + n) % 3]!;
    ctx.arc(px, py, n === 1 ? 46 : 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.fillStyle = "#f7f0dc";
    ctx.arc(px, py, n === 1 ? 18 : 8, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawBamboo(ctx: CanvasRenderingContext2D, n: number): void {
  if (n === 1) {
    ctx.fillStyle = "#1e8449";
    ctx.beginPath();
    ctx.ellipse(FACE_W / 2, FACE_H / 2, 28, 90, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#c0392b";
    ctx.beginPath();
    ctx.arc(FACE_W / 2, FACE_H / 2 - 70, 16, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const cols = n <= 3 ? 1 : n <= 6 ? 2 : 3;
  const rows = Math.ceil(n / cols);
  let drawn = 0;
  for (let r = 0; r < rows; r++) {
    const inRow = Math.min(cols, n - drawn);
    for (let c = 0; c < inRow; c++) {
      const x = FACE_W / 2 + (c - (inRow - 1) / 2) * 48;
      const y = FACE_H / 2 + (r - (rows - 1) / 2) * 70;
      ctx.fillStyle = drawn % 2 === 0 ? "#1e8449" : "#c0392b";
      ctx.fillRect(x - 10, y - 26, 20, 52);
      ctx.fillStyle = "#f7f0dc";
      ctx.fillRect(x - 10, y - 4, 20, 6);
      drawn++;
    }
  }
}

export function faceTexture(kind: TileKind): THREE.CanvasTexture {
  const [c, ctx] = canvas();
  ivory(ctx);
  const suit = kindSuit(kind);
  const rank = kindRank(kind);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  if (suit === "wan") {
    ctx.fillStyle = "#1a1a1a";
    ctx.font = "800 92px 'Noto Serif TC', serif";
    ctx.fillText(["", "一", "二", "三", "四", "五", "六", "七", "八", "九"][rank]!, FACE_W / 2, 120);
    ctx.fillStyle = "#c0392b";
    ctx.font = "800 100px 'Noto Serif TC', serif";
    ctx.fillText("萬", FACE_W / 2, 240);
  } else if (suit === "tong") {
    drawDots(ctx, rank);
  } else if (suit === "tiao") {
    drawBamboo(ctx, rank);
  } else if (suit === "wind") {
    ctx.fillStyle = "#1a1a1a";
    ctx.font = "800 140px 'Noto Serif TC', serif";
    ctx.fillText(KIND_LABEL[kind], FACE_W / 2, FACE_H / 2);
  } else if (kind === "zhong") {
    ctx.fillStyle = "#c0392b";
    ctx.font = "800 150px 'Noto Serif TC', serif";
    ctx.fillText("中", FACE_W / 2, FACE_H / 2);
  } else if (kind === "fa") {
    ctx.fillStyle = "#1e8449";
    ctx.font = "800 150px 'Noto Serif TC', serif";
    ctx.fillText("發", FACE_W / 2, FACE_H / 2);
  } else if (kind === "bai") {
    ctx.strokeStyle = "#1f6aa5";
    ctx.lineWidth = 14;
    ctx.strokeRect(58, 70, FACE_W - 116, FACE_H - 140);
  } else {
    const flowerColors: Record<string, string> = {
      chun: "#c0392b",
      xia: "#d35400",
      qiu: "#b7950b",
      dong: "#1f6aa5",
      mei: "#c0392b",
      lan: "#1f6aa5",
      zhu: "#1e8449",
      ju: "#b7950b",
    };
    ctx.fillStyle = flowerColors[kind] ?? "#1a1a1a";
    ctx.font = "800 120px 'Noto Serif TC', serif";
    ctx.fillText(KIND_LABEL[kind], FACE_W / 2, FACE_H / 2 - 10);
    ctx.font = "600 28px 'Noto Sans TC', sans-serif";
    ctx.fillText("花", FACE_W / 2, FACE_H / 2 + 80);
  }
  return tex(c);
}

export function diceTexture(value: number): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#f4efe4";
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = value === 1 ? "#c0392b" : "#1a1a1a";
  const pips: Record<number, [number, number][]> = {
    1: [[64, 64]],
    2: [[36, 36], [92, 92]],
    3: [[36, 36], [64, 64], [92, 92]],
    4: [[36, 36], [92, 36], [36, 92], [92, 92]],
    5: [[36, 36], [92, 36], [64, 64], [36, 92], [92, 92]],
    6: [[36, 32], [92, 32], [36, 64], [92, 64], [36, 96], [92, 96]],
  };
  for (const [x, y] of pips[value] ?? []) {
    ctx.beginPath();
    ctx.arc(x, y, 10, 0, Math.PI * 2);
    ctx.fill();
  }
  return tex(c);
}

const faceCache = new Map<string, THREE.CanvasTexture>();
export function cachedFace(kind: TileKind): THREE.CanvasTexture {
  let t = faceCache.get(kind);
  if (!t) {
    t = faceTexture(kind);
    faceCache.set(kind, t);
  }
  return t;
}
