import * as CANNON from "cannon-es";
import {
  CEILING_Y,
  DICE_SIZE,
  PHYSICS_HZ,
  PUSHER_RADIUS,
  RAIL_HEIGHT,
  RAIL_THICK,
  SHUFFLE_LIP_HEIGHT,
  SHUFFLE_LIP_INSET,
  TABLE_HALF,
  TILE_COUNT,
  TILE_D,
  TILE_H,
  TILE_W,
} from "../shared/constants.js";
import { rotateVec } from "../shared/dice.js";
import type { BodySnap } from "../shared/protocol.js";
import { buildGatherPlan, sampleGatherPlan, type GatherPlan, type GatherStart } from "../shared/gather.js";
import { assignWallsByPosition, type WallSlot } from "../shared/wall.js";

export interface PhysicsWorld {
  world: CANNON.World;
  tiles: CANNON.Body[];
  dice: CANNON.Body[];
  pushers: CANNON.Body[];
  rails: CANNON.Body[];
  faceUpSince: number[];
  pusherTargets: Array<{ x: number; z: number } | null>;
  pusherTouchedAt: number[];
  gatherPlan: GatherPlan | null;
}

function snapBody(id: number, b: CANNON.Body): BodySnap {
  return {
    id,
    x: b.position.x,
    y: b.position.y,
    z: b.position.z,
    qx: b.quaternion.x,
    qy: b.quaternion.y,
    qz: b.quaternion.z,
    qw: b.quaternion.w,
  };
}

function tileQuat(b: CANNON.Body) {
  return { x: b.quaternion.x, y: b.quaternion.y, z: b.quaternion.z, w: b.quaternion.w };
}

