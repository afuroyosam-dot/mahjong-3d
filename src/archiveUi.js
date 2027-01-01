/* 房間結束後的牌桌紀錄與洗牌回放。局中不向伺服器要未結束的回放。 */
const HIST_N = 144, HIST_POS = 100, HIST_QUAT = 32767;
const WINDN = '東南西北';
const TILE_TXT = [...'一二三四五六七八九'].map(c => c + '萬')
  .concat([...'一二三四五六七八九'].map(c => c + '筒'))
  .concat([...'一二三四五六七八九'].map(c => c + '條'))
  .concat([...'東南西北中發白'], [...'春夏秋冬梅蘭竹菊']);
const SEAT_COL = ['#ffd24a', '#64b8ff', '#ff94bd', '#86e0b4'];

let sumOpen = false, sumTab = 'rec', sumRound = 0, sumArchive = null, sumReplay = null;
let sumPlay = false, sumSpeed = 1, sumT = 0, sumFaces = true, sumSeat = -1, sumRaf = 0, sumLast = 0;
let sumFrames = [], sumAsk = '';

function unpackReplayFrames(packed) {
  if (!packed?.blob) return [];
  const bin = atob(packed.blob);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const q = new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
  const n = packed.n | 0, out = [];
  for (let i = 0; i < n; i++) {
    out.push({ t: packed.meta[i][0], ph: packed.meta[i][1], q: q.subarray(i * HIST_N * 7, (i + 1) * HIST_N * 7) });
  }
  return out;
}
function replayPoseAt(frames, t) {
  if (!frames.length) return null;
  if (t <= frames[0].t) return frames[0];
  if (t >= frames[frames.length - 1].t) return frames[frames.length - 1];
  let i = 1; while (i < frames.length && frames[i].t < t) i++;
  const a = frames[i - 1], b = frames[i], u = (t - a.t) / Math.max(1, b.t - a.t);
  return { t, ph: u < .5 ? a.ph : b.ph, a, b, u };
}
function tilePose(frame, i, out) {
  const o = i * 7;
  if (!frame.a) {
    for (let k = 0; k < 7; k++) out[k] = frame.q[o + k] / (k < 3 ? HIST_POS : HIST_QUAT);
    return out;
  }
  const u = frame.u, A = frame.a.q, B = frame.b.q;
  out[0] = (A[o] + (B[o] - A[o]) * u) / HIST_POS;
  out[1] = (A[o + 1] + (B[o + 1] - A[o + 1]) * u) / HIST_POS;
  out[2] = (A[o + 2] + (B[o + 2] - A[o + 2]) * u) / HIST_POS;
  let ax = A[o + 3] / HIST_QUAT, ay = A[o + 4] / HIST_QUAT, az = A[o + 5] / HIST_QUAT, aw = A[o + 6] / HIST_QUAT;
  let bx = B[o + 3] / HIST_QUAT, by = B[o + 4] / HIST_QUAT, bz = B[o + 5] / HIST_QUAT, bw = B[o + 6] / HIST_QUAT;
  let d = ax * bx + ay * by + az * bz + aw * bw, s = 1;
  if (d < 0) { d = -d; s = -1; }
  let uu = 1 - u, vv = u;
  if (d < .9995) { const ang = Math.acos(Math.min(1, d)), k = Math.sin(ang) || 1; uu = Math.sin((1 - u) * ang) / k; vv = Math.sin(u * ang) / k; }
  let x = ax * uu + bx * vv * s, y = ay * uu + by * vv * s, z = az * uu + bz * vv * s, w = aw * uu + bw * vv * s;
  const l = Math.hypot(x, y, z, w) || 1;
  out[3] = x / l; out[4] = y / l; out[5] = z / l; out[6] = w / l;
  return out;
}
function upYq(p) { return 1 - 2 * (p[3] * p[3] + p[5] * p[5]); }
function yawOf(p) { return Math.atan2(2 * (p[6] * p[4] + p[3] * p[5]), 1 - 2 * (p[3] * p[3] + p[4] * p[4])); }

function outcomeText(r) {
  if (!r) return '';
  if (r.outcome === 'draw') return '流局';
  if (r.outcome === 'zimo') return '自摸';
  if (r.outcome === 'multi') return '一炮多響';
  if (r.outcome === 'abort') return '中止';
  return '胡牌';
}
function tileIcons(kinds) {
  return (kinds || []).map(k => typeof ico === 'function' ? ico(k) : `<i>${TILE_TXT[k] || ''}</i>`).join('');
}

