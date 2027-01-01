/* 規則引擎：純邏輯，不碰畫面也不用亂數，之後伺服器可以直接用。
   牌號 0-143，kindOf 換成牌種：0-8 萬、9-17 筒、18-26 條、27-30 東南西北、31-33 中發白、34-41 花。座位 0-3＝東南西北。 */
const FX = { multi: 0, flower: 1, lian: 2, drawlian: 3, miss: 4, kongres: 5, huahu: 6, single: 7, kongtai: 8, nozi: 9 };
const on = (r, k) => !!(r.f >> FX[k] & 1);
const cnt = ids => { const c = Array(34).fill(0); for (const i of ids) { const k = kindOf(i); if (k < 34) c[k]++; } return c; };

/* 向聽數：每個花色各自算出「面子、搭子、有沒有眼」的最佳組合，再合起來 */
const memo = new Map();
function best(c, hon) {
  const key = (hon ? 'z' : '') + c.join(''); let r = memo.get(key); if (r) return r;
  r = [[-1,-1,-1,-1,-1,-1], [-1,-1,-1,-1,-1,-1]];
  const i = c.findIndex(x => x > 0); if (i < 0) { r[0][0] = 0; memo.set(key, r); return r; }
  const use = (tiles, dm, dp, dh) => { const d = c.slice(); for (const t of tiles) d[t]--; const b = best(d, hon);
    for (let h = 0; h + dh < 2; h++) for (let m = 0; m + dm < 6; m++) if (b[h][m] >= 0) r[h+dh][m+dm] = Math.max(r[h+dh][m+dm], b[h][m] + dp); };
  use([i], 0, 0, 0);
  if (c[i] > 2) use([i, i, i], 1, 0, 0);
  if (c[i] > 1) { use([i, i], 0, 0, 1); use([i, i], 0, 1, 0); }
  if (!hon) { const a = i < 8 && c[i+1], b = i < 7 && c[i+2]; if (a && b) use([i, i+1, i+2], 1, 0, 0); if (a) use([i, i+1], 0, 1, 0); if (b) use([i, i+2], 0, 1, 0); }
  if (memo.size > 60000) memo.clear(); memo.set(key, r); return r;
}
function shanten(c, need) { // -1＝胡，0＝聽
  let a = [[0,-1,-1,-1,-1,-1], [-1,-1,-1,-1,-1,-1]];
  for (let g = 0; g < 4; g++) { const b = best(c.slice(g*9, g < 3 ? g*9+9 : 34), g === 3), n = [[-1,-1,-1,-1,-1,-1], [-1,-1,-1,-1,-1,-1]];
    for (let h = 0; h < 2; h++) for (let m = 0; m <= need; m++) if (a[h][m] >= 0) for (let k = 0; h + k < 2; k++) for (let l = 0; m + l <= need; l++) if (b[k][l] >= 0) n[h+k][m+l] = Math.max(n[h+k][m+l], a[h][m] + b[k][l]);
    a = n; }
  let s = 99; for (let h = 0; h < 2; h++) for (let m = 0; m <= need; m++) if (a[h][m] >= 0) s = Math.min(s, 2*(need-m) - Math.min(a[h][m], need-m) - h);
  return s;
}
const wins = (c, need) => shanten(c, need) === -1;
const waits = (c, need) => { const w = []; for (let k = 0; k < 34; k++) if (c[k] < 4) { c[k]++; if (wins(c, need)) w.push(k); c[k]--; } return w; };
function splits(c, need) { // 所有拆法
  const out = [], rec = (c, g) => { const i = c.findIndex(x => x > 0); if (i < 0) { if (g.length === need) out.push(g.slice()); return; }
    if (c[i] > 2) { c[i] -= 3; g.push(['t', i]); rec(c, g); g.pop(); c[i] += 3; }
    if (i < 27 && i % 9 < 7 && c[i+1] && c[i+2]) { c[i]--; c[i+1]--; c[i+2]--; g.push(['s', i]); rec(c, g); g.pop(); c[i]++; c[i+1]++; c[i+2]++; } };
  const all = []; for (let k = 0; k < 34; k++) if (c[k] > 1) { c[k] -= 2; out.length = 0; rec(c, []); all.push(...out.map(g => ({ p: k, g }))); c[k] += 2; }
  return all;
}