export function createPhysics(): PhysicsWorld {
  const world = new CANNON.World({
    gravity: new CANNON.Vec3(0, -18, 0),
  });
  world.broadphase = new CANNON.SAPBroadphase(world);
  world.allowSleep = false;
  world.defaultContactMaterial.friction = 0.18;
  world.defaultContactMaterial.restitution = 0.22;

  const feltMat = new CANNON.Material("felt");
  const tileMat = new CANNON.Material("tile");
  const railMat = new CANNON.Material("rail");
  const diceMat = new CANNON.Material("dice");
  const pusherMat = new CANNON.Material("pusher");
  world.addContactMaterial(
    new CANNON.ContactMaterial(feltMat, tileMat, { friction: 0.2, restitution: 0.04 }),
  );
  world.addContactMaterial(
    new CANNON.ContactMaterial(tileMat, tileMat, { friction: 0.16, restitution: 0.18 }),
  );
  world.addContactMaterial(
    new CANNON.ContactMaterial(railMat, tileMat, { friction: 0.04, restitution: 0.12 }),
  );
  world.addContactMaterial(
    new CANNON.ContactMaterial(pusherMat, tileMat, { friction: 0.22, restitution: 0.04 }),
  );
  world.addContactMaterial(
    new CANNON.ContactMaterial(feltMat, diceMat, { friction: 0.35, restitution: 0.28 }),
  );
  world.addContactMaterial(
    new CANNON.ContactMaterial(railMat, diceMat, { friction: 0.2, restitution: 0.4 }),
  );

  const table = new CANNON.Body({ mass: 0, material: feltMat });
  table.addShape(new CANNON.Box(new CANNON.Vec3(TABLE_HALF + 0.08, 0.02, TABLE_HALF + 0.08)));
  table.position.set(0, -0.02, 0);
  world.addBody(table);

  const rails: CANNON.Body[] = [];
  const railDefs: [number, number, number, number][] = [
    [0, TABLE_HALF + RAIL_THICK / 2, TABLE_HALF + 0.08, RAIL_THICK / 2],
    [0, -(TABLE_HALF + RAIL_THICK / 2), TABLE_HALF + 0.08, RAIL_THICK / 2],
    [TABLE_HALF + RAIL_THICK / 2, 0, RAIL_THICK / 2, TABLE_HALF + 0.08],
    [-(TABLE_HALF + RAIL_THICK / 2), 0, RAIL_THICK / 2, TABLE_HALF + 0.08],
  ];
  for (const [x, z, hx, hz] of railDefs) {
    const rail = new CANNON.Body({ mass: 0, material: railMat });
    rail.addShape(new CANNON.Box(new CANNON.Vec3(hx, RAIL_HEIGHT / 2, hz)));
    rail.position.set(x, RAIL_HEIGHT / 2, z);
    world.addBody(rail);
    rails.push(rail);
  }

  const lipHalf = TABLE_HALF - SHUFFLE_LIP_INSET;
  const lipDefs: [number, number, number, number][] = [
    [0, lipHalf, TABLE_HALF - 0.01, 0.012],
    [0, -lipHalf, TABLE_HALF - 0.01, 0.012],
    [lipHalf, 0, 0.012, TABLE_HALF - 0.01],
    [-lipHalf, 0, 0.012, TABLE_HALF - 0.01],
  ];
  for (const [x, z, hx, hz] of lipDefs) {
    const lip = new CANNON.Body({ mass: 0, material: railMat });
    lip.addShape(new CANNON.Box(new CANNON.Vec3(hx, SHUFFLE_LIP_HEIGHT / 2, hz)));
    lip.position.set(x, SHUFFLE_LIP_HEIGHT / 2, z);
    world.addBody(lip);
    rails.push(lip);
  }

  const ceiling = new CANNON.Body({ mass: 0, material: railMat });
  ceiling.addShape(new CANNON.Box(new CANNON.Vec3(TABLE_HALF + 0.1, 0.03, TABLE_HALF + 0.1)));
  ceiling.position.set(0, CEILING_Y + 0.03, 0);
  world.addBody(ceiling);

  const tiles: CANNON.Body[] = [];
  const cols = 12;
  const rows = 12;
  const span = 0.62;
  for (let i = 0; i < TILE_COUNT; i++) {
    const body = new CANNON.Body({
      mass: 0.016,
      material: tileMat,
      linearDamping: 0.16,
      angularDamping: 0.55,
      sleepSpeedLimit: 0.04,
      sleepTimeLimit: 1.2,
    });
    body.addShape(new CANNON.Box(new CANNON.Vec3(TILE_W / 2, TILE_D / 2, TILE_H / 2)));
    const c = i % cols;
    const r = Math.floor(i / cols);
    const x = -span / 2 + (c + 0.5) * (span / cols);
    const z = -span / 2 + (r + 0.5) * (span / rows);
    body.position.set(x, TILE_D / 2 + 0.002, z);
    body.quaternion.setFromEuler(Math.PI, ((i * 17) % 7) * 0.04, 0);
    world.addBody(body);
    tiles.push(body);
  }

  const dice: CANNON.Body[] = [];
  for (let i = 0; i < 3; i++) {
    const d = new CANNON.Body({
      mass: 0.03,
      material: diceMat,
      linearDamping: 0.12,
      angularDamping: 0.12,
      sleepSpeedLimit: 0.12,
      sleepTimeLimit: 0.35,
    });
    d.addShape(new CANNON.Box(new CANNON.Vec3(DICE_SIZE / 2, DICE_SIZE / 2, DICE_SIZE / 2)));
    d.position.set(-0.08 + i * 0.08, 0.4, 0);
    d.collisionFilterMask = 0;
    world.addBody(d);
    dice.push(d);
  }

  const pushers: CANNON.Body[] = [];
  const starts = [
    [0, 0.28],
    [0.28, 0],
    [0, -0.28],
    [-0.28, 0],
  ];
  for (let i = 0; i < 4; i++) {
    const p = new CANNON.Body({
      mass: 0,
      type: CANNON.Body.KINEMATIC,
      material: pusherMat,
    });
    p.addShape(new CANNON.Cylinder(PUSHER_RADIUS, PUSHER_RADIUS, 0.026, 16));
    p.position.set(starts[i]![0]!, 0.016, starts[i]![1]!);
    world.addBody(p);
    pushers.push(p);
  }

  return {
    world,
    tiles,
    dice,
    pushers,
    rails,
    faceUpSince: Array(TILE_COUNT).fill(0),
    pusherTargets: [null, null, null, null],
    pusherTouchedAt: [0, 0, 0, 0],
    gatherPlan: null,
  };
}

