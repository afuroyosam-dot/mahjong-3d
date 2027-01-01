/* 物理核心：144 張牌，單位＝公分。牌的去向只由手勢與碰撞決定，這裡沒有任何亂數。 */
const N = 144, TW = 2.7, TL = 3.6, TH = 2.0, HALF = 35;
/* 牌墩風車形：每面牆離桌心 WD，往左移 |WS|，右端頂住隔壁的牆、左端伸出去。
   四面牆再一起逆時針轉 WALL_YAW（90° 的 30%＝27°）。WD／WS 由手牌、牌河、桌緣淨空實測決定。 */
const WD = 14.5, WS = -11.8;
const WALL_YAW = 27 * Math.PI / 180;
const WALL_PITCH = 2.72;
const WALL_RIVER = 7.6;
const WALL_RIVER_STAY = 7.8;
const DICE_PLAY_O = 8.4;
const qmul = (a, b) => [
  a[3]*b[0] + a[0]*b[3] + a[1]*b[2] - a[2]*b[1],
  a[3]*b[1] - a[0]*b[2] + a[1]*b[3] + a[2]*b[0],
  a[3]*b[2] + a[0]*b[1] - a[1]*b[0] + a[2]*b[3],
  a[3]*b[3] - a[0]*b[0] - a[1]*b[1] - a[2]*b[2]];
const qy = a => [0, Math.sin(a/2), 0, Math.cos(a/2)];
const DOWN = [0, 0, 1, 0]; // 繞長邊翻 180 度＝蓋牌
const slerp = (a, b, t) => {
  let d = a[0]*b[0] + a[1]*b[1] + a[2]*b[2] + a[3]*b[3], s = 1;
  if (d < 0) { d = -d; s = -1; }
  d = Math.min(1, d);
  let u = 1 - t, v = t;
  if (d < .9995) { const o = Math.acos(d), k = Math.sin(o) || 1; u = Math.sin((1-t)*o)/k; v = Math.sin(t*o)/k; }
  const r = [0,1,2,3].map(i => a[i]*u + b[i]*v*s), l = Math.hypot(...r);
  return r.map(x => x/l);
};
const ease = t => t < .5 ? 4*t*t*t : 1 - Math.pow(-2*t+2, 3)/2;
const upY = (P, i) => 1 - 2*(P[i*7+3]**2 + P[i*7+5]**2); // 牌面朝上＝1，蓋著＝-1

/* 牌種 0-8 萬、9-17 筒、18-26 條、27-30 風、31-33 中發白、34-41 花 */
const kindOf = i => i < 136 ? (i >> 2) : 34 + i - 136;

/* 驗牌陣：按花色排好、全部正面朝上 */
function freshLayout() {
  const P = new Float32Array(N*7);
  for (let i = 0; i < N; i++) {
    const b = Math.floor(i/36), n = i % 36, c = n % 4;
    let col = 2*(n >> 2) + (c & 1), row = 2*b + (c >> 1);
    P.set([(col-8.5)*2.95, TH/2, (row-3.5)*3.95, 0, 0, 0, 1], i*7);
  }
  return P;
}

/* 抓位用的四張風牌：東南西北各一張 */
const WINDS = [108, 112, 116, 120];
const spot = (side, u, o) => { const c = Math.cos(side*Math.PI/2), n = Math.sin(side*Math.PI/2); return [u*c + o*n, TH/2, -u*n + o*c]; };

function wallTheta(side) { return side * Math.PI / 2 + WALL_YAW; }
function wallAxes(side) { const th = wallTheta(side); return { th, c: Math.cos(th), n: Math.sin(th) }; }
function wallSlotU(j) { return (j - 8.5) * WALL_PITCH + WS; }
function wallLocal(side, x, z) {
  const { c, n } = wallAxes(side);
  return { u: x * c - z * n, o: x * n + z * c, c, n };
}
function wallPose(side, j, up, o) {
  const { th, c, n } = wallAxes(side), u = wallSlotU(j), oo = o == null ? WD : o;
  return {
    side, j, up: up ? 1 : 0, u, o: oo, c, n, th,
    p: [u * c + oo * n, up ? TH * 1.5 : TH / 2, -u * n + oo * c],
    q: qmul(qy(th), DOWN)
  };
}
function wallPoseOf(w, o) {
  const pose = wallPose(w.side, w.j, w.up, o);
  return [pose.p[0], pose.p[1], pose.p[2], pose.q];
}
function wallSlotGuess(x, y, z) {
  let b = 0, bo = -9;
  for (let s = 0; s < 4; s++) {
    const loc = wallLocal(s, x, z);
    if (Math.abs(loc.o - WD) < 1.6 && Math.abs(loc.u - WS) < 23.6 && loc.o > bo) { b = s; bo = loc.o; }
  }
  const loc = wallLocal(b, x, z);
  return { side: b, j: Math.round((loc.u - WS) / WALL_PITCH + 8.5), up: y > 2 ? 1 : 0 };
}

