import * as THREE from "three";
import {
  DICE_SIZE,
  PUSHER_RADIUS,
  RAIL_HEIGHT,
  SHUFFLE_LIP_HEIGHT,
  SHUFFLE_LIP_INSET,
  TABLE_HALF,
  TILE_COUNT,
  TILE_D,
  TILE_H,
  TILE_W,
} from "../shared/constants.js";
import { cameraForSeat } from "../shared/layout.js";
import type { BodySnap, PublicState, RevealedTile } from "../shared/protocol.js";
import type { TileKind } from "../shared/tiles.js";
import { backTexture, cachedFace, diceTexture, sideTexture } from "./textures.js";

interface TileView {
  mesh: THREE.Mesh;
  target: BodySnap;
  current: BodySnap;
}

export class TableScene {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  tiles: TileView[] = [];
  dice: THREE.Mesh[] = [];
  pushers: THREE.Group[] = [];
  raycaster = new THREE.Raycaster();
  pointer = new THREE.Vector2();
  mode: "play" | "shuffle" = "play";
  seat = 0;
  selectedBody: number | null = null;
  hoverBody: number | null = null;
  handIds = new Set<number>();
  onDiscard: ((bodyId: number) => void) | null = null;
  onPusher: ((x: number, z: number) => void) | null = null;
  dragging = false;
  canvas: HTMLCanvasElement;
  back: THREE.CanvasTexture;
  side: THREE.CanvasTexture;
  lastClick = 0;
  lastClickBody: number | null = null;
  rack = new THREE.Group();
  rackTiles: THREE.Mesh[] = [];
  hand: RevealedTile[] = [];
  faceKey = "";
  localPusher: { x: number; z: number } | null = null;
  activePointer: number | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 20);
    this.back = backTexture();
    this.side = sideTexture();
    this.scene.add(this.camera);
    this.camera.add(this.rack);
    this.buildWorld();
    this.resize();
    canvas.style.touchAction = "none";
    window.addEventListener("resize", () => this.resize());
    window.addEventListener("orientationchange", () => this.resize());
    canvas.addEventListener("pointerdown", (e) => this.pointerDown(e), { passive: false });
    window.addEventListener("pointermove", (e) => this.pointerMove(e), { passive: false });
    window.addEventListener("pointerup", (e) => this.pointerUp(e));
    window.addEventListener("pointercancel", (e) => this.pointerUp(e));
    this.applyCamera();
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    const landscapeMobile = h <= 500 && w > h;
    this.camera.fov = w / h < 0.75 ? 64 : landscapeMobile ? 56 : 50;
    this.camera.updateProjectionMatrix();
    if (this.hand.length) this.rebuildRack();
  }

  buildWorld(): void {
    this.scene.background = new THREE.Color("#102018");
    this.scene.add(new THREE.HemisphereLight("#fff4dc", "#1a3324", 1.05));
    const sun = new THREE.DirectionalLight("#fff1d0", 1.15);
    sun.position.set(0.6, 2.2, 0.8);
    sun.castShadow = true;
    this.scene.add(sun);

    const felt = new THREE.Mesh(
      new THREE.BoxGeometry(TABLE_HALF * 2 + 0.16, 0.04, TABLE_HALF * 2 + 0.16),
      new THREE.MeshStandardMaterial({ color: "#0f6a40", roughness: 0.92 }),
    );
    felt.position.y = -0.02;
    felt.receiveShadow = true;
    this.scene.add(felt);

    const wood = new THREE.MeshStandardMaterial({ color: "#6b3e22", roughness: 0.55 });
    const railH = RAIL_HEIGHT;
    const rails: [number, number, number, number, number][] = [
      [TABLE_HALF * 2 + 0.26, railH, 0.05, 0, TABLE_HALF + 0.025],
      [TABLE_HALF * 2 + 0.26, railH, 0.05, 0, -(TABLE_HALF + 0.025)],
      [0.05, railH, TABLE_HALF * 2 + 0.16, TABLE_HALF + 0.025, 0],
      [0.05, railH, TABLE_HALF * 2 + 0.16, -(TABLE_HALF + 0.025), 0],
    ];
    for (const [w, h, d, x, z] of rails) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wood);
      m.position.set(x, h / 2, z);
      m.castShadow = true;
      this.scene.add(m);
    }

    const lipMat = new THREE.MeshStandardMaterial({ color: "#c4a574", roughness: 0.45 });
    const lipHalf = TABLE_HALF - SHUFFLE_LIP_INSET;
    const lips: [number, number, number, number, number][] = [
      [TABLE_HALF * 2 - 0.02, SHUFFLE_LIP_HEIGHT, 0.024, 0, lipHalf],
      [TABLE_HALF * 2 - 0.02, SHUFFLE_LIP_HEIGHT, 0.024, 0, -lipHalf],
      [0.024, SHUFFLE_LIP_HEIGHT, TABLE_HALF * 2 - 0.02, lipHalf, 0],
      [0.024, SHUFFLE_LIP_HEIGHT, TABLE_HALF * 2 - 0.02, -lipHalf, 0],
    ];
    for (const [w, h, d, x, z] of lips) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), lipMat);
      m.position.set(x, h / 2, z);
      m.castShadow = true;
      this.scene.add(m);
    }

    const side = new THREE.MeshStandardMaterial({ map: this.side });
    const back = new THREE.MeshStandardMaterial({ map: this.back });
    for (let i = 0; i < TILE_COUNT; i++) {
      const mats = [side, side, back, back, side, side];
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(TILE_W, TILE_D, TILE_H), mats);
      mesh.castShadow = true;
      mesh.userData.bodyId = i;
      this.scene.add(mesh);
      const snap: BodySnap = { id: i, x: 0, y: -2, z: 0, qx: 0, qy: 0, qz: 0, qw: 1 };
      this.tiles.push({ mesh, target: snap, current: { ...snap } });
    }

    const diceMats = [1, 6, 2, 5, 3, 4].map(
      (v) => new THREE.MeshStandardMaterial({ map: diceTexture(v) }),
    );
    const ordered = [diceMats[4], diceMats[5], diceMats[0], diceMats[1], diceMats[2], diceMats[3]];
    for (let i = 0; i < 3; i++) {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(DICE_SIZE, DICE_SIZE, DICE_SIZE), ordered);
      mesh.visible = false;
      this.scene.add(mesh);
      this.dice.push(mesh);
    }

    const colors = ["#e74c3c", "#f1c40f", "#3498db", "#9b59b6"];
    for (let i = 0; i < 4; i++) {
      const group = new THREE.Group();
      const disc = new THREE.Mesh(
        new THREE.CylinderGeometry(PUSHER_RADIUS, PUSHER_RADIUS * 0.92, 0.028, 24),
        new THREE.MeshStandardMaterial({
          color: colors[i],
          transparent: true,
          opacity: 0.92,
          roughness: 0.35,
        }),
      );
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(PUSHER_RADIUS * 0.72, 0.012, 10, 24),
        new THREE.MeshStandardMaterial({ color: "#f4ead2", roughness: 0.4 }),
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.016;
      group.add(disc);
      group.add(ring);
      group.visible = false;
      this.scene.add(group);
      this.pushers.push(group);
    }
  }

  applyCamera(): void {
    if (this.dragging && this.mode === "shuffle") return;
    const c = cameraForSeat(this.seat, this.mode);
    this.camera.position.set(...c.pos);
    this.camera.lookAt(...c.look);
  }

  setSeat(seat: number): void {
    this.seat = seat;
    this.applyCamera();
  }

  setMode(mode: "play" | "shuffle"): void {
    this.mode = mode;
    this.applyCamera();
  }

  applyPhys(bodies: BodySnap[], dice: BodySnap[], pushers: BodySnap[], phase: string): void {
    for (const b of bodies) {
      const t = this.tiles[b.id];
      if (!t) continue;
      if (t.current.y < -1) t.current = { ...b };
      t.target = b;
    }
    dice.forEach((d, i) => {
      const mesh = this.dice[i];
      if (!mesh) return;
      mesh.visible = phase === "dice";
      mesh.position.set(d.x, d.y, d.z);
      mesh.quaternion.set(d.qx, d.qy, d.qz, d.qw);
    });
    pushers.forEach((p, i) => {
      const mesh = this.pushers[i];
      if (!mesh) return;
      mesh.visible = phase === "shuffle";
      if (this.dragging && i === this.seat && this.localPusher) {
        mesh.position.set(this.localPusher.x, 0.016, this.localPusher.z);
      } else {
        mesh.position.set(p.x, p.y, p.z);
      }
    });
  }

  applyFaces(state: PublicState, hand: RevealedTile[]): void {
    this.hand = hand;
    this.handIds = new Set(hand.map((h) => h.bodyId));
    const shuffle = state.phase === "shuffle" || state.phase === "gather";
    const key = `${state.phase}|${hand.map((h) => `${h.bodyId}:${h.kind}`).join(",")}|${Object.keys(state.visibleFaces).length}|${Object.keys(state.shuffleFaces ?? {}).length}`;
    if (key !== this.faceKey) {
      this.faceKey = key;
      const faces: Record<number, TileKind> = { ...state.visibleFaces };
      for (const h of hand) faces[h.bodyId] = h.kind;
      const revealAll = state.phase === "roundEnd";
      for (const t of this.tiles) {
        const id = t.mesh.userData.bodyId as number;
        const shuffleKind = state.shuffleFaces?.[id];
        const kind = shuffle ? shuffleKind : faces[id];
        const showFace = shuffle
          ? Boolean(shuffleKind)
          : Boolean(kind) && (revealAll || this.handIds.has(id) || Boolean(state.visibleFaces[id]));
        const faceMat = new THREE.MeshStandardMaterial({ map: showFace && kind ? cachedFace(kind) : this.back });
        const backMat = new THREE.MeshStandardMaterial({ map: this.back });
        const sideMat = new THREE.MeshStandardMaterial({ map: this.side });
        t.mesh.material = [sideMat, sideMat, faceMat, backMat, sideMat, sideMat];
      }
      this.rebuildRack();
    }
    this.rack.visible = false;
  }

  private rebuildRack(): void {
    for (const m of this.rackTiles) this.rack.remove(m);
    this.rackTiles = [];
    const n = this.hand.length;
    const dist = 0.58;
    const halfW = Math.tan((this.camera.fov * Math.PI) / 360) * dist * this.camera.aspect;
    const spacing = Math.min(0.058, (halfW * 1.82) / Math.max(n, 1));
    const tileW = spacing * 0.9;
    const tileH = tileW * 1.34;
    const start = -((n - 1) * spacing) / 2;
    this.hand.forEach((tile, i) => {
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(tileW, tileH, 0.012),
        [
          new THREE.MeshStandardMaterial({ map: this.side }),
          new THREE.MeshStandardMaterial({ map: this.side }),
          new THREE.MeshStandardMaterial({ map: this.side }),
          new THREE.MeshStandardMaterial({ map: this.side }),
          new THREE.MeshStandardMaterial({ map: cachedFace(tile.kind) }),
          new THREE.MeshStandardMaterial({ map: this.back }),
        ],
      );
      mesh.position.set(start + i * spacing, -0.34, -0.58);
      mesh.userData.baseY = -0.34;
      mesh.userData.bodyId = tile.bodyId;
      this.rack.add(mesh);
      this.rackTiles.push(mesh);
    });
  }

  update(): void {
    for (const t of this.tiles) {
      t.current.x += (t.target.x - t.current.x) * 0.28;
      t.current.y += (t.target.y - t.current.y) * 0.28;
      t.current.z += (t.target.z - t.current.z) * 0.28;
      t.current.qx += (t.target.qx - t.current.qx) * 0.28;
      t.current.qy += (t.target.qy - t.current.qy) * 0.28;
      t.current.qz += (t.target.qz - t.current.qz) * 0.28;
      t.current.qw += (t.target.qw - t.current.qw) * 0.28;
      t.mesh.position.set(t.current.x, t.current.y, t.current.z);
      t.mesh.quaternion.set(t.current.qx, t.current.qy, t.current.qz, t.current.qw).normalize();
      const id = t.mesh.userData.bodyId as number;
      const lift = this.handIds.has(id) && (id === this.selectedBody || id === this.hoverBody) ? 0.02 : 0;
      t.mesh.position.y += lift;
    }
    if (this.dragging && this.localPusher) {
      const mesh = this.pushers[this.seat];
      if (mesh) {
        mesh.visible = this.mode === "shuffle";
        mesh.position.set(this.localPusher.x, 0.016, this.localPusher.z);
      }
    }
    for (const mesh of this.rackTiles) {
      const id = mesh.userData.bodyId as number;
      const up = id === this.selectedBody || id === this.hoverBody ? 0.018 : 0;
      mesh.position.y = ((mesh.userData.baseY as number) ?? -0.34) + up;
    }
    this.renderer.render(this.scene, this.camera);
  }

  private setPointer(e: PointerEvent): void {
    const r = this.canvas.getBoundingClientRect();
    this.pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
    this.pointer.y = -((e.clientY - r.top) / r.height) * 2 + 1;
    this.camera.updateMatrixWorld();
  }

  private hitTile(): number | null {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    if (this.rack.visible) {
      const rackHits = this.raycaster.intersectObjects(this.rackTiles);
      if (rackHits[0]) return rackHits[0].object.userData.bodyId as number;
    }
    const hits = this.raycaster.intersectObjects(this.tiles.map((t) => t.mesh));
    const hit = hits[0];
    return hit ? (hit.object.userData.bodyId as number) : null;
  }

  private tablePoint(): { x: number; z: number } | null {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const out = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(plane, out)) return null;
    const lim = TABLE_HALF - 0.08;
    return {
      x: Math.max(-lim, Math.min(lim, out.x)),
      z: Math.max(-lim, Math.min(lim, out.z)),
    };
  }

  private drivePusher(): void {
    const p = this.tablePoint();
    if (!p) return;
    this.localPusher = p;
    const mesh = this.pushers[this.seat];
    if (mesh) {
      mesh.visible = true;
      mesh.position.set(p.x, 0.016, p.z);
    }
    this.onPusher?.(p.x, p.z);
  }

  pointerDown(e: PointerEvent): void {
    this.setPointer(e);
    if (this.mode === "shuffle") {
      e.preventDefault();
      this.dragging = true;
      this.activePointer = e.pointerId;
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      this.drivePusher();
      return;
    }
    const id = this.hitTile();
    if (id === null || !this.handIds.has(id)) return;
    const now = performance.now();
    if (this.selectedBody === id || (this.lastClickBody === id && now - this.lastClick < 320)) {
      this.onDiscard?.(id);
      this.selectedBody = null;
    } else {
      this.selectedBody = id;
    }
    this.lastClick = now;
    this.lastClickBody = id;
  }

  pointerMove(e: PointerEvent): void {
    if (this.activePointer !== null && e.pointerId !== this.activePointer) return;
    this.setPointer(e);
    if (this.dragging && this.mode === "shuffle") {
      e.preventDefault();
      this.drivePusher();
      return;
    }
    const id = this.hitTile();
    this.hoverBody = id !== null && this.handIds.has(id) ? id : null;
  }

  pointerUp(e: PointerEvent): void {
    if (this.activePointer !== null && e.pointerId !== this.activePointer) return;
    this.dragging = false;
    this.activePointer = null;
    this.localPusher = null;
    try {
      this.canvas.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  }
}