export function stepPhysics(phys: PhysicsWorld, dt = 1 / PHYSICS_HZ): void {
  phys.world.step(1 / PHYSICS_HZ, dt, 6);
  dampTileTilt(phys);
}

export function snapshotPhysics(phys: PhysicsWorld): {
  bodies: BodySnap[];
  dice: BodySnap[];
  pushers: BodySnap[];
} {
  return {
    bodies: phys.tiles.map((b, i) => snapBody(i, b)),
    dice: phys.dice.map((b, i) => snapBody(i, b)),
    pushers: phys.pushers.map((b, i) => snapBody(i, b)),
  };
}

export function setPusherTarget(phys: PhysicsWorld, seat: number, x: number, z: number, now = 0): void {
  const p = phys.pushers[seat];
  if (!p) return;
  const lim = TABLE_HALF - 0.1;
  const tx = Math.max(-lim, Math.min(lim, x));
  const tz = Math.max(-lim, Math.min(lim, z));
  phys.pusherTargets[seat] = { x: tx, z: tz };
  phys.pusherTouchedAt[seat] = now;
  seekPusher(phys, seat);
}

function seekPusher(phys: PhysicsWorld, seat: number): void {
  const p = phys.pushers[seat];
  const target = phys.pusherTargets[seat];
  if (!p || !target) return;
  const dx = target.x - p.position.x;
  const dz = target.z - p.position.z;
  const dist = Math.hypot(dx, dz);
  const maxSpeed = 7.4;
  if (dist > 0.02) {
    const speed = Math.min(maxSpeed, dist * 28);
    p.velocity.set((dx / dist) * speed, 0, (dz / dist) * speed);
  } else {
    p.velocity.set(0, 0, 0);
    p.position.x = target.x;
    p.position.z = target.z;
  }
  p.position.y = 0.016;
}

export function stepPushers(phys: PhysicsWorld, now: number): void {
  const lim = TABLE_HALF - 0.1;
  for (let seat = 0; seat < phys.pushers.length; seat++) {
    const p = phys.pushers[seat]!;
    const fresh = now - (phys.pusherTouchedAt[seat] ?? 0) < 0.12;
    if (fresh) seekPusher(phys, seat);
    else p.velocity.set(0, 0, 0);
    p.position.x = Math.max(-lim, Math.min(lim, p.position.x));
    p.position.z = Math.max(-lim, Math.min(lim, p.position.z));
    p.position.y = 0.016;
    p.velocity.y = 0;
    if (Math.hypot(p.velocity.x, p.velocity.z) > 0.28) agitateNearPusher(phys, seat);
  }
}

export function agitateNearPusher(phys: PhysicsWorld, seat: number): void {
  const p = phys.pushers[seat];
  if (!p) return;
  const speed = Math.hypot(p.velocity.x, p.velocity.z);
  const radius = PUSHER_RADIUS + 0.07;
  const vx = p.velocity.x;
  const vz = p.velocity.z;
  const invSpeed = speed > 1e-4 ? 1 / speed : 0;
  const tx = vx * invSpeed;
  const tz = vz * invSpeed;
  for (const tile of phys.tiles) {
    const dx = tile.position.x - p.position.x;
    const dz = tile.position.z - p.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > radius || dist < 1e-4) continue;
    tile.wakeUp();
    const nx = dx / dist;
    const nz = dz / dist;
    const falloff = 1 - dist / radius;
    const drag = (0.1 + speed * 0.055) * falloff;
    const swirl = speed * 0.045 * falloff;
    const separate = 0.018 * falloff;
    tile.velocity.x += tx * drag + -nz * swirl + nx * separate;
    tile.velocity.z += tz * drag + nx * swirl + nz * separate;
    tile.velocity.y += 0.002 * falloff;
    tile.angularVelocity.x += (Math.random() - 0.5) * 0.18 * falloff;
    tile.angularVelocity.y += (Math.random() - 0.5) * (0.7 + speed * 0.12) * falloff;
    tile.angularVelocity.z += (Math.random() - 0.5) * 0.18 * falloff;
  }
}

