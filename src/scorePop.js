/* 點名牌看本場正負點數。局中只讀已結束各局的分數差，不拿牌面或回放。 */
const SCORE_WIND = '東南西北';
const SCORE_COL = ['#ffd24a', '#64b8ff', '#ff94bd', '#86e0b4'];

export function fmtScore(n) {
  const v = Number.isFinite(+n) ? Math.trunc(+n) : 0;
  return (v > 0 ? '+' : '') + v;
}
export function scoreTone(n) {
  const v = Number.isFinite(+n) ? Math.trunc(+n) : 0;
  return v > 0 ? 'pos' : v < 0 ? 'neg' : 'zero';
}
export function clampPop(x, y, pw, ph, W, H, pad = 8) {
  const maxX = Math.max(pad, (W || 0) - (pw || 0) - pad);
  const maxY = Math.max(pad, (H || 0) - (ph || 0) - pad);
  return [Math.min(maxX, Math.max(pad, x)), Math.min(maxY, Math.max(pad, y))];
}
export function popAnchor(seatBox, pw, ph, W, H, pad = 8) {
  const cx = ((seatBox?.l || 0) + (seatBox?.r || 0)) / 2;
  const below = (seatBox?.b || 0) + 8;
  const above = (seatBox?.t || 0) - (ph || 0) - 8;
  let x = cx - (pw || 0) / 2;
  let y = below;
  if (y + (ph || 0) > (H || 0) - pad && above >= pad) y = above;
  return clampPop(x, y, pw, ph, W, H, pad);
}

function roundRows(hist) {
  const rounds = Array.isArray(hist?.rounds) ? hist.rounds : [];
  return rounds.filter(r => r && r.done !== false && !r.aborted).map(r => ({
    i: r.i | 0,
    deltas: Array.isArray(r.deltas) ? r.deltas.slice(0, 4) : [0, 0, 0, 0]
  }));
}

export function seatScoreModel(seat, G, hist, E, name) {
  const s = seat | 0;
  const live = G?.m && Array.isArray(G.m.sc) ? G.m.sc[s] : null;
  const stored = Array.isArray(hist?.scores) ? hist.scores[s] : 0;
  const score = Number.isFinite(live) ? live : (stored || 0);
  const statsSrc = Array.isArray(hist?.stats) ? hist.stats[s] : null;
  const dealer = typeof dealerBadgeOn === 'function' ? dealerBadgeOn(G, E, s) : !!(G?.m && G.m.dl === s);
  const rounds = roundRows(hist);
  return {
    seat: s,
    name: name || hist?.names?.[s] || G?.names?.[s] || (SCORE_WIND[s] + '家'),
    wind: SCORE_WIND[s] || '',
    dealer,
    score,
    win: statsSrc?.win | 0,
    zimo: statsSrc?.zimo | 0,
    fang: statsSrc?.fang | 0,
    rounds,
    pending: !rounds.length
  };
}

export function scorePopHtml(model, escFn) {
  const esc = typeof escFn === 'function' ? escFn : (s => String(s ?? ''));
  const tone = scoreTone(model.score);
  const rounds = model.pending
    ? '<p class="spempty">本場尚未結算</p>'
    : `<ol class="sprounds">${model.rounds.map(r => {
        const d = r.deltas[model.seat] | 0;
        return `<li><span>第 ${r.i} 局</span><b class="${scoreTone(d)}">${fmtScore(d)}</b></li>`;
      }).join('')}</ol>`;
  return `<header><i class="spav" style="--c:${SCORE_COL[model.seat] || SCORE_COL[0]}">${esc([...String(model.name)][0] || model.wind)}</i><div><b>${esc(model.name)}</b><span>${esc(model.wind)}家${model.dealer ? ' · 莊' : ''}</span></div></header>
<p class="splab">本場正負點數</p>
<p class="spscore ${tone}">${fmtScore(model.score)}</p>
<p class="spstats"><span>胡 <b>${model.win}</b></span><span>自摸 <b>${model.zimo}</b></span><span>放槍 <b>${model.fang}</b></span></p>
${rounds}`;
}

let scorePopSeat = -1;

function scorePopOpen() { return scorePopSeat >= 0; }