async function loadArchive() {
  const code = table?.code;
  if (!code) return null;
  try {
    const net = window.claude?.table;
    net?.send({ k: 'arch' });
    const data = await (net?.fetchArchive ? net.fetchArchive(code) : fetch('/api/archive/' + code).then(r => r.json()));
    if (data?.ok) sumArchive = data;
  } catch {}
  return sumArchive;
}
async function loadReplay(n) {
  const code = table?.code;
  if (!code || !n) return null;
  try {
    const net = window.claude?.table;
    net?.send({ k: 'replay', r: n });
    const data = await (net?.fetchReplay ? net.fetchReplay(code, n) : fetch('/api/archive/' + code + '/replay/' + n).then(r => r.json()));
    if (data?.ok && data.replay) {
      sumReplay = data.replay;
      sumFrames = unpackReplayFrames(data.replay.packed);
      sumT = 0; sumPlay = true; sumLast = performance.now();
    } else {
      sumReplay = null; sumFrames = [];
    }
  } catch { sumReplay = null; sumFrames = []; }
  return sumReplay;
}

function standingsHtml(arch) {
  const rows = (arch?.standings || []).map(x => `<tr><td>${x.rank}</td><td>${esc(x.name || WINDN[x.seat] + '家')}</td><td><b>${x.score}</b></td><td>${x.win}</td><td>${x.zimo}</td><td>${x.fang}</td></tr>`).join('');
  return `<table class="sumtab"><thead><tr><th>名次</th><th>玩家</th><th>總分</th><th>胡</th><th>自摸</th><th>放槍</th></tr></thead><tbody>${rows || '<tr><td colspan="6">還沒有完成的牌局</td></tr>'}</tbody></table>`;
}
function roundListHtml(arch) {
  const rounds = arch?.rounds || [];
  if (!rounds.length) return '<p class="sumempty">還沒有完成的牌局。</p>';
  return rounds.map(r => {
    const names = r.names || [];
    const win = (r.winners || []).map(w => `${esc(w.name || names[w.seat] || '')} ${w.from < 0 ? '自摸' : '胡'}`).join('、') || outcomeText(r);
    const deltas = (r.deltas || []).map((d, s) => `<span class="${d < 0 ? 'neg' : ''}">${esc(names[s] || WINDN[s]) } ${d > 0 ? '+' : ''}${d}</span>`).join('');
    const detail = (r.winners || []).map(w => `<div class="sumwin"><b>${esc(w.name)}</b> ${w.from < 0 ? '自摸' : '胡 ' + esc(w.fromName)} ${tileIcons([w.tile])}<div class="sumtiles">${tileIcons(w.hand)}</div><div class="sumtiles">${(w.melds || []).map(m => tileIcons(m.k)).join(' ')}</div><div class="sumtiles">${tileIcons(w.flowers)}</div><p>${(w.tai || []).map(t => `<span>${esc(t[0])} <b>${t[1]}</b></span>`).join('')}${w.dt ? `<span>莊家 <b>${w.dt}</b></span>` : ''}　${w.n} 台</p></div>`).join('') || '<p>流局，不計輸贏。</p>';
    return `<article class="sumround"><header><b>第 ${r.i} 局</b> ${WINDN[r.wind] || ''}風圈 ${WINDN[r.dealer] || ''}家莊　${outcomeText(r)}　${win}<div class="sumdelta">${deltas}</div></header>${detail}<button type="button" class="tile sumgoreplay" data-r="${r.i}">看這局洗牌回放</button></article>`;
  }).join('');
}