/* 算台。x：{hand:暗牌牌號(含胡的那張), win, melds, fl, self, seat, wind, rule, ak:槓上, last:海底/河底, rob, tian, di} */
function tai(x) {
  const c = cnt(x.hand), wk = kindOf(x.win), need = 5 - x.melds.length, open = x.melds.filter(m => m.t !== 'a'), rule = x.rule;
  const c0 = c.slice(); c0[wk]--; const ws = waits(c0, need), all = c.slice(); x.melds.forEach(m => m.i.forEach(i => all[kindOf(i)]++));
  const base = [], suits = [0, 1, 2].filter(s => all.slice(s*9, s*9+9).some(Boolean)).length, hon = all.slice(27).some(Boolean);
  const special = x.tian || x.di;
  if (x.tian) base.push(['天胡', 24]); else if (x.di) base.push(['地胡', 16]);
  else if (x.self) base.push(open.length ? ['自摸', 1] : ['門清自摸', 3]); else if (!open.length) base.push(['門清', 1]);
  const f = x.fl.map(i => kindOf(i) - 34);
  if (on(rule, 'flower')) { if (f.length) base.push(['花牌', f.length]); } else { const n = f.filter(k => k % 4 === x.seat).length; if (n) base.push(['正花', n]); }
  for (const s of [0, 4]) if ([0, 1, 2, 3].every(k => f.includes(s + k))) base.push([s ? '花槓（梅蘭竹菊）' : '花槓（春夏秋冬）', 2]);
  if (!suits) base.push(['字一色', 16]); else if (suits === 1) base.push(hon ? ['混一色', 4] : ['清一色', 8]);
  if (x.ak && x.self) base.push(['槓上開花', 1]); if (x.rob) base.push(['搶槓', 1]);
  if (x.last && !x.rob) base.push([x.self ? '海底撈月' : '河底撈魚', 1]);
  if (on(rule, 'kongtai')) { const a = x.melds.filter(m => m.t === 'a').length, b = x.melds.filter(m => m.t === 'k' || m.t === 'j').length; if (a) base.push(['暗槓', a*2]); if (b) base.push(['明槓', b]); }
  if (on(rule, 'nozi') && !hon && !f.length) base.push(['無字無花', 2]);
  const beg = !x.self && x.melds.length === 5 && open.length === 5; if (beg) base.push(['全求人', 2]);
  if (on(rule, 'single') && ws.length === 1 && !beg && !special) base.push(['獨聽', 1]);
  const mt = x.melds.map(m => m.t === 'c' ? ['s', Math.min(...m.i.map(kindOf))] : ['t', kindOf(m.i[0]), m.t === 'a']);
  let top = null;
  for (const d of splits(c, need)) {
    const spots = d.g.map((g, i) => i).filter(i => d.g[i][0] === 't' ? d.g[i][1] === wk : wk >= d.g[i][1] && wk <= d.g[i][1]+2); if (d.p === wk) spots.push(-1);
    for (const at of spots) { const l = [], g = [...d.g.map((g, i) => [g[0], g[1], x.self || i !== at]), ...mt], tr = g.filter(g => g[0] === 't'), has = k => tr.some(t => t[1] === k);
      const dark = tr.filter(t => t[2]).length; if (dark === 5) l.push(['五暗刻', 8]); else if (dark === 4) l.push(['四暗刻', 5]); else if (dark === 3) l.push(['三暗刻', 2]);
      if (tr.length === 5) l.push(['碰碰胡', 4]);
      const dr = [31, 32, 33].filter(has), wn = [27, 28, 29, 30].filter(has);
      if (dr.length === 3) l.push(['大三元', 8]); else if (dr.length === 2 && d.p > 30) l.push(['小三元', 4]); else for (const k of dr) l.push(['紅中,青發,白板'.split(',')[k-31], 1]);
      if (wn.length === 4) l.push(['大四喜', 16]); else if (wn.length === 3 && d.p > 26 && d.p < 31) l.push(['小四喜', 8]);
      else if (on(rule, 'flower')) { if (wn.length) l.push(['風牌', wn.length]); } else { if (has(27 + x.wind)) l.push(['圈風', 1]); if (has(27 + x.seat)) l.push(['門風', 1]); }
      if (!tr.length && !x.self && !hon && !f.length && ws.length > 1 && at >= 0) { const s = d.g[at][1], n = s % 9; if ((wk === s && n < 6) || (wk === s+2 && n > 0)) l.push(['平胡', 2]); }
      const n = l.reduce((a, b) => a + b[1], 0); if (!top || n > top.n) top = { n, l }; }
  }
  const l = [...base, ...(top ? top.l : [])]; return { l, n: l.reduce((a, b) => a + b[1], 0) };
}

