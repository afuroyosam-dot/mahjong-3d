/* 打牌座位排法：手牌、摸牌、吃碰槓、花牌、牌牆互不重疊。單位＝公分。 */
const LAY_TW = 2.7, LAY_TL = 3.6, LAY_TH = 2.0;
const LAY_U_LIM = 32.35;
const LAY_HAND_O = 33.35;
const LAY_FLAT_O = 26.55;
const LAY_FLAT_O1 = 24.55;
const LAY_FLAT_O2 = 28.55;
const LAY_FLAT_U = 16.15;
const LAY_WALL_O = 20;
const LAY_WALL_HALF_O = 1.86;
const LAY_SIDE_INNER = 18.14;
const LAY_HAND_PITCH = 2.78;
const LAY_DRAWN_GAP = 0.92;
const LAY_ZONE_GAP = 0.78;
const LAY_FLOWER_PITCH = 2.82;
const LAY_MELD_PITCH = 2.78;
const LAY_MELD_GAP = 0.62;
const LAY_HAND_TILT = 1.05;
const LAY_HAND_BOOST = 1.29;

function laySpot(side, u, o) {
  const c = Math.cos(side * Math.PI / 2), n = Math.sin(side * Math.PI / 2);
  return [u * c + o * n, LAY_TH / 2, -u * n + o * c];
}
function layQy(a) { return [0, Math.sin(a / 2), 0, Math.cos(a / 2)]; }
function layQmul(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
  ];
}
const LAY_DOWN = [0, 0, 1, 0];

function layoutRow(E, s, opt) {
  opt = opt || {};
  const show = !!opt.show, ended = !!opt.ended;
  const h = (E.h[s] || []).slice();
  let dr = -1;
  if (opt.winId >= 0) dr = opt.winId;
  else if (E.t === s && E.dr >= 0 && h.includes(E.dr) && (E.s === 'act' || E.s === 'hua')) dr = E.dr;
  if (h.includes(dr)) h.splice(h.indexOf(dr), 1);
  if (typeof opt.sortHand === 'function') h.sort(opt.sortHand);
  const flowers = E.f[s] || [], melds = E.m[s] || [];
  const nf = Math.min(4, flowers.length);
  const flowerW = nf ? nf * LAY_FLOWER_PITCH : 0;
  const handW = h.length ? (h.length - 1) * LAY_HAND_PITCH + LAY_TW : 0;
  const drawnW = dr >= 0 && !opt.winFlat ? LAY_DRAWN_GAP + LAY_TW : 0;
  const meldW = melds.reduce((w, m) => w + 3 * LAY_MELD_PITCH + LAY_MELD_GAP, 0);
  let handWide = handW + drawnW;
  const maxHand = LAY_U_LIM * 2;
  let handShrink = 1;
  if (handWide > maxHand) handShrink = maxHand / handWide;
  const pitchH = LAY_HAND_PITCH * handShrink;
  const drawnGap = LAY_DRAWN_GAP * handShrink;
  handWide *= handShrink;
  const zone = LAY_ZONE_GAP;
  const flatNeed = flowerW + meldW + (nf && melds.length ? zone : 0);
  const rowCap = LAY_FLAT_U * 2;
  let flatShrink = 1;
  if (flatNeed > rowCap * 2) flatShrink = (rowCap * 2) / flatNeed;
  const pitchF = LAY_FLOWER_PITCH * flatShrink, pitchM = LAY_MELD_PITCH * flatShrink;
  const meldGap = LAY_MELD_GAP * flatShrink, flatZone = zone * flatShrink;
  const flowerSpan = nf ? nf * pitchF : 0;
  const meldSpan = melds.reduce((w, m) => w + 3 * pitchM + meldGap, 0);
  const th = s * Math.PI / 2, flat = layQy(th), down = layQmul(flat, LAY_DOWN);
  const a = show ? 0 : ended ? Math.PI : LAY_HAND_TILT;
  const st = layQmul(flat, [Math.sin(a / 2), 0, 0, Math.cos(a / 2)]);
  const knock = ended && !show;
  const qHand = show ? flat : knock ? down : st;
  const yHand = show || ended ? 1 : 2.2;
  const oHand = show || ended ? 32.55 : LAY_HAND_O;
  const out = [];
  const put = (i, uu, y, q, o, kind, stack) => {
    const p = laySpot(s, uu, o); p[1] = y;
    out.push({ i, p, q, u: uu, o, y, kind, stack: !!stack, seat: s });
  };
  let u = -handWide / 2;
  h.forEach((id, k) => put(id, u + LAY_TW / 2 + k * pitchH, yHand, qHand, oHand, 'hand', false));
  if (h.length) u += (h.length - 1) * pitchH + LAY_TW;
  if (dr >= 0) {
    if (opt.winFlat) put(dr, 0, 1, flat, 32.55, 'win', false);
    else {
      u += drawnGap;
      put(dr, u + LAY_TW / 2, yHand, qHand, oHand, 'drawn', false);
    }
  }
  const rows = [[], []];
  let row = 0, cursor = -LAY_FLAT_U;
  const fit = w => {
    if (cursor > -LAY_FLAT_U + 1e-6 && cursor + w > LAY_FLAT_U + 1e-6 && row === 0) {
      row = 1; cursor = -LAY_FLAT_U;
    }
  };
  if (nf) {
    fit(flowerSpan);
    flowers.forEach((id, k) => {
      const slot = k % 4;
      rows[row].push({ id, u: cursor + LAY_TW / 2 + slot * pitchF, y: 1 + ((k / 4) | 0) * 2.04, q: flat, kind: 'flower', stack: k >= 4 });
    });
    cursor += flowerSpan;
  }
  if (melds.length) {
    if (nf) cursor += flatZone;
    for (const m of melds) {
      const mw = 3 * pitchM;
      fit(mw);
      const tiles = m.i || [];
      tiles.forEach((id, k) => {
        const ku = k > 2 ? 1 : k;
        rows[row].push({ id, u: cursor + LAY_TW / 2 + ku * pitchM, y: k > 2 ? 3.04 : 1, q: m.t === 'a' ? down : flat, kind: m.t === 'a' ? 'ankong' : 'meld', stack: k > 2 });
      });
      cursor += mw + meldGap;
    }
  }
  const usedRows = rows[1].length ? 2 : (rows[0].length ? 1 : 0);
  for (let r = 0; r < usedRows; r++) {
    const list = rows[r];
    if (!list.length) continue;
    const u0 = Math.min(...list.map(t => t.u)), u1 = Math.max(...list.map(t => t.u));
    const shift = -((u0 + u1) / 2);
    const o = usedRows === 1 ? LAY_FLAT_O : (r === 0 ? LAY_FLAT_O1 : LAY_FLAT_O2);
    for (const t of list) put(t.id, t.u + shift, t.y, t.q, o, t.kind, t.stack);
  }
  return out;
}