function applyEdgeCushion(t: CANNON.Body, lim: number): boolean {
  const cushion = 0.09;
  let touched = false;
  const inner = lim - cushion;
  if (t.position.x > inner) {
    const u = Math.min(1, (t.position.x - inner) / cushion);
    t.velocity.x -= u * u * 0.42;
    t.velocity.x -= Math.max(0, t.position.x) * 0.04 * u;
    touched = true;
  } else if (t.position.x < -inner) {
    const u = Math.min(1, (-inner - t.position.x) / cushion);
    t.velocity.x += u * u * 0.42;
    t.velocity.x += Math.max(0, -t.position.x) * 0.04 * u;
    touched = true;
  }
  if (t.position.z > inner) {
    const u = Math.min(1, (t.position.z - inner) / cushion);
    t.velocity.z -= u * u * 0.42;
    t.velocity.z -= Math.max(0, t.position.z) * 0.04 * u;
    touched = true;
  } else if (t.position.z < -inner) {
    const u = Math.min(1, (-inner - t.position.z) / cushion);
    t.velocity.z += u * u * 0.42;
    t.velocity.z += Math.max(0, -t.position.z) * 0.04 * u;
    touched = true;
  }
  return touched;
}

export function containTiles(phys: PhysicsWorld): void {
  const lim = TABLE_HALF - SHUFFLE_LIP_INSET - 0.028;
  for (const t of phys.tiles) {
    if (t.type !== CANNON.Body.DYNAMIC) continue;
    let bounced = applyEdgeCushion(t, lim);
    if (t.position.x > lim) {
      t.position.x = lim;
      t.velocity.x = -Math.abs(t.velocity.x) * 0.22 - 0.18;
      bounced = true;
    } else if (t.position.x < -lim) {
      t.position.x = -lim;
      t.velocity.x = Math.abs(t.velocity.x) * 0.22 + 0.18;
      bounced = true;
    }
    if (t.position.z > lim) {
      t.position.z = lim;
      t.velocity.z = -Math.abs(t.velocity.z) * 0.22 - 0.18;
      bounced = true;
    } else if (t.position.z < -lim) {
      t.position.z = -lim;
      t.velocity.z = Math.abs(t.velocity.z) * 0.22 + 0.18;
      bounced = true;
    }
    if (t.position.y > CEILING_Y - 0.02) {
      t.position.y = CEILING_Y - 0.02;
      t.velocity.y = -Math.abs(t.velocity.y) * 0.2;
      bounced = true;
    }
    if (t.position.y < TILE_D / 2 - 0.01) {
      t.position.y = TILE_D / 2;
      if (t.velocity.y < 0) t.velocity.y = 0;
    }
    if (t.velocity.y > 0.35) t.velocity.y = 0.35;
    if (bounced) t.wakeUp();
  }
}

function settleTowardFaceDown(tile: CANNON.Body, amount: number): void {
  const localX = rotateVec(tileQuat(tile), { x: 1, y: 0, z: 0 });
  const yaw = Math.atan2(localX.x, localX.z);
  const target = faceDownQuat(yaw);
  tile.quaternion.slerp(target, amount, tile.quaternion);
  tile.angularVelocity.x *= 0.45;
  tile.angularVelocity.z *= 0.45;
}

function dampTileTilt(phys: PhysicsWorld): void {
  for (const tile of phys.tiles) {
    if (tile.type !== CANNON.Body.DYNAMIC) continue;
    tile.angularVelocity.x *= 0.7;
    tile.angularVelocity.z *= 0.7;
    const q = tileQuat(tile);
    const up = rotateVec(q, { x: 0, y: 1, z: 0 }).y;
    if (up > -0.92) {
      const tilt = Math.min(1, (up + 1) / 1.1);
      const onSide = Math.abs(up) < 0.55;
      applyFaceDownTorque(tile, onSide ? 0.28 : 0.05 + tilt * 0.08);
      const slow = tile.velocity.length() + tile.angularVelocity.length() < 1.4;
      if (slow && up > -0.72) settleTowardFaceDown(tile, onSide ? 0.16 : 0.08);
    }
  }
}