function closeScorePop() {
  scorePopSeat = -1;
  const pop = typeof $ === 'function' ? $('scorepop') : document.getElementById('scorepop');
  const bg = typeof $ === 'function' ? $('scorepopbg') : document.getElementById('scorepopbg');
  if (pop) { pop.hidden = true; pop.replaceChildren(); }
  if (bg) bg.hidden = true;
}

function placeScorePop() {
  if (!scorePopOpen()) return;
  const pop = document.getElementById('scorepop');
  const seatEl = document.getElementById('seat' + scorePopSeat);
  if (!pop || pop.hidden || !seatEl || seatEl.hidden) { closeScorePop(); return; }
  const box = typeof stageRect === 'function' ? stageRect(seatEl) : (() => {
    const r = seatEl.getBoundingClientRect();
    return { l: r.left, t: r.top, r: r.right, b: r.bottom };
  })();
  const pw = pop.offsetWidth || 220, ph = pop.offsetHeight || 180;
  const sw = typeof W === 'number' ? W : (document.getElementById('stage')?.clientWidth || innerWidth);
  const sh = typeof H === 'number' ? H : (document.getElementById('stage')?.clientHeight || innerHeight);
  const [x, y] = popAnchor(box, pw, ph, sw, sh, 8);
  pop.style.left = x + 'px';
  pop.style.top = y + 'px';
}

function paintScorePop() {
  if (!scorePopOpen() || !table) { closeScorePop(); return; }
  const pop = document.getElementById('scorepop');
  const bg = document.getElementById('scorepopbg');
  if (!pop) return;
  const G = table.G, seat = scorePopSeat, id = G?.seats?.[seat];
  const plate = document.getElementById('seat' + seat)?.querySelector('.n')?.textContent?.trim();
  let name = plate && plate !== '沒人' ? plate : '';
  if (!name && id) {
    if ((typeof isAuto === 'function' && isAuto(id)) || G.ap?.[seat]) name = '託管中';
    else if (typeof isBot === 'function' && isBot(id)) name = G.personas?.[seat] || G.names?.[seat] || ('電腦' + String(id)[3]);
    else if (id === table.me) name = table.name;
    else name = (G.names?.[seat] && G.names[seat] !== '代打中') ? G.names[seat] : (SCORE_WIND[seat] + '家');
  }
  if (!name) name = SCORE_WIND[seat] + '家';
  const model = seatScoreModel(seat, G, table.hist, table.E, name);
  pop.innerHTML = scorePopHtml(model, typeof esc === 'function' ? esc : undefined);
  pop.hidden = false;
  if (bg) bg.hidden = false;
  pop.dataset.seat = String(seat);
  placeScorePop();
}

function toggleScorePop(seat) {
  if (!table || table.G?.ph === 0) return;
  if (scorePopSeat === seat) { closeScorePop(); return; }
  scorePopSeat = seat | 0;
  paintScorePop();
}

function bindScorePop() {
  if (bindScorePop.done) return;
  bindScorePop.done = true;
  for (let i = 0; i < 4; i++) {
    const el = document.getElementById('seat' + i);
    if (!el) continue;
    el.setAttribute('role', 'button');
    el.setAttribute('tabindex', '0');
    el.setAttribute('aria-label', '查看本場正負點數');
    const open = e => {
      if (e.target.closest?.('.kick')) return;
      e.preventDefault();
      e.stopPropagation();
      toggleScorePop(i);
    };
    el.addEventListener('pointerdown', e => { e.stopPropagation(); });
    el.addEventListener('click', open);
    el.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleScorePop(i); }
    });
  }
  const bg = document.getElementById('scorepopbg');
  if (bg) bg.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); closeScorePop(); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && scorePopOpen()) { e.preventDefault(); closeScorePop(); } });
}

function hudScorePop() {
  if (!table || table.G?.ph === 0 || document.getElementById('seats')?.hidden) { if (scorePopOpen()) closeScorePop(); return; }
  if (document.getElementById('sum') && !document.getElementById('sum').hidden) { if (scorePopOpen()) closeScorePop(); return; }
  if (scorePopOpen()) paintScorePop();
}