/* ---------- 一局 ---------- */
const kOf = kindOf, byKind = (a, b) => kOf(a) - kOf(b) || a - b, isFl = i => kOf(i) > 33;
const limit = E => 16 + (on(E.rule, 'kongres') ? E.kc : 0), canDraw = E => E.w.length > limit(E);
const tail = E => { const n = E.w.length, i = E.tt % 2 === 0 && n > 1 ? n - 2 : n - 1; E.tt++; return E.w.splice(i, 1)[0]; };
function deal(order, dl, lian, wind, rule) {
  const E = { q: 1, s: 'act', t: dl, dl, lian, wind, rule, w: order.slice(), h: [[],[],[],[]], f: [[],[],[],[]], m: [[],[],[],[]], d: [], dw: [], dr: -1, l: -1, lf: -1, tt: 0, kc: 0, ms: [0,0,0,0], nd: -1, nz: 0, ak: 0, fst: 1, fd: [1,1,1,1], rs: {}, r: null };
  const seq = [];
  for (let r = 0; r < 4; r++) for (let s = 0; s < 4; s++) { const ids = E.w.splice(0, 4); E.h[(dl+s) % 4].push(...ids); seq.push(ids); }
  const d = E.w.shift(); E.h[dl].push(d); seq.push([d]);
  E.h.forEach(h => h.sort(byKind)); Object.assign(E, { s: 'flower', fp: 0, fa: 0, fw: 0 }); // 接著由 flowerStep 一步一步補花
  return { E, seq };
}
/* 補花，每呼叫一次走一步：先亮花（['show', 座位, 花牌]），再從牌尾補牌（['take', 座位]）。開局從莊家起一輪一輪補，全部補完回傳 null、輪到莊家出牌 */
function flowerStep(E) {
  if (E.r || (E.s !== 'flower' && E.s !== 'hua')) return null; E.q++;
  if (E.fw) { const [p, n] = E.fw; E.fw = 0; if (E.s === 'hua') take(E, p, true); else { for (let k = 0; k < n; k++) E.h[p].push(tail(E)); E.h[p].sort(byKind); } return ['take', p]; }
  if (E.s === 'hua') { const p = E.t, i = E.dr; E.h[p].splice(E.h[p].indexOf(i), 1); E.dr = -1; E.fw = [p, 1]; showFlower(E, p, i); return ['show', p, [i]]; }
  for (;;) {
    if (E.fp === 4) { if (!E.fa) { E.s = 'act'; E.dr = E.h[E.dl][E.h[E.dl].length-1]; return null; } E.fp = E.fa = 0; }
    const p = (E.dl + E.fp++) % 4, fl = E.h[p].filter(isFl); if (!fl.length) continue; E.fa = 1; E.fw = [p, fl.length]; for (const i of fl) { E.h[p].splice(E.h[p].indexOf(i), 1); showFlower(E, p, i); if (E.r) break; } return ['show', p, fl];
  }
}
function showFlower(E, p, i) {
  E.f[p].push(i); if (!on(E.rule, 'huahu')) return;
  if (E.f[p].length === 8) return finish(E, [{ s: p, f: -1, id: i, l: [['八仙過海', 8]], n: 8 }]);
  const o = [0,1,2,3].find(s => s !== p && E.f[s].length === 7); if (o !== undefined && E.f[p].length === 1 && E.f.flat().length === 8) finish(E, [{ s: o, f: p, id: i, l: [['七搶一', 8]], n: 8 }]);
}
function take(E, p, back) { // 摸到花先停在 'hua'，由 flowerStep 亮花、補牌
  const i = back ? tail(E) : E.w.shift(); E.h[p].push(i); E.dr = i; E.s = isFl(i) ? 'hua' : 'act'; E.t = p; E.ms[p] = 0; E.nd = -1;
}
function options(E, p) {
  const h = E.h[p], c = cnt(h), need = 5 - E.m[p].length;
  if (E.s === 'draw') return E.t === p ? { draw: 1 } : null;
  if (E.s === 'act') { if (E.t !== p) return null; const o = { d: 1 }; if (E.dr >= 0) { if (wins(c, need)) o.hu = 1;
    if (canDraw(E)) { const a = c.map((n, k) => n === 4 ? k : -1).filter(k => k >= 0), j = E.m[p].filter(m => m.t === 'p' && c[kOf(m.i[0])]).map(m => kOf(m.i[0])); if (a.length + j.length) o.kong = [...a, ...j]; } } return o; }
  if ((E.s === 'claim' || E.s === 'rob') && p !== E.lf && !E.rs[p]) { const k = kOf(E.l), o = {}; c[k]++; if (!E.ms[p] && wins(c, need)) o.hu = 1; c[k]--;
    if (E.s === 'claim' && canDraw(E)) { if (c[k] > 1) o.pon = 1; if (c[k] > 2 && p !== (E.lf+1) % 4) o.kan = 1; // 下家不可槓上家打出的牌
      if (p === (E.lf+1) % 4 && k < 27) { const n = k % 9, l = [[-2,-1],[-1,1],[1,2]].filter(([a, b]) => n+a >= 0 && n+b < 9 && c[k+a] && c[k+b]).map(([a, b]) => [k+a, k+b]); if (l.length) o.chi = l; } }
    return Object.keys(o).length ? o : null; }
  return null;
}
const pull = (E, p, k, n) => { const r = []; for (let j = 0; j < n; j++) r.push(E.h[p].splice(E.h[p].findIndex(i => kOf(i) === k), 1)[0]); return r; };
function act(E, p, a, v) { // 回傳是否合法
  const o = options(E, p); if (!o || E.r) return false;
  if (a === 'draw' && o.draw) { E.ak = 0; E.nz = 0; take(E, p); E.q++; return true; }
  if (a === 'd' && o.d) { const i = E.h[p].indexOf(v); if (i < 0 || (kOf(v) === E.nd && E.h[p].some(j => kOf(j) !== E.nd))) return false;
    E.h[p].splice(i, 1); E.h[p].sort(byKind); E.d.push(v); (E.dw ||= []).push(p); Object.assign(E, { l: v, lf: p, dr: -1, nd: -1, nz: 0, ak: 0, s: 'claim', rs: {} }); E.fd[p] = 0; E.q++; return true; }
  if (E.s === 'act' && a === 'hu' && o.hu) { win(E, [p], true); return true; }
  if (E.s === 'act' && a === 'kong' && o.kong?.includes(v)) { const m = E.m[p].find(m => m.t === 'p' && kOf(m.i[0]) === v);
    if (m) { const i = pull(E, p, v, 1)[0]; Object.assign(E, { l: i, lf: p, s: 'rob', rs: {}, dr: -1 }); }
    else { E.m[p].push({ t: 'a', i: pull(E, p, v, 4) }); kong(E, p, 0); } E.h[p].sort(byKind); E.q++; return true; }
  if (E.s === 'claim' || E.s === 'rob') { if (a !== 'pass' && !(a === 'chi' ? o.chi?.[v] : o[a])) return false; E.rs[p] = [a, v ?? 0]; if (o.hu && a !== 'hu' && on(E.rule, 'miss')) E.ms[p] = 1; E.q++; return true; }
  return false;
}
function kong(E, p, nz) { E.kc++; E.fst = 0; E.fd[p] = 0; E.nz = nz; E.ak = 1; const n = E.nz; take(E, p, true); E.nz = n; }
function resolve(E, force) { // 有人喊牌或時間到時呼叫；處理完回傳 true
  if (E.r || (E.s !== 'claim' && E.s !== 'rob')) return false;
  const ord = [1,2,3].map(d => (E.lf+d) % 4);
  if (force) for (const p of ord) if (options(E, p)) act(E, p, 'pass');
  const pending = p => options(E, p);
  const said = (p, a) => E.rs[p]?.[0] === a;
  const pend = ord.map(p => [p, pending(p)]).filter(x => x[1]), ph = pend.filter(x => x[1].hu).map(x => x[0]);
  let hu = ord.filter(p => said(p, 'hu'));
  if (hu.length) { if (on(E.rule, 'multi')) { if (ph.length) return false; } else { if (ph.some(p => ord.indexOf(p) < ord.indexOf(hu[0]))) return false; hu = [hu[0]]; } win(E, hu, false); return true; }
  if (ph.length) return false;
  if (E.s === 'rob') { const p = E.lf, m = E.m[p].find(m => m.t === 'p' && kOf(m.i[0]) === kOf(E.l)); m.t = 'j'; m.i.push(E.l); E.l = -1; kong(E, p, 0); E.q++; return true; }
  const k = kOf(E.l), grab = (p, t, ids) => { const di = E.d.indexOf(E.l); if (di >= 0) { E.d.splice(di, 1); if (Array.isArray(E.dw)) E.dw.splice(di, 1); } E.m[p].push({ t, i: ids }); E.fst = 0; E.fd[p] = 0; Object.assign(E, { s: 'act', t: p, dr: -1, nz: 0, ak: 0, nd: -1 }); };
  for (const p of ord) {
    const o = pending(p);
    if (o && (o.hu || o.pon || o.kan)) return false; // 上位還沒決定胡／碰／槓時，不可讓下位先吃走
    if (said(p, 'pon')) { grab(p, 'p', [...pull(E, p, k, 2), E.l]); E.l = -1; E.q++; return true; }
    if (said(p, 'kan')) { grab(p, 'k', [...pull(E, p, k, 3), E.l]); E.l = -1; kong(E, p, 0); E.q++; return true; }
  }
  if (pend.some(x => x[1].pon || x[1].kan || x[1].hu)) return false;
  const c = ord.find(p => said(p, 'chi'));
  if (c !== undefined) { const n = k % 9, [a, b] = [[-2,-1],[-1,1],[1,2]].map(([a, b]) => [k+a, k+b, n+a >= 0 && n+b < 9]).filter(([a, b, ok]) => ok && E.h[c].some(i => kOf(i) === a) && E.h[c].some(i => kOf(i) === b))[E.rs[c][1]];
    grab(c, 'c', [pull(E, c, a, 1)[0], E.l, pull(E, c, b, 1)[0]]); E.nd = k; E.l = -1; E.q++; return true; }
  if (pend.length) return false;
  if (!canDraw(E)) { E.r = { k: 'draw', w: [] }; E.s = 'end'; } else { E.s = 'draw'; E.t = (E.lf+1) % 4; } E.q++; return true;
}
function win(E, who, self) {
  finish(E, who.map(p => { const id = self ? E.dr : E.l, t = tai({ hand: self ? E.h[p] : [...E.h[p], id], win: id, melds: E.m[p], fl: E.f[p], self, seat: p, wind: E.wind, rule: E.rule, ak: E.ak, last: !canDraw(E), rob: E.s === 'rob',
    tian: self && p === E.dl && E.fst && E.fd[p] && !E.d.length, di: self && p !== E.dl && E.fst && E.fd[p] }); return { s: p, f: self ? -1 : E.lf, id, ...t }; }));
}
function finish(E, w) {
  const D = 1 + (on(E.rule, 'lian') ? 2*E.lian : 0);
  for (const x of w) { x.p = [0,0,0,0]; x.dt = 0; for (let o = 0; o < 4; o++) if (o !== x.s && (x.f < 0 || x.f === o)) { const deal = x.s === E.dl || o === E.dl; if (deal) x.dt = D; const m = E.rule.b + E.rule.t*(x.n + (deal ? D : 0)); x.p[o] -= m; x.p[x.s] += m; } }
  E.r = { k: 'hu', w }; E.s = 'end'; E.q++;
}
/* 換莊。M：{dl 莊, first 起莊者, n 連莊次數, q 已打完圈數, sc 輸贏} */
function settle(M, E) {
  const o = { ...M, sc: M.sc.slice() }; for (const x of E.r.w) x.p.forEach((v, i) => o.sc[i] += v);
  if (E.r.k === 'hu' ? E.r.w.some(x => x.s === E.dl) : on(E.rule, 'drawlian')) o.n++; else { o.n = 0; o.dl = (o.dl+1) % 4; if (o.dl === o.first) o.q++; }
  o.over = o.q >= E.rule.q; o.re = !o.over && o.q === 4 && o.dl === o.first && !o.n && M.q === 3; return o;
}
/* 牌牆順序：side 那一家的牆從右端跳過 skip 墩開始，順時針抓，每墩先上後下。slot[牌號]={side,j,up} */
function wallOrder(slot, side, skip) {
  const st = []; for (let s = 0; s < 4; s++) for (let k = 0; k < 18; k++) st.push([(side - s + 4) % 4, 17 - k]);
  const at = new Map(slot.map((o, i) => [o.side*100 + o.j*2 + o.up, i])), out = [];
  for (let k = 0; k < 72; k++) { const [s, j] = st[(k + skip) % 72]; out.push(at.get(s*100 + j*2 + 1), at.get(s*100 + j*2)); } return out;
}