function applyFaceDownTorque(tile: CANNON.Body, strength: number): void {
  const q = tileQuat(tile);
  const up = rotateVec(q, { x: 0, y: 1, z: 0 });
  let ax = up.z;
  let az = -up.x;
  const alen = Math.hypot(ax, az);
  if (alen < 0.08) {
    ax = 1;
    az = 0;
  } else {
    ax /= alen;
    az /= alen;
  }
  tile.wakeUp();
  tile.angularVelocity.x += ax * strength;
  tile.angularVelocity.z += az * strength;
}

export function tickFlipBack(phys: PhysicsWorld, now: number): void {
  for (let i = 0; i < phys.tiles.length; i++) {
    const tile = phys.tiles[i]!;
    if (tile.type !== CANNON.Body.DYNAMIC) continue;
    const q = tileQuat(tile);
    const up = rotateVec(q, { x: 0, y: 1, z: 0 }).y;
    if (up > 0.38) {
      if (!phys.faceUpSince[i]) phys.faceUpSince[i] = now;
      const wait = 0.42 + (i % 6) * 0.05;
      if (now - phys.faceUpSince[i]! >= wait) {
        applyFaceDownTorque(tile, 0.28);
        if (tile.velocity.length() < 0.2) tile.velocity.y += 0.012;
      }
    } else if (Math.abs(up) < 0.55) {
      if (!phys.faceUpSince[i]) phys.faceUpSince[i] = now;
      if (now - phys.faceUpSince[i]! >= 0.18) {
        applyFaceDownTorque(tile, 0.36);
        if (tile.velocity.length() < 0.2) tile.velocity.y += 0.012;
      }
    } else {
      phys.faceUpSince[i] = 0;
    }
  }
}

export function tilePoses(phys: PhysicsWorld) {
  return phys.tiles.map((b, bodyId) => ({
    bodyId,
    x: b.position.x,
    y: b.position.y,
    z: b.position.z,
  }));
}

export function freezeTiles(phys: PhysicsWorld): void {
  for (const t of phys.tiles) {
    t.velocity.set(0, 0, 0);
    t.angularVelocity.set(0, 0, 0);
    t.type = CANNON.Body.KINEMATIC;
    t.sleep();
  }
}

export function gatherAssignment(phys: PhysicsWorld): WallSlot[] {
  return assignWallsByPosition(tilePoses(phys)).slots;
}

function faceDownQuat(rotY: number): CANNON.Quaternion {
  const q = new CANNON.Quaternion();
  q.setFromEuler(Math.PI, rotY, 0);
  return q;
}

function captureGatherStarts(phys: PhysicsWorld): GatherStart[] {
  return phys.tiles.map((body, bodyId) => ({
    bodyId,
    x: body.position.x,
    y: body.position.y,
    z: body.position.z,
  }));
}

export function lerpTilesToSlots(phys: PhysicsWorld, slots: WallSlot[], alpha: number): void {
  if (!phys.gatherPlan) {
    phys.gatherPlan = buildGatherPlan(captureGatherStarts(phys), slots);
    for (const body of phys.tiles) {
      const marked = body as CANNON.Body & { _gqx?: number; _gqy?: number; _gqz?: number; _gqw?: number };
      marked._gqx = body.quaternion.x;
      marked._gqy = body.quaternion.y;
      marked._gqz = body.quaternion.z;
      marked._gqw = body.quaternion.w;
    }
  }
  const poses = sampleGatherPlan(phys.gatherPlan, alpha);
  for (const pose of poses) {
    const body = phys.tiles[pose.bodyId]! as CANNON.Body & {
      _gqx?: number;
      _gqy?: number;
      _gqz?: number;
      _gqw?: number;
    };
    const slot = slots.find((s) => s.bodyId === pose.bodyId)!;
    body.position.set(pose.x, pose.y, pose.z);
    const start = new CANNON.Quaternion(body._gqx, body._gqy, body._gqz, body._gqw);
    start.slerp(faceDownQuat(slot.rotY), pose.u, body.quaternion);
    body.velocity.set(0, 0, 0);
    body.angularVelocity.set(0, 0, 0);
  }
}