/* 依每張牌此刻的實際位置分到四家，再就近砌成 18 墩 */
function wallPlan(P) {
  const a = [...Array(N).keys()].map(i => {
    let t = Math.atan2(P[i*7], P[i*7+2]); if (t < -Math.PI/4) t += 2*Math.PI;
    return { i, t, x: P[i*7], z: P[i*7+2] };
  }).sort((p, q) => p.t - q.t || p.i - q.i);
  const out = Array(N);
  for (let s = 0; s < 4; s++) {
    const { th, c, n } = wallAxes(s);
    const g = a.slice(s*36, s*36+36).map(o => ({ ...o, u: o.x*c - o.z*n, o: o.x*n + o.z*c })).sort((p, q) => p.u - q.u || p.i - q.i);
    for (let j = 0; j < 18; j++) {
      const pair = [g[2*j], g[2*j+1]].sort((p, q) => p.o - q.o);
      pair.forEach((p, up) => { out[p.i] = { side: s, j, up, u: wallSlotU(j), c, n, q: qmul(qy(th), DOWN) }; });
    }
  }
  return out;
}

function makeSim(R) {
  const world = new R.World({ x: 0, y: -981, z: 0 });
  world.timestep = 1/40;
  world.numSolverIterations = 3;
  world.numAdditionalFrictionIterations = 2;
  const ev = new R.EventQueue(true);
  const wall = (x, y, z, hx, hy, hz) => world.createCollider(R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(.32).setRestitution(.35));
  wall(0, -5, 0, 60, 5, 60); wall(0, 45, 0, 60, 5, 60);
  for (const s of [-1, 1]) { wall(s*(HALF+5), 20, 0, 5, 25, 60); wall(0, 20, s*(HALF+5), 60, 25, 5); }
  const B = [], Col = [], C = new Map();
  for (let i = 0; i < N; i++) {
    const b = world.createRigidBody(R.RigidBodyDesc.dynamic().setLinearDamping(.9).setAngularDamping(3.6));
    const c = world.createCollider(R.ColliderDesc.cuboid(TW/2, TH/2, TL/2).setMass(1).setFriction(.22).setRestitution(.18)
      .setActiveEvents(R.ActiveEvents.COLLISION_EVENTS), b);
    B.push(b); Col.push(c); C.set(c.handle, i);
  }
  const D = [0, 1, 2].map(k => { const b = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(k*2, -20, 0).setLinearDamping(.28).setAngularDamping(.62));
    world.createCollider(R.ColliderDesc.roundCuboid(.68, .68, .68, .12).setMass(.35).setFriction(.3).setRestitution(.52), b); return b; }), tw = new Map(), diceSlow = [0, 0, 0];
  const hands = new Map(), faces = new Int8Array(N);
  let acc = 0, anim = null, live = false, part = false, bowl = false, edgePush = false; // bowl：抽位搓四張風牌時，桌面像淺碗，牌會滑回中間
 
  const S = { hits: 0, flips: 0, loud: 0, secs: 0 };

  const containDiceBodies = () => {
    if (typeof containDiceState !== 'function') return;
    for (const b of D) {
      if (b.isKinematic() || b.isFixed()) continue;
      const t = b.translation(), v = b.linvel(), w = b.angvel(), c = containDiceState(t, v, w);
      if (c.t.x !== t.x || c.t.y !== t.y || c.t.z !== t.z) b.setTranslation(c.t, true);
      if (c.v.x !== v.x || c.v.y !== v.y || c.v.z !== v.z) b.setLinvel(c.v, true);
      if (c.hit || c.w.x !== w.x || c.w.y !== w.y || c.w.z !== w.z) b.setAngvel(c.w, true);
    }
  };
  const kin = (on, ids) => B.forEach((b, i) => (!ids || ids.includes(i)) && b.setBodyType(on ? R.RigidBodyType.KinematicPositionBased : R.RigidBodyType.Dynamic, true));
  const setColliders = on => Col.forEach(c => c.setEnabled(!!on));
  const freezeIdle = ids => { // 洗風牌：其餘 140 張完全固定，不參與碰撞
    const keep = new Set(ids);
    for (let i = 0; i < N; i++) {
      if (keep.has(i)) { B[i].setBodyType(R.RigidBodyType.Dynamic, true); Col[i].setEnabled(true); }
      else { B[i].setBodyType(R.RigidBodyType.Fixed, true); B[i].setLinvel({ x: 0, y: 0, z: 0 }, true); B[i].setAngvel({ x: 0, y: 0, z: 0 }, true); Col[i].setEnabled(false); }
    }
  };
  const place = (i, p, q) => { B[i].setTranslation({ x: p[0], y: p[1], z: p[2] }, true); B[i].setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }, true); };
  const read = P => { for (let i = 0; i < N; i++) { const t = B[i].translation(), r = B[i].rotation(); P.set([t.x, t.y, t.z, r.x, r.y, r.z, r.w], i*7); } return P; };
  const cur = () => read(new Float32Array(N*7));
  const load = P => { hands.clear(); tw.clear(); anim = null; live = false; part = bowl = false; setColliders(true); kin(true); for (let i = 0; i < N; i++) place(i, P.subarray(i*7, i*7+3), P.subarray(i*7+3, i*7+7)); };
  const play = make => {
    const P = cur(); live = false; part = bowl = false; setColliders(true); kin(true); hands.clear(); tw.clear();
    const plan = make(P); let end = 0;
    plan.forEach(st => st.forEach(s => end = Math.max(end, s.t + s.d)));
    anim = { t: 0, end, tiles: plan.map((st, i) => ({ p: [...P.subarray(i*7, i*7+3)], q: [...P.subarray(i*7+3, i*7+7)], st })) };
  };

  const api = {
    S, hands, read, load, B,
    setEdgePush(on) { edgePush = !!on; },
    setTimestep(h) { if (h > 0) world.timestep = h; },
    turnOver: () => play(P => { // 蓋牌、收回桌心；依每張牌現在的位置就近排，不重新排序
      const a = [...Array(N).keys()].sort((a, b) => P[a*7+2] - P[b*7+2] || a - b), st = Array(N);
      for (let r = 0; r < 8; r++) a.slice(r*18, r*18+18).sort((a, b) => P[a*7] - P[b*7] || a - b).forEach((i, c) => { const x = (c-8.5)*2.95, z = (r-3.5)*3.95;
        st[i] = [{ t: (x+27)*.013 + (z+16)*.006, d: .75, p: [x, TH/2, z], q: DOWN, h: 6 }]; });
      return st; }),
    // 抓位：一、其他 140 張退到桌邊，風牌蓋在桌心
    clearTable: () => play(P => {
      const st = Array.from({ length: N }, () => []);
      const a = [...Array(N).keys()].filter(i => !WINDS.includes(i)).map(i => { let t = Math.atan2(P[i*7], P[i*7+2]); if (t < -Math.PI/4) t += 2*Math.PI; return { i, t, x: P[i*7], z: P[i*7+2] }; }).sort((p, q) => p.t - q.t || p.i - q.i);
      for (let s = 0; s < 4; s++) { const c = Math.cos(s*Math.PI/2), n = Math.sin(s*Math.PI/2);
        a.slice(s*35, s*35+35).sort((p, q) => (p.x*c - p.z*n) - (q.x*c - q.z*n) || p.i - q.i).forEach((o, k) => { const j = k >> 1;
          st[o.i].push({ t: j*.02, d: .8, p: spot(s, (j-8.5)*2.72, k & 1 ? 30.1 : 26.4), q: qy(s*Math.PI/2), h: 4 }); }); }
      WINDS.forEach((i, k) => { st[i].push({ t: .5, d: .6, p: [(k-1.5)*3.4, TH/2, 0], q: DOWN, h: 6 }); st[i].push({ t: 1.9, d: .45, p: [(k-1.5)*3.4, TH/2, 0], q: DOWN, h: 3.6 }); });
      return st;
    }),
    // 二、搓亂後照當下的左右位置排成一列
    lineUp: side => play(P => { const st = Array.from({ length: N }, () => []);
      [...WINDS].sort((a, b) => P[a*7] - P[b*7]).forEach((i, k) => st[i].push({ t: .1, d: .7, p: spot(side, (1.5-k)*7*((side+1) % 4 < 2 ? -1 : 1), -11), q: qmul(qy(side*Math.PI/2), DOWN), h: 3 })); return st; }),
    // 三、抓到的牌滑到自己面前；pk[座位]＝風牌編號
    takeWinds: pk => play(() => { const st = Array.from({ length: N }, () => []);
      pk.forEach((w, s) => { if (w >= 0) st[WINDS[w]].push({ t: 0, d: .5, p: spot(s, 0, 15), q: qmul(qy(s*Math.PI/2), DOWN), h: 2 }); }); return st; }),
    // 四、一起掀開
    openWinds: pk => play(() => { const st = Array.from({ length: N }, () => []);
      pk.forEach((w, s) => { if (w >= 0) st[WINDS[w]].push({ t: .2, d: .5, p: spot(s, 0, 15), q: qy(s*Math.PI/2), h: 4 }, { t: 2.2, d: .01, p: spot(s, 0, 15), q: qy(s*Math.PI/2), h: 0 }); }); return st; }),
    // 五、換到那個方位坐下，牌跟著人走
    seatWinds: pk => play(() => { const st = Array.from({ length: N }, () => []);
      pk.forEach(w => { if (w >= 0) st[WINDS[w]].push({ t: 0, d: 1, p: spot(w, 0, 15), q: qy(w*Math.PI/2), h: 3 }); }); return st; }),
    /* ---- 打牌：大部分的牌固定不動，只有打出去的牌和骰子交給物理 ---- */
    table(loose = []) { anim = null; setColliders(true); kin(true); if (loose.length) kin(false, loose); live = part = true; bowl = false; hands.clear(); tw.clear(); },
    go(i, p, q, o = {}) { B[i].setBodyType(R.RigidBodyType.KinematicPositionBased, true); const st = o.half ? [{ t: 0, d: o.d, p: o.half.slice(0, 3), q: o.half[3], h: 0 }, { t: o.d, d: o.d, p, q, h: 0 }] : [{ t: o.t || 0, d: o.d || .35, p, q, h: o.h ?? 2.5 }]; (o.then2 || []).forEach(s => st.push(s)); tw.set(i, { t: 0, p: null, st, then: o.then }); },
    busy: () => tw.size,
    toss(i, x, z, yaw, vx, vz) { place(i, [x, TH/2+.15, z], qy(yaw)); B[i].setBodyType(R.RigidBodyType.Dynamic, true); B[i].setLinvel({ x: vx, y: 0, z: vz }, true); B[i].setAngvel({ x: 0, y: (vx*Math.cos(yaw) - vz*Math.sin(yaw))*.03, z: 0 }, true); faces[i] = 1; },
    still(i) { const v = B[i].linvel(); return Math.hypot(v.x, v.y, v.z) < 1.5; },
    dice: D, diceAt(l) { D.forEach((b, k) => { b.setBodyType(R.RigidBodyType.KinematicPositionBased, true); b.setTranslation({ x: l[k][0], y: l[k][1], z: l[k][2] }, true); if (l[k][3]) b.setRotation({ x: l[k][3][0], y: l[k][3][1], z: l[k][3][2], w: l[k][3][3] }, true); }); },
    holdDice(x, z, vx, vz, ms) { // 拿在手中搖：三顆骰子在掌心互相滾動，尚未交給桌面物理
      const pose = (typeof diceHoldPose === 'function') ? diceHoldPose(x, z, vx, vz, ms) : [0, 1, 2].map(k => ({ p: [x + (k-1)*1.7, 4.2, z], q: [0, 0, 0, 1] }));
      D.forEach((b, k) => { b.setBodyType(R.RigidBodyType.KinematicPositionBased, true); b.setTranslation({ x: pose[k].p[0], y: pose[k].p[1], z: pose[k].p[2] }, true); b.setRotation({ x: pose[k].q[0], y: pose[k].q[1], z: pose[k].q[2], w: pose[k].q[3] }, true); }); },
    throwDice(x, z, vx, vz, ms) { // 手的位置、速度和放開的瞬間決定骰子怎麼滾
      const c = (typeof clampDiceThrow === 'function') ? clampDiceThrow(x, z, vx, vz) : { x, z, vx, vz }; x = c.x; z = c.z; vx = c.vx; vz = c.vz;
      D.forEach((b, k) => {
        const t0 = b.translation(), r0 = b.rotation(), held = t0.y > 2.4;
        b.setBodyType(R.RigidBodyType.Dynamic, true);
        const a = ms*.0131 + k*2.1;
        if (held) b.setTranslation({ x: t0.x, y: t0.y, z: t0.z }, true);
        else b.setTranslation({ x: x + Math.cos(a)*1.35, y: 5.05 + k*0.42, z: z + Math.sin(a)*1.35 }, true);
        if (held) b.setRotation({ x: r0.x, y: r0.y, z: r0.z, w: r0.w }, true);
        else { const q = qmul([Math.sin(ms*.009+k)*.55, 0, Math.cos(ms*.009+k)*.55, .835], qy(ms*.011 + k)), l = Math.hypot(...q); b.setRotation({ x: q[0]/l, y: q[1]/l, z: q[2]/l, w: q[3]/l }, true); }
        b.setLinvel({ x: vx*(1-k*.07), y: held ? 12.2 + k*0.8 : 9.4, z: vz*(1+k*.05) }, true);
        b.setAngvel({ x: vz*.09 + k*0.95, y: vx*.05 - k*0.7, z: -vx*.09 + k*0.8 }, true);
      });
      containDiceBodies();
    },
    readDice() { // null＝還在滾；0＝無效要重擲
      const o = []; for (const b of D) { const v = b.linvel(), w = b.angvel(); if (Math.hypot(v.x, v.y, v.z) > .6 || Math.hypot(w.x, w.y, w.z) > .4) return null;
        const t = b.translation(), r = b.rotation(), q = [r.x, r.y, r.z, r.w]; if (t.y > 1.1 || t.y < .5 || (typeof diceInArena === 'function' ? !diceInArena(t.x, t.z, 0.35) : Math.hypot(t.x, t.z) > 12.6)) return 0;
        const up = [2*(q[0]*q[1]+q[3]*q[2]), 1-2*(q[0]**2+q[2]**2), 2*(q[1]*q[2]-q[3]*q[0])], a = up.map(Math.abs), k = a.indexOf(Math.max(...a)); if (a[k] < .97) return 0; o.push([[3, 4], [1, 6], [2, 5]][k][up[k] > 0 ? 0 : 1]); } return o; },
    buildWalls: () => play(P => wallPlan(P).map(w => {
      const at = (o, y) => [w.u*w.c + o*w.n, y, -w.u*w.n + o*w.c], wait = w.j*.03 + w.side*.05;
      const st = [{ t: wait, d: .95, p: at(w.up ? WD + 3.7 : WD, TH/2), q: w.q, h: 4.5 }];
      if (w.up) st.push({ t: 1.95 + w.j*.018, d: .55, p: at(WD, TH*1.5), q: w.q, h: 2.6 });
      return st;
    })),
    release(ids) { // 交給物理（抓位時只放開風牌）
      anim = null; part = bowl = !!ids; live = true; S.hits = S.flips = S.loud = S.secs = 0;
      if (ids) freezeIdle(ids); else { setColliders(true); kin(false); }
      const P = cur(); for (let i = 0; i < N; i++) faces[i] = upY(P, i) > 0 ? 1 : -1;
    },
    resume(st) { api.release(); [S.secs, S.hits, S.flips] = st; },
    topple() { // 推倒：手牌、牌牆、吃碰的牌都從原地往桌心推
      api.release();
      B.forEach(b => { const t = b.translation(), l = Math.hypot(t.x, t.z) || 1, k = Math.min(75, l*2.3)*(t.y > 2 ? 1.15 : .8); // 越靠外推得越用力，桌心的牌不太動
        b.setLinvel({ x: -t.x/l*k, y: t.y > 2 ? 30 : 0, z: -t.z/l*k }, true);
        if (t.y > 2) b.setAngvel({ x: -t.z/l*7, y: 0, z: t.x/l*7 }, true); });
    },
    flip(i) {
      const b = B[i]; if (!live || !b) return; const t = b.translation(); if (t.y > 7) return;
      const r = b.rotation(), q = [r.x, r.y, r.z, r.w], ax = [2*(q[0]*q[2]+q[3]*q[1]), 0, 1-2*(q[0]**2+q[1]**2)];
      b.setLinvel({ x: 0, y: 125, z: 0 }, true); b.setAngvel({ x: ax[0]*13, y: 0, z: ax[2]*13 }, true);
    },
    slap(x, z) {
      if (!live) return;
      B.forEach(b => { const t = b.translation(), dx = t.x-x, dz = t.z-z, d = Math.hypot(dx, dz); if (d > 15) return;
        const k = 1 - d/15, l = d || 1;
        b.applyImpulse({ x: dx/l*26*k, y: 55 + 110*k, z: dz/l*26*k }, true);
        b.setAngvel({ x: dz/l*16*(.4+.6*k), y: 0, z: -dx/l*16*(.4+.6*k) }, true); });
      S.loud = 1;
    },
    step(dt) {
      containDiceBodies();
      if (anim) {
        anim.t += dt;
        anim.tiles.forEach((o, i) => {
          let p = o.p, q = o.q;
          for (const s of o.st) {
            if (anim.t <= s.t) break;
            const k = Math.min(1, (anim.t - s.t)/s.d), e = ease(k);
            p = [0,1,2].map(j => p[j] + (s.p[j]-p[j])*e); p[1] += Math.sin(Math.PI*k)*s.h; q = slerp(q, s.q, e);
          }
          place(i, p, q);
        });
        if (anim.t > anim.end + .1) { anim = null; return true; }
        return false;
      }
      if (!live) return false;
      twIds.length = 0; for (const i of tw.keys()) twIds.push(i);
      for (let n = 0; n < twIds.length; n++) { const i = twIds[n], o = tw.get(i); if (!o) continue; if (!o.p) { const t = B[i].translation(), r = B[i].rotation(); o.p = [t.x, t.y, t.z]; o.q = [r.x, r.y, r.z, r.w]; } o.t += dt; let p = o.p, q = o.q, last = 0;
        for (const s of o.st) { last = s.t + s.d; if (o.t <= s.t) break; const k = Math.min(1, (o.t-s.t)/s.d), e = ease(k); p = [0,1,2].map(j => p[j] + (s.p[j]-p[j])*e); p[1] += Math.sin(Math.PI*k)*s.h; q = slerp(q, s.q, e); }
        place(i, p, q); if (o.t >= o.st[o.st.length-1].t + o.st[o.st.length-1].d) { tw.delete(i); o.then?.(); } }
      S.secs += dt; acc = Math.min(acc + dt, .06);
      while (acc >= world.timestep) { acc -= world.timestep; tick(world.timestep); }
      return false;
    }
  };

  const T = Array.from({ length: N }, () => ({ x: 0, y: 0, z: 0 }));
  const twIds = [];
  function tick(h) {
    for (let i = 0; i < N; i++) { const t = B[i].translation(); T[i].x = t.x; T[i].y = t.y; T[i].z = t.z; }
    const RP = bowl ? 11.6 : 11.2; let stir = 0; for (const o of hands.values()) stir = Math.max(stir, o.sp || 0);
    if (bowl) freezeIdle(WINDS); // 搓風時其餘 140 張每幀重新鎖死
    if (bowl) for (const i of WINDS) {
      const r = Math.hypot(T[i].x, T[i].z); if (r > 8.2) { const v = B[i].linvel(); B[i].setTranslation({ x: T[i].x * 8.2 / r, y: T[i].y, z: T[i].z * 8.2 / r }, true); B[i].setLinvel({ x: v.x * .35, y: 0, z: v.z * .35 }, true); }
      const rot = B[i].rotation(), up = 1 - 2 * (rot.x * rot.x + rot.z * rot.z);
      if (up > -0.85) {
        const yaw = Math.atan2(2 * (rot.w * rot.y + rot.x * rot.z), 1 - 2 * (rot.x * rot.x + rot.y * rot.y));
        const q = qmul(qy(yaw), DOWN); B[i].setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] }, true);
        B[i].setAngvel({ x: 0, y: B[i].angvel().y, z: 0 }, true);
      }
    }
    if (bowl && stir > 4) for (const i of WINDS) { const r = Math.hypot(T[i].x, T[i].z), k = Math.max(0, r - 5); if (k && r) { const v = B[i].linvel(), f = Math.min(420, k*55)*h; B[i].applyImpulse({ x: -T[i].x/r*f - v.x*1.2*h, y: 0, z: -T[i].z/r*f - v.z*1.2*h }, true); } }
    for (const o of hands.values()) {
      if (o.x === undefined) { o.x = o.tx; o.z = o.tz; }
      const f = 1 - Math.exp(-46*h); let dx = (o.tx-o.x)*f, dz = (o.tz-o.z)*f; const m = Math.hypot(dx, dz), cap = 196*h;
      if (m > cap) { dx *= cap/m; dz *= cap/m; }
      o.x += dx; o.z += dz; const vx = dx/h, vz = dz/h, sp = Math.hypot(vx, vz); o.sp = sp;
      if (o.m === 1) { // 捏著一張
        const b = B[o.id]; if (!b) continue; const t = T[o.id], v = b.linvel(), w = b.angvel(), g = 14;
        b.setLinvel({ x: v.x + ((o.x-t.x)*g-v.x)*.35, y: v.y + ((7.5-t.y)*g-v.y)*.35 + 981*h, z: v.z + ((o.z-t.z)*g-v.z)*.35 }, true);
        b.setAngvel({ x: w.x*.85, y: w.y*.85, z: w.z*.85 }, true); continue;
      }
      // 掌下有正面朝上的牌：順手蓋過去，一次一張；已經蓋著的不會被翻起來
      o.cd = Math.max(0, (o.cd || 0) - h);
      if (!part && sp > 12 && !o.cd) { let b = -1, bd = 30; for (let i = 0; i < N; i++) { const t = T[i], d = (t.x-o.x)**2 + (t.z-o.z)**2; if (d < bd && t.y < 4 && !tw.has(i)) { const r = B[i].rotation(), w = B[i].angvel(); if (1 - 2*(r.x*r.x + r.z*r.z) > -.7 && Math.hypot(w.x, w.z) < 4) { bd = d; b = i; } } } // 正面、側躺、立著、斜靠都算
        if (b >= 0) { o.cd = K.cd; faces[b] = -1; const t = T[b], r = B[b].rotation(), q = [r.x, r.y, r.z, r.w];
          const n = [2*(q[0]*q[1] - q[3]*q[2]), 1 - 2*(q[0]**2 + q[2]**2), 2*(q[1]*q[2] + q[3]*q[0])], tall = Math.abs(2*(q[0]*q[1] + q[3]*q[2]))*TW/2 + Math.abs(n[1])*TH/2 + Math.abs(2*(q[1]*q[2] - q[3]*q[0]))*TL/2;
          let ax; if (n[1] > .9) { const s = (2*(q[0]*q[2] + q[3]*q[1]))*vz - (1 - 2*(q[0]**2 + q[1]**2))*vx > 0 ? 1 : -1; ax = [2*(q[0]*q[2] + q[3]*q[1])*s, 0, (1 - 2*(q[0]**2 + q[1]**2))*s]; } else ax = [n[2], 0, -n[0]]; // 正面朝上：順著手的方向繞長邊翻；其他：往牌面那一側放倒
          const l = Math.hypot(ax[0], ax[2]) || 1, g = Math.acos(Math.max(-1, -n[1])), turn = a => qmul([ax[0]/l*Math.sin(a/2), 0, ax[2]/l*Math.sin(a/2), Math.cos(a/2)], q), y = t.y - tall + TH/2 + .08, up = n[1] > .9 ? 2.1 : .9;
          api.go(b, [t.x, y, t.z], turn(g), { d: .15, half: [t.x + vx*.02, Math.max(t.y, y) + up, t.z + vz*.02, turn(g/2)], then: () => { B[b].setBodyType(R.RigidBodyType.Dynamic, true); B[b].setLinvel({ x: 0, y: -10, z: 0 }, true); } }); } }
      // 手掌：壓在掌下的牌被摩擦力帶著走，平洗時不離桌
      for (let i = 0; i < N; i++) {
        if (part && !WINDS.includes(i)) continue; // 洗風牌時手只能推動四張風牌
        if (!Col[i].isEnabled() || B[i].isFixed()) continue;
        const dx = T[i].x-o.x, dz = T[i].z-o.z, d2 = (dx*dx + dz*dz)/(RP*RP);
        if (d2 > 1 || T[i].y > 7) continue;
        if (sp < 0.28) {
          const l = Math.hypot(dx, dz) || 1, shove = (bowl ? 28 : 22) * h * (0.4 + (1 - d2));
          B[i].applyImpulse({ x: dx / l * shove, y: 0, z: dz / l * shove }, true); continue;
        }
        const w = 1 - d2, v = B[i].linvel(), k = Math.min(1, (bowl ? 48 : 36)*h*(.5 + w)); // 搓風要更跟手
        const capH = (ix, iz) => { const nx = v.x + ix, nz = v.z + iz, hs = Math.hypot(nx, nz), vmax = bowl ? 108 : 94; if (hs > vmax) { const s = vmax / hs; return [nx*s - v.x, nz*s - v.z]; } return [ix, iz]; };
        if (bowl) { // 抽位：掌心轉動，四張牌在掌下互相繞開，不會整團平移
          const l = Math.hypot(dx, dz) || 1, g = 1.15*(.45 + .55*w), c = 1.35*sp*Math.min(1, l/2.4), [ix, iz] = capH((vx*g - dz/l*c - v.x)*k, (vz*g + dx/l*c - v.z)*k); B[i].applyImpulse({ x: ix, y: 0, z: iz }, true); continue; }
        const [ix, iz] = capH((vx-v.x)*k, (vz-v.z)*k);
        B[i].applyImpulse({ x: ix, y: 0, z: iz }, true);
        B[i].applyTorqueImpulse({ x: 0, y: (dx*vz - dz*vx)*.00022, z: 0 }, true);
      }
    }
    if (edgePush && live && !part) { // 洗牌時桌緣輕推回中間；牌仍碰得到真的木框，沒有隱形牆
      const lim = HALF - 4, k = 420 * h;
      for (let i = 0; i < N; i++) {
        if (B[i].isKinematic() || B[i].isFixed() || !Col[i].isEnabled()) continue;
        const t = T[i]; let fx = 0, fz = 0;
        if (t.x > lim) fx -= (t.x - lim) * k; else if (t.x < -lim) fx += (-lim - t.x) * k;
        if (t.z > lim) fz -= (t.z - lim) * k; else if (t.z < -lim) fz += (-lim - t.z) * k;
        if (fx || fz) B[i].applyImpulse({ x: fx, y: 0, z: fz }, true);
      }
    }
    world.step(ev);
    const containDie = b => {
      if (typeof containDiceState !== 'function' || b.isKinematic() || b.isFixed()) return;
      const t = b.translation(), v = b.linvel(), w = b.angvel(), c = containDiceState(t, v, w);
      if (c.t.x !== t.x || c.t.y !== t.y || c.t.z !== t.z) b.setTranslation(c.t, true);
      if (c.v.x !== v.x || c.v.y !== v.y || c.v.z !== v.z) b.setLinvel(c.v, true);
      if (c.hit || c.w.x !== w.x || c.w.y !== w.y || c.w.z !== w.z) b.setAngvel(c.w, true);
    };
    for (const b of D) containDie(b);
    { // 骰子若疊住或側立，輕輕撥回桌心絨布，點數仍看停下後朝上的面
      for (let i = 0; i < D.length; i++) {
        const a = D[i]; if (a.isKinematic() || a.isFixed()) continue;
        const v = a.linvel(), w = a.angvel();
        if (Math.hypot(v.x, v.y, v.z) > 1.2 || Math.hypot(w.x, w.y, w.z) > 0.8) { diceSlow[i] = 0; continue; }
        diceSlow[i]++;
        if (diceSlow[i] < 8) continue;
        const t = a.translation(), r = a.rotation(), q = [r.x, r.y, r.z, r.w];
        if (t.y > 1.18) {
          let px = t.x, pz = t.z, found = 0;
          for (let n = 0; n < 16 && !found; n++) {
            const ang = n * 0.9 + i, rad = 2.4 + n * 0.35, x = t.x + Math.cos(ang)*rad, z = t.z + Math.sin(ang)*rad;
            if (Math.abs(x) > 15.2 || Math.abs(z) > 15.2) continue;
            if (D.every((b, j) => j === i || Math.hypot(b.translation().x-x, b.translation().z-z) > 2.3)) { px = x; pz = z; found = 1; }
          }
          a.setTranslation({ x: px, y: 2.6, z: pz }, true);
          a.setLinvel({ x: (px-t.x)*8, y: -8, z: (pz-t.z)*8 }, true);
          a.setAngvel({ x: 4, y: 2, z: -3 }, true);
          diceSlow[i] = 0;
        } else if (typeof diceFaceUpAmount === 'function' && diceFaceUpAmount(q) < 0.97) {
          const f = diceFlatQuat(q); a.setRotation({ x: f[0], y: f[1], z: f[2], w: f[3] }, true);
          a.setAngvel({ x: 0, y: 0, z: 0 }, true); a.setLinvel({ x: 0, y: 0, z: 0 }, true);
          a.setTranslation({ x: t.x, y: .8, z: t.z }, true);
        }
        containDie(a);
      }
    }
    if (live && (!part || bowl)) { // 洗牌／搓風：限制掌推後的水平速度，避免兩次姿勢快照之間瞬移
      for (let i = 0; i < N; i++) {
        if (B[i].isKinematic() || B[i].isFixed() || !Col[i].isEnabled()) continue;
        const v = B[i].linvel(), hs = Math.hypot(v.x, v.z); if (hs > 78) { const s = 78 / hs; B[i].setLinvel({ x: v.x * s, y: v.y, z: v.z * s }, true); }
      }
    }
    if (live && edgePush) { // 平放洗牌：貼桌滑行，不微跳、不狂轉
      const rest = TH / 2, wyMax = 2.6;
      for (let i = 0; i < N; i++) {
        if (B[i].isKinematic() || B[i].isFixed() || !Col[i].isEnabled() || tw.has(i)) continue;
        const t = B[i].translation(), r = B[i].rotation(), v = B[i].linvel(), w = B[i].angvel();
        const up = 1 - 2*(r.x*r.x + r.z*r.z);
        let wy = w.y; if (wy > wyMax) wy = wyMax; else if (wy < -wyMax) wy = -wyMax;
        if (Math.abs(up) >= 0.82 && t.y < rest + 0.42 && t.y > 0.2) {
          B[i].setTranslation({ x: t.x, y: rest, z: t.z }, true);
          B[i].setLinvel({ x: v.x, y: 0, z: v.z }, true);
          B[i].setAngvel({ x: w.x * 0.12, y: wy, z: w.z * 0.12 }, true);
        } else if (wy !== w.y) B[i].setAngvel({ x: w.x, y: wy, z: w.z }, true);
      }
    }
    ev.drainCollisionEvents((a, b, on) => {
      if (!on) return; const i = C.get(a), j = C.get(b); if (i === undefined || j === undefined) return;
      const p = B[i].linvel(), q = B[j].linvel(), s = Math.hypot(p.x-q.x, p.y-q.y, p.z-q.z);
      if (s > 9) { S.hits++; S.loud = Math.max(S.loud, Math.min(1, s/150)); }
    });
    for (let i = 0; i < N; i++) {
      if (B[i].isKinematic()) continue; // 固定或正被手帶著翻的牌
      const t = B[i].translation(), r = B[i].rotation(), u = 1 - 2*(r.x*r.x + r.z*r.z);
      if (u*faces[i] < -.6) { faces[i] = -faces[i]; S.flips++; }
      if (Math.abs(t.x) > HALF+1 || Math.abs(t.z) > HALF+1 || t.y < -1 || t.y > 42) { // 保險：萬一穿出桌外就放回桌緣
        B[i].setTranslation({ x: Math.max(-32, Math.min(32, t.x || 0)), y: 6, z: Math.max(-32, Math.min(32, t.z || 0)) }, true);
        B[i].setLinvel({ x: 0, y: 0, z: 0 }, true);
      }
    }
  }
  const K = api.K = { lift: 35, top: 90, pull: .75, spin: .8, cd: .15, tq: .55 };
  return api;
}