/* 電腦：只看自己的手牌和桌上公開的牌 */
function seen(E, p) { const c = cnt([...E.h[p], ...E.d, ...E.m.flatMap((m, s) => m.filter(x => s === p || x.t !== 'a').flatMap(x => x.i))]); return c; }
function bot(E, p) {
  const o = options(E, p); if (!o) return null; if (o.draw) return ['draw']; if (o.hu) return ['hu'];
  const c = cnt(E.h[p]), need = 5 - E.m[p].length;
  if (E.s === 'act') {
    if (o.kong) for (const k of o.kong) { if (E.m[p].some(m => m.t === 'p' && kOf(m.i[0]) === k)) return ['kong', k]; const s = shanten(c, need); c[k] -= 4; const t = shanten(c, need-1); c[k] += 4; if (t <= s) return ['kong', k]; }
    const see = seen(E, p); let b = null;
    for (let k = 0; k < 34; k++) if (c[k] && k !== E.nd) { c[k]--; const s = shanten(c, need); if (!b || s <= b.s) { let u = 0; for (let j = 0; j < 34; j++) if (see[j] < 4) { c[j]++; if (shanten(c, need) < s) u += 4 - see[j]; c[j]--; }
      const v = u*10 + see[k]; if (!b || s < b.s || v > b.v) b = { s, v, k }; } c[k]++; }
    return ['d', E.h[p].filter(i => kOf(i) === (b ? b.k : kOf(E.h[p][0]))).pop()];
  }
  const k = kOf(E.l), s = shanten(c, need), after = l => { for (const x of l) c[x]--; const t = shanten(c, need-1); for (const x of l) c[x]++; return t; };
  if (o.pon && after([k, k]) < s) return ['pon'];
  if (o.chi && s < 5) for (let i = 0; i < o.chi.length; i++) if (after(o.chi[i]) < s) return ['chi', i];
  return ['pass'];
}