function drawReplayCanvas() {
  const cv = $('sumcv'); if (!cv) return;
  const W = Math.max(160, cv.clientWidth || cv.parentElement.clientWidth);
  const H = Math.max(120, cv.clientHeight || cv.parentElement.clientHeight);
  if (cv.width !== W * 2 || cv.height !== H * 2) { cv.width = W * 2; cv.height = H * 2; }
  const g = cv.getContext('2d');
  g.setTransform(2, 0, 0, 2, 0, 0);
  g.fillStyle = '#6e1a28'; g.fillRect(0, 0, W, H);
  const pad = 8, side = Math.max(80, Math.min(W, H) - pad * 2), ox = (W - side) / 2, oy = (H - side) / 2;
  g.fillStyle = '#8a2233'; g.fillRect(ox, oy, side, side);
  g.strokeStyle = '#5b1521'; g.lineWidth = 6; g.strokeRect(ox, oy, side, side);
  const frame = replayPoseAt(sumFrames, sumT);
  if (!frame) { g.fillStyle = '#ffe3d6'; g.font = '700 16px sans-serif'; g.fillText(sumAsk || '這一局還沒有回放', ox + 16, oy + 28); return; }
  const scale = side / 76, cx = ox + side / 2, cy = oy + side / 2;
  const kinds = sumReplay?.kinds || [];
  const hi = new Set();
  if (sumSeat >= 0) {
    const ids = (sumReplay.hands?.[sumSeat]?.length ? sumReplay.hands[sumSeat] : sumReplay.dealt?.[sumSeat]) || [];
    ids.forEach(i => hi.add(i));
  }
  const pose = [0, 0, 0, 0, 0, 0, 1];
  const order = [];
  for (let i = 0; i < HIST_N; i++) { tilePose(frame, i, pose); order.push([pose[1], i, pose.slice()]); }
  order.sort((a, b) => a[0] - b[0]);
  for (const [, i, p] of order) {
    const x = cx + p[0] * scale, y = cy + p[2] * scale;
    const face = sumFaces || upYq(p) > -0.2;
    g.save(); g.translate(x, y); g.rotate(yawOf(p));
    const tw = 2.7 * scale, tl = 3.6 * scale;
    g.fillStyle = face ? '#fbf3df' : '#1c8a62';
    g.strokeStyle = hi.has(i) ? '#ffd86b' : '#3a0f1a';
    g.lineWidth = hi.has(i) ? 2.4 : 1;
    g.beginPath(); g.roundRect(-tw / 2, -tl / 2, tw, tl, 2); g.fill(); g.stroke();
    if (face && kinds[i] >= 0) {
      g.fillStyle = '#3a0f1a'; g.font = `700 ${Math.max(7, scale * 1.5)}px sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(TILE_TXT[kinds[i]] || '', 0, 0);
    }
    g.restore();
  }
  const ph = frame.ph, label = ph === 2 ? '洗牌' : ph === 3 ? '收牌墩' : (ph === 11 || ph === 12) ? '抓牌' : '回放';
  g.fillStyle = '#fff6e6'; g.font = '700 13px sans-serif'; g.textAlign = 'left';
  g.fillText(label, ox + 8, oy + 16);
}

function paintScrub() {
  const sc = $('sumscrub'); if (!sc) return;
  const end = sumFrames.length ? sumFrames[sumFrames.length - 1].t : 0;
  sc.max = String(Math.max(1, end));
  sc.value = String(Math.min(end, sumT));
  const marks = sumReplay?.marks || {};
  const box = $('summarks');
  if (box) {
    const pct = t => end ? (t / end * 100) : 0;
    box.innerHTML = `<i style="left:${pct(marks.wash || 0)}%">洗牌</i><i style="left:${pct(marks.gather < 0 ? end * .55 : marks.gather)}%">收牌墩</i><i style="left:${pct(marks.deal < 0 ? end * .82 : marks.deal)}%">抓牌</i>`;
  }
  if ($('sumplay')) $('sumplay').textContent = sumPlay ? '暫停' : '播放';
}

function tickReplay(now) {
  if (!sumOpen || sumTab !== 'rep') { sumRaf = 0; return; }
  if (sumPlay && sumFrames.length) {
    const dt = Math.min(80, now - (sumLast || now));
    sumT += dt * sumSpeed;
    const end = sumFrames[sumFrames.length - 1].t;
    if (sumT >= end) { sumT = end; sumPlay = false; }
  }
  sumLast = now;
  drawReplayCanvas(); paintScrub();
  sumRaf = requestAnimationFrame(tickReplay);
}

function paintSummary() {
  const box = $('sum'); if (!box) return;
  box.hidden = !sumOpen;
  if (!sumOpen) { if (sumRaf) cancelAnimationFrame(sumRaf); sumRaf = 0; return; }
  const arch = sumArchive;
  $('sumrec').hidden = sumTab !== 'rec';
  $('sumrep').hidden = sumTab !== 'rep';
  $('sumtabrec').setAttribute('aria-pressed', sumTab === 'rec' ? 'true' : 'false');
  $('sumtabrep').setAttribute('aria-pressed', sumTab === 'rep' ? 'true' : 'false');
  if (sumTab === 'rec') {
    $('sumstand').innerHTML = standingsHtml(arch);
    $('sumrounds').innerHTML = roundListHtml(arch);
    $('sumrounds').querySelectorAll('.sumgoreplay').forEach(b => b.onclick = () => openSummary('rep', +b.dataset.r));
  } else {
    const ready = arch?.ready || [];
    $('sumpick').innerHTML = ready.map(n => `<button type="button" class="chip" data-r="${n}" aria-pressed="${n === sumRound}">第 ${n} 局</button>`).join('') || '<span>還沒有可回放的牌局</span>';
    $('sumpick').querySelectorAll('[data-r]').forEach(b => b.onclick = () => openSummary('rep', +b.dataset.r));
    $('sumface').textContent = sumFaces ? '全開牌面' : '還原蓋牌';
    $('sumface').setAttribute('aria-pressed', sumFaces ? 'true' : 'false');
    for (const b of $('sumspd').querySelectorAll('[data-s]')) b.setAttribute('aria-pressed', +b.dataset.s === sumSpeed ? 'true' : 'false');
    $('sumseat').value = String(sumSeat);
    drawReplayCanvas(); paintScrub();
    if (!sumRaf) sumRaf = requestAnimationFrame(tickReplay);
  }
}

async function openSummary(tab, round) {
  sumOpen = true; sumTab = tab || 'rec';
  await loadArchive();
  const ready = sumArchive?.ready || [];
  if (tab === 'rep' || round) {
    sumRound = round || sumRound || ready[ready.length - 1] || 0;
    if (sumRound) await loadReplay(sumRound);
    else { sumReplay = null; sumFrames = []; sumAsk = '這一局還沒結束，不能看回放'; }
  }
  paintSummary();
}
function closeSummary() {
  sumOpen = false; sumPlay = false;
  if (sumRaf) cancelAnimationFrame(sumRaf); sumRaf = 0;
  paintSummary();
}
function maybeShowRoomEnd() {
  const ended = !!(table?.G?.roomEnded || table?.hist?.ended);
  const btn = $('endroom');
  if (btn) btn.hidden = !(table && table.G && (table.G.host === table.me || table.G.owner === table.me) && !ended && table.G.ph !== 0);
  const recb = $('openrec');
  if (recb) recb.hidden = !(table?.hist?.ready?.length);
  if (ended) {
    const res = $('res'); if (res) res.hidden = true;
    if (!sumOpen && !maybeShowRoomEnd.seen) { maybeShowRoomEnd.seen = true; openSummary('rec'); }
  }
  if (!ended) maybeShowRoomEnd.seen = false;
}
function bindSummaryUi() {
  if (!$('sum') || bindSummaryUi.done) return;
  bindSummaryUi.done = true;
  $('sumtabrec').onclick = () => { sumTab = 'rec'; paintSummary(); };
  $('sumtabrep').onclick = () => openSummary('rep', sumRound);
  $('sumclose').onclick = () => {
    if (table?.G?.roomEnded) { closeSummary(); exit(); }
    else closeSummary();
  };
  $('sumstay').onclick = () => closeSummary();
  $('sumplay').onclick = () => { sumPlay = !sumPlay; sumLast = performance.now(); if (sumT >= (sumFrames.at(-1)?.t || 0)) sumT = 0; };
  $('sumface').onclick = () => { sumFaces = !sumFaces; paintSummary(); };
  $('sumscrub').oninput = () => { sumT = +$('sumscrub').value; sumPlay = false; drawReplayCanvas(); paintScrub(); };
  $('sumspd').onclick = e => { const b = e.target.closest('[data-s]'); if (!b) return; sumSpeed = +b.dataset.s; paintSummary(); };
  $('sumseat').onchange = () => { sumSeat = +$('sumseat').value; drawReplayCanvas(); };
  $('openrec').onclick = () => openSummary('rec');
  $('endroom').onclick = () => { $('endask').hidden = false; };
  $('endstay').onclick = () => { $('endask').hidden = true; };
  $('endgo').onclick = () => { $('endask').hidden = true; window.claude?.table?.send({ k: 'endroom' }); };
  window.claude?.table?.onArch?.(m => {
    if (m.t === 'arch' && m.ok !== false) { sumArchive = m.rounds ? m : (m.archive || sumArchive); if (sumOpen) paintSummary(); }
    if (m.t === 'replay' && m.replay) { sumReplay = m.replay; sumFrames = unpackReplayFrames(m.replay.packed); if (sumOpen) paintSummary(); }
  });
}
