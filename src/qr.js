/* 把網址畫成可掃描的 QR Code（SVG）。位元組模式、錯誤更正 M，給電腦版教學用。 */
function qrSvg(text, size) {
  const raw = unescape(encodeURIComponent(String(text || ' ')));
  const bytes = Array.from(raw, c => c.charCodeAt(0) & 255);
  const spec = pickSpec(bytes.length);
  const bits = [];
  const put = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  put(0b0100, 4);
  put(bytes.length, spec.cc);
  for (const b of bytes) put(b, 8);
  const cap = spec.dc * 8;
  put(0, Math.min(4, Math.max(0, cap - bits.length)));
  while (bits.length % 8) bits.push(0);
  const dataCw = [];
  for (let i = 0; i < bits.length; i += 8) dataCw.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0));
  const pad = [0xec, 0x11];
  for (let i = 0; dataCw.length < spec.dc; i++) dataCw.push(pad[i & 1]);
  const code = interleave(dataCw, spec);
  const n = spec.n;
  const m = Array.from({ length: n }, () => Array(n).fill(null));
  const setF = (x, y, v) => { if (x >= 0 && y >= 0 && x < n && y < n) m[y][x] = v ? 1 : 0; };
  const finder = (x, y) => {
    for (let dy = -1; dy <= 7; dy++) for (let dx = -1; dx <= 7; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= n || yy >= n) continue;
      const on = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6 && (dx === 0 || dx === 6 || dy === 0 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4));
      setF(xx, yy, on);
    }
  };
  finder(0, 0); finder(n - 7, 0); finder(0, n - 7);
  for (let i = 8; i < n - 8; i++) { setF(i, 6, i % 2 === 0); setF(6, i, i % 2 === 0); }
  for (const ay of spec.align) for (const ax of spec.align) {
    if (m[ay][ax] !== null) continue;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) setF(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }
  setF(8, n - 8, 1);
  const formatBits = fmt => {
    const bitsF = [];
    for (let i = 14; i >= 0; i--) bitsF.push((fmt >>> i) & 1);
    [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]]
      .forEach(([x, y], i) => setF(x, y, bitsF[i]));
    for (let i = 0; i < 8; i++) setF(n - 1 - i, 8, bitsF[i]);
    for (let i = 8; i < 15; i++) setF(8, n - 15 + i, bitsF[i]);
  };
  formatBits(0x5412);
  const reserved = m.map(row => row.map(v => v !== null));
  let bi = 0;
  const totalBits = code.length * 8;
  const bitAt = i => i < totalBits ? (code[i >> 3] >>> (7 - (i & 7))) & 1 : 0;
  for (let right = n - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < n; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? n - 1 - vert : vert;
        if (reserved[y][x]) continue;
        let dark = bitAt(bi++);
        if (((x + y) & 1) === 0) dark ^= 1;
        m[y][x] = dark;
      }
    }
  }
  const dim = size || 196, quiet = 2, cells = n + quiet * 2, scale = dim / cells;
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (m[y][x]) d += `M${(x + quiet) * scale} ${(y + quiet) * scale}h${scale}v${scale}h${-scale}z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="${dim}" height="${dim}" role="img" aria-label="用手機掃描這個 QR Code"><rect width="${dim}" height="${dim}" rx="12" fill="#fff8ea"/><path d="${d}" fill="#1a120c"/></svg>`;
}
function pickSpec(len) {
  const table = [
    { v: 1, n: 21, dc: 16, cc: 8, align: [], ec: 10, groups: [[1, 16]] },
    { v: 2, n: 25, dc: 28, cc: 8, align: [6, 18], ec: 16, groups: [[1, 28]] },
    { v: 3, n: 29, dc: 44, cc: 8, align: [6, 22], ec: 26, groups: [[1, 44]] },
    { v: 4, n: 33, dc: 64, cc: 8, align: [6, 26], ec: 18, groups: [[2, 32]] },
    { v: 5, n: 37, dc: 86, cc: 8, align: [6, 30], ec: 24, groups: [[2, 43]] },
    { v: 6, n: 41, dc: 108, cc: 8, align: [6, 34], ec: 16, groups: [[4, 27]] },
    { v: 7, n: 45, dc: 124, cc: 8, align: [6, 22, 38], ec: 18, groups: [[4, 31]] },
    { v: 8, n: 49, dc: 154, cc: 8, align: [6, 24, 42], ec: 22, groups: [[2, 38], [2, 39]] },
    { v: 9, n: 53, dc: 182, cc: 8, align: [6, 26, 46], ec: 22, groups: [[3, 36], [2, 37]] },
    { v: 10, n: 57, dc: 216, cc: 16, align: [6, 28, 50], ec: 26, groups: [[4, 43], [1, 44]] }
  ];
  for (const s of table) if (4 + s.cc + len * 8 <= s.dc * 8) return s;
  return table[table.length - 1];
}
function interleave(dataCw, spec) {
  const blocks = [], eccs = [];
  let off = 0;
  for (const [count, dc] of spec.groups) {
    for (let i = 0; i < count; i++) {
      const block = dataCw.slice(off, off + dc); off += dc;
      blocks.push(block); eccs.push(rsEncode(block, spec.ec));
    }
  }
  const out = [];
  const maxD = Math.max(...blocks.map(b => b.length));
  for (let i = 0; i < maxD; i++) for (const b of blocks) if (i < b.length) out.push(b[i]);
  for (let i = 0; i < spec.ec; i++) for (const e of eccs) out.push(e[i]);
  return out;
}
function rsEncode(data, ecLen) {
  const gen = rsGen(ecLen);
  const res = data.concat(Array(ecLen).fill(0));
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (!coef) continue;
    for (let j = 0; j < gen.length; j++) res[i + j] ^= gfMul(gen[j], coef);
  }
  return res.slice(data.length);
}
function rsGen(ecLen) {
  let poly = [1];
  for (let i = 0; i < ecLen; i++) poly = polyMul(poly, [1, gfPow(2, i)]);
  return poly;
}
function polyMul(a, b) {
  const out = Array(a.length + b.length - 1).fill(0);
  for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) out[i + j] ^= gfMul(a[i], b[j]);
  return out;
}
const GF_EXP = new Uint8Array(512), GF_LOG = new Uint8Array(256);
(() => { let x = 1; for (let i = 0; i < 255; i++) { GF_EXP[i] = x; GF_LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; } for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255]; })();
function gfMul(a, b) { return a && b ? GF_EXP[GF_LOG[a] + GF_LOG[b]] : 0; }
function gfPow(a, e) { return GF_EXP[(GF_LOG[a] * (e % 255)) % 255]; }