/* 整局狀態壓成短字串傳輸 */
const two = i => i.toString(36).padStart(2, '0'), un2 = s => (s.match(/../g) || []).map(x => parseInt(x, 36));
const TN = '天胡 地胡 自摸 門清自摸 門清 花牌 正花 花槓（梅蘭竹菊） 花槓（春夏秋冬） 字一色 混一色 清一色 槓上開花 搶槓 海底撈月 河底撈魚 暗槓 明槓 無字無花 全求人 獨聽 五暗刻 四暗刻 三暗刻 碰碰胡 大三元 小三元 紅中 青發 白板 大四喜 小四喜 風牌 圈風 門風 平胡 八仙過海 七搶一'.split(' ');
const encE = E => { const { w, h, f, m, d, rule, ...o } = E; if (o.r) o.r = { k: o.r.k, w: o.r.w.map(x => ({ ...x, l: x.l.map(([n, v]) => [TN.indexOf(n), v]) })) }; return { ...o, z: [w, ...h, ...f, d].map(a => a.map(two).join('')).join('|') + '|' + m.map(a => a.map(x => x.t + x.i.map(two).join('')).join(',')).join('|') }; };
const decE = (o, rule) => { try { const { z, ...x } = o, a = z.split('|'); if (a.length !== 14) return null; if (x.r) x.r = { k: x.r.k, w: x.r.w.map(v => ({ ...v, l: v.l.map(([n, c]) => [TN[n] || '台', c]) })) }; const E = { ...x, rule, w: un2(a[0]), h: a.slice(1, 5).map(un2), f: a.slice(5, 9).map(un2), d: un2(a[9]), m: a.slice(10).map(s => s ? s.split(',').map(v => ({ t: v[0], i: un2(v.slice(1)) })) : []) };
  return [E.w, ...E.h, ...E.f, E.d].every(l => l.every(i => i >= 0 && i < N)) ? E : null; } catch { return null; } };
