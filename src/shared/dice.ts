export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Local face normals; opposite faces sum to 7. */
export const DIE_FACES: { n: Vec3; value: number }[] = [
  { n: { x: 0, y: 1, z: 0 }, value: 1 },
  { n: { x: 0, y: -1, z: 0 }, value: 6 },
  { n: { x: 0, y: 0, z: 1 }, value: 2 },
  { n: { x: 0, y: 0, z: -1 }, value: 5 },
  { n: { x: 1, y: 0, z: 0 }, value: 3 },
  { n: { x: -1, y: 0, z: 0 }, value: 4 },
];

export function rotateVec(q: Quat, v: Vec3): Vec3 {
  const ix = q.w * v.x + q.y * v.z - q.z * v.y;
  const iy = q.w * v.y + q.z * v.x - q.x * v.z;
  const iz = q.w * v.z + q.x * v.y - q.y * v.x;
  const iw = -q.x * v.x - q.y * v.y - q.z * v.z;
  return {
    x: ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y,
    y: iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z,
    z: iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x,
  };
}

/** Read the upward face of a settled die from its world quaternion. */
export function readDieTop(q: Quat): number {
  let best = DIE_FACES[0]!;
  let bestY = -Infinity;
  for (const face of DIE_FACES) {
    const w = rotateVec(q, face.n);
    if (w.y > bestY) {
      bestY = w.y;
      best = face;
    }
  }
  return best.value;
}

export function quatFromAxisAngle(axis: Vec3, angle: number): Quat {
  const len = Math.hypot(axis.x, axis.y, axis.z) || 1;
  const h = angle / 2;
  const s = Math.sin(h);
  return {
    x: (axis.x / len) * s,
    y: (axis.y / len) * s,
    z: (axis.z / len) * s,
    w: Math.cos(h),
  };
}

export function identityQuat(): Quat {
  return { x: 0, y: 0, z: 0, w: 1 };
}