function layoutRowTuples(E, s, opt) {
  return layoutRow(E, s, opt).map(t => [t.i, t.p, t.q]);
}

function tileObb(tile, scale) {
  scale = scale || 1;
  const hx = LAY_TW / 2 * scale, hy = LAY_TH / 2 * scale, hz = LAY_TL / 2 * scale;
  const q = tile.q, x = q[0], y = q[1], z = q[2], w = q[3];
  const ax = [1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w)];
  const ay = [2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w)];
  const az = [2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y)];
  return { c: tile.p.slice(), ax, ay, az, h: [hx, hy, hz] };
}

function obbOverlap(A, B, eps) {
  eps = eps == null ? 0.02 : eps;
  const axes = [A.ax, A.ay, A.az, B.ax, B.ay, B.az];
  const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const As = [A.ax, A.ay, A.az], Bs = [B.ax, B.ay, B.az];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) axes.push(cross(As[i], Bs[j]));
  const d = [B.c[0] - A.c[0], B.c[1] - A.c[1], B.c[2] - A.c[2]];
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  for (const axis of axes) {
    const L = Math.hypot(axis[0], axis[1], axis[2]);
    if (L < 1e-8) continue;
    const n = [axis[0] / L, axis[1] / L, axis[2] / L];
    const ra = Math.abs(dot(n, A.ax)) * A.h[0] + Math.abs(dot(n, A.ay)) * A.h[1] + Math.abs(dot(n, A.az)) * A.h[2];
    const rb = Math.abs(dot(n, B.ax)) * B.h[0] + Math.abs(dot(n, B.ay)) * B.h[1] + Math.abs(dot(n, B.az)) * B.h[2];
    if (Math.abs(dot(d, n)) > ra + rb - eps) return false;
  }
  return true;
}

function stackedPair(a, b) {
  if (a.seat !== b.seat) return false;
  if (a.stack === b.stack) return false;
  return Math.abs(a.u - b.u) < 0.2 && Math.abs(a.o - b.o) < 0.2;
}

function wallTilesForSeat(seat) {
  const tiles = [];
  const th = seat * Math.PI / 2, c = Math.cos(th), n = Math.sin(th);
  const q = layQmul(layQy(th), LAY_DOWN);
  for (let j = 0; j < 18; j++) {
    const u = (j - 8.5) * 2.72 + 6.5;
    for (const up of [0, 1]) {
      const o = LAY_WALL_O;
      tiles.push({
        i: seat * 36 + j * 2 + up,
        p: [u * c + o * n, up ? LAY_TH * 1.5 : LAY_TH / 2, -u * n + o * c],
        q, u, o, y: up ? LAY_TH * 1.5 : LAY_TH / 2, kind: 'wall', stack: !!up, seat
      });
    }
  }
  return tiles;
}