/* 洗勻度：開洗時相鄰的牌，現在平均離多遠；跟「任兩張牌的平均距離」一樣遠就是 100% */
function neighbours(P) {
  return Array.from({ length: N }, (_, i) => [...Array(N).keys()].filter(j => j !== i)
    .sort((a, b) => dist(P, i, a) - dist(P, i, b)).slice(0, 4));
}
const dist = (P, i, j) => Math.hypot(P[i*7]-P[j*7], P[i*7+2]-P[j*7+2]);
function mixed(P, nb) {
  let a = 0, b = 0, n = 0;
  nb.forEach((l, i) => l.forEach(j => a += dist(P, i, j)));
  for (let i = 0; i < N; i++) for (let j = i+1; j < N; j++) { b += dist(P, i, j); n++; }
  return Math.max(0, Math.min(1, (a/(N*4) - 3.6)/(b/n - 3.6)));
}

/* 整桌 144 張的位置壓成一則訊息（約 2.3 KB） */
function pack(P) {
  const u = new Uint16Array(N*6);
  for (let i = 0; i < N; i++) {
    const o = i*7, q = [P[o+3], P[o+4], P[o+5], P[o+6]]; let m = 0;
    for (let k = 1; k < 4; k++) if (Math.abs(q[k]) > Math.abs(q[m])) m = k;
    const s = q[m] < 0 ? -1 : 1, r = q.filter((_, k) => k !== m).map(v => Math.round((v*s/1.4143+.5)*65535));
    const c = (v, a, b, f) => Math.max(0, Math.min(f, Math.round((v-a)/(b-a)*f)));
    u.set([c(P[o], -40, 40, 65535), c(P[o+2], -40, 40, 65535), c(P[o+1], 0, 48, 16383)*4 + m, ...r], i*6);
  }
  let s = ''; const b = new Uint8Array(u.buffer); for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
}
function unpack(str) {
  try {
    const s = atob(str); if (s.length !== N*12) return null;
    const u = new Uint16Array(Uint8Array.from(s, c => c.charCodeAt(0)).buffer), P = new Float32Array(N*7);
    for (let i = 0; i < N; i++) {
      const o = i*6, m = u[o+2] & 3, r = [0,1,2].map(k => (u[o+3+k]/65535-.5)*1.4143), q = [];
      const w = Math.sqrt(Math.max(0, 1 - r[0]**2 - r[1]**2 - r[2]**2)); let k = 0;
      for (let j = 0; j < 4; j++) q.push(j === m ? w : r[k++]);
      P.set([u[o]/65535*80-40, (u[o+2] >> 2)/16383*48, u[o+1]/65535*80-40, ...q], i*7);
    }
    return P;
  } catch { return null; }
}
