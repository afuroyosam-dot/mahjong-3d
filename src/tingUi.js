/* 本機聽牌提示與自動等胡：只畫在自己的畫面上，不送任何網路訊息。 */
let tingAutoWait = false, tingSession = false, tingMeldN = -1, tingPanelOpen = true, tingHintKey = '', tingArmQ = -1, tingArmAt = 0, tingPassQ = -1, tingDiscardQ = -1, tingNoticeKey = '';
let tingLive = { hint: false, tenpai: false, waits: [], discardMap: {}, selected: null };

function tingLocalReady() {
  if (tingPreview) return !!(table && table.G && table.G.seats[mySeat()] === table.me);
  const t = table, G = t?.G, E = t?.E, me = mySeat();
  return !!(t && G && E && !E.r && G.ph === PH.play && G.seats[me] === t.me);
}
function tingOwnHand() {
  const E = table?.E, me = mySeat();
  return (E?.h?.[me] || []).filter(id => { const k = tingKindOf(id); return k >= 0 && k < 34; });
}
function tingOwnMelds() { return table?.E?.m?.[mySeat()] || []; }
function tingSelectedKind() {
  if (typeof sel !== 'number' || sel < 0) return -1;
  if (typeof hidKind === 'function') { const k = hidKind(sel); return k < 34 ? k : -1; }
  const inst = instOf.get(sel); return inst !== undefined && kindAt[inst] >= 0 && kindAt[inst] < 34 ? kindAt[inst] : -1;
}
let tingPreview = null;
function tingAnalyze() {
  const empty = { hint: false, tenpai: false, waits: [], discardMap: {}, selected: null, standing: false, myTurn: false };
  if (tingPreview) {
    const hand = tingPreview.hand || [], melds = tingPreview.melds || [], pub = tingPreview.publicCounts || Array(34).fill(0);
    const seen = addCounts(tingCounts(hand), pub);
    const myTurn = !!tingPreview.myTurn, n = standingTileCount(hand, melds);
    const discardMap = myTurn && n === 17 ? findDiscardToTing(hand, melds, pub) : {};
    const hint = myTurn && n === 17 && Object.keys(discardMap).length > 0;
    const standing = n === 16;
    const waitKinds = standing ? findTenpaiWaits(hand, melds) : [];
    const waits = waitsWithRemaining(waitKinds, seen);
    const tenpai = standing && waitKinds.length > 0;
    const sk = tingPreview.selectedKind ?? -1;
    const selected = hint && sk >= 0 && discardMap[sk] ? { discardKind: sk, ...discardMap[sk] } : null;
    return { hint, tenpai, waits, discardMap, selected, standing, myTurn, n };
  }
  if (!tingLocalReady()) return empty;
  const E = table.E, me = mySeat(), hand = tingOwnHand(), melds = tingOwnMelds();
  const seen = localSeenCounts(E, me), pub = publicSeenCounts(E, me);
  const myTurn = E.s === 'act' && E.t === me;
  const n = standingTileCount(hand, melds);
  const discardMap = myTurn && n === 17 ? findDiscardToTing(hand, melds, pub) : {};
  if (E.nd >= 0) delete discardMap[E.nd];
  const hint = myTurn && n === 17 && Object.keys(discardMap).length > 0;
  const standing = n === 16;
  const waitKinds = standing ? findTenpaiWaits(hand, melds) : [];
  const waits = waitsWithRemaining(waitKinds, seen);
  const tenpai = standing && waitKinds.length > 0;
  const sk = tingSelectedKind();
  const selected = hint && sk >= 0 && discardMap[sk] ? { discardKind: sk, ...discardMap[sk] } : null;
  return { hint, tenpai, waits, discardMap, selected, standing, myTurn, n };
}
function tingRoundOver() {
  if (tingPreview) return false;
  return !table || table.G?.ph !== PH.play || !!table.E?.r;
}
function updateTingSession(info) {
  const E = table?.E, me = mySeat(), melds = (E?.m?.[me] || []).length;
  if (tingRoundOver() || !tingLocalReady()) {
    tingSession = false; tingAutoWait = false; tingMeldN = -1; return;
  }
  if (tingMeldN < 0) tingMeldN = melds;
  if (melds !== tingMeldN) { tingSession = false; tingAutoWait = false; tingMeldN = melds; }
  if (info.tenpai) { tingSession = true; tingMeldN = melds; return; }
  if (info.standing && !info.tenpai) { tingSession = false; tingAutoWait = false; return; }
  if (tingSession && E.t === me && (E.s === 'act' || E.s === 'hua')) return;
  if (tingSession && (E.s === 'claim' || E.s === 'rob' || E.s === 'draw')) return;
}
function tingEnsureDom() {
  if (!$('tingui') || !$('tingdock')) {
    if (!$('tingui')) {
      const ui = document.createElement('div'); ui.id = 'tingui'; ui.hidden = true;
      ui.innerHTML = '<button type="button" class="tile" id="tingbtn" hidden>聽</button><div id="tingpanel" hidden></div><p id="tingpill" role="status" hidden></p><div id="tingmarks" aria-hidden="true"></div>';
      $('room').append(ui);
    }
    if (!$('tingdock')) {
      const dock = document.createElement('div'); dock.id = 'tingdock'; dock.hidden = true;
      dock.innerHTML = '<div id="tingwait" role="status"></div>';
      $('room').append(dock);
    }
  }
  if ($('tingbtn') && !$('tingbtn').dataset.bound) {
    $('tingbtn').dataset.bound = '1';
    $('tingbtn').onclick = () => { audio(); tingPanelOpen = !tingPanelOpen; hudTing(); };
  }
  const bindWait = id => {
    const sw = $(id); if (!sw || sw.dataset.bound) return;
    sw.dataset.bound = '1';
    sw.onclick = () => {
      audio();
      if (!tingSession && !tingLive.tenpai) return;
      tingAutoWait = !tingAutoWait;
      tingArmQ = -1; tingArmAt = 0;
      hudTing();
    };
  };
  bindWait('autowait');
  bindWait('autowaitSet');
}
function hudTing() {
  tingEnsureDom();
  const ui = $('tingui'), dock = $('tingdock'), btn = $('tingbtn'), panel = $('tingpanel'), pill = $('tingpill');
  if (!ui || !dock) return;
  const G = table?.G, play = !!(tingPreview || (G && (G.ph === PH.play || G.ph === PH.deal)));
  const info = tingAnalyze();
  tingLive = info;
  updateTingSession(info);
  tingAutoWait = nextAutoWaitOn(tingAutoWait, tingSession, tingRoundOver());
  const showUi = play && tingLocalReady();
  ui.hidden = !showUi || (!info.hint && !info.selected);
  dock.hidden = !showUi || tingRoundOver() || !(info.tenpai || (tingSession && info.myTurn));
  const waitOn = showUi && !tingRoundOver();
  if (info.tenpai && tingNoticeKey !== String(table?.E?.q || 'p')) {
    tingNoticeKey = String(table?.E?.q || 'p');
    if (typeof popAct === 'function') popAct(mySeat(), '聽！');
  }
  if (!info.tenpai) tingNoticeKey = '';
  if (btn) {
    btn.hidden = !info.hint;
    btn.setAttribute('aria-pressed', info.hint && tingPanelOpen ? 'true' : 'false');
    btn.textContent = '聽';
  }
  if (panel) {
    const rows = info.hint && tingPanelOpen ? discardTingEntries(info.discardMap) : [];
    panel.hidden = !rows.length;
    const key = rows.map(r => r.discardKind + ':' + r.totalRemaining + ':' + r.waits.map(w => w.kind + '.' + w.remaining).join(',')).join('|');
    if (panel.dataset.k !== key) {
      panel.dataset.k = key;
      panel.replaceChildren(...rows.map(r => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'tingrow'; b.dataset.k = String(r.discardKind);
        b.innerHTML = `<b>打 ${tingTileName(r.discardKind)}</b><span>聽 ${r.waits.map(w => tingTileName(w.kind)).join('、')}</span><em>共 ${r.totalRemaining} 張</em>`;
        b.onclick = () => { audio(); tingSelectKind(r.discardKind); };
        return b;
      }));
    }
  }
  if (pill) {
    if (info.selected) { pill.hidden = false; pill.textContent = formatDiscardTingHint(info.selected.discardKind, info.selected); }
    else pill.hidden = true;
  }
  const waitEl = $('tingwait');
  if (waitEl) waitEl.textContent = info.tenpai ? formatTenpaiSummary(info.waits) : '';
  for (const id of ['autowait', 'autowaitSet']) {
    const sw = $(id); if (!sw) continue;
    sw.hidden = !waitOn;
    sw.setAttribute('aria-pressed', tingAutoWait ? 'true' : 'false');
    sw.title = tingAutoWait ? '自動等胡已開啟' : '聽牌時自動打出摸牌';
    if (!sw.querySelector('.awsw')) sw.innerHTML = '<span class="awlab">自動等胡</span><span class="awsw" aria-hidden="true"><i></i></span><span class="awst">OFF</span>';
    const st = sw.querySelector('.awst'); if (st) st.textContent = tingAutoWait ? 'ON' : 'OFF';
  }
  if (info.hint && tingHintKey !== String(table.E.q)) tingHintKey = String(table.E.q);
  if (!info.hint) tingHintKey = '';
  if (typeof placeSortBtn === 'function') placeSortBtn();
  if (typeof placeSeats === 'function' && table) placeSeats();
  placeTingHud();
  paintTingMarks();
  highlightTingWin();
}
function tingBox(el) {
  if (!el || el.hidden) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return null;
  return { l: r.left, t: r.top, r: r.right, b: r.bottom };
}
function tingHits(a, b) {
  return a && b && !(a.r <= b.l + 2 || a.l >= b.r - 2 || a.b <= b.t + 2 || a.t >= b.b - 2);
}
function placeTingHud() {
  const dock = $('tingdock');
  if (dock && !dock.hidden) {
    dock.style.top = 'auto'; dock.style.right = ''; dock.style.bottom = '';
    const blockers = ['bar', 'seat0', 'seat1', 'seat2', 'seat3', 'tingbtn', 'tingpanel']
      .map(id => tingBox($(id))).filter(Boolean);
    for (let n = 0; n < 12; n++) {
      const box = tingBox(dock); if (!box) break;
      const hit = blockers.find(b => tingHits(box, b));
      if (!hit) break;
      const curB = parseFloat(dock.style.bottom || getComputedStyle(dock).bottom) || 118;
      const curR = parseFloat(dock.style.right || getComputedStyle(dock).right) || 8;
      const bar = tingBox($('bar'));
      dock.style.bottom = (curB + 10) + 'px';
      dock.style.top = 'auto';
      const after = tingBox(dock);
      if (bar && after && after.t < bar.b + 6) {
        dock.style.bottom = curB + 'px';
        dock.style.right = (curR + 10) + 'px';
      }
    }
  }
  const panel = $('tingpanel');
  if (panel && !panel.hidden) {
    panel.style.top = ''; panel.style.bottom = ''; panel.style.left = '';
    const blockerIds = ['playauto', 'sortb', 'tingbtn', 'bar', 'seat0', 'seat1', 'seat2', 'seat3'];
    for (let n = 0; n < 10; n++) {
      const box = tingBox(panel); if (!box) break;
      const hitId = blockerIds.find(id => tingHits(box, tingBox($(id))));
      if (!hitId) break;
      if (document.body.classList.contains('land')) {
        if (hitId === 'playauto' && typeof stageRect === 'function') {
          panel.style.left = (stageRect($('playauto')).r + 8) + 'px';
        } else {
          const cur = parseFloat(panel.style.left || getComputedStyle(panel).left) || 8;
          panel.style.left = (cur + 12) + 'px';
        }
      } else {
        const cur = parseFloat(panel.style.bottom || getComputedStyle(panel).bottom) || 260;
        panel.style.bottom = (cur + 8) + 'px';
      }
    }
  }
}
function tingSelectKind(kind) {
  const me = mySeat(), hid = table?.view?.hid?.[me] || [], h = table?.view?.h?.[me] || [];
  for (let i = 0; i < hid.length; i++) if (tingKindOf(h[i]) === kind) { sel = hid[i]; break; }
  hudTing();
}
function paintTingMarks() {
  const box = $('tingmarks'); if (!box) return;
  const info = tingLive, E = table?.E, me = mySeat();
  if (!info.hint || !E || typeof cam === 'undefined' || !cam) { box.replaceChildren(); return; }
  const hid = table.view?.hid?.[me] || [], h = table.view?.h?.[me] || [], marks = [];
  for (let n = 0; n < hid.length; n++) {
    const k = tingKindOf(h[n]); if (!info.discardMap[k]) continue;
    const inst = instOf.get(hid[n]); if (inst === undefined) continue;
    const x = visPos[inst * 3] || shown[inst * 7], y = (visPos[inst * 3 + 1] || shown[inst * 7 + 1]) + 2.6, z = visPos[inst * 3 + 2] || shown[inst * 7 + 2];
    const v = new THREE.Vector3(x, y, z).project(cam);
    const sx = (v.x + 1) / 2 * W, sy = (1 - v.y) / 2 * H;
    const d = document.createElement('i');
    d.className = 'tingdot' + (info.selected && info.selected.discardKind === k ? ' on' : '');
    d.style.transform = `translate(-50%,-50%) translate(${sx}px,${sy}px)`;
    marks.push(d);
  }
  box.replaceChildren(...marks);
}
function highlightTingWin() {
  const acts = $('acts'); if (!acts) return;
  const info = tingLive, E = table?.E;
  let o = null; try { o = tingLocalReady() ? options(E, mySeat()) : null; } catch { o = null; }
  const win = !!(o && o.hu && (tingAutoWait || info.tenpai || info.hint));
  for (const b of acts.querySelectorAll('button')) {
    const isHu = b.classList.contains('big');
    b.classList.toggle('tingwin', win && isHu);
  }
}
function tickTing(now) {
  if (!$('tingui')) tingEnsureDom();
  paintTingMarks();
  if (tingPreview) { hudTing(); return; }
  if (!tingLocalReady()) { tingArmQ = -1; return; }
  const E = table.E, me = mySeat();
  const info = tingAnalyze();
  tingLive = info;
  updateTingSession(info);
  tingAutoWait = nextAutoWaitOn(tingAutoWait, tingSession, tingRoundOver());
  if (!tingAutoWait || !tingSession) { tingArmQ = -1; return; }
  let o = null; try { o = options(E, me); } catch { o = null; }
  const decision = autoWaitDecision({
    on: true, phase: E.s, options: o || {}, myTurn: E.s === 'act' && E.t === me,
    isFlower: E.s === 'hua'
  });
  if (!decision) return;
  if (decision.type === 'hu') {
    highlightTingWin();
    if (tingDiscardQ === E.q) return;
    if (tingArmQ !== E.q) { tingArmQ = E.q; tingArmAt = now + 400; return; }
    if (now < tingArmAt) return;
    tingDiscardQ = E.q;
    send1('hu');
    return;
  }
  if (decision.type === 'stop') { highlightTingWin(); tingArmQ = -1; return; }
  if (decision.type === 'flower') return;
  if (decision.type === 'pass') {
    if (tingPassQ === E.q) return;
    tingPassQ = E.q; send1('pass');
    return;
  }
  if (decision.type === 'discard-drawn') {
    if (drag) { tingArmAt = now + 400; return; }
    if (tingArmQ !== E.q) { tingArmQ = E.q; tingArmAt = now + 400; tingDiscardQ = -1; return; }
    if (now < tingArmAt || tingDiscardQ === E.q) return;
    const id = drawnHid();
    if (id < 0) return;
    tingDiscardQ = E.q;
    send1('d', id);
  }
}
function setTingPreview(p) {
  tingPreview = p || null;
  if (!tingPreview) { tingSession = false; tingAutoWait = false; tingMeldN = -1; tingArmQ = -1; }
  if (typeof hudTing === 'function') hudTing();
}
function tingDebugState() {
  const info = tingAnalyze();
  return {
    hint: info.hint, tenpai: info.tenpai,     autoWait: tingAutoWait, session: tingSession,
    waits: info.waits, discardMap: info.discardMap, selected: info.selected,
    dockHidden: !!$('tingdock')?.hidden, hintHidden: !!$('tingbtn')?.hidden,
    pill: $('tingpill')?.hidden ? '' : ($('tingpill')?.textContent || ''),
    waitText: $('tingwait')?.textContent || '',
    switchText: ($('autowait')?.textContent || '') + ($('autowait')?.hidden ? '' : '')
  };
}