function layoutHits(tiles, scaleOf) {
  const hits = [];
  const boxes = tiles.map(t => tileObb(t, scaleOf ? scaleOf(t) : (t.scale || 1)));
  for (let i = 0; i < tiles.length; i++) {
    for (let j = i + 1; j < tiles.length; j++) {
      if (stackedPair(tiles[i], tiles[j])) continue;
      if (obbOverlap(boxes[i], boxes[j], 0.015)) hits.push([tiles[i], tiles[j]]);
    }
  }
  return hits;
}

function railHits(tiles) {
  const bad = [];
  for (const t of tiles) {
    const reach = Math.max(Math.abs(t.p[0]), Math.abs(t.p[2])) + LAY_TW / 2;
    if (Math.abs(t.u) > LAY_U_LIM + 0.02) bad.push(t);
    const standing = (t.kind === 'hand' || t.kind === 'drawn') && t.y > 1.6;
    const outer = standing ? 1.22 : LAY_TL / 2;
    const inner = standing ? 1.22 : LAY_TL / 2;
    if (t.kind !== 'wall' && t.o + outer > 34.92) bad.push(t);
    if (t.kind !== 'wall' && t.o - inner < LAY_WALL_O + LAY_WALL_HALF_O + 0.35) bad.push(t);
    if ((t.kind === 'flower' || t.kind === 'meld' || t.kind === 'ankong') && Math.abs(t.u) + LAY_TW / 2 > LAY_SIDE_INNER - 0.28) bad.push(t);
    if ((t.kind === 'flower' || t.kind === 'meld' || t.kind === 'ankong') && t.o + LAY_TL / 2 > 29.62 - 0.15 && Math.abs(t.u) + LAY_TW / 2 > LAY_SIDE_INNER - 0.28) bad.push(t);
    void reach;
  }
  return bad;
}

function stableHandScale(want, uLim) {
  want = want || LAY_HAND_BOOST;
  const lim = uLim || LAY_U_LIM;
  const pitch = LAY_HAND_PITCH, gap = LAY_DRAWN_GAP, tw = LAY_TW;
  const wide17 = 15 * pitch + tw + gap + tw;
  const fit = (lim * 2) / wide17;
  return Math.max(1, Math.min(want, fit));
}
function handSpan17(scale) {
  scale = scale || 1;
  return (15 * LAY_HAND_PITCH + LAY_TW + LAY_DRAWN_GAP + LAY_TW) * scale;
}
function fitHandScaleToView(want, spanPxAt1, viewW, marginPx) {
  want = want || LAY_HAND_BOOST;
  marginPx = marginPx == null ? 16 : marginPx;
  if (!(spanPxAt1 > 1) || !(viewW > 1)) return want;
  const avail = Math.max(48, viewW - marginPx * 2);
  const fit = avail / spanPxAt1;
  return Math.max(0.86, Math.min(want, fit));
}
function stableHandVisual(count, drawn, want, uLim, scaleOverride) {
  count = Math.max(0, count | 0);
  const scale = scaleOverride > 0 ? scaleOverride : stableHandScale(want, uLim);
  if (!count) return { scale, tiles: [] };
  const pitch = LAY_HAND_PITCH * scale, gap = LAY_DRAWN_GAP * scale, tw = LAY_TW * scale;
  const nHand = drawn && count > 1 ? count - 1 : count;
  const handW = nHand ? (nHand - 1) * pitch + tw : 0;
  const drawnW = drawn && count > 0 && nHand < count ? gap + tw : 0;
  const wide = handW + drawnW;
  let u = -wide / 2;
  const tiles = [];
  for (let k = 0; k < nHand; k++) tiles.push({ u: u + tw / 2 + k * pitch, scale });
  if (nHand) u += (nHand - 1) * pitch + tw;
  if (drawnW) tiles.push({ u: u + gap + tw / 2, scale });
  return { scale, tiles };
}
function localHandVisual(hand, reserved, want, uLim) {
  const drawn = (hand || []).some(t => t.kind === 'drawn');
  const vis = stableHandVisual((hand || []).length, drawn, want, uLim);
  const tiles = (hand || []).map((t, k) => ({ ...t, u: vis.tiles[k] ? vis.tiles[k].u : t.u, scale: vis.scale }));
  void reserved;
  return { scale: vis.scale, tiles, left: -((uLim || LAY_U_LIM)), right: (uLim || LAY_U_LIM) };
}