export function clearGatherMarks(phys: PhysicsWorld): void {
  phys.gatherPlan = null;
  for (const body of phys.tiles) {
    const marked = body as CANNON.Body & { _gqx?: number; _gqy?: number; _gqz?: number; _gqw?: number };
    delete marked._gqx;
    delete marked._gqy;
    delete marked._gqz;
    delete marked._gqw;
  }
}

export function enableDice(phys: PhysicsWorld): void {
  for (const d of phys.dice) {
    d.collisionFilterMask = -1;
    d.wakeUp();
  }
}

export function throwDice(
  phys: PhysicsWorld,
  dx: number,
  dz: number,
  power: number,
): void {
  enableDice(phys);
  const p = Math.max(0.35, Math.min(1.4, power));
  const len = Math.hypot(dx, dz) || 1;
  const nx = dx / len;
  const nz = dz / len;
  phys.dice.forEach((d, i) => {
    d.position.set(-0.06 + i * 0.06, 0.2 + i * 0.02, -0.05);
    d.velocity.set(nx * (1.1 + p * 0.5) + (i - 1) * 0.22, 2.1 + p * 0.55, nz * (1.1 + p * 0.5) + (i - 1) * 0.16);
    d.angularVelocity.set(14 + i * 5 + p * 6, 18 - i * 3, 12 + p * 7);
    d.quaternion.setFromEuler(0.8 * i + p, 1.1 * i, 0.5 * p);
    d.wakeUp();
  });
}

export function containDice(phys: PhysicsWorld): void {
  const lim = TABLE_HALF - 0.06;
  for (const d of phys.dice) {
    if (d.collisionFilterMask === 0) continue;
    if (d.position.y < -0.05 || Math.abs(d.position.x) > TABLE_HALF + 0.08 || Math.abs(d.position.z) > TABLE_HALF + 0.08) {
      d.position.set(0.04, 0.2, -0.03);
      d.velocity.set(0, 0.4, 0);
      d.angularVelocity.set(4, 5, 3);
    } else {
      d.position.x = Math.max(-lim, Math.min(lim, d.position.x));
      d.position.z = Math.max(-lim, Math.min(lim, d.position.z));
    }
  }
}

export function diceSettled(phys: PhysicsWorld): boolean {
  return phys.dice.every((d) => {
    const speed = d.velocity.length() + d.angularVelocity.length();
    return speed < 0.22 && d.position.y < 0.06 && d.position.y > -0.02;
  });
}

export function hideDice(phys: PhysicsWorld): void {
  for (const d of phys.dice) {
    d.collisionFilterMask = 0;
    d.position.set(0, -1, 0);
    d.velocity.set(0, 0, 0);
    d.angularVelocity.set(0, 0, 0);
  }
}

export function placeTileKinematic(
  phys: PhysicsWorld,
  bodyId: number,
  x: number,
  y: number,
  z: number,
  rotY: number,
  faceUp: boolean,
  standing = false,
): void {
  const body = phys.tiles[bodyId]!;
  body.type = CANNON.Body.KINEMATIC;
  body.position.set(x, y, z);
  if (standing) body.quaternion.setFromEuler(-Math.PI / 2, rotY, 0);
  else if (faceUp) body.quaternion.setFromEuler(0, rotY, 0);
  else body.quaternion.setFromEuler(Math.PI, rotY, 0);
  body.velocity.set(0, 0, 0);
  body.angularVelocity.set(0, 0, 0);
}

export function tilesOnTable(phys: PhysicsWorld): boolean {
  const lim = TABLE_HALF - 0.01;
  return phys.tiles.every(
    (t) => Math.abs(t.position.x) <= lim && Math.abs(t.position.z) <= lim && t.position.y > -0.05 && t.position.y < CEILING_Y + 0.08,
  );
}
