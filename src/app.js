{
const $ = i => document.getElementById(i), WIND = '東南西北', COL = ['#ffd24a', '#64b8ff', '#ff94bd', '#86e0b4'];
const ease = t => t < .5 ? 4*t*t*t : 1 - Math.pow(-2*t+2, 3)/2;
const N = 144, WD = 18.3, WS = -9.8, TH = 2.0, HALF = 35, DOWN = [0, 0, 1, 0];
const slerp = (a, b, t) => { let d = a[0]*b[0]+a[1]*b[1]+a[2]*b[2]+a[3]*b[3], s = 1; if (d < 0) { d = -d; s = -1; } d = Math.min(1, d); let u = 1-t, v = t; if (d < .9995) { const o = Math.acos(d), k = Math.sin(o) || 1; u = Math.sin((1-t)*o)/k; v = Math.sin(t*o)/k; } const r = [0,1,2,3].map(i => a[i]*u + b[i]*v*s), l = Math.hypot(...r); return r.map(x => x/l); };
const qy = a => [0, Math.sin(a/2), 0, Math.cos(a/2)];
const qmul = (a, b) => [a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1], a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0], a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3], a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]];
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const num = (v, a, b) => Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : 0;
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };
const nick = v => String(v || '').replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e]/g, '').trim().slice(0, 10) || '牌友';

/* ---------- 狀態 ---------- */
let R, THREE, sim, lobby = null, table = null; // table：目前這桌
let target = freshLayout();            // 伺服器送來或練習用的牌位
const shown = target.slice();          // 畫面上的牌位（平滑後）
let posePrev = null, poseNext = null, poseAt = 0, poseSpan = 56, poseSeq = -1;
const poseById = new Map();
const POSE_RING = 18, poseRing = Array.from({ length: POSE_RING }, () => new Float32Array(N * 7)), poseStamp = new Float64Array(POSE_RING);
let poseHead = 0, poseCount = 0, poseDelay = 64, poseArrAt = 0, poseGapN = 0, poseGapI = 0, poseBin = 0, poseSlotIds = new Uint16Array(N);
const poseGaps = new Float32Array(16);
let pred = null, predOn = false, predHide = new Uint8Array(N), predSeeded = false;
let washView = null, washOn = false, washMeta = { seed: 1, gen: 0, auto: 0, synced: 0 }, washLastSend = 0, washPrev = [0, 0, 0, 0], washStartGen = -1;
const washFaceHold = new Int8Array(N);
const washKind = new Int16Array(N).fill(-1);
let washFlip = makeWashFlipAnim();
let washLastRev = [];
let washServerTick = 0;
const washInterp = makeWashInterp();
const washTiles = Array.from({ length: N }, () => ({ x: 0, z: 0, yaw: 0, up: 0, id: 0 }));
const washInst = new Int16Array(N).fill(-1);
let washRollbackWork = 0;
let callClock = makeCalloutClock();
const isMobile = () => matchMedia('(pointer:coarse)').matches || Math.min(innerWidth, innerHeight) <= 540;
const washReach = () => !!(prac || (table && hot(table.G.ph)));
const handLim = () => washReach() ? HALF - 0.4 : 33.5;
let tool = 0, sound = true, topView = false, nb = null, mix = 0;
const N0 = window.MJ_SELF_HOSTED ? Math.floor(Date.now()/100) : 0;
const mine = { hands: [0, 0], fl: [N0, 0], sl: [N0, 0, 0], pt: [N0, 0], ab: [N0, -1], act: [N0] };
let viewTiles = [], idAt = new Int32Array(N), kindAt = new Int16Array(N).fill(-1), instOf = new Map();
let gatherAnim = null, tilesReady = false;
const isBot = id => typeof id === 'string' && /^bot\d$/.test(id);
const isAuto = id => typeof id === 'string' && /^ap\d$/.test(id);
const isCpu = id => isBot(id) || isAuto(id);
// 等人 → 清桌 → 搓風牌 → 排列 → 抓位 → 掀開 → 入座 → 蓋牌 → 洗牌 → 砌牌 → 完成
const PH = { look: 0, turn: 1, wash: 2, build: 3, done: 4, clear: 5, stir: 6, line: 7, pick: 8, open: 9, seated: 10, dice: 11, deal: 12, play: 13, end: 14 };
const STIR = 5, hot = p => p === PH.wash || p === PH.stir, BTN = [PH.look, PH.seated, PH.wash, PH.end];
/* 房間規則：桌主在等人時設定。f 是開關的位元，順序不可改（之後存檔與伺服器共用） */
const RULE = { q: [[1, '一圈'], [2, '兩圈'], [4, '一將'], [8, '兩將']], b: [[30, '30'], [50, '50'], [100, '100'], [200, '200'], [300, '300'], [500, '500']], t: [[10, '10'], [20, '20'], [50, '50'], [100, '100']], s: [[3, '3 秒'], [6, '6 秒'], [12, '12 秒'], [24, '24 秒']] };
const RNAME = { q: '一場', b: '底', t: '台', s: '時限' };
// [位元, 名稱, 白話說明]；連莊拉莊（2）和過水（4）是固定規則，不放進選項
const FLAGS = [[0, '一炮多響', '幾家同時胡都算'], [1, '見花見字', '有花、有風刻就算台'], [3, '流局連莊', '沒人胡，莊家續莊'], [5, '槓後多留牌', '每槓一次，少摸一張'], [6, '花胡', '八仙過海、七搶一'], [7, '獨聽算台', '只聽一種牌 +1 台'], [8, '槓牌算台', '明槓 +1、暗槓 +2 台'], [9, '無字無花', '都沒有反而 +2 台']];
const RDEF = { q: 1, b: 100, t: 20, s: 12, f: 0b0011111101 };
const cleanRule = x => { const o = {}; for (const k in RULE) o[k] = RULE[k].some(v => v[0] === x?.[k]) ? x[k] : RDEF[k]; o.f = (Number.isInteger(x?.f) ? x.f & 1023 : RDEF.f) | 0b10100; if (o.f & 2) o.f &= ~512; return o; };
const myRule = () => { try { return cleanRule(JSON.parse(store('mj-rule'))); } catch { return { ...RDEF }; } };
const newGame = () => ({ rule: myRule(), ph: 0, k: 1, seats: [0, 0, 0, 0], st: [0, 0, 0], h: 0, pk: [-1, -1, -1, -1], sr: 0, m: 0, e: 0, dc: 0 });

/* ---------- 連線 ---------- */
const solo = () => { let me = {}; return { solo: true, presence: async p => { me = { ...me, ...p }; }, leave: async () => {}, onPeers: () => () => {},
  peers: () => [{ peer: 'me', sameTab: true, kind: 'viewer', presence: me }] }; };
let settled = false, kickNotice = '';
const netReady = (async () => {
  try { const r = window.claude?.use ? await window.claude.use('room') : null; if (r) { lobby = r; r.onPeers(list => { lobby._tables = list; drawLobby(list); }, () => { lobby = null; drawLobby(); }); r.onConnection(drawLobby, () => {}); } } catch { lobby = null; }
  drawLobby(null, true); return lobby;
})();
const tableCode = c => String(c || '').replace(/^table-/, '');
function drawLobby(_, end) {
  if (end) settled = true;
  const list = new Map();
  const src = Array.isArray(_) ? _ : (lobby?._tables || []);
  for (const t of src) { const c = tableCode(t?.c); if (t && /^\d{4}$/.test(c)) list.set(c, { ...t, c }); }
  if (lobby && Array.isArray(lobby._tables)) for (const t of lobby._tables) { const c = tableCode(t?.c); if (t && /^\d{4}$/.test(c)) list.set(c, { ...t, c }); }
  $('tables').replaceChildren(...[...list.values()].slice(0, 12).map(t => {
    const li = document.createElement('li'), b = document.createElement('button');
    const a = document.createElement('b'), s = document.createElement('span'), n = document.createElement('span');
    a.textContent = t.c; s.textContent = nick(t.n) + ' 的桌'; n.textContent = `${num(t.q, 0, 4)}/4 ${t.p ? '進行中' : '等人'}`;
    b.append(a, s, n); b.onclick = () => enter(t.c, false); li.append(b); return li;
  }));
  $('net').textContent = kickNotice || (lobby ? (list.size ? '點一桌直接入座。' : '目前沒有開著的桌。開一桌，把桌號給朋友。')
    : settled ? '這裡連不上多人連線，可以先開單人桌試洗。' : '連線中…');
  paintRejoin();
}
const SESSION_TTL = 24 * 60 * 60 * 1000;
function readPlaySession() {
  try {
    const s = window.claude?.session?.() || JSON.parse(localStorage.getItem('mj-session') || 'null');
    if (s && /^\d{4}$/.test(String(s.roomCode || '')) && s.playerToken && Date.now() - (s.savedAt || 0) < SESSION_TTL) return s;
  } catch {}
  return null;
}
function clearPlaySession() { try { window.claude?.clearSession?.(); localStorage.removeItem('mj-session'); localStorage.removeItem('mj-room'); } catch {} }
function paintRejoin() {
  const btn = $('rejoin'); if (!btn) return;
  const s = readPlaySession();
  if (!s || table) { btn.hidden = true; return; }
  btn.hidden = false;
  btn.textContent = `回到牌局（桌號 ${s.roomCode}）`;
}

async function enter(code, create) {
  if (table || enter.busy) return; enter.busy = true;
  code = tableCode(code);
  const name = nick($('name').value); store('mj-name', name);
  window.__mjName = name;
  window.__mjVoice = voiceMode;
  $('open').disabled = $('join').disabled = true;
  await Promise.race([netReady, new Promise(r => setTimeout(r, 6000))]);
  const net0 = window.claude?.table;
  net0?.onState(st => { if (table) applyState(st); else enter.pending = st; });
  net0?.onPose(buf => { if (table) applyPose(buf); });
  net0?.onWash(m => { if (table) applyWashNet(m); });
  net0?.onReject(m => { if (table) { table.note = m.why || '這個動作不行'; table.noteT = performance.now(); hud(); } });
  net0?.onKick(m => kickedOut(m?.why || '你已被房主移出牌桌'));
  net0?.onRtc(m => micSys?.onNet(m));
  let room = null, note = '';
  if (lobby) try { note = ''; room = await lobby.join('table-' + code); } catch (e) { note = e?.code === 'not_permitted' ? '你沒有連線權限，先開單人桌。' : '連不上那一桌，先開單人桌。'; }
  else note = '沒有多人連線，這是單人桌。';
  $('open').disabled = $('join').disabled = false; enter.busy = false;
  if (!room && !create && !enter.kept) { // 連不上就明說，不要假裝進了房
    $('net').textContent = lobby ? '連不上這一桌，請稍後再試。' : window.MJ_SELF_HOSTED ? '連不上伺服器，請檢查網路後再試一次。' : '這支手機連不上多人連線，進不了別人的桌。用公開連結開啟的人無法連線，要登入 Claude，並由桌主用帳號邀請。'; $('net').scrollIntoView({ block: 'nearest' }); return; }
  table = { code, room: room || solo(), name, G: newGame(), host: false, epoch: 0, seen: 0, t0: performance.now(), lost: performance.now(), rd: 0, note, noteT: performance.now(), me: window.claude?.me?.() || '' };
  if (!room) create = true;
  const kept = enter.kept; enter.kept = null;
  target = freshLayout(); nb = null; mix = 0; gatherAnim = null; tilesReady = false; instOf = new Map(); kindAt.fill(-1); poseCount = 0; poseHead = 0; poseArrAt = 0; poseBin = 0; poseGapN = 0; poseSeq = -1; predOn = false; predSeeded = false; predHide.fill(0); voiceReady = false; voicePrev = null; voiceQ.length = 0; phaseVoiceTrack.reset(); roomVoiceTrack.reset();
  queueRoomCues(roomVoiceTrack.enter(code, voiceMode === 'off' || !sound));
  table.unsub = () => {};
  const net = window.claude?.table;
  net?.onState(applyState);
  net?.onPose(applyPose);
  net?.onWash(applyWashNet);
  net?.onReject(m => { if (table) { table.note = m.why || '這個動作不行'; table.noteT = performance.now(); hud(); } });
  net?.onKick(m => kickedOut(m?.why || '你已被房主移出牌桌'));
  net?.onRtc(m => micSys?.onNet(m));
  net?.onArch?.(m => { if (m.t === 'arch' && m.rounds) sumArchive = m; if (m.t === 'replay' && m.replay) { sumReplay = m.replay; sumFrames = unpackReplayFrames(m.replay.packed); } if (typeof paintSummary === 'function') paintSummary(); });
  if (typeof bindSummaryUi === 'function') bindSummaryUi();
  if (typeof bindScorePop === 'function') bindScorePop();
  if (enter.pending) { const st = enter.pending; enter.pending = null; applyState(st); }
  say({ k: 'n', n: name });
  say({ k: 'voice', v: voiceMode });
  try { history.replaceState(null, '', '#table-' + code); } catch {}
  try { localStorage.setItem('mj-room', JSON.stringify({ code, name, token: window.claude?.token?.() || '', at: Date.now() })); } catch {}
  paintRejoin();
  $('lobby').hidden = $('top').hidden = true; $('room').hidden = false; $('rc').textContent = room ? code : '單人桌'; $('copy').disabled = !room; $('copy').firstChild.textContent = room ? '桌號 ' : '未連線 ';
  fit();
}
function applyState(st) {
  const t = table; if (!t || !st) return;
  const was = t.G.ph; t.me = st.me || t.me; t.G = st.g || t.G; t.view = st.view; t.hash = st.hash; t.proof = st.proof; t.bh = st.bh; t.hh = st.hh;
  t.E = inflateView(st.view, t.G.rule);
  t.decisionTimer = st.decisionTimer || null;
  t.washTimer = st.washTimer || null;
  t.hist = st.hist || t.hist; t.roomEnded = !!st.roomEnded;
  if (st.playerToken) {
    try { localStorage.setItem('mj-session', JSON.stringify({ roomCode: t.code, playerToken: st.playerToken, seat: st.seat, nickname: t.name, savedAt: Date.now() })); } catch {}
  }
  if (st.ended || st.roomEnded) clearPlaySession();
  if (Number.isFinite(st.serverNow)) { t.serverNow = st.serverNow; t.serverAt = performance.now(); }
  if (st.wash) applyWashNet({ t: 'st', wash: st.wash });
  if (was !== t.G.ph) { phase(was); t.rd = 0; t.rdHold = 0; if (t.G.ph === PH.dice) { diceInterp?.clear(); diceShown = null; } }
  syncReady(t);
  if (autoActive()) { if (!t.autoT0) t.autoT0 = t.G.autoT0 || performance.now(); }
  else t.autoT0 = 0;
  if (st.tiles && !(st.g?.ph === PH.wash && washOn && washView)) applyTiles(st.tiles, st.g?.ph);
  if (st.dice) { t.G.dc = st.dice; if (typeof makeDiceInterp === 'function') { diceInterp ||= makeDiceInterp(); diceInterp.push(st.dice, performance.now()); } }
  else if (!st.dice && t.G.ph !== PH.dice) { diceInterp?.clear(); diceShown = null; }
  hud(); hearTable(); hearRoom(); micSys?.onTable(t.G, localSeat());
  if (typeof maybeShowRoomEnd === 'function') maybeShowRoomEnd();
}
function pushPoseSample() {
  const now = performance.now();
  if (poseArrAt) {
    poseGaps[poseGapI] = now - poseArrAt; poseGapI = (poseGapI + 1) % 16; poseGapN = Math.min(16, poseGapN + 1);
    let sum = 0, mx = 0; for (let i = 0; i < poseGapN; i++) { const g = poseGaps[i]; sum += g; if (g > mx) mx = g; }
    const avg = sum / poseGapN;
    const dealish = table && (table.G.ph === PH.deal || table.G.ph === PH.play || table.G.ph === PH.dice);
    const stirish = table && table.G.ph === PH.stir;
    poseDelay = dealish
      ? Math.max(86, Math.min(146, avg * 1.55 + Math.max(0, mx - avg) * 0.62))
      : stirish
        ? Math.max(28, Math.min(52, avg * 1.1 + Math.max(0, mx - avg) * 0.3))
        : Math.max(55, Math.min(92, avg * 1.35 + Math.max(0, mx - avg) * 0.45));
  }
  poseArrAt = now;
  poseRing[poseHead].set(target); poseStamp[poseHead] = now;
  poseHead = (poseHead + 1) % POSE_RING; if (poseCount < POSE_RING) poseCount++;
  posePrev = poseRing[(poseHead - Math.min(2, poseCount) + POSE_RING) % POSE_RING];
  poseNext = poseRing[(poseHead - 1 + POSE_RING) % POSE_RING];
  poseAt = now;
}
function slerpInto(A, B, o, t, out) {
  let ax = A[o+3], ay = A[o+4], az = A[o+5], aw = A[o+6], bx = B[o+3], by = B[o+4], bz = B[o+5], bw = B[o+6];
  let d = ax*bx + ay*by + az*bz + aw*bw, s = 1; if (d < 0) { d = -d; s = -1; }
  let u = 1 - t, v = t;
  if (d < .9995) { const ang = Math.acos(Math.min(1, d)), k = Math.sin(ang) || 1; u = Math.sin((1-t)*ang)/k; v = Math.sin(t*ang)/k; }
  let x = ax*u + bx*v*s, y = ay*u + by*v*s, z = az*u + bz*v*s, w = aw*u + bw*v*s, l = Math.hypot(x, y, z, w) || 1;
  out[o+3] = x/l; out[o+4] = y/l; out[o+5] = z/l; out[o+6] = w/l;
}
function sampleShown(now) {
  if (poseCount < 1) { shown.set(target); return; }
  const newest = (poseHead - 1 + POSE_RING) % POSE_RING, oldest = (poseHead - poseCount + POSE_RING) % POSE_RING;
  const dealish = table && (table.G.ph === PH.deal || table.G.ph === PH.play);
  const renderT = now - (dealish ? Math.max(poseDelay, 92) : poseDelay);
  if (poseCount === 1 || renderT <= poseStamp[oldest]) { shown.set(poseRing[poseCount === 1 ? newest : oldest]); return; }
  if (renderT >= poseStamp[newest]) {
    const prev = (poseHead - Math.min(2, poseCount) + POSE_RING) % POSE_RING;
    const extra = renderT - poseStamp[newest], span = Math.max(8, poseStamp[newest] - poseStamp[prev]);
    if (poseCount >= 2 && extra < 48) {
      const u = 1 + extra / span, A = poseRing[prev], B = poseRing[newest];
      for (let i = 0; i < N; i++) {
        const o = i * 7, dx = B[o] - A[o], dy = B[o+1] - A[o+1], dz = B[o+2] - A[o+2];
        if (Math.hypot(dx, dy, dz) > 9) { shown.set(B.subarray(o, o+7), o); continue; }
        shown[o] = A[o] + dx * u; shown[o+1] = A[o+1] + dy * u; shown[o+2] = A[o+2] + dz * u;
        slerpInto(A, B, o, Math.min(1.12, u), shown);
      }
      return;
    }
    shown.set(poseRing[newest]); return;
  }
  let a = oldest;
  for (let n = 0; n < poseCount - 1; n++) {
    const b = (a + 1) % POSE_RING;
    if (renderT >= poseStamp[a] && renderT <= poseStamp[b]) {
      const u = (renderT - poseStamp[a]) / Math.max(1, poseStamp[b] - poseStamp[a]), A = poseRing[a], B = poseRing[b];
      for (let i = 0; i < N; i++) { const o = i * 7; shown[o] = A[o] + (B[o] - A[o]) * u; shown[o+1] = A[o+1] + (B[o+1] - A[o+1]) * u; shown[o+2] = A[o+2] + (B[o+2] - A[o+2]) * u; slerpInto(A, B, o, u, shown); }
      if (table && hot(table.G.ph)) glueWashY(shown, table.G.ph === PH.wash ? washView : null);
      return;
    }
    a = b;
  }
  shown.set(poseRing[newest]);
}
function applyPose(buf) {
  if (!table) return;
  const data = buf instanceof ArrayBuffer ? buf : buf?.buffer ? buf : null; if (!data) return;
  const f = decodePose(data instanceof ArrayBuffer ? new Uint8Array(data) : data); if (!f) return;
  poseBin++;
  if (f.key) {
    poseSeq = f.seq;
    for (let s = 0; s < f.slots.length; s++) poseSlotIds[s] = f.slots[s].id;
    applyTiles(f.slots, f.ph);
    if (f.ph === PH.wash && washView) bindWashPoseKinds(washView, f.slots, washKind);
    return;
  }
  if (poseSeq < 0 || ((f.seq - poseSeq) & 65535) !== 1) return; // 掉幀就等下一張關鍵幀，避免牌位錯亂
  poseSeq = f.seq;
  const gathering = f.ph === PH.build || (f.flags & 1);
  if (gathering) { if (!gatherAnim) startGatherAnim(); return; }
  for (const ch of f.changes) {
    const id = poseSlotIds[ch.slot]; if (!id) continue;
    let inst = instOf.get(id); if (inst === undefined) continue;
    if (ch.k !== undefined) kindAt[inst] = ch.k;
    else if (ch.c && !tileLooksFaceUp(inst) && !(table?.G.ph === PH.wash && washView?.face?.[inst] > 0)) kindAt[inst] = -1; // 正面朝上的牌即使差分收回也不准變白板
    idAt[inst] = id;
    if (ch.p) { target.set(ch.p, inst * 7); poseById.set(id, ch.p); }
    else if (poseById.has(id)) target.set(poseById.get(id), inst * 7);
  }
  if (!tilesReady) { shown.set(target); tilesReady = true; }
  for (const ch of f.changes) {
    const id = poseSlotIds[ch.slot]; if (!id) continue;
    const inst = instOf.get(id); if (inst === undefined) continue;
    if (ch.o) predHide[inst] = 1; else if (ch.p) predHide[inst] = 0;
  }
  syncPredAuth();
  if (table?.G.ph === PH.wash && washView) {
    const revealed = [];
    for (const ch of f.changes) {
      if (ch.k === undefined) continue;
      const id = poseSlotIds[ch.slot]; if (!id) continue;
      const p = ch.p || poseById.get(id);
      if (p) revealed.push({ k: ch.k, p });
    }
    bindWashPoseKinds(washView, revealed, washKind);
  }
  pushPoseSample();
}
function inflateView(v, rule) {
  if (!v || !v.h) return null;
  const E = { ...v, rule, w: Array(v.wlen || 0).fill(0), h: v.h, f: v.f, m: v.m, d: v.d, dw: Array.isArray(v.dw) ? v.dw : (v.d || []).map(() => 0), ms: Array.isArray(v.ms) ? v.ms : [0, 0, 0, 0] };
  if (v.head >= 0) E.w[0] = v.head;
  E.dr = v.dr; E.l = v.l; E.lf = v.lf;
  return E;
}
function tileLooksFaceUp(inst) {
  const o = inst * 7;
  const upS = 1 - 2 * (shown[o + 3] ** 2 + shown[o + 5] ** 2);
  const upT = 1 - 2 * (target[o + 3] ** 2 + target[o + 5] ** 2);
  const up = Math.max(upS, upT);
  if (kindAt[inst] >= 0) return up > -0.42;
  return up > -0.25;
}
function keepFaceKind(inst, k) {
  if (k !== undefined && k !== null && k >= 0) { kindAt[inst] = k; return; }
  if (tileLooksFaceUp(inst) && kindAt[inst] >= 0) return;
  kindAt[inst] = -1;
}
function applyTiles(tiles, ph) {
  if (!Array.isArray(tiles)) return;
  viewTiles = tiles;
  const gathering = ph === PH.build || tiles.some(x => x.g);
  if (gathering) {
    if (!gatherAnim) startGatherAnim();
    return;
  }
  if (gatherAnim) { if (gatherAnim.plan) snapGatherPose(gatherAnim.plan); gatherAnim = null; diceHold = 1; }
  const live = new Set(tiles.map(t => t.id));
  let remapped = 0;
  const keptKind = new Int16Array(N); keptKind.set(kindAt);
  for (const [id, inst] of [...instOf]) if (!live.has(id)) { instOf.delete(id); idAt[inst] = 0; if (!tileLooksFaceUp(inst)) kindAt[inst] = -1; remapped++; }
  const taken = new Set(instOf.values()), free = [];
  for (let i = 0; i < N; i++) if (!taken.has(i)) free.push(i);
  const fresh = tiles.filter(tile => !instOf.has(tile.id) && tile.p);
  const pairs = [];
  for (const tile of fresh) for (const inst of free) pairs.push([(shown[inst*7]-tile.p[0])**2 + (shown[inst*7+2]-tile.p[2])**2, tile.id, inst]);
  pairs.sort((a, b) => a[0] - b[0]);
  const claimed = new Set();
  for (const [, id, inst] of pairs) {
    if (instOf.has(id) || claimed.has(inst)) continue;
    instOf.set(id, inst); claimed.add(inst);
  }
  for (let i = free.length - 1; i >= 0; i--) if (claimed.has(free[i])) free.splice(i, 1);
  const rematch = [];
  for (const tile of tiles) {
    let inst = instOf.get(tile.id);
    if (tile.p && tilesReady && !poseById.has(tile.id)) { // 先前沒座標、現在回來了，依位置重接，避免對到別張牌
      if (inst !== undefined) { instOf.delete(tile.id); idAt[inst] = 0; if (!tileLooksFaceUp(inst)) kindAt[inst] = -1; }
      rematch.push(tile); continue;
    }
    if (inst === undefined) { inst = free.pop(); if (inst === undefined) continue; instOf.set(tile.id, inst); }
    idAt[inst] = tile.id; keepFaceKind(inst, tile.k ?? (tileLooksFaceUp(inst) ? keptKind[inst] : undefined));
    if (tile.p) { target.set(tile.p, inst * 7); poseById.set(tile.id, tile.p); }
    else if (poseById.has(tile.id)) target.set(poseById.get(tile.id), inst * 7);
    else if (tilesReady && shown[inst * 7 + 1] > 0) target.set(shown.subarray(inst * 7, inst * 7 + 7), inst * 7); // 換代號又暫無座標時，先留在原本桌上的位置
    else target[inst * 7 + 1] = -20;
  }
  if (rematch.length) {
    const held = new Map();
    for (const tile of tiles) if (!tile.p) { const inst = instOf.get(tile.id); if (inst !== undefined) held.set(inst, tile.id); }
    const taken = new Set(instOf.values()), pool = [];
    for (let i = 0; i < N; i++) if (!taken.has(i) || held.has(i)) pool.push(i);
    const pairs = [];
    for (const tile of rematch) for (const inst of pool) pairs.push([(shown[inst*7]-tile.p[0])**2 + (shown[inst*7+2]-tile.p[2])**2, tile.id, inst]);
    pairs.sort((a, b) => a[0] - b[0]);
    const claimed = new Set();
    for (const [, id, inst] of pairs) {
      if (instOf.has(id) || claimed.has(inst)) continue;
      const prevId = held.get(inst); if (prevId) instOf.delete(prevId);
      instOf.set(id, inst); claimed.add(inst);
    }
    const used = new Set(instOf.values());
    for (const tile of tiles) {
      if (tile.p || instOf.has(tile.id)) continue;
      let inst = -1; for (let i = 0; i < N; i++) if (!used.has(i)) { inst = i; break; }
      if (inst < 0) continue;
      instOf.set(tile.id, inst); used.add(inst);
    }
    for (const tile of rematch) {
      const inst = instOf.get(tile.id); if (inst === undefined) continue;
      idAt[inst] = tile.id; keepFaceKind(inst, tile.k ?? (tileLooksFaceUp(inst) ? keptKind[inst] : undefined)); target.set(tile.p, inst * 7); poseById.set(tile.id, tile.p);
    }
    for (const tile of tiles) {
      if (tile.p) continue;
      const inst = instOf.get(tile.id); if (inst === undefined) continue;
      idAt[inst] = tile.id; keepFaceKind(inst, tile.k ?? (tileLooksFaceUp(inst) ? keptKind[inst] : undefined));
      if (poseById.has(tile.id)) target.set(poseById.get(tile.id), inst * 7);
      else if (shown[inst * 7 + 1] > 0) target.set(shown.subarray(inst * 7, inst * 7 + 7), inst * 7);
    }
  }
  for (const id of [...poseById.keys()]) if (!live.has(id)) poseById.delete(id);
  predHide.fill(0);
  for (const tile of tiles) { const inst = instOf.get(tile.id); if (inst !== undefined) predHide[inst] = (tile.o || !tile.p) && !tileLooksFaceUp(inst) ? 1 : 0; }
  if (!tilesReady) { shown.set(target); tilesReady = true; }
  if (remapped > 8 && !(table && hot(table.G.ph)) && table?.G.ph !== PH.dice && table?.G.ph !== PH.deal) shown.set(target);
  if (table?.G.ph === PH.dice) shown.set(target);
  if (table && hot(table.G.ph) && table.G.ph !== PH.wash) glueWashY(shown, null);
  if (remapped > 8 && pred) { pred.load(shown); predSeeded = true; }
  syncPredAuth();
  pushPoseSample();
  if (ph === PH.wash && !nb) nb = neighbours(target);
  if (ph === PH.wash && washView) bindWashPoseKinds(washView, tiles, washKind);
}
function wallPoseOf(w) {
  if (typeof wallPose === 'function' && w && w.side != null && w.j != null) {
    const pose = wallPose(w.side, w.j, w.up);
    return [pose.p[0], pose.p[1], pose.p[2], pose.q];
  }
  return [w.u * w.c + WD * w.n, w.up ? TH * 1.5 : TH / 2, -w.u * w.n + WD * w.c, w.q];
}
function snapGatherPose(plan) {
  for (let i = 0; i < N; i++) {
    const w = plan[i]; if (!w) continue;
    const [x, y, z, q] = wallPoseOf(w);
    target.set([x, y, z, q[0], q[1], q[2], q[3]], i * 7);
  }
  shown.set(target);
}
function startGatherAnim() {
  stopPredict(true); stopWashLock();
  const P = target.slice(); gatherAnim = { t: 0, P, plan: wallPlan(P), done: 0 };
}
let diceHold = 0;
function syncPredAuth() {
  if (!pred || !predOn) return;
  pred.setAuth(target, predHide);
}
function localPalmHands() {
  const out = [0, 0];
  for (let i = 0; i < 2; i++) {
    const h = mine.hands[i];
    if (Array.isArray(h) && h[2] !== 1) out[i] = h;
  }
  return out;
}
function localAutoHands(now) {
  if (!autoActive() || !table) return [];
  if (!table.autoT0) table.autoT0 = table.G.autoT0 || now;
  if (table.G.ph === PH.wash) return washAutoHands(0, washMeta.seed, (washServerTick || 0) / 60);
  const seed = washSeed(table.G.autoT0 || table.autoT0, table.G.k, 0);
  const el = Math.max(0, (now - table.autoT0) / 1000);
  return autoHandsFor(false, 0, seed, el);
}
function washAutoMask() {
  if (washMeta.synced) return washMeta.auto ? 1 : 0;
  return autoActive() ? 1 : 0;
}
function startWashLock() {
  washView = makeWashView();
  washOn = true;
  washInterp.clear();
  washKind.fill(-1); washFlip = makeWashFlipAnim(); washLastRev = []; washServerTick = 0; washRollbackWork = 0;
  washStartGen = washMeta.gen | 0;
}
function stopWashLock() { washOn = false; washView = null; washStartGen = -1; washKind.fill(-1); washFlip = makeWashFlipAnim(); washLastRev = []; washServerTick = 0; washInterp.clear(); }
function applyWashNet(m) {
  if (!m) return;
  const w = m.wash || m;
  if (w.seed) washMeta.seed = w.seed >>> 0;
  if (w.gen != null) washMeta.gen = w.gen | 0;
  if (w.auto != null) { washMeta.auto = w.auto | 0; washMeta.synced = 1; }
  if (w.tick != null) washServerTick = Math.max(washServerTick, w.tick | 0);
  if (m.tick != null) washServerTick = Math.max(washServerTick, m.tick | 0);
  if (m.tk != null) washServerTick = Math.max(washServerTick, m.tk | 0);
  if (m.t === 'wp' && Array.isArray(m.p)) {
    if (!washOn || !washView) startWashLock();
    washInterp.push(m, performance.now());
    if (Array.isArray(m.rev)) { washLastRev = m.rev; bindWashReveal(washView, washLastRev, washKind); }
  }
  if (w.start && w.start.tiles && washStartGen !== ((w.start.gen ?? w.gen ?? washMeta.gen) | 0)) {
    washStartGen = (w.start.gen ?? w.gen ?? washMeta.gen) | 0;
  }
  if (washView && Array.isArray(w.rev)) { washLastRev = w.rev; bindWashReveal(washView, washLastRev, washKind); }
  if (washView && Array.isArray(m.rev) && m.rev !== w.rev) { washLastRev = m.rev; bindWashReveal(washView, washLastRev, washKind); }
}
function localWashInput() {
  const inp = emptyInput();
  const h0 = mine.hands[0], h1 = mine.hands[1];
  if (Array.isArray(h0)) {
    const vx = washPrev._x0 == null ? 0 : (h0[0] - washPrev._x0) * 60;
    const vz = washPrev._z0 == null ? 0 : (h0[1] - washPrev._z0) * 60;
    const q = quantizeHand(h0[0], h0[1], vx, vz);
    inp.active = 1; inp.x = q.x; inp.z = q.z; inp.vx = q.vx; inp.vz = q.vz;
    washPrev[0] = vx; washPrev[1] = vz;
    washPrev._x0 = h0[0]; washPrev._z0 = h0[1];
    if (h0[2] === 1) { inp.pinch = 1; inp.pid = 0; }
  } else { washPrev._x0 = washPrev._z0 = null; washPrev[0] = washPrev[1] = 0; }
  if (Array.isArray(h1)) {
    const vx = washPrev._x1 == null ? 0 : (h1[0] - washPrev._x1) * 60;
    const vz = washPrev._z1 == null ? 0 : (h1[1] - washPrev._z1) * 60;
    const q = quantizeHand(h1[0], h1[1], vx, vz);
    inp.active2 = 1; inp.x2 = q.x; inp.z2 = q.z; inp.vx2 = q.vx; inp.vz2 = q.vz;
    washPrev[2] = vx; washPrev[3] = vz;
    washPrev._x1 = h1[0]; washPrev._z1 = h1[1];
  } else { washPrev._x1 = washPrev._z1 = null; washPrev[2] = washPrev[3] = 0; }
  return inp;
}
function tickWash(now, dt) {
  if (!table || table.G.ph !== PH.wash || prac || gatherAnim || !tilesReady) {
    if (washOn) stopWashLock();
    return false;
  }
  if (!washOn || !washView) startWashLock();
  if (now - washLastSend > 32) {
    washLastSend = now;
    const inp = localWashInput();
    say({ k: 'wi', tick: washServerTick, active: inp.active, x: inp.x, z: inp.z, vx: inp.vx, vz: inp.vz, action: inp.action, h: mine.hands.some(Boolean) ? [...mine.hands] : 0 });
  }
  const sampled = washInterp.sample(now, washTiles);
  if (sampled) {
    for (let s = 0; s < N; s++) {
      const tile = sampled.tiles[s];
      const id = tile.id || (sampled.ids && sampled.ids[s]) || 0;
      let inst = id ? instOf.get(id) : undefined;
      if (inst !== undefined) washInst[s] = inst;
      inst = washInst[s];
      if (inst < 0) continue;
      writeWashViewPose(washView, inst, tile);
      washPoseToShown(tile, shown, inst * 7);
      if (tile.kind >= 0) { washKind[inst] = tile.kind; kindAt[inst] = tile.kind; }
      else if (tile.up && sampled.fk && sampled.fk[s] >= 0) { washKind[inst] = sampled.fk[s]; kindAt[inst] = sampled.fk[s]; }
    }
    if (sampled.rev && sampled.rev.length) { washLastRev = sampled.rev; bindWashReveal(washView, washLastRev, washKind); }
  }
  glueWashY(shown, washView);
  if (washLastRev.length) bindWashReveal(washView, washLastRev, washKind);
  syncWashFlipTargets(washFlip, washView, now);
  applyWashFlipVisual(shown, washView, washFlip, washKind, now);
  settleWashKinds(washView, washFlip, washKind, washLastRev);
  for (let i = 0; i < N; i++) {
    washView.P[i * 7] = shown[i * 7]; washView.P[i * 7 + 1] = shown[i * 7 + 1]; washView.P[i * 7 + 2] = shown[i * 7 + 2];
    const face = washView.face[i] > 0 ? 1 : -1;
    if (washFaceHold[i] === 0) washFaceHold[i] = face;
    else if (face !== washFaceHold[i]) washFaceHold[i] = face;
    const rk = washRenderKind(i, washView, washFlip, washKind, kindAt);
    if (rk >= 0) kindAt[i] = rk;
    else if (washView.face[i] > 0 && washKind[i] < 0 && washLastRev.length) bindWashReveal(washView, washLastRev, washKind);
    else if (washFlip.ang[i] >= Math.PI / 2 && washView.face[i] <= 0 && washFlip.t0[i] < 0) kindAt[i] = -1;
    if (washView.face[i] > 0 && washKind[i] >= 0) kindAt[i] = washKind[i];
  }
  void dt;
  return true;
}
function glueWashY(P, sim) {
  if (!P) return;
  for (let i = 0; i < N; i++) {
    const flipping = sim && sim.flipT && sim.flipT[i];
    const lifted = sim && sim.air && sim.air[i];
    if (!flipping && !lifted) P[i * 7 + 1] = TH / 2;
  }
}
function startPredict() {
  if (prac || !tilesReady) return;
  pred ||= makePredict();
  pred.load(shown);
  predSeeded = true; predOn = true;
  pred.setStir(table?.G.ph === PH.stir);
  pred.setStirWinds(stirWindInsts());
  pred.setConverge(false);
  syncPredAuth();
}
function stopPredict(snap) {
  if (pred && predOn && snap) {
    pred.setFinger(0); pred.setConverge(true);
    for (let n = 0; n < 10; n++) pred.step(1 / 60);
    pred.write(shown);
    shown.set(target);
  }
  predOn = false; predSeeded = false;
}
let stirSim = null, stirOn = false, stirAcc = 0, stirWindKey = '';
let stirWindCache = null, stirWindCacheKey = '';
function stirWindInsts() {
  const ids = table?.view?.windIds;
  const key = Array.isArray(ids) ? ids.join(',') : '';
  if (stirWindCache && stirWindCacheKey === key && stirWindCache.length === 4) return stirWindCache;
  const out = [];
  if (Array.isArray(ids)) for (const id of ids) { const inst = instOf.get(id); if (inst !== undefined) out.push(inst); }
  if (out.length === 4) { stirWindCache = out; stirWindCacheKey = key; return out; }
  const ranked = [];
  for (let i = 0; i < N; i++) ranked.push([Math.hypot(target[i * 7], target[i * 7 + 2]), i]);
  ranked.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  stirWindCache = ranked.slice(0, 4).map(x => x[1]);
  stirWindCacheKey = key;
  return stirWindCache;
}
function forceTileDown(P, i) {
  const o = i * 7, yaw = Math.atan2(2 * (P[o + 6] * P[o + 4] + P[o + 3] * P[o + 5]), 1 - 2 * (P[o + 3] ** 2 + P[o + 4] ** 2));
  const q = qmul(qy(yaw), DOWN);
  P[o + 1] = TH / 2; P[o + 3] = q[0]; P[o + 4] = q[1]; P[o + 5] = q[2]; P[o + 6] = q[3];
}
function startStirLock() {
  const winds = stirWindInsts();
  stirWindKey = winds.slice().sort((a, b) => a - b).join(',');
  stirSim = makeStirSim(winds);
  stirSim.loadPose(tilesReady ? target : shown);
  stirOn = true; stirAcc = 0;
}
function stopStirLock() { stirOn = false; stirSim = null; stirWindKey = ''; stirWindCache = null; stirWindCacheKey = ''; }
function tickStir(now, dt) {
  if (!table || table.G.ph !== PH.stir || prac || gatherAnim || !tilesReady) {
    if (stirOn) stopStirLock();
    return false;
  }
  if (!stirOn) startStirLock();
  sampleStirShown(now);
  pinStirShown();
  void dt;
  return true;
}
function sampleStirShown(now) {
  const winds = stirWindInsts();
  if (poseCount < 1) { shown.set(target); return; }
  const newest = (poseHead - 1 + POSE_RING) % POSE_RING;
  const src = poseRing[newest];
  shown.set(src);
  if (poseCount < 2) return;
  const prev = (poseHead - 2 + POSE_RING) % POSE_RING;
  const renderT = now - Math.min(poseDelay, 48);
  const span = Math.max(8, poseStamp[newest] - poseStamp[prev]);
  const u = Math.max(0, Math.min(1.08, (renderT - poseStamp[prev]) / span));
  const A = poseRing[prev], B = src;
  for (let k = 0; k < winds.length; k++) {
    const i = winds[k], o = i * 7;
    shown[o] = A[o] + (B[o] - A[o]) * u;
    shown[o + 1] = TH / 2;
    shown[o + 2] = A[o + 2] + (B[o + 2] - A[o + 2]) * u;
    slerpInto(A, B, o, Math.min(1, u), shown);
  }
}
function pinStirShown() {
  if (!table || table.G.ph !== PH.stir) return;
  const winds = stirWindInsts();
  for (let k = 0; k < winds.length; k++) forceTileDown(shown, winds[k]);
}
function tickPredict(now, dt) {
  if (predOn) stopPredict(false);
  void now; void dt;
  return false;
}
function exit(abandon) {
  if (!table) return; $('bye').hidden = true; if ($('kickask')) $('kickask').hidden = true; const t = table; table = null; ptr.clear(); t.unsub(); t.room.leave(!!abandon).catch(() => {});
  if (abandon || t.roomEnded || t.G?.ph === 0) clearPlaySession();
  lobby?.presence({ t: null }).catch(() => {});
  try { history.replaceState(null, '', location.pathname + location.search); } catch {}
  target = freshLayout(); simOn = false; rulesOpen = false; fxSeen = null; gatherAnim = null; tilesReady = false; instOf = new Map(); kindAt.fill(-1); predOn = false; predSeeded = false; if (prac) { prac = null; document.body.classList.remove('prac'); $('prac').hidden = true; } drag = peek = null; eKey = ''; handOrder = []; handManual = false; handRound = ''; handAutoSig = ''; diceInterp?.clear(); diceShown = null;   $('res').hidden = true; mine.hands = [0, 0]; voiceReady = false; voicePrev = null; voiceQ.length = 0; phaseVoiceTrack.reset(); roomVoiceTrack.reset(); stopVoice(true);
  if (typeof closeSummary === 'function') closeSummary();
  micSys?.leave();
  handBoostLock = 0; handULimLock = 0; handFitKey = ''; handVisU.clear(); handVisS.clear();
  $('lobby').hidden = $('top').hidden = false; $('room').hidden = true; fit(); drawLobby(); paintRejoin();
}
function kickedOut(why) {
  kickNotice = why || '你已被房主移出牌桌';
  clearPlaySession();
  if (!table) { drawLobby(); return; }
  $('bye').hidden = true; if ($('kickask')) $('kickask').hidden = true;
  const t = table; table = null; ptr.clear(); t.unsub?.();
  lobby?.presence({ t: null }).catch(() => {});
  try { history.replaceState(null, '', location.pathname + location.search); } catch {}
  target = freshLayout(); simOn = false; rulesOpen = false; fxSeen = null; gatherAnim = null; tilesReady = false; instOf = new Map(); kindAt.fill(-1); predOn = false; predSeeded = false; if (prac) { prac = null; document.body.classList.remove('prac'); $('prac').hidden = true; } drag = peek = null; eKey = ''; handOrder = []; handManual = false; handRound = ''; handAutoSig = ''; diceInterp?.clear(); diceShown = null; $('res').hidden = true; mine.hands = [0, 0]; voiceReady = false; voicePrev = null; voiceQ.length = 0; phaseVoiceTrack.reset(); stopVoice(true);
  roomVoiceTrack.reset();
  if (typeof closeSummary === 'function') closeSummary();
  micSys?.leave();
  handBoostLock = 0; handULimLock = 0; handFitKey = ''; handVisU.clear(); handVisS.clear();
  $('lobby').hidden = $('top').hidden = false; $('room').hidden = true; if ($('code')) $('code').value = ''; fit(); drawLobby(); paintRejoin();
}
const say = p => { const net = window.claude?.table; if (!table || !net) return; if (p.k) net.send(p); else if (p.h !== undefined) net.send({ k: 'h', h: p.h }); else if (p.n) net.send({ k: 'n', n: p.n }); else if (p.rd !== undefined) net.send({ k: 'rd', on: p.on ?? (p.rd ? 1 : 0) }); else if (p.fl) net.send({ k: 'fl', id: p.fl[1] }); else if (p.sl) net.send({ k: 'sl', x: p.sl[1], z: p.sl[2] }); else if (p.pt) net.send({ k: 'pt', w: p.pt[1] }); else if (p.ab) net.send({ k: 'ab', i: p.ab[1] }); else if (p.au !== undefined) net.send({ k: 'au', on: p.au }); else if (p.a) { const a = p.a; net.send({ k: 'a', q: a[1], a: a[2], v: a[3], x: a[4] }); } };
let readyTapT = 0;
function myReadyOn() {
  const t = table; if (!t) return false;
  const i = t.G.seats.indexOf(t.me);
  if (i >= 0 && Array.isArray(t.G.ready) && t.G.ready[i]) return true;
  return t.rd === t.G.k;
}
function syncReady(t) {
  if (!t) return;
  const G = t.G, i = G.seats.indexOf(t.me);
  if (i < 0 || !Array.isArray(G.ready)) return;
  const serverOn = !!G.ready[i], localOn = t.rd === G.k;
  if (t.rdHold && performance.now() - t.rdHold < 900) {
    if (serverOn === localOn) t.rdHold = 0;
    return;
  }
  t.rd = serverOn ? G.k : 0;
}
function pressReady() {
  const t = table; if (!t) return;
  const now = performance.now();
  if (now - readyTapT < 420) return;
  readyTapT = now;
  const on = myReadyOn() ? 0 : 1;
  t.rd = on ? t.G.k : 0;
  t.rdHold = now;
  say({ k: 'rd', on });
  hud();
}

/* 一桌只有一台裝置算物理（主機）；主機離開，下一位接著最後的牌位算 */
let simOn = false;
function takeOver() {
  const t = table; t.host = true; t.epoch = t.seen + 1; t.seen = t.epoch; simOn = false;
  t.hostName = t.name; t.goal = {}; t.loose = {}; pushGame(); say({ e: t.epoch });
}
function stepDown(extra) { table.host = false; simOn = false; say({ e: 0, g: null, s: null, ...extra }); lobby?.presence({ t: null }).catch(() => {}); }
function pushGame() {
  const t = table, G = t.G; say({ g: G });
  if (lobby && !t.room.solo) { const q = G.seats.filter(Boolean).length, sig = q + '|' + (G.ph > 0); if (sig !== t.ad) { t.ad = sig; lobby.presence({ t: { c: t.code, n: t.name, q, p: G.ph > 0 ? 1 : 0 } }).catch(() => {}); } }
}
let peers = [];
function sync() {
  const t = table; if (!t) return;
  hud();
}
function syncOld() {
  const t = table; if (!t) return;
  peers = t.room.peers().filter(p => p.kind === 'viewer' && (p.sameTab || p.presence?.n));
  const me = peers.find(p => p.sameTab); if (!me) return;
  t.me = me.peer;
  const claims = peers.filter(p => !p.sameTab && p.presence.e > 0 && p.presence.g).map(p => ({ e: +p.presence.e, id: p.peer, p }));
  if (t.host) claims.push({ e: t.epoch, id: t.me });
  claims.sort((a, b) => b.e - a.e || (a.id < b.id ? -1 : 1));
  const top = claims[0];
  if (top) {
    t.lost = performance.now(); t.seen = Math.max(t.seen, top.e);
    if (top.id !== t.me) {
      if (t.host) stepDown();
      const g = top.p.presence.g, s = top.p.presence.s; t.bh = top.p.presence.bh; t.hh = top.p.presence.hh;
      if (g && Array.isArray(g.seats) && Array.isArray(g.st)) { const was = t.G.ph; t.G = JSON.parse(JSON.stringify(g)); if (was !== g.ph) phase(was); const ek = g.e ? g.e.q + g.e.s + g.e.z : ''; if (ek !== eKey) { eKey = ek; t.E = g.e ? decE(g.e, cleanRule(g.rule)) : null; } }
      if (typeof s === 'string' && s !== t.lastS) { const P = unpack(s); if (P) { t.lastS = s; target = P; if (t.G.ph === PH.wash && !nb) nb = neighbours(P); } }
    }
  } else if (performance.now() - Math.max(t.lost, t.t0 + 1200) > 900 && !document.hidden) {
    const next = peers.filter(p => !p.presence.away).map(p => p.peer).sort()[0];
    if (next === t.me) takeOver();
  }
  if (t.host) referee();
  hud();
}
function referee() { // 主機：排座位、看大家準備好了沒
  const t = table, G = t.G, here = new Map(peers.map(p => [p.peer, p.presence])); let ch = false;
  G.seats.forEach((id, i) => { if (id && !isBot(id) && !here.has(id)) { const n = [1, 2, 3, 4].find(n => !G.seats.includes('bot' + n)); G.seats[i] = G.ph !== 0 ? 'bot' + n : 0; ch = true; } });
  for (const p of peers) {
    if (!G.seats.includes(p.peer) && !(G.ph >= PH.clear && G.ph <= PH.open)) { let f = G.seats.indexOf(0); if (f < 0 && G.ph === 0) f = G.seats.findLastIndex(isBot); if (f >= 0) { G.seats[f] = p.peer; ch = true; } } // 真人優先，補進電腦的位子
    const ab = p.sameTab ? mine.ab : p.presence.ab, seen = (t.abs ||= {}); if (!Array.isArray(ab)) continue;
    if (seen[p.peer] === undefined && !p.sameTab) seen[p.peer] = ab[0];
    if (ab[0] > (seen[p.peer] || 0)) { seen[p.peer] = ab[0]; if (G.ph === 0 && G.seats.includes(p.peer)) {
      if (ab[1] < 0) { const f = G.seats.indexOf(0), n = [1, 2, 3, 4].find(n => !G.seats.includes('bot' + n)); if (f >= 0 && n) { G.seats[f] = 'bot' + n; ch = true; } }
      else if (isBot(G.seats[ab[1]])) { G.seats[ab[1]] = 0; ch = true; } } }
  }
  const ids = G.seats.filter(Boolean);
  if (ids.some(id => !isBot(id)) && (G.ph !== 0 || ids.length === 4) && ids.every(id => rdOf(id) === G.k)) advance(); else if (ch) pushGame();
}
const rdOf = id => { const G = table.G, i = G.seats.indexOf(id); if (i >= 0 && Array.isArray(G.ready)) return G.ready[i] ? G.k : 0; return isBot(id) || G.ar?.includes(id) ? G.k : id === table.me ? table.rd : 0; };
function advance() {
  const G = table.G, was = G.ph; if (!BTN.includes(was) || !sim) return;
  startSim();
  if (was === 0) { G.ph = PH.clear; G.pk = [-1, -1, -1, -1]; G.sr = 0; sim.clearTable(); }
  else if (was === PH.seated) { G.ph = PH.turn; sim.turnOver(); }
  else if (was === 2) { stats(); G.ph = PH.build; sim.buildWalls(); }
  else nextHand();
  G.k++; pushGame(); phase(was); hud();
}
function startSim() { // 從目前牌位接手
  if (simOn || !sim) return; simOn = true; table.washT ||= performance.now(); sim.load(target.slice());
  for (const p of peers) seenActs[p.peer] = [p.presence.fl?.[0] || 0, p.presence.sl?.[0] || 0, 0, p.presence.pt?.[0] || 0, (p.sameTab ? mine.act : p.presence.a)?.[0] || 0];
  const G = table.G;
  ({ [PH.clear]: () => sim.clearTable(), [PH.stir]: () => sim.release(WINDS), [PH.line]: () => sim.lineUp(nextHuman(0)), [PH.pick]: () => sim.takeWinds(G.pk), [PH.open]: () => sim.openWinds(G.pk), [PH.seated]: () => sim.seatWinds(G.pk) })[G.ph]?.();
  if (P5(G.ph)) resumePlay();
  if (G.ph === PH.turn) sim.turnOver(); if (G.ph === PH.build) sim.buildWalls();
  if (G.ph === PH.wash) { nb ||= neighbours(target); sim.resume(G.st); }
}
function phase(was) { const p = table.G.ph; if (hot(p) && was !== p) { table.washT = performance.now(); table.autoT = 0; table.idle = {}; if (table.host) table.G.ar = []; if (p === PH.wash) startWashLock(); } else if (!hot(p) && table.host) table.G.ar = []; if (p === PH.wash && was !== p) { table.G.as = [1, 1, 1, 1]; table.autoT0 = table.G.autoT0 || performance.now(); startWashLock(); } if (p === PH.stir && was !== p) startStirLock(); if (!hot(p)) table.autoT0 = 0; if (!hot(p) && hot(was)) { stopPredict(true); stopWashLock(); stopStirLock(); } if (p !== PH.wash && washOn) stopWashLock(); if (p !== PH.stir && stirOn) stopStirLock(); if (p === PH.end && was !== p) { table.endT = performance.now(); resHide = false; } if (hot(p) && was !== p) { mine.hands = [0, 0]; drag = null; peek = null; } if (p !== PH.play) { sel = -1; if (!drag?.peek) drag = null; } if (p === PH.deal && was !== PH.deal) { handOrder = []; handManual = false; handRound = ''; handAutoSig = ''; } if (p !== PH.play && p !== PH.deal && p !== PH.end) { handOrder = []; handManual = false; handAutoSig = ''; } if (was === PH.build && p !== PH.build && gatherAnim) { if (gatherAnim.plan) snapGatherPose(gatherAnim.plan); gatherAnim = null; diceHold = 1; shown.set(target); } if (p === PH.wash && was !== PH.wash) { nb = was === PH.look ? null : neighbours(target); mix = 0; } if (!hot(p)) mine.hands = [0, 0]; }
function stats() { if (P5(table.G.ph)) { table.G.st = [0, sim.S.hits, 0]; table.G.h = sim.S.loud; return; } table.G.st = [Math.round(sim.S.secs*10)/10, sim.S.hits, sim.S.flips]; }

const seenActs = {};
function readHands() {
  const alive = new Set();
  for (const p of peers) {
    const seat = table.G.seats.indexOf(p.peer); if (seat < 0) continue;
    const pr = p.sameTab ? { h: mine.hands, fl: mine.fl, sl: mine.sl, pt: mine.pt } : p.presence, a = seenActs[p.peer] ||= [pr.fl?.[0] || 0, pr.sl?.[0] || 0, 0, pr.pt?.[0] || 0, (p.sameTab ? mine.act : p.presence.a)?.[0] || 0], G = table.G;
    if (pr.pt?.[0] > a[3]) { a[3] = pr.pt[0]; const w = num(pr.pt[1], 0, 3) | 0; if (G.ph === PH.pick && seat === picker(G) && !G.pk.includes(w)) { G.pk[seat] = w; table.pickT = performance.now(); sim.takeWinds(G.pk); pushGame(); } }
    const ac = p.sameTab ? mine.act : p.presence.a; if (Array.isArray(ac) && ac[0] > (a[4] ??= 0)) { a[4] = ac[0]; if (P5(G.ph)) command(seat, ac); }
    if (!hot(G.ph)) continue;
    (Array.isArray(pr.h) ? pr.h : []).slice(0, 2).forEach((h, i) => {
      if (!Array.isArray(h)) return; const k = p.peer + i, m = h[2] === 1 && G.ph === PH.wash ? 1 : 0, id = num(h[3], 0, 143) | 0;
      if (m === 1 && [...sim.hands].some(([q, o]) => q !== k && o.m === 1 && o.id === id)) return;
      alive.add(k); let o = sim.hands.get(k); if (!o || o.m !== m || o.id !== id) sim.hands.set(k, o = { m, id });
      o.tx = num(h[0], -handLim(), handLim()); o.tz = num(h[1], -handLim(), handLim());
    });
    if (pr.fl?.[0] > a[0]) { a[0] = pr.fl[0]; if (G.ph === PH.wash) sim.flip(num(pr.fl[1], 0, 143) | 0); }
    if (pr.sl?.[0] > a[1]) { a[1] = pr.sl[0]; if (G.ph === PH.wash && performance.now() - a[2] > 500) { a[2] = performance.now(); sim.slap(num(pr.sl[1], -handLim(), handLim()), num(pr.sl[2], -handLim(), handLim())); } }
  }
  hostAuto(performance.now(), alive);
  for (const k of sim.hands.keys()) if (!alive.has(k)) sim.hands.delete(k);
}

/* ---------- 自動洗牌：播放錄好的手勢。挑哪一段、從第幾秒開始，由上次的骰子點數決定，不用亂數 ---------- */
const SEG = 10, REC = 3, HZ = 20;
/* 還沒錄過的人與電腦用的內建動作：[左右, 離自己多遠] */
const MOVES = [t => [14*Math.cos(t*6.1) + 9*Math.sin(t*.9), 14*Math.sin(t*6.1) + 11*Math.cos(t*.7)], t => [25*Math.sin(t*1.1), 21*Math.sin(t*5.9) + 5], t => [22*Math.sin(t*3.7), 15*Math.sin(t*7.4) + 13*Math.cos(t*.8)], t => [22*Math.sin(t*.63) + 8*Math.cos(t*8), 20*Math.cos(t*.9) + 8*Math.sin(t*8)]];
const okRec = r => Array.isArray(r) && r.length === SEG*HZ;
function slots() { let a = []; try { a = JSON.parse(store('mj-recs')) || []; } catch {} return [0, 1, 2].map(i => okRec(a[i]) ? a[i] : null); } // 三格，沒錄的是 null
const recs = () => slots().filter(Boolean);
function autoAt(list, seat, dice, el) { // el：開始後幾秒；回傳兩隻手的 [左右, 遠近] 或 null
  if (el >= SEG*2) return null; const d = Array.isArray(dice) ? dice : [1, 2, 3], sum = d[0] + d[1] + d[2], n = list ? list.length : 0, k = el < SEG ? 0 : 1, off = (d[(seat+k) % 3]*1.63 + sum*.71 + seat*2.37 + k*3.1) % SEG, t = (el + off) % SEG;
  if (!n) { const [u, o] = MOVES[(sum + seat*3 + k*(1 + d[1] % 3)) % 4](el + off*3); return [[u, o], 0]; }
  const r = list[(sum + d[seat % 3] + k) % n], f = t*HZ, i = Math.floor(f) % r.length, a = r[i], b = r[(i+1) % r.length];
  return [0, 1].map(h => !a[h] ? 0 : !b[h] || i === r.length-1 ? a[h] : [a[h][0] + (b[h][0]-a[h][0])*(f-Math.floor(f)), a[h][1] + (b[h][1]-a[h][1])*(f-Math.floor(f))]);
}
const world = (s, [u, o]) => { const c = Math.cos(s*Math.PI/2), n = Math.sin(s*Math.PI/2), lim = handLim(); return [num(u*c + o*n, -lim, lim), num(-u*n + o*c, -lim, lim)].map(v => Math.round(v*50)/50); };
const mineOf = (s, x, z) => { const c = Math.cos(s*Math.PI/2), n = Math.sin(s*Math.PI/2); return [Math.round((x*c - z*n)*10)/10, Math.round((x*n + z*c)*10)/10]; };
let autoLive = false, prac = null; // prac：洗牌預設頁，只在自己的畫面

function washTick() { // 代搓改由伺服器驅動；離開洗牌／搓風就停
  const t = table; if (!t || !hot(t.G.ph) || t.G.seats[mySeat()] !== t.me) autoLive = false;
}
function hostAuto(now, alive) { // 電腦不再自動搓牌；代搓只在玩家按下「自動代搓」後由伺服器驅動
  const t = table; if (!t || !hot(t.G.ph)) { if (t) { t.bh = null; t.hh = null; } return; }
  void now; void alive;
}
const canAuto = () => table && hot(table.G.ph) && table.G.seats[mySeat()] === table.me;
const autoActive = () => { const as = table?.G?.as; return Array.isArray(as) ? as.some(Boolean) : !!as; };
$('autob').onclick = () => { audio(); if (!canAuto()) return; say({ au: autoActive() ? 0 : 1 }); };
function hudWash() {
  const on = canAuto(), n = recs().length, active = autoActive();
  $('auto').hidden = !on;
  if (on) { $('autob').setAttribute('aria-pressed', active); set($('autob'), active ? '停止代搓' : '自動代搓'); autoLive = active; }
  if (prac && table.G.ph !== 0) closePrac(); $('preset').hidden = table.G.ph !== 0 || !sim || !!prac; set($('preset').lastChild, n ? `已錄 ${n} 段` : '還沒錄');
}

/* 洗牌預設：自己練、錄、試播，不影響牌桌 */
let psim = null;
const pracLay = () => { const P = freshLayout(); for (let i = 0; i < N; i++) P.set(DOWN, i*7+3); return P; };
function openPrac() { psim ||= makeSim(R); const l = slots(), e = l.indexOf(null); prac = { P: pracLay(), at: e < 0 ? 0 : e, run: null, msg: '' }; psim.load(prac.P); psim.release(); psim.setEdgePush(true); mine.hands = [0, 0]; document.body.classList.add('prac'); hudPrac(); }
function closePrac() { prac = null; ptr.clear(); mine.hands = [0, 0]; hitSeen = 0; psim?.setEdgePush(false); document.body.classList.remove('prac'); $('prac').hidden = true; hud(); }
function pracRun(kind) { psim.load(pracLay()); psim.release(); ptr.clear(); mine.hands = [0, 0]; prac.msg = ''; prac.run = kind && { kind, t: performance.now() + (kind === 'rec' ? 3000 : 400), f: [] }; hudPrac(); }
function pracTick(now, dt) {
  const s = mySeat(), run = prac.run, el = run ? (now - run.t)/1000 : 0;
  if (run && el >= 0) {
    if (run.kind === 'play') { const r = slots()[prac.at]; if (!r || el >= SEG) { mine.hands = [0, 0]; prac.run = null; prac.msg = `洗勻度 ${Math.round(mixed(prac.P, run.nb)*100)}%`; } else mine.hands = r[Math.floor(el*HZ)].map(h => h ? [...world(s, h), 0] : 0); run.nb ||= neighbours(prac.P); }
    else while (prac.run && run.f.length < el*HZ) { run.f.push([0, 1].map(i => { const h = mine.hands[i]; return Array.isArray(h) ? mineOf(s, h[0], h[1]) : 0; })); if (run.f.length >= SEG*HZ) pracSave(run.f); }
  }
  for (const i of [0, 1]) { const h = mine.hands[i], k = 'me' + i; if (!Array.isArray(h)) { psim.hands.delete(k); continue; } let o = psim.hands.get(k); if (!o) psim.hands.set(k, o = { m: 0, id: 0 }); o.tx = h[0]; o.tz = h[1]; }
  psim.step(dt); psim.read(prac.P);
  [0, 1].forEach(i => { const h = mine.hands[i], m = handM[s*2+i]; if (!Array.isArray(h)) return; const k = m.userData.on ? 1-Math.exp(-dt*22) : 1; m.visible = true; m.rotation.y = s*Math.PI/2; m.position.set(m.position.x+(h[0]-m.position.x)*k, 3.4, m.position.z+(h[1]-m.position.z)*k); });
  const d = psim.S.hits - hitSeen; hitSeen = psim.S.hits; if (d > 0 && d < 400) { clack(d, psim.S.loud); psim.S.loud *= .5; } if (now - (prac.ht || 0) > 100) { prac.ht = now; hudPrac(); }
}
function pracSave(f) {
  const held = f.filter(x => x[0] || x[1]).length, area = new Set(f.flatMap(x => x.filter(Boolean).map(p => Math.round(p[0]/11) + ',' + Math.round(p[1]/11)))).size; prac.run = null;
  if (held < f.length*.6 || area < 8) { prac.msg = '動得太少，沒有存。手要一直按著，掃過大一點的範圍。'; return; }
  const l = slots(); l[prac.at] = f; store('mj-recs', JSON.stringify(l)); prac.msg = okRec(slots()[prac.at]) ? `第 ${prac.at+1} 段存好了` : '這支手機不讓網頁存資料，沒有存成功。';
}
function hudPrac() {
  if (!prac) return; $('prac').hidden = false; const l = slots(), run = prac.run, el = run ? (performance.now() - run.t)/1000 : 0, busy = !!run;
  [0, 1, 2].forEach(i => { const b = $('pslot'+i); b.setAttribute('aria-pressed', prac.at === i); b.disabled = busy; set(b.lastChild, l[i] ? '已錄' : '空的'); });
  set($('precb'), run?.kind === 'rec' ? '取消' : l[prac.at] ? '重錄' : '錄製'); $('precb').setAttribute('aria-pressed', run?.kind === 'rec'); set($('pplay'), run?.kind === 'play' ? '停止' : '試播'); $('pplay').disabled = !l[prac.at] || run?.kind === 'rec'; $('precb').disabled = run?.kind === 'play'; $('pdel').disabled = !l[prac.at] || busy; $('pdone').disabled = busy;
  set($('pmsg'), !run ? prac.msg || '按「錄製」後搓 10 秒，兩根手指就是兩隻手' : el < 0 ? (run.kind === 'rec' ? `準備 ${Math.ceil(-el)}` : '') : `${run.kind === 'rec' ? '錄製中' : '試播中'} ${Math.max(0, Math.ceil(SEG - el))}`);
}
$('preset').onclick = () => { audio(); if (sim && table?.G.ph === 0) openPrac(); };
[0, 1, 2].forEach(i => $('pslot'+i).onclick = () => { prac.at = i; pracRun(null); });
$('precb').onclick = () => { audio(); pracRun(prac.run ? null : 'rec'); }; $('pplay').onclick = () => { audio(); pracRun(prac.run ? null : 'play'); };
$('pdel').onclick = () => { const l = slots(); l[prac.at] = null; store('mj-recs', JSON.stringify(l)); pracRun(null); prac.msg = `第 ${prac.at+1} 段刪掉了`; hudPrac(); }; $('pdone').onclick = closePrac;

/* ---------- 打牌：擲骰、發牌、摸打、吃碰槓胡 ---------- */
const DP = { pos: '擲骰決定誰先抽位', boss: '抽到東的人擲骰起莊', open: '莊家擲骰開門' };
const P5 = p => p >= PH.dice; // 進入打牌之後
const nextHuman = s => { for (let k = 0; k < 4; k++) { const p = (s+k) % 4, id = table.G.seats[p]; if (id && !isBot(id)) return p; } return s; };
const rollers = []; // 骰子的畫面資料
let peek = null, sel = -1, drag = null, eKey = '';
let handOrder = [], handManual = false, handRound = '', autoSort = true, handAutoSig = '';
let diceInterp = null, diceShown = null;
const packDice = () => sim.dice.map(b => { const t = b.translation(), r = b.rotation(); return [t.x*50, t.y*50, t.z*50, r.x*999, r.y*999, r.z*999, r.w*999].map(Math.round); }).flat();

function askDice(purpose, from) { // from：擲骰的人，點數也從他開始算；電腦當莊就自己擲
  const t = table, G = t.G; G.ph = PH.dice; G.dp = purpose; G.df = from; G.ds = from; G.dv = 0; t.rollT = 0; t.askT = performance.now(); parkDice(G.ds); G.k++; pushGame();
}
function parkDice(s, corner) { sim.diceAt([0, 1, 2].map(k => { const [x, , z] = corner ? spot(s, -31 + k*1.9, 27.6) : spot(s, (k-1)*2, 8.4); return [x, .8, z]; })); table.G.dc = packDice(); }
function rolled(v) {
  const t = table, G = t.G, sum = v[0]+v[1]+v[2], who = (G.df + sum - 1) % 4;
  if (G.dp === 'pos') { G.po = who; sim.diceAt([0, 1, 2].map(k => [k*2, -20, 0])); G.dc = 0; G.ph = PH.pick; t.pickT = performance.now(); pushGame(); }
  else if (G.dp === 'boss') { G.m = { dl: who, first: who, n: 0, q: G.m?.q || 0, sc: G.m?.sc || [0, 0, 0, 0] }; askDice('open', who); }
  else startDeal(who, sum);
}
function startDeal(side, skip) {
  const t = table, G = t.G, P = target, slot = [];
  for (let i = 0; i < N; i++) slot[i] = wallSlotGuess(P[i*7], P[i*7+1], P[i*7+2]);
  const { E, seq } = deal(wallOrder(slot, side, skip), G.m.dl, G.m.n, G.m.q % 4, G.rule), at = {};
  seq.forEach((ids, k) => ids.forEach(i => (at[i] ||= []).push(k)));
  t.E = E; t.goal = {}; parkDice(G.m.dl, true); G.ph = PH.deal; G.k++;
  spread(E, i => { const a = at[i]; return a ? a[0]*.17 : 0; }, .4); t.dealT = performance.now() + seq.length*170 + 1100; wire(); pushGame(); phase(PH.dice);
}
const wire = () => { const E = table.E, { rule, ...r } = encE(E); table.G.e = r; };

/* 每張牌在桌上的真實位置（全桌同一份） */
function rowOf(E, s) {
  const w = E.r?.w.find(x => x.s === s), show = !!w || (E.r && table.G.sh?.[s]);
  let winId = -1, winFlat = false;
  if (w && !isFl(w.id) && (w.f < 0 || E.r.w[0] === w)) { winId = w.id; winFlat = true; } // 胡的那張拍到自己面前的桌上
  return layoutRowTuples(E, s, { show, ended: !!E.r, winId, winFlat, sortHand: byKind });
}
function spread(E, wait, d = .28) {
  const t = table;
  for (let s = 0; s < 4; s++) { const w = E.r?.w.find(x => x.s === s); let k = 0; for (const [i, p, q] of rowOf(E, s)) { const g = p.map(v => v.toFixed(2)) + '|' + q.map(v => v.toFixed(2)); if (t.goal[i] === g) continue; t.goal[i] = g;
    const last = w && i === w.id, drawn = !wait && !w && E.dr === i && (E.s === 'act' || E.s === 'hua'), dl = wait ? wait(i) : w ? (last ? 1.75 : .7 + k++*.05) : 0; if (last) delete t.loose[i];
    const o = i*7, fromWall = upY(target, i) < -0.55;
    if ((wait && !w) || (fromWall && !w && !last)) { const qKeep = [target[o+3], target[o+4], target[o+5], target[o+6]], flyD = drawn ? .50 : .56; sim.go(i, [p[0], p[1], p[2]], qKeep, { t: dl, d: flyD, h: drawn ? 2.7 : 2.5, then2: [{ t: dl+flyD, d: .26, p, q, h: 0.2 }] }); }
    else { const yNow = target[i*7+1], standing = yNow > 1.7 && yNow < 3.45, hop = last ? 7 : drawn ? 2.8 : wait && dl || d > .3 ? 5 : standing ? 0.05 : 1; sim.go(i, p, q, { t: dl, d: last ? .22 : drawn ? .52 : d, h: hop, then: last ? () => { sim.S.hits += 6; sim.S.loud = 1; } : undefined }); } } }
}
function changed(sound) { spread(table.E); wire(); table.stepT = performance.now(); pushGame(); }

/* 打出去的牌：照甩出的速度滑進桌心，疊住或翻倒的才就近擺平 */
function throwOut(s, i, a) {
  const t = table, dir = [Math.sin(s*Math.PI/2), Math.cos(s*Math.PI/2)]; let x, z, vx, vz;
  if (a) { x = num(a[0], -16, 16); z = num(a[1], -16, 16); vx = num(a[2], -120, 120)*.55; vz = num(a[3], -120, 120)*.55; }
  else { const u = target[i*7]*dir[1] - target[i*7+2]*dir[0], v = 24 + (i % 6)*7; [x, , z] = spot(s, num(u*.45, -WALL_RIVER, WALL_RIVER), WALL_RIVER); vx = -dir[0]*v; vz = -dir[1]*v; }
  const yaw = s*Math.PI/2 + ((i % 7) - 3) * 0.05;
  t.goal[i] = 0; sim.go(i, [x, TH/2 + .15, z], qy(yaw), { d: .16, h: 1.5, then: () => { sim.toss(i, x, z, yaw, vx, vz); t.loose[i] = performance.now(); } });
}
function freezeDiscard(i) { try { const b = sim.B[i]; b.setBodyType(2, true); b.setLinvel({ x: 0, y: 0, z: 0 }, true); b.setAngvel({ x: 0, y: 0, z: 0 }, true); } catch {} }
function nudgeDiscard(i, ids, walls) {
  const pose = settleDiscardPose(target, i, ids, walls, WALL_RIVER, WALL_RIVER_STAY); if (!pose) { freezeDiscard(i); return false; }
  sim.go(i, pose.p, pose.q, { d: .3, h: 2.2, then: () => freezeDiscard(i) });
  const o = i*7; target[o] = pose.p[0]; target[o+1] = pose.p[1]; target[o+2] = pose.p[2]; target[o+3] = pose.q[0]; target[o+4] = pose.q[1]; target[o+5] = pose.q[2]; target[o+6] = pose.q[3];
  return true;
}
function tidy(now) {
  const t = table, E = t.E; if (!E) return;
  const ids = E.d || [], walls = [0,1,2,3].flatMap(s => wallTilesForSeat(s));
  for (const k in t.loose) { const i = +k; if (!ids.includes(i)) { delete t.loose[k]; continue; } if (now - t.loose[k] < 700 || !sim.still(i)) continue; delete t.loose[k]; nudgeDiscard(i, ids, walls); }
  if (Object.keys(t.loose).length || sim.busy()) return;
  for (const i of ids) { if (sim.still(i)) nudgeDiscard(i, ids, walls); }
}
function perform(s, a, v, extra) { const t = table, E = t.E, was = E.l; if (!act(E, s, a, v)) return false; if (a === 'd') throwOut(s, v, extra); after(); return true; }
function after() { const E = table.E; if (E.s === 'claim' || E.s === 'rob') { const all = [0,1,2,3].every(p => !options(E, p)); if (!all || Object.keys(E.rs).length) settleClaim(false); } if (E.r) finishHand(); changed(); }
function settleClaim(force) { return resolve(table.E, force); }
function finishHand() { const t = table, G = t.G; if (G.ph !== PH.play) return; G.last = { ...G.m }; const m = settle(G.m, t.E); G.m = m; G.sh = [0, 0, 0, 0]; G.ph = PH.end; G.k++; phase(PH.play); }

const quick = G => Math.min(5, G.rule.s); // 吃碰槓胡的反應時間
function hostPlay(now) { // 主機每一格
  const t = table, G = t.G;
  if (G.ph === PH.dice) {
    if (!t.rollT && !G.dv && now - t.askT > (isBot(G.seats[G.ds]) || !G.seats[G.ds] ? 1950 : 12000)) { // 電腦或逾時：固定的力道，骰子的角度取決於放開的那一刻
      const [x, , z] = spot(G.ds, 0, 8.4), a = Math.sin(now*.0037)*.35, c = Math.cos(a), n = Math.sin(a); sim.throwDice(x, z, -(x*c - z*n)*7, -(z*c + x*n)*7, now); t.rollT = now; }
    if (t.rollT && !G.dv) { G.dc = packDice(); if (now - t.rollT > 500) { const v = sim.readDice(); if (v) { G.dv = v; t.gotT = now; pushGame(); } else if (v === 0 || now - t.rollT > 7000) { t.rollT = 0; t.askT = now; parkDice(G.ds); G.bad = (G.bad || 0) + 1; pushGame(); } } }
    if (G.dv && now - t.gotT > 3200) { const v = G.dv; t.rollT = 0; rolled(v); }
    return;
  }
  tidy(now); const E = t.E; if (!E) return;
  if (G.ph === PH.deal && E.s === 'flower' && !E.r) { if (now < t.dealT || sim.busy()) return; bloom(now, 980); return; } // 開局補花：一家一家來
  if (G.ph === PH.deal) { if (now > t.dealT && !sim.busy()) { G.ph = PH.play; t.stepT = now; if (E.r) finishHand(); wire(); pushGame(); } return; }
  if (G.ph !== PH.play) return;
  if (E.s === 'hua' && !E.r) { if (now - t.stepT > 850) bloom(now, 910); return; }
  const age = now - t.stepT, robot = s => !G.seats[s] || isBot(G.seats[s]);
  if (E.s === 'draw') { if (age > 550) perform(E.t, 'draw'); }
  else if (E.s === 'act') { if (robot(E.t)) { if (age > 1300) perform(E.t, ...bot(E, E.t)); } else if (G.rule.s && age > G.rule.s*1000) perform(E.t, 'd', E.dr >= 0 ? E.dr : E.h[E.t].slice().sort(byKind).reverse().find(i => kOf(i) !== E.nd)); }
  else if (E.s === 'claim' || E.s === 'rob') { if (age < 850) return; let ch = false; for (let s = 0; s < 4; s++) if (robot(s)) { const b = bot(E, s); if (b) ch = act(E, s, ...b) || ch; }
    if (settleClaim(age > quick(G)*1000 + 600)) { if (E.r) finishHand(); changed(); } else if (ch) { wire(); pushGame(); } }
}
function bloom(now, wait) { // 走一步補花，並讓大家看到是誰、什麼花
  const t = table, G = t.G, E = t.E, ev = flowerStep(E); if (ev?.[0] === 'show') { G.fx = [(G.fx?.[0] || 0) + 1, ev[1], ...ev[2].map(kindOf)]; sim.S.hits += 3; sim.S.loud = .7; }
  if (E.r && G.ph === PH.play) finishHand(); changed(); t.dealT = now + (ev ? (ev[0] === 'show' ? wait + 250 : wait - 150) : 100);
}
function command(seat, c) { // 玩家送來的意圖，一律先檢查合不合法
  const G = table.G, E = table.E; if (!Array.isArray(c)) return; const [, q, a, v, x] = c;
  if (a === 'dice') { if (G.ph === PH.dice && seat === G.ds && !table.rollT && Array.isArray(v)) { const c = clampDiceThrow(v[0], v[1], v[2], v[3]); sim.throwDice(c.x, c.z, c.vx, c.vz, num(v[4], 0, 1e9)); table.rollT = performance.now(); } return; }
  if (a === 'show') { if (G.ph === PH.end && E?.r && G.sh && !G.sh[seat]) { G.sh[seat] = 1; spread(E); pushGame(); } return; }
  if (G.ph !== PH.play || !E || q !== E.q && !(E.s === 'claim' || E.s === 'rob')) return;
  perform(seat, String(a), a === 'd' || a === 'kong' || a === 'chi' ? num(v, 0, 143) | 0 : undefined, Array.isArray(x) ? x : null);
}
function nextHand() { // 結算後大家按下一局
  const G = table.G, m = G.m; G.e = 0; table.E = null; G.dc = 0; sim.diceAt([0, 1, 2].map(k => [k*2, -20, 0]));
  if (m.over) { G.ph = PH.look; G.m = 0; G.pk = [-1, -1, -1, -1]; sim.load(freshLayout()); sim.read(target); return; }
  if (m.re) { G.ph = PH.clear; G.pk = [-1, -1, -1, -1]; G.sr = 0; sim.clearTable(); } else { G.ph = PH.wash; G.st = [0, 0, 0]; hitSeen = 0; sim.topple(); } // 牌就在原地推倒，直接開洗
}
function resumePlay() { // 主機換人時從收到的狀態接手
  const t = table, G = t.G, now = performance.now(); t.E = G.e ? decE(G.e, G.rule) : null; t.goal = {}; t.loose = {}; Object.assign(t, { stepT: now, askT: now, rollT: 0, gotT: now, dealT: now + 900 });
  sim.table(t.E?.d || []); if (G.ph === PH.dice) { if (!G.dv) parkDice(G.ds); } else if (G.m) parkDice(t.E ? t.E.dl : G.m.dl, true); if (t.E) { if (G.ph === PH.deal) spread(t.E, () => .01, .4); else spread(t.E); }
}

/* ---------- 打牌的手勢 ---------- */
const send1 = (...c) => { const E = table.E; mine.act = [mine.act[0]+1, E?.q || 0, ...c]; say({ a: mine.act }); clearCall('force'); };
const myE = () => table?.E, myTurn = () => { const E = myE(); return E && table.G.ph === PH.play && E.s === 'act' && E.t === mySeat() && table.G.seats[mySeat()] === table.me; };
function hidKind(id) {
  const hid = table?.view?.hid?.[mySeat()] || [], h = table?.view?.h?.[mySeat()] || [], i = hid.indexOf(id);
  if (i >= 0 && h[i] >= 0) return kindOf(h[i]);
  const inst = instOf.get(id); if (inst !== undefined && kindAt[inst] >= 0) return kindAt[inst];
  return 99;
}
function hidTie(id) {
  const hid = table?.view?.hid?.[mySeat()] || [], h = table?.view?.h?.[mySeat()] || [], i = hid.indexOf(id);
  return i >= 0 && h[i] >= 0 ? h[i] : id;
}
function drawnHid() {
  const E = table?.E, me = mySeat(), hid = table?.view?.hid?.[me] || [], h = table?.view?.h?.[me] || [];
  if (!E || E.dr < 0 || E.t !== me || (E.s !== 'act' && E.s !== 'hua') || !hid.length) return -1;
  const last = hid[hid.length - 1];
  if (h[h.length - 1] === E.dr || kindOf(h[h.length - 1]) === kindOf(E.dr)) return last;
  return hid.find((id, i) => h[i] === E.dr || kindOf(h[i]) === kindOf(E.dr)) ?? -1;
}
function refreshHandOrder(reset) {
  const hid = table?.view?.hid?.[mySeat()] || [];
  const round = table?.E ? String(table.E.dl) + ':' + (table.G.m?.q ?? '') + ':' + (table.hash || '') : '';
  if (round && handRound && round !== handRound) { reset = true; if (autoSort) handManual = false; }
  if (round) handRound = round;
  if (autoSort) {
    const drawn = drawnHid();
    const sig = handAutoSignature(hid, drawn, hidKind) + '#' + hid.map(hidTie).join(',');
    if (!reset && sig === handAutoSig && handOrder.length === hid.length) return handOrder;
    handAutoSig = sig;
    handOrder = autoSortedHand(hid, drawn, hidKind, hidTie);
  } else handOrder = syncHandOrder(handOrder, hid, { reset: !!reset || !handOrder.length, kindOfId: hidKind, drawn: drawnHid() });
  return handOrder;
}
function paintSortBtn() {
  const el = $('sortb'); if (!el) return;
  el.setAttribute('aria-pressed', autoSort ? 'true' : 'false');
  el.textContent = autoSort ? '自動理牌' : '手動理牌';
}
function setAutoSort(on) {
  autoSort = !!on;
  handManual = !autoSort;
  if (autoSort) refreshHandOrder(true);
  paintSortBtn();
}
function sortHandNow() {
  setAutoSort(true);
}
function handSlots() {
  const me = mySeat(), ids = refreshHandOrder(false), slots = [];
  for (const id of ids) { const i = instOf.get(id); if (i === undefined) continue; const [u] = seatUO(me, shown[i*7], shown[i*7+2]); slots.push({ id, i, u, o: seatUO(me, shown[i*7], shown[i*7+2])[1], y: shown[i*7+1], q: [shown[i*7+3], shown[i*7+4], shown[i*7+5], shown[i*7+6]] }); }
  slots.sort((a, b) => a.u - b.u); return slots;
}
function grab(e) {
  const t = table, G = t.G, me = mySeat();
  if (G.ph === PH.dice && G.ds === me && !G.dv) { const [x, z] = at(e, 3); drag = { dice: 1, x, z, vx: 0, vz: 0, tr: [[x, z, e.timeStamp]] }; window.claude?.table?.send({ k: 'dh', v: [x, z, 0, 0, Math.round(e.timeStamp || performance.now())] }); return true; }
  if (G.ph !== PH.play) return false; const E = t.E; if (!E) return false;
  const [px, py] = local(e); let b = -1, bd = 1e9; for (const id of (t.view?.hid?.[me] || [])) { const i = instOf.get(id); if (i === undefined) continue; const v = new THREE.Vector3(visPos[i*3], visPos[i*3+1], visPos[i*3+2]).project(cam), dx = (v.x+1)/2*W-px, dy = (1-v.y)/2*H-py, d = handTileDist(dx, dy); if (d < bd) { bd = d; b = id; } }
  if (!handTileHit(bd, isMobile())) b = -1;
  if (handAreaHit(b)) { drag = { i: b, was: sel === b, px, py, ly: py, moved: 0, tr: [], hand: 1, mode: '' }; sel = b; return true; }
  drag = { peek: 1, px, py, b }; return true;
}
function haul(e) {
  if (!drag) return;
  if (drag.peek) { const [px, py] = local(e); if (!peek && drag.py - py > 14 && drag.py - py > Math.abs(px - drag.px)*.6) peek = {};
    if (peek) { peek.u = num((px/W - .5)*56, -25, 25); peek.o = num((py/H - .52)*60, -25, 25); } return; } // 手指在哪，就看桌面的哪裡
  const p = at(e, drag.dice ? 3 : 2.5); drag.x = p[0]; drag.z = p[1]; drag.tr.push([p[0], p[1], e.timeStamp]); if (drag.tr.length > 6) drag.tr.shift();
  if (drag.dice) {
    const a = drag.tr[0], b = drag.tr[drag.tr.length - 1], dt = a && b ? Math.max(.016, (b[2] - a[2]) / 1000) : 1;
    drag.vx = a ? (b[0] - a[0]) / dt : 0; drag.vz = a ? (b[1] - a[1]) / dt : 0;
    const now = performance.now(); if (now - (drag.sent || 0) > 40) { drag.sent = now; window.claude?.table?.send({ k: 'dh', v: [drag.x, drag.z, drag.vx, drag.vz, Math.round(e.timeStamp || now)] }); }
  }
  if (!drag.dice) {
    const [px, py] = local(e); drag.ly = py; if (Math.hypot(px-drag.px, py-drag.py) > 9) drag.moved = 1;
    if (drag.hand && drag.moved) {
      const kind = handDragKind(px - drag.px, drag.py - py, 1, autoSort);
      if (!drag.mode || drag.mode === 'other') drag.mode = kind;
      if (!autoSort && drag.mode === 'up' && kind === 'horiz' && Math.abs(px - drag.px) > (drag.py - py) * 1.4 && (drag.py - py) < 16) drag.mode = 'horiz';
      if (autoSort && drag.mode === 'horiz') drag.mode = 'up';
      if (drag.mode === 'horiz') {
        if (!autoSort) {
          const [u] = seatUO(mySeat(), p[0], p[1]);
          const next = moveHandTile(handOrder, drag.i, slotFromU(u, handSlotU.length ? handSlotU : handSlots().map(s => s.u)));
          if (next.join() !== handOrder.join()) { handOrder = next; handManual = true; }
        }
      }
    }
  }
}
function release(e) {
  const d = drag, was = peek; drag = null; peek = null; if (!d || e.type !== 'pointerup') return;
  if (d.peek) { if (was) return; if (d.tap) return pickWind(d.tap, d.px, d.py); sel = d.b >= 0 && sel !== d.b ? d.b : -1; return; } const a = d.tr[0], b = d.tr[d.tr.length-1], dt = a && b ? Math.max(.016, (b[2]-a[2])/1000) : 1, vx = a ? Math.round((b[0]-a[0])/dt) : 0, vz = a ? Math.round((b[1]-a[1])/dt) : 0;
  if (d.dice) { const s = mySeat(), still = Math.hypot(vx, vz) < 8, c = clampDiceThrow(d.x, d.z, still ? -Math.sin(s*Math.PI/2)*70 : vx, still ? -Math.cos(s*Math.PI/2)*70 : vz); send1('dice', [c.x, c.z, c.vx, c.vz, Math.round(e.timeStamp)]); return; }
  if (d.hand && d.mode === 'horiz') { sel = d.i; return; }
  if (!myTurn()) return; const s = mySeat(), out = d.moved ? d.x*Math.sin(s*Math.PI/2) + d.z*Math.cos(s*Math.PI/2) : 99, fwd = -(vx*Math.sin(s*Math.PI/2) + vz*Math.cos(s*Math.PI/2));
  const dk = kindAt[instOf.get(d.i)] ?? kOf(d.i);
  if (dk === table.E.nd) { table.note = '剛吃進來的同一張不能馬上打出去。'; table.noteT = performance.now(); return; }
  const [, py] = local(e), upPx = d.py - (Number.isFinite(py) ? py : (d.ly ?? d.py));
  if (handSwipeDiscard({ moved: d.moved, mode: d.mode, upPx, out, fwd, was: d.was, tap: !d.moved })) { sel = -1; if (d.moved) send1('d', d.i, [d.x, d.z, vx, vz]); else send1('d', d.i); }
}

/* ---------- 打牌的介面 ---------- */
const ico = k => `<i style="background-position:${(k % 8)/7*100}% ${Math.floor(k/8)/5*100}%"></i>`;
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
let actKey = '', resKey = '', resHide = false, fxSeen = null, fxT = 0, daKey = '', daT = 0, discSeen = '', lastClaimK = -1, meldSeen = null, winSeen = '', sayT = 0, nudgeKey = '', nudgeT = 0;
const seatXY = [];
const ACT = { c: '吃！', p: '碰！', k: '槓！', a: '暗槓！', j: '加槓！' };
const cine = now => { const t = table, E = t?.E; return t && t.G.ph === PH.end && E?.r && now - t.endT < (E.r.k === 'hu' ? 4300 : 1900); };
function hudPlay(who) {
  const t = table, G = t.G, on = P5(G.ph), me = mySeat(), seated = G.seats[me] === t.me, E = t.E, now = performance.now(); $('info').hidden = !(G.m && on); $('dtip').hidden = true;
  const fx = Array.isArray(G.fx) ? G.fx : null, fk = fx ? fx.join() : ''; if (fxSeen === null || !on) fxSeen = fk; else if (fk !== fxSeen) { fxSeen = fk; fxT = now; if (fx) popAct(fx[1], '補花！'); }
  $('hua').hidden = true;
  let o = null; try { o = seated && G.ph === PH.play && E && !E.r ? options(E, me) : null; } catch { o = null; }
  const claimPrompt = localClaimPromptActive(E, seated ? me : -1, o);
  const meldKey = E ? E.m.map(ms => ms.map(m => m.t + ':' + m.i.map(kOf).join('.')).join(',')).join('|') : '';
  if (!on) { meldSeen = null; winSeen = ''; discSeen = ''; clearCall('force'); calloutReset(callClock); }
  else if (meldSeen === null) meldSeen = meldKey;
  else if (meldKey !== meldSeen) {
    const prev = meldSeen.split('|'), next = meldKey.split('|'); meldSeen = meldKey;
    for (let s = 0; s < 4; s++) {
      const a = prev[s] ? prev[s].split(',') : [], b = next[s] ? next[s].split(',') : [];
      if (b.length > a.length) { const m = b[b.length - 1], typ = m[0], ks = m.slice(2).split('.').map(Number).filter(k => k >= 0); popAct(s, ACT[typ] || '槓！'); const one = lastClaimK >= 0 ? lastClaimK : ks[0]; if ((typ === 'c' || typ === 'p' || typ === 'k' || typ === 'a' || typ === 'j') && one >= 0) showCall('claim', s, [one]); }
      else if (b.some((m, i) => a[i] && m[0] !== a[i][0])) { const m = b.find((x, i) => a[i] && x[0] !== a[i][0]); popAct(s, ACT[m[0]] || '加槓！'); const one = lastClaimK >= 0 ? lastClaimK : m.slice(2).split('.').map(Number).find(k => k >= 0); if (one >= 0) showCall('claim', s, [one]); }
    }
  }
  const winKey = E?.r ? E.q + ':' + E.r.w.map(x => x.s + (x.f < 0 ? 'z' : 'h')).join() : '';
  if (winKey && winKey !== winSeen) { winSeen = winKey; for (const x of E.r.w) popAct(x.s, x.f < 0 ? '自摸！' : '胡！'); }
  if (!E?.r && !(o && o.hu) && String(winSeen).startsWith('huoffer:')) winSeen = '';
  if (claimPrompt) clearCall('claim');
  const dk = G.ph === PH.play ? discardCalloutKey(E) : '';
  if (dk && dk !== discSeen) { discSeen = dk; lastClaimK = kOf(E.l); if (shouldShowDiscardCallout(E, seated ? me : -1, o)) showCall('discard', E.lf, [lastClaimK]); }
  if (cine(now)) clearCall('force');
  else paintCallout(calloutTick(callClock, now));
  $('sayb').hidden = !(sayT && now - sayT < 1400 && (!cine(now) || /[胡自摸]/.test($('sayb').textContent)));
  if (G.m) { const head = `${WIND[(E?.wind ?? G.m.q) % 4]}風圈 ${G.m.dl >= 0 ? WIND[E ? E.dl : G.m.dl] + '家莊' : ''}${(E ? E.lian : G.m.n) ? ' 連' + (E ? E.lian : G.m.n) : ''}`; const extra = `${E && G.ph === PH.play ? `還能摸 ${Math.max(0, (E.wlen ?? E.w.length) - limit(E))} 張` : ''}${table.hash ? `${E && G.ph === PH.play ? '\n' : ''}牌牆指紋 ${table.hash.slice(0, 12)}` : ''}`; set($('infob'), head + (infoOpen && extra ? ' ▴' : ' ▾')); set($('infod'), extra); $('infob').setAttribute('aria-expanded', infoOpen && extra ? 'true' : 'false'); $('infod').hidden = !(infoOpen && extra); }
  const winHint = $('winhint');
  if (winHint) {
    const offer = !!(o && o.hu && E && !E.r);
    winHint.hidden = !offer;
    if (offer) winHint.textContent = E.s === 'act' ? '自摸' : '胡';
  }
  if (o && o.hu && E && !E.r) {
    const offerKey = 'huoffer:' + E.q + ':' + E.s;
    if (offerKey !== winSeen) { winSeen = offerKey; popAct(me, E.s === 'act' ? '自摸！' : '胡！'); }
  }
  const key = o ? E.q + JSON.stringify(o) : '';
  if (key !== actKey) { actKey = key; t.optT = now; const b = []; const add = (h, ...c) => b.push([h, c]);
    if (o) { if (o.hu) add(E.s === 'act' ? '自摸' : '胡', 'hu'); if (o.kan) add('槓', 'kan'); for (const k of o.kong || []) add('槓' + ico(k), 'kong', k); if (o.pon) add('碰', 'pon'); (o.chi || []).forEach((c, i) => add('吃' + ico(c[0]) + ico(c[1]), 'chi', i)); if (E.s === 'claim' || E.s === 'rob') add('過', 'pass'); }
    const card = document.createElement('div'); if (o && (E.s === 'claim' || E.s === 'rob')) { card.id = 'big'; card.innerHTML = ico(kOf(E.l)); const c = document.createElement('span'); c.textContent = who(G.seats[E.lf]); card.append(c); }
    $('acts').replaceChildren(...(card.id ? [card] : []), ...b.map(([h, c]) => { const x = document.createElement('button'); x.className = 'tile' + (c[0] === 'hu' ? ' big' : c[0] === 'pass' ? ' pass' : ''); x.innerHTML = h; x.onclick = () => { audio(); nudgeKey = ''; send1(...c); }; return x; })); }
  const lim = !o || E.s === 'draw' ? 0 : E.s === 'act' ? G.rule.s : quick(G); $('clock').hidden = !lim; if (lim) $('clock').firstChild.style.width = Math.max(0, 100 - (now-t.optT)/lim/10) + '%';
  const hint = $('discardhint');
  if (hint) {
    const showHint = seated && G.ph === PH.play && E && !E.r && E.s === 'act' && E.t === me && !autopilotOn(G, me);
    hint.hidden = !showHint;
    if (showHint) hint.textContent = '請打牌';
  }
  if (typeof placeClock === 'function') placeClock();
  if (typeof placeDiscardHint === 'function') placeDiscardHint();
  const roomDone = !!(t.roomEnded || G.roomEnded);
  const end = G.ph === PH.end && G.m && E?.r, film = cine(now), show = end && !film && !resHide && !roomDone, w0 = end && E.r.w[0], cry = $('cry');
  cry.hidden = !film || (w0 && now - t.endT < 1900); if (!cry.hidden) paintCry(E, G, who, w0, now); else { cry.className = ''; $('stage').classList.remove('flash'); document.body.classList.remove('shake'); }
  const sortb = $('sortb'); if (sortb) { sortb.hidden = !(seated && G.ph === PH.play && E && !E.r); if (!sortb.hidden) paintSortBtn(); }
  if (seated && G.ph === PH.play && E && !E.r) placeSortBtn();
  $('back').hidden = !(end && !film && resHide); document.body.classList.toggle('cine', !!film);
  $('res').hidden = !show; const rk = end ? E.q + ok4() + (G.sh || '') : ''; if (show && resKey !== rk) { resKey = rk; drawResult(E, G, who, seated); } if (!show) resKey = '';
  armNudge();
}
function armNudge() {
  const ready = $('ready'), acts = [...$('acts').querySelectorAll('button')];
  const readyOn = ready && !ready.hidden && !ready.disabled;
  const key = readyOn ? 'r:' + ready.textContent : acts.length ? 'a:' + actKey : '';
  if (key !== nudgeKey) { nudgeKey = key; nudgeT = performance.now(); ready?.classList.remove('nudge'); for (const b of acts) b.classList.remove('nudge'); }
  const pulse = !!key && performance.now() - nudgeT >= 2700;
  if (ready) ready.classList.toggle('nudge', pulse && readyOn);
  const primary = acts.find(b => !b.classList.contains('pass')) || acts[0];
  for (const b of acts) b.classList.toggle('nudge', pulse && b === primary);
}
function paintCallout(ev) {
  const box = $('da'); if (!box) return;
  if (!ev || ev.action === 'none' || ev.action === 'hold') {
    if (callClock.visible && callClock.current) box.hidden = false;
    return;
  }
  if (ev.action === 'hide') {
    box.hidden = true; box.classList.remove('claim', 'flower'); box.querySelector('.tiles').replaceChildren();
    box.dataset.k = '';
    if ($('hua')) $('hua').hidden = true;
    daT = 0;
    return;
  }
  if (ev.action === 'show' && ev.payload) {
    const { kind, seat, kinds } = ev.payload;
    const key = calloutPayloadKey(ev.payload);
    if (!box.hidden && box.dataset.k === key && box.querySelector('.tiles')?.childElementCount) {
      daT = callClock.shownAt;
      return;
    }
    const name = seatName(seat);
    box.classList.toggle('claim', kind === 'claim');
    box.classList.toggle('flower', kind === 'flower');
    box.style.setProperty('--c', COL[seat] || COL[0]);
    box.querySelector('.who b').textContent = [...name][0] || '';
    box.querySelector('.who em').textContent = name;
    box.querySelector('.tiles').innerHTML = ico(kinds[0]);
    box.dataset.k = key;
    box.hidden = false; daT = callClock.shownAt;
    if (kind !== 'discard') daKey = kind[0] + ':' + seat + ':' + kinds.join('.') + ':' + (table?.E?.q || 0);
  }
}
function clearCall(reason) {
  paintCallout(calloutRequestHide(callClock, performance.now(), reason || 'force'));
}
function showCall(kind, seat, kinds) {
  const E = table?.E, me = mySeat(), seated = table && table.G.seats[me] === table.me;
  let opt = null; try { opt = seated && E && !E.r ? options(E, me) : null; } catch { opt = null; }
  if (!shouldShowTableCallout(kind, E, seated ? me : -1, opt)) { clearCall('claim'); return; }
  const id = kind === 'discard' ? (E?.l ?? '') : '';
  const key = kind === 'discard' ? discardCalloutKey(E) : (kind[0] + ':' + seat + ':' + kinds.join('.') + ':' + (E?.q || 0));
  paintCallout(calloutRequestShow(callClock, performance.now(), { kind, seat, kinds: kinds.slice(), id, key }));
}
function autopilotOn(G, seat) {
  if (!G || seat < 0) return false;
  if (G.ap?.[seat]) return false;
  return !!(G.au?.[seat] || G.autoPlay?.[seat] || G.daida?.[seat] || G.names?.[seat] === '代打中');
}
function seatName(seat) {
  const t = table, G = t.G, id = G.seats[seat];
  if (isAuto(id) || G.ap?.[seat]) return '託管中';
  if (isBot(id)) return G.personas?.[seat] || G.names?.[seat] || ('電腦' + id[3]);
  if (id === t.me) return t.name;
  if (G.names?.[seat] && G.names[seat] !== '代打中') return nick(G.names[seat]);
  return nick(peers.find(p => p.peer === id)?.presence?.n);
}
function popAct(seat, text) {
  const el = $('sayb'); el.textContent = text; el.dataset.seat = String(seat); el.hidden = false; sayT = performance.now(); placeBadge();
}
function placeBadge() {
  const el = $('sayb'); if (el.hidden) return;
  const seat = +el.dataset.seat, p = seatXY[seat]; if (!p) return;
  const rel = (seat - mySeat() + 4) % 4;
  let x = p[0], y = p[1];
  const seatEl = $('seat' + seat);
  const seatHalf = (seatEl?.offsetWidth || 64) / 2;
  const safe = stageSafeInsets();
  const halfW = Math.max(52, (el.offsetWidth || 96) / 2 + 8);
  const halfH = Math.max(22, (el.offsetHeight || 36) / 2 + 6);
  if (rel === 0) {
    const box = typeof handScreenBox === 'function' ? handScreenBox() : null;
    y = box ? box.top - 28 : y - 56;
  } else if (rel === 2) {
    y += 36;
    if (land && isMobile()) x = p[0] + seatHalf + halfW + 10;
  }
  if (rel === 1) x = p[0] - seatHalf - halfW - 14;
  else if (rel === 3) x = p[0] + seatHalf + halfW + 14;
  x = num(x, safe.l + halfW, W - safe.r - halfW);
  y = num(y, safe.t + halfH, H - safe.b - halfH);
  const badge = { l: x - halfW, r: x + halfW, t: y - halfH, b: y + halfH };
  const blockers = [0, 1, 2, 3].map(i => $('seat' + i)).concat([$('quickhud'), $('acts')]).filter(s => s && !s.hidden && s.offsetWidth);
  for (const s of blockers) {
    const b = stageRect(s);
    if (!hudHits(badge, b, 4)) continue;
    if (rel === 1) x = num(b.l - halfW - 14, safe.l + halfW, W - safe.r - halfW);
    else if (rel === 3) x = num(b.r + halfW + 14, safe.l + halfW, W - safe.r - halfW);
    else y = num(b.b + halfH + 6, safe.t + halfH, H - safe.b - halfH);
    badge.l = x - halfW; badge.r = x + halfW; badge.t = y - halfH; badge.b = y + halfH;
    if (hudHits(badge, b, 4)) {
      y = num(b.t - halfH - 6, safe.t + halfH, H - safe.b - halfH);
      badge.t = y - halfH; badge.b = y + halfH;
    }
  }
  el.style.transform = `translate(-50%,-50%) translate(${x}px,${y}px)`;
}
$('back').onclick = () => { resHide = false; resKey = ''; hud(); };
if ($('sortb')) $('sortb').onclick = () => { audio(); setAutoSort(!autoSort); };
function handScreenBox() {
  if (!cam) return null;
  const me = mySeat(), hid = table?.view?.hid?.[me] || [];
  let top = H, bot = 0, left = W, right = 0, n = 0;
  const corner = new THREE.Vector3();
  for (const id of hid) {
    const i = instOf.get(id); if (i === undefined) continue;
    const o = i * 7;
    const x = visPos[i*3] || shown[o], y = visPos[i*3+1] || shown[o+1], z = visPos[i*3+2] || shown[o+2];
    const [, depth] = seatUO(me, x, z); if (depth < 31.2 || y < 1.4 || y > 4.6) continue;
    const scale = handVisS.get(id) || handBoostNow();
    const qx = shown[o+3], qy = shown[o+4], qz = shown[o+5], qw = shown[o+6];
    const hx = 1.35 * scale, hy = 1.05 * scale, hz = 1.85 * scale;
    const ix = 1 - 2 * (qy * qy + qz * qz), iy = 2 * (qx * qy + qz * qw), iz = 2 * (qx * qz - qy * qw);
    const jx = 2 * (qx * qy - qz * qw), jy = 1 - 2 * (qx * qx + qz * qz), jz = 2 * (qy * qz + qx * qw);
    const kx = 2 * (qx * qz + qy * qw), ky = 2 * (qy * qz - qx * qw), kz = 1 - 2 * (qx * qx + qy * qy);
    for (const dx of [-hx, hx]) for (const dy of [-hy, hy]) for (const dz of [-hz, hz]) {
      corner.set(x + ix * dx + jx * dy + kx * dz, y + iy * dx + jy * dy + ky * dz, z + iz * dx + jz * dy + kz * dz).project(cam);
      const sx = (corner.x + 1) / 2 * W, sy = (1 - corner.y) / 2 * H;
      top = Math.min(top, sy); bot = Math.max(bot, sy); left = Math.min(left, sx); right = Math.max(right, sx);
    }
    n++;
  }
  return n ? { top: top - 2, bot: bot + 2, left, right } : null;
}
function hudHits(a, b, pad) {
  pad = pad == null ? 4 : pad;
  return a && b && !(a.r <= b.l + pad || a.l >= b.r - pad || a.b <= b.t + pad || a.t >= b.b - pad);
}
function placeHudAboveHand(el, x, minBottom) {
  if (!el || el.hidden) return minBottom;
  const h = el.offsetHeight || 36, w = el.offsetWidth || 52;
  let bx = x, by = Math.max(minBottom, 8);
  const blockers = ['bar', 'seat0', 'seat1', 'seat2', 'seat3', 'tingbtn', 'sortb', 'acts', 'quickhud', 'playauto', 'autowait']
    .filter(id => id !== el.id && !(el.id === 'sortb' && id === 'tingbtn')).map(id => $(id)).filter(s => s && !s.hidden && s.offsetWidth);
  for (let n = 0; n < 10; n++) {
    const r = { l: bx, t: H - by - h, r: bx + w, b: H - by };
    const hit = blockers.find(s => hudHits(r, stageRect(s)));
    if (!hit) break;
    by += 8;
  }
  el.style.left = bx + 'px'; el.style.bottom = by + 'px'; el.style.top = 'auto'; el.style.right = 'auto';
  return by + h + 8;
}
function inSettings(el) { return !!(el && el.closest && el.closest('#sndpanel')); }
function liftPlayAutoForHud(needTop) {
  const btn = $('playauto'); if (!btn || btn.hidden || inSettings(btn) || btn.closest('#quickhud') || !land || !isMobile()) return;
  const info = $('info'), bar = $('bar');
  const floor = Math.max(bar && !bar.hidden ? stageRect(bar).b + 6 : 54, info && !info.hidden ? stageRect(info).b + 6 : 54);
  const h = btn.offsetHeight || 44;
  const top = Math.max(floor, Math.min(146, needTop - h - 10));
  btn.style.top = top + 'px';
}
function placeQuickHud(minBottom) {
  const hud = $('quickhud');
  if (!hud || hud.hidden) return minBottom || 8;
  const box = handScreenBox();
  const h = hud.offsetHeight || 70, w = hud.offsetWidth || 108;
  const safe = stageSafeInsets();
  if (land && isMobile()) { // 手機橫式：快捷鍵貼在頂欄下方，名牌再讓到它下面
    const bar = $('bar');
    const barB = bar && !bar.hidden ? stageRect(bar).b : 50;
    const left = Math.max(8, safe.l + 4);
    let top = Math.max(barB + 6, safe.t + 4);
    if (box) top = Math.min(top, Math.max(safe.t + 4, box.top - h - 8));
    hud.style.left = left + 'px'; hud.style.top = top + 'px'; hud.style.bottom = 'auto'; hud.style.right = 'auto';
    return minBottom || 8;
  }
  let left = Math.max(8, safe.l + 4), bottom = Math.max(minBottom || 8, box ? H - box.top + 8 : 86);
  const seats = [0, 1, 2, 3].map(i => $('seat' + i)).filter(s => s && !s.hidden);
  for (let n = 0; n < 12; n++) {
    const r = { l: left, t: H - bottom - h, r: left + w, b: H - bottom };
    const hitSeat = seats.find(s => hudHits(r, stageRect(s), 2));
    const hitHand = box && !(r.r <= box.left + 2 || r.l >= box.right - 2 || r.b <= box.top + 2 || r.t >= box.bot - 2);
    if (!hitSeat && !hitHand && r.t >= 8) break;
    bottom += 8;
  }
  if (bottom + h > H - 8) bottom = Math.max(8, H - h - 8);
  hud.style.left = left + 'px'; hud.style.bottom = bottom + 'px'; hud.style.top = 'auto'; hud.style.right = 'auto';
  return bottom + h + 8;
}
function placeSortBtn() {
  if (!cam) return;
  const el = $('sortb');
  const box = handScreenBox();
  const top = box ? box.top : H;
  let next = Math.max(8, H - top + 14);
  if (!isMobile()) {
    if (el && !el.hidden && !inSettings(el)) {
      const h = el.offsetHeight || 36, w = el.offsetWidth || 52;
      let bx = 8, by = Math.max(8, H - top + 8);
      const seats = [0, 1, 2, 3].map(i => $('seat'+i)).filter(s => s && !s.hidden);
      for (let n = 0; n < 6; n++) {
        const r = { l: bx, t: H - by - h, r: bx + w, b: H - by };
        const hit = seats.find(s => hudHits(r, stageRect(s), 0));
        if (!hit) break;
        by += 8;
      }
      el.style.left = bx + 'px'; el.style.bottom = by + 'px'; el.style.top = 'auto'; el.style.right = 'auto';
    }
    const ting = $('tingbtn');
    if (ting) { ting.style.left = ''; ting.style.bottom = ''; ting.style.top = ''; ting.style.right = ''; }
    const play = $('play'); if (play) { play.style.bottom = ''; play.style.top = ''; }
    const auto = $('playauto'); if (auto) auto.style.top = '';
    placeQuickHud(box ? H - box.top + 8 : 86);
    return;
  }
  const hudFloor = placeQuickHud(Math.max(8, H - top + 8));
  next = Math.max(next, hudFloor);
  if (el && !el.hidden && !inSettings(el)) {
    const h = el.offsetHeight || 36;
    let by = next;
    const seats = [0, 1, 2, 3].map(i => $('seat'+i)).filter(s => s && !s.hidden);
    for (let n = 0; n < 6; n++) {
      const r = { l: 8, t: H - by - h, r: 8 + (el.offsetWidth || 52), b: H - by };
      const hit = seats.find(s => hudHits(r, stageRect(s), 0));
      if (!hit) break;
      by += 8;
    }
    next = placeHudAboveHand(el, 8, by);
  }
  const ting = $('tingbtn');
  if (ting && !ting.hidden) next = placeHudAboveHand(ting, 8, next);
  const stackTop = H - next + 8;
  liftPlayAutoForHud(stackTop);
  if (ting && !ting.hidden) {
    const auto = $('playauto');
    if (auto && !auto.hidden && !inSettings(auto) && hudHits(stageRect(ting), stageRect(auto))) {
      placeHudAboveHand(ting, 8, (parseFloat(ting.style.bottom) || 8) + 8);
    }
  }
  const play = $('play'), acts = $('acts');
  if (play && acts && acts.childElementCount && box && land && isMobile()) {
    const ah = play.offsetHeight || 56;
    play.style.bottom = Math.max(H * 0.34, H - box.top + 12) + 'px';
    play.style.top = 'auto';
    if (H - parseFloat(play.style.bottom) - ah < 62) play.style.bottom = Math.max(8, H - 62 - ah) + 'px';
  } else if (play && land) {
    play.style.bottom = '';
    play.style.top = '';
  }
}
function placeToast() {
  const el = $('say'); if (!el) return;
  const mobileish = land || rot || isMobile();
  if (el.hidden || !el.textContent || !mobileish) {
    el.style.top = ''; el.style.bottom = ''; el.style.left = ''; el.style.right = ''; el.style.transform = ''; el.style.zIndex = '';
    return;
  }
  const bar = $('bar');
  const barBox = bar && !bar.hidden ? stageRect(bar) : null;
  let top = Math.max(8, (barBox ? barBox.b : 54) + 8);
  el.style.position = 'absolute';
  el.style.left = '50%';
  el.style.right = 'auto';
  el.style.bottom = 'auto';
  el.style.transform = 'translateX(-50%)';
  el.style.zIndex = '6';
  el.style.top = top + 'px';
  const blockers = ['bar', 'seat0', 'seat1', 'seat2', 'seat3', 'acts', 'tingbtn', 'play', 'tingdock', 'quickhud', 'clock', 'discardhint']
    .map(id => $(id)).filter(s => s && !s.hidden && s.offsetWidth);
  const hand = typeof handScreenBox === 'function' ? handScreenBox() : null;
  const h = el.offsetHeight || 30, w = el.offsetWidth || 120;
  const clearAt = (left, y) => {
    const r = { l: left, t: y, r: left + w, b: y + h };
    if (blockers.some(s => hudHits(r, stageRect(s)))) return false;
    if (hand && hudHits(r, { l: hand.left, t: hand.top, r: hand.right, b: hand.bot })) return false;
    return y >= 8 && y + h <= H - 8;
  };
  for (let n = 0; n < 16; n++) {
    if (clearAt((W - w) / 2, top)) break;
    top += 8;
    if (hand && top + h > hand.top - 6) break;
    if (top + h > H - 8) break;
    el.style.top = top + 'px';
  }
  if (!clearAt((W - w) / 2, parseFloat(el.style.top) || top)) {
    const y0 = Math.max(8, (barBox ? barBox.b : 54) + 8);
    let placed = false;
    for (const left of [Math.max(8, W * 0.18), Math.min(W - w - 8, W * 0.62)]) {
      for (let y = y0; y < (hand ? hand.top - h - 6 : H - h - 8); y += 8) {
        if (!clearAt(left, y)) continue;
        el.style.left = left + 'px'; el.style.transform = 'none'; el.style.top = y + 'px';
        placed = true; break;
      }
      if (placed) break;
    }
  }
}
function paintCry(E, G, who, w0, now) {
  const cry = $('cry'), tile = cry.querySelector('.tileface'), tags = cry.querySelector('.tags'), burst = cry.querySelector('.burst');
  const tier = w0 ? huTier(E) : 0, ck = w0 ? kOf(w0.id) : -1, key = ck + ':' + tier + ':' + (E.r?.w.map(x => x.s).join() || '');
  cry.className = tier ? 't' + tier : '';
  if (cry.dataset.k !== key) {
    cry.dataset.k = key; tile.innerHTML = ck < 0 ? '' : ico(ck);
    tags.replaceChildren(...(tier >= 2 ? huTags(E) : []).map(t => { const em = document.createElement('em'); em.textContent = t; return em; }));
    if (burst) burst.replaceChildren(...(tier >= 3 ? Array.from({ length: 18 }, (_, i) => { const u = document.createElement('u'), a = i / 18 * Math.PI * 2, r = 70 + (i % 5) * 18; u.style.setProperty('--dx', Math.cos(a) * r + 'px'); u.style.setProperty('--dy', Math.sin(a) * r + 'px'); u.style.animationDelay = (i % 6) * .05 + 's'; u.style.background = i % 2 ? '#ff4d4d' : '#ffd86b'; return u; }) : []));
    $('stage').classList.remove('flash'); void $('stage').offsetWidth; if (tier) $('stage').classList.add('flash');
    document.body.classList.toggle('shake', tier >= 3 && !calm);
  }
  set(cry.querySelector('b'), !w0 ? '流局' : w0.f < 0 ? '自摸' : E.r.w.length > 1 ? '一炮多響' : '胡');
  set(cry.querySelector('span'), w0 ? E.r.w.map(x => who(G.seats[x.s])).join('、') : '');
}
const ok4 = () => { const G = table.G, ids = G.seats.filter(Boolean); return [ids.filter(id => rdOf(id) === G.k).length, ids.length, table.rd === G.k].join(); };
function drawResult(E, G, who, seated) {
  const w = E.r.w, name = s => esc(who(G.seats[s])), row = x => `<div class="win"><h3>${name(x.s)} ${x.f < 0 ? '自摸' : '胡 ' + name(x.f) + (x.l.some(l => l[0] === '搶槓') ? ' 的槓' : ' 打的牌')} ${ico(kOf(x.id))}</h3><p>${[...x.l, ...(x.dt ? [[E.lian && x.dt > 1 ? `莊家連${E.lian}拉${E.lian}` : '莊家', x.dt]] : [])].map(l => `<span>${esc(l[0])} <b>${l[1]}</b></span>`).join('')}${!x.l.length && !x.dt ? '<span>只算底</span>' : ''}</p></div>`;
  const d = [0,1,2,3].map(s => w.reduce((a, x) => a + x.p[s], 0)), rank = [0,1,2,3].sort((a, b) => G.m.sc[b] - G.m.sc[a]);
  const canShow = seated && !w.some(x => x.s === mySeat()) && !G.sh?.[mySeat()];
  const signed = n => (n > 0 ? '+' : '') + n, tone = n => n < 0 ? 'neg' : n > 0 ? 'pos' : 'zero';
  $('res').innerHTML = `<h2>${G.m.over ? '這一場打完了' : E.r.k === 'draw' ? '流局' : w.length > 1 ? '一炮多響' : w[0].f < 0 ? '自摸' : '胡牌'}</h2>${w.map(row).join('') || '<p>摸到只剩保留的牌，沒有人胡。</p>'}<table>${rank.map(s => `<tr><th>${WIND[s]}</th><td>${name(s)}</td><td class="${tone(d[s])}">${signed(d[s])}</td><td><b class="${tone(G.m.sc[s])}">${signed(G.m.sc[s])}</b></td></tr>`).join('')}</table><div id="rb"><button class="tile" id="look">看桌面</button>${canShow ? '<button class="tile" id="open1">攤牌</button>' : ''}${seated ? `<button class="tile" id="next">${myReadyOn() ? `等大家（${ok4().split(',').slice(0, 2).join('/')}）` : G.m.over ? '本場總結' : G.m.re ? '重新抽位' : '下一局'}</button>` : ''}</div><div id="resarch"><button class="tile" id="resrec">牌桌紀錄</button><button class="tile" id="resrep">洗牌回放</button></div>`;
  $('look').onclick = () => { resHide = true; hud(); }; if ($('open1')) $('open1').onclick = () => { send1('show'); resHide = true; hud(); };
  if (table.proof) { const box = document.createElement('p'); box.id = 'proof'; box.textContent = '正在核對牌牆指紋…'; $('res').append(box); verifyProof(table.proof).then(ok => { box.textContent = ok ? '牌牆指紋相符，這一局沒有中途換牌。' : '牌牆指紋不符。'; }); }
  $('resrec').onclick = () => { if (typeof openSummary === 'function') openSummary('rec'); };
  $('resrep').onclick = () => { if (typeof openSummary === 'function') openSummary('rep', table?.hist?.ready?.slice(-1)[0] || 0); };
  const b = $('next'); if (b) b.onclick = () => { audio(); if (G.m.over && typeof openSummary === 'function') openSummary('rec'); pressReady(); sync(); };
}

/* ---------- 牌面 ---------- */
const TXT = [...'一二三四五六七八九'].map(c => c + '萬'), FL = '春夏秋冬梅蘭竹菊';
function atlas() {
  const W = 144, H = 192, c = document.createElement('canvas'); c.width = W*8; c.height = H*6;
  const g = c.getContext('2d'), K = '#17263f', RD = '#b51f2a', GR = '#13754a', BL = '#1d4c9c';
  g.fillStyle = '#fbf3df'; g.fillRect(0, 0, c.width, c.height); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  let ink = null;
  const paint = col => ink || col;
  const tx = (s, x, y, z, col, bold) => {
    g.font = `900 ${z}px "Noto Serif TC","Songti TC","PMingLiU","Noto Serif CJK TC",serif`;
    g.fillStyle = '#2c1c14'; g.globalAlpha = .55; g.fillText(s, x-1.85, y-1.95);
    g.fillStyle = '#fff8ea'; g.globalAlpha = .95; g.fillText(s, x+1.55, y+1.7);
    g.globalAlpha = 1;
    if (bold) { g.strokeStyle = col; g.lineWidth = Math.max(3.1, z*.062); g.strokeText(s, x, y); g.lineWidth = Math.max(1.6, z*.028); g.strokeText(s, x, y); }
    g.fillStyle = col; g.fillText(s, x, y);
  };
  const relief = draw => {
    g.save(); g.translate(-1.55, -1.65); g.globalAlpha = .5; ink = '#3a2418'; draw(); ink = null; g.restore();
    g.save(); g.translate(1.35, 1.45); g.globalAlpha = .88; ink = '#fff8ea'; draw(); ink = null; g.restore();
    draw();
  };
  const dot = (x, y, r, col) => relief(() => { for (const [k, f] of [[1, paint(col)], [.72, paint('#fbf3df')], [.5, paint(col)], [.2, paint('#fbf3df')]]) { g.fillStyle = f; g.beginPath(); g.arc(x, y, r*k, 0, 7); g.fill(); } });
  const bam = (x, y, h, col, a = 0) => relief(() => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = paint(col); for (const s of [-1, 1]) { g.beginPath(); g.roundRect(-9, s > 0 ? 1.5 : -h/2, 18, h/2-1.5, 6); g.fill(); }
    g.fillRect(-11.5, -4, 23, 8); g.fillStyle = paint('#fbf3df99'); g.fillRect(-1.5, -h/2+7, 3, h/2-13); g.fillRect(-1.5, 7, 3, h/2-13); g.restore(); });
  const bird = () => relief(() => {
    for (let i = -2; i < 3; i++) { g.save(); g.translate(66, 118); g.rotate(i*.3 + .15); g.fillStyle = paint(i % 2 ? BL : GR); g.beginPath(); g.ellipse(0, 34, 8, 34, 0, 0, 7); g.fill(); g.fillStyle = paint(RD); g.beginPath(); g.arc(0, 56, 5, 0, 7); g.fill(); g.restore(); }
    g.fillStyle = paint(GR); g.beginPath(); g.ellipse(74, 96, 25, 33, .35, 0, 7); g.fill(); g.fillStyle = paint(BL); g.beginPath(); g.ellipse(66, 98, 11, 23, .5, 0, 7); g.fill();
    g.fillStyle = paint(RD); g.beginPath(); g.arc(88, 50, 18, 0, 7); g.fill(); g.beginPath(); g.moveTo(103, 44); g.lineTo(124, 53); g.lineTo(102, 58); g.fill(); g.fillStyle = paint('#fbf3df'); g.beginPath(); g.arc(92, 47, 4.5, 0, 7); g.fill();
  });
  const bloom = (col) => relief(() => { for (let i = 0; i < 5; i++) { g.fillStyle = paint(col); g.beginPath(); g.ellipse(96+15*Math.cos(i*1.257-1.57), 42+15*Math.sin(i*1.257-1.57), 10, 10, 0, 0, 7); g.fill(); } g.fillStyle = paint('#f2c14e'); g.beginPath(); g.arc(96, 42, 7, 0, 7); g.fill(); });
  const X = [40, 72, 104], Y = [44, 96, 148];
  const pins = [[[72,96,46,RD]], [[72,52,27,GR],[72,140,27,BL]], [[36,42,24,BL],[72,96,24,RD],[108,150,24,GR]], [[42,52,25,BL],[102,52,25,GR],[42,140,25,GR],[102,140,25,BL]],
    [[38,46,23,BL],[106,46,23,GR],[72,96,23,RD],[38,146,23,GR],[106,146,23,BL]], [[42,40,22,GR],[102,40,22,GR],[42,100,22,RD],[102,100,22,RD],[42,150,22,RD],[102,150,22,RD]],
    [[32,32,18,GR],[72,48,18,GR],[112,64,18,GR],[44,112,21,RD],[100,112,21,RD],[44,158,21,RD],[100,158,21,RD]],
    [0,1,2,3].flatMap(r => [[46,30+r*44,20,BL],[98,30+r*44,20,BL]]), Y.flatMap((y, r) => X.map(x => [x+(x-72)*.25, y, 18.5, [GR,RD,BL][r]]))];
  const sou = [null, [[72,52,72,GR],[72,140,72,BL]], [[72,52,72,RD],[42,140,72,GR],[102,140,72,GR]], [[42,52,72,GR],[102,52,72,BL],[42,140,72,BL],[102,140,72,GR]],
    [[34,52,72,GR],[110,52,72,BL],[72,96,72,RD],[34,140,72,BL],[110,140,72,GR]], [52,140].flatMap(y => X.map(x => [x, y, 72, y < 90 ? GR : BL])),
    [[72,36,50,RD], ...[96,152].flatMap(y => X.map(x => [x, y, 50, x === 72 ? BL : GR]))],
    [[28,52,70,GR],[56,56,66,GR,.5],[88,56,66,GR,-.5],[116,52,70,GR],[28,140,70,BL],[56,136,66,BL,-.5],[88,136,66,BL,.5],[116,140,70,BL]],
    Y.flatMap(y => X.map((x, i) => [x, y, 48, [GR,RD,BL][i]]))];
  for (let k = 0; k < 42; k++) {
    g.save(); g.translate((k % 8)*W, Math.floor(k/8)*H); g.beginPath(); g.rect(0, 0, W, H); g.clip();
    if (k < 9) { tx(TXT[k][0], 72, 54, 82, K, k < 3); tx('萬', 72, 138, 84, RD); }
    else if (k < 18) { pins[k-9].forEach(a => dot(...a)); if (k === 9) relief(() => { for (let i = 0; i < 8; i++) { g.fillStyle = paint(GR); g.beginPath(); g.arc(72+30*Math.cos(i*.785), 96+30*Math.sin(i*.785), 5, 0, 7); g.fill(); } }); }
    else if (k === 18) bird();
    else if (k < 27) sou[k-18].forEach(a => bam(...a));
    else if (k < 31) tx('東南西北'[k-27], 72, 98, 118, K);
    else if (k === 31) tx('中', 72, 98, 124, RD); else if (k === 32) tx('發', 72, 98, 118, GR);
    else if (k === 33) relief(() => { g.strokeStyle = paint(BL); g.lineWidth = 9; g.strokeRect(24, 26, 96, 140); g.lineWidth = 3; g.strokeRect(36, 38, 72, 116); });
    else { const f = k-34, col = f < 4 ? RD : GR, o = f < 4 ? GR : RD; tx(FL[f], 82, 122, 88, col); tx(String(f % 4 + 1), 28, 36, 44, o); bloom(o); }
    g.restore();
  }
  return c;
}

/* ---------- 3D 場景 ---------- */
let glow, diceM = [], ren, scene, cam, body, face, tex, handM = [], camT = 0, ray, W = 1, H = 1;
let diceCamNow = null, diceSettledAt = 0, diceRollSeen = 0;
const camPos = {};
function stage() {
  const T = THREE; const mobile = matchMedia('(pointer:coarse)').matches || Math.min(innerWidth, innerHeight) <= 540;
  ren = new T.WebGLRenderer({ canvas: $('view'), antialias: !mobile, powerPreference: 'high-performance' });
  ren.shadowMap.enabled = !mobile; ren.shadowMap.type = T.PCFSoftShadowMap; ren.toneMapping = T.ACESFilmicToneMapping; ren.toneMappingExposure = 1.12;
  scene = new T.Scene(); scene.background = new T.Color('#240b13'); scene.fog = new T.Fog('#240b13', 170, 380);
  cam = new T.PerspectiveCamera(32, 1, 5, 600); ray = new T.Raycaster();
  scene.add(new T.HemisphereLight('#ffeede', '#5a2430', 1.5));
  const sun = new T.DirectionalLight('#fff0d4', 2.7); sun.position.set(-32, 78, -26); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -52, right: 52, top: 52, bottom: -52, near: 20, far: 160 }); sun.shadow.bias = -.0006; sun.shadow.normalBias = .05; sun.shadow.radius = 4; scene.add(sun);
  // 磨石子地（裝飾用的固定花紋）
  let seed = 7; const rnd = () => (seed = seed*16807 % 2147483647)/2147483647;
  const noise = (s, base, n, cols, r) => { const c = document.createElement('canvas'); c.width = c.height = s; const g = c.getContext('2d'); g.fillStyle = base; g.fillRect(0, 0, s, s);
    for (let i = 0; i < n; i++) { g.fillStyle = cols[i % cols.length]; g.beginPath(); const x = rnd()*s, y = rnd()*s, a = rnd()*6; for (let k = 0; k < 5; k++) g.lineTo(x+r*(.5+rnd())*Math.cos(a+k*1.25), y+r*(.5+rnd())*Math.sin(a+k*1.25)); g.fill(); }
    const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.colorSpace = T.SRGBColorSpace; return t; };
  const ft = noise(512, '#451d27', 1500, ['#532730', '#3a1620', '#5e3238', '#4c222b'], 4); ft.repeat.set(8, 8);
  const floor = new T.Mesh(new T.PlaneGeometry(700, 700), new T.MeshStandardMaterial({ map: ft, roughness: .7 })); floor.rotation.x = -Math.PI/2; floor.position.y = -62; scene.add(floor);
  const fe = noise(512, '#7a2433', 5000, ['#762131', '#7f2a39', '#73202f'], 1.6); fe.repeat.set(3, 3);
  const felt = new T.Mesh(new T.BoxGeometry(HALF*2, 2, HALF*2), new T.MeshStandardMaterial({ map: fe, roughness: .97 })); felt.position.y = -1; felt.receiveShadow = true; scene.add(felt);
  const wood = new T.MeshStandardMaterial({ color: '#5a2a1c', roughness: .42 }), dark = new T.MeshStandardMaterial({ color: '#3a1810', roughness: .5 });
  for (let i = 0; i < 4; i++) { const g = new T.Group(); g.rotation.y = i*Math.PI/2;
    const r = new T.Mesh(block(HALF*2+7, 5.5, 3.6, 1.2), wood); r.position.set(0, -1.3, HALF+1.8); r.castShadow = r.receiveShadow = true;
    const a = new T.Mesh(new T.BoxGeometry(HALF*2+4, 7, 2), dark); a.position.set(0, -5, HALF+1);
    const l = new T.Mesh(new T.BoxGeometry(5, 58, 5), dark); l.position.set(HALF, -33, HALF); g.add(r, a, l); scene.add(g); }
  // 牌身：象牙面＋玉色背
  const geo = block(TW, TH, TL, .26), m = new T.MeshStandardMaterial({ roughness: .62 });
  m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vLy;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLy=position.y;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLy;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb=mix(vec3(.02,.34,.19),vec3(.96,.88,.71),smoothstep(-.24,-.2,vLy));'); };
  body = new T.InstancedMesh(geo, m, N); body.castShadow = body.receiveShadow = true;
  const fg = new T.PlaneGeometry(TW-.42, TL-.42); fg.rotateX(-Math.PI/2); fg.translate(0, TH/2+.012, 0);
  const off = new Float32Array(N*2); for (let i = 0; i < N; i++) { const k = kindOf(i); off[i*2] = (k % 8)/8; off[i*2+1] = 1 - (Math.floor(k/8)+1)/6; }
  fg.setAttribute('aOff', new T.InstancedBufferAttribute(off, 2));
  tex = new T.CanvasTexture(atlas()); skin(); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 8;
  const fm = new T.MeshStandardMaterial({ map: tex, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1 });
  fm.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aOff;').replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv=uv*vec2(.125,.1666667)+aOff;'); };
  face = new T.InstancedMesh(fg, fm, N); face.receiveShadow = true;
  body.frustumCulled = face.frustumCulled = false; body.boundingSphere = new T.Sphere(new T.Vector3(), 90); scene.add(body, face);
  glow = new T.Mesh(new T.PlaneGeometry(TW + 1.3, TL + 1.3).rotateX(-Math.PI/2), new T.MeshBasicMaterial({ color: '#ffe27a', transparent: true, depthWrite: false, toneMapped: false })); glow.visible = false; scene.add(glow);
  const pip = n => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.fillStyle = '#fffaf0'; g.fillRect(0, 0, 128, 128); g.fillStyle = n === 1 || n === 4 ? '#c21f2c' : '#1d2c4a';
    const p = { 1: [[64,64]], 2: [[36,36],[92,92]], 3: [[34,34],[64,64],[94,94]], 4: [[38,38],[90,38],[38,90],[90,90]], 5: [[34,34],[94,34],[64,64],[34,94],[94,94]], 6: [[38,30],[90,30],[38,64],[90,64],[38,98],[90,98]] }[n]; for (const [x, y] of p) { g.beginPath(); g.arc(x, y, n === 1 ? 24 : 13, 0, 7); g.fill(); } const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return new T.MeshStandardMaterial({ map: t, roughness: .3 }); };
  const dg = block(1.6, 1.6, 1.6, .2), duv = dg.attributes.uv; for (let i = 0; i < duv.array.length; i++) duv.array[i] = [0, .044, .125, .875, .956, 1][Math.round(duv.array[i]*5)];
  const dmt = [3, 4, 1, 6, 2, 5].map(pip); for (let k = 0; k < 3; k++) { const m = new T.Mesh(dg, dmt); m.castShadow = true; m.visible = false; scene.add(m); diceM.push(m); }
  // 手
  for (let i = 0; i < 8; i++) { const g = new T.Group(), mt = new T.MeshStandardMaterial({ color: COL[i >> 1], roughness: .6, transparent: true, opacity: .62 }), s = i % 2 ? -1 : 1;
    const palm = new T.Mesh(new T.SphereGeometry(1, 20, 14), mt); palm.scale.set(3.9, 1, 4.2); g.add(palm);
    [[-2.8, -5.6, .16, 4], [-1, -6.6, .04, 4.8], [.9, -6.4, -.06, 4.6], [2.6, -5.2, -.2, 3.4], [-4.6, -1.4, .85, 3]].forEach(([x, z, a, l]) => { const f = new T.Mesh(new T.CapsuleGeometry(.85, l, 5, 10), mt); f.rotation.set(-Math.PI/2, 0, 0); const h = new T.Group(); h.rotation.y = a*s; h.position.set(x*s, -.1, z); h.add(f); g.add(h); });
    g.visible = false; g.castShadow = true; scene.add(g); handM.push(g); }
  fit();
  Promise.race([Promise.all(['一二三四五六七八九萬東南西北中發春夏秋冬梅蘭竹菊1234'].map(t => document.fonts.load('900 80px "Noto Serif TC"', t))), new Promise(r => setTimeout(r, 15000))]).then(() => { tex.image = atlas(); tex.needsUpdate = true; skin(); }).catch(() => {});
}
const skin = () => document.documentElement.style.setProperty('--atlas', `url(${tex.image.toDataURL('image/jpeg', .93)})`);
function block(w, h, d, r) { // 圓角方塊
  const g = new THREE.BoxGeometry(2, 2, 2, 5, 5, 5), p = g.attributes.position, n = g.attributes.normal, m = [w/2, h/2, d/2];
  const map = (v, H) => { const a = Math.abs(v), s = Math.sign(v); return s*(a > .9 ? H : a > .5 ? H-r*.35 : H-r); };
  for (let i = 0; i < p.count; i++) { const v = [p.getX(i), p.getY(i), p.getZ(i)].map((x, k) => map(x, m[k])), c = v.map((x, k) => Math.max(r-m[k], Math.min(m[k]-r, x))), q = v.map((x, k) => x-c[k]), l = Math.hypot(...q) || 1;
    p.setXYZ(i, c[0]+q[0]/l*r, c[1]+q[1]/l*r, c[2]+q[2]/l*r); n.setXYZ(i, q[0]/l, q[1]/l, q[2]/l); }
  return g;
}
/* 牌桌一律橫式：手機直拿時把整個舞台轉 90 度 */
let rot = false, land = false, viewOx = 0, viewOy = 0;
const lobbySide = matchMedia('(min-width:600px) and (orientation:landscape)');
function viewportBox() {
  const vv = window.visualViewport;
  const vw = Math.max(1, Math.round(vv?.width || innerWidth || document.documentElement.clientWidth || 1));
  const vh = Math.max(1, Math.round(vv?.height || innerHeight || document.documentElement.clientHeight || 1));
  return { vw, vh, ox: Math.round(vv?.offsetLeft || 0), oy: Math.round(vv?.offsetTop || 0) };
}
function phonePortrait(vw, vh) {
  if (vh <= vw) return false;
  const coarse = matchMedia('(pointer:coarse)').matches;
  const touch = (navigator.maxTouchPoints || 0) > 0;
  const phone = Math.min(vw, vh) <= 540;
  const mobileUa = /iPhone|iPad|iPod|Android|Instagram|Line\//i.test(navigator.userAgent || '');
  return coarse || phone || (touch && mobileUa);
}
function layout() {
  const { vw, vh, ox, oy } = viewportBox();
  viewOx = ox; viewOy = oy;
  rot = !!table && phonePortrait(vw, vh);
  W = rot ? vh : vw; H = rot ? vw : vh; land = W > H*1.15;
  document.body.classList.toggle('rot', rot); document.body.classList.toggle('land', land); document.body.classList.toggle('narrow', W < 760 && !land);
  const st = $('stage').style;
  st.width = W + 'px'; st.height = H + 'px';
  st.top = oy + 'px';
  st.left = (rot ? ox + H : ox) + 'px';
}
const local = e => {
  const x = e.clientX - viewOx, y = e.clientY - viewOy;
  return rot ? [y, H - x] : [x, y];
};
function stageRect(el) { // 畫面矩形轉成舞台座標；直拿時舞台轉了 90 度，不能直接減畫面位置
  const r = el.getBoundingClientRect(), st = $('stage').getBoundingClientRect();
  return rot
    ? { l: r.top - st.top, r: r.bottom - st.top, t: st.right - r.right, b: st.right - r.left }
    : { l: r.left - st.left, r: r.right - st.left, t: r.top - st.top, b: r.bottom - st.top };
}
let fitW = 0, fitH = 0, fitRot = false;
function fit() {
  layout(); if (!ren) return;
  const mobile = isMobile();
  const jumped = rot !== fitRot || viewportChanged(fitW, fitH, W, H, 10);
  ren.setPixelRatio(Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2));
  ren.setSize(W, H, false); cam.aspect = W/H;
  if (jumped) { camT = 0; handBoostLock = 0; handFitKey = ''; }
  fitW = W; fitH = H; fitRot = rot;
  syncShadow();
}
let shadowOn = null;
function syncShadow() {
  if (!ren) return;
  const on = !isMobile(); // 洗牌時也保持陰影，避免桌布留著上一幀的格子殘影
  if (shadowOn === on) return; shadowOn = on; ren.shadowMap.enabled = on;
}
const mySeat = () => { const i = table ? table.G.seats.indexOf(table.me) : -1; return i < 0 ? 0 : i; };
async function verifyProof(p) { try { const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(p.order) + '|' + p.salt)); const hex = [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join(''); return hex === p.hash; } catch { return false; } }
/* 洗牌時兩側按鈕佔掉的範圍 [離中線多遠, 按鈕底部]；鏡頭要退到桌子完全避開它們 */
let sides = [], sidesT = 0;
function sideKeys(now) {
  if (now - sidesT < 300) return sides; sidesT = now; sides = [];
  for (const id of prac ? ['pslots', 'pacts'] : ['tools', 'ready']) { const e = $(id), w = e.offsetWidth; if (!w) continue; const l = e.offsetLeft, r = l + w; sides.push([(l + r < W ? W/2 - r : l - W/2) - 22, e.offsetTop + e.offsetHeight + 16]); }
  return sides;
}
function stageSafeInsets() {
  const cs = getComputedStyle(document.documentElement);
  const n = k => Math.max(0, parseFloat(cs.getPropertyValue(k)) || 0);
  const top = n('--sat'), right = n('--sar'), bot = n('--sab'), left = n('--sal');
  return rot ? { t: right, r: bot, b: left, l: top } : { t: top, r: right, b: bot, l: left };
}
function posePlayCam(el, th, dist, fov, oy) {
  cam.fov = fov; cam.aspect = W / H;
  cam.position.set(Math.sin(th) * Math.cos(el) * dist, Math.sin(el) * dist, Math.cos(th) * Math.cos(el) * dist);
  cam.up.set(-Math.sin(th) * .001, 1, -Math.cos(th) * .001);
  cam.lookAt(0, 0, 0); cam.setViewOffset(W, H, 0, oy, W, H);
  cam.updateProjectionMatrix(); cam.updateMatrixWorld();
}
function projectPlayCam(x, y, z) {
  const v = new THREE.Vector3(x, y, z).project(cam);
  return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H];
}
function mobilePlayCamera(seat) { // 手機橫式打牌：鏡頭拉近讓桌面佔滿，但仍露出四面牌牆與牌河
  const th = seat * Math.PI / 2, fov = 50, el = 0.545;
  const safe = stageSafeInsets();
  const topKeep = Math.max(52, safe.t + 46);
  const nameKeep = Math.max(64, safe.b + 52);
  const handBotTarget = H - nameKeep - 14;
  const sideKeep = Math.max(8, safe.l + 4, safe.r + 4);
  const c = Math.cos(th), n = Math.sin(th);
  const at = (u, o, y) => [u * c + o * n, y, -u * n + o * c];
  const farWall = at(0, -17.4, 2.5), farRim = at(0, -38.2, 0.45);
  const nearL = at(-15.8, 17.4, 2.5), nearR = at(15.8, 17.4, 2.5);
  const leftW = at(-17.4, 0, 2.5), rightW = at(17.4, 0, 2.5), mid = at(0, 0, 0.8);
  const handL = at(-24.2, 34.4, 0.55), handR = at(24.2, 34.4, 0.55), handTop = at(0, 33.0, 4.35);
  let best = null;
  for (let dist = 52; dist <= 92; dist += 0.4) {
    posePlayCam(el, th, dist, fov, 0);
    const handBot0 = Math.max(projectPlayCam(...handL)[1], projectPlayCam(...handR)[1]);
    let oy = Math.round(handBot0 - handBotTarget);
    posePlayCam(el, th, dist, fov, oy);
    let fw = projectPlayCam(...farWall);
    if (fw[1] < topKeep) {
      oy -= Math.round(topKeep - fw[1]);
      posePlayCam(el, th, dist, fov, oy);
      fw = projectPlayCam(...farWall);
    }
    const nl = projectPlayCam(...nearL), nr = projectPlayCam(...nearR);
    const lw = projectPlayCam(...leftW), rw = projectPlayCam(...rightW), m = projectPlayCam(...mid);
    const hb = Math.max(projectPlayCam(...handL)[1], projectPlayCam(...handR)[1]);
    const ht = projectPlayCam(...handTop)[1];
    const hl = projectPlayCam(...handL)[0], hr = projectPlayCam(...handR)[0];
    const nearY = Math.max(nl[1], nr[1]);
    const rimY = projectPlayCam(...farRim)[1];
    const ok = fw[1] >= topKeep && fw[1] <= H * 0.42
      && nearY <= ht - 8 && nearY >= topKeep + 20
      && lw[0] >= sideKeep && rw[0] <= W - sideKeep
      && m[0] > W * 0.28 && m[0] < W * 0.72
      && m[1] > topKeep && m[1] < ht - 6
      && hb <= H - nameKeep - 6 && hb >= H - nameKeep - 36
      && ht >= topKeep + 36
      && hl >= safe.l + 6 && hr <= W - safe.r - 6
      && rimY <= topKeep + 22;
    if (ok) { best = { el, th, dist, fov, oy, ly: 0 }; break; }
  }
  return best;
}
function shuffleFrame(dist, el, th, fov, oy) { // 洗牌時整張桌子留在畫面內，且不碰到兩側按鈕
  cam.fov = fov; cam.aspect = W/H; cam.position.set(Math.sin(th)*Math.cos(el)*dist, Math.sin(el)*dist, Math.cos(th)*Math.cos(el)*dist);
  cam.up.set(-Math.sin(th)*.001, 1, -Math.cos(th)*.001); cam.lookAt(0, 0, 0); cam.setViewOffset(W, H, 0, oy, W, H); cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  const rim = 38.6, quad = [[-rim, -rim], [rim, -rim], [rim, rim], [-rim, rim]].map(([x, z]) => { const v = new THREE.Vector3(x, .35, z).project(cam); return [(v.x+1)/2*W, (1-v.y)/2*H]; });
  const m = 18; if (quad.some(([x, y]) => x < m || x > W-m || y < 12 || y > H-10)) return false;
  const inside = (p, b) => p[0] >= b[0] && p[0] <= b[2] && p[1] >= b[1] && p[1] <= b[3];
  const inQuad = p => { let sign = 0; for (let i = 0; i < 4; i++) { const a = quad[i], b = quad[(i+1)%4], c = (b[0]-a[0])*(p[1]-a[1]) - (b[1]-a[1])*(p[0]-a[0]); if (Math.abs(c) < 1e-4) continue; const s = c > 0 ? 1 : -1; if (!sign) sign = s; else if (s !== sign) return false; } return true; };
  for (const id of prac ? ['pslots', 'pacts'] : ['tools', 'ready']) {
    const e = $(id), w = e.offsetWidth; if (!w) continue;
    const b = [e.offsetLeft - 12, e.offsetTop - 12, e.offsetLeft + w + 12, e.offsetTop + e.offsetHeight + 12];
    if (quad.some(p => inside(p, b)) || inQuad([(b[0]+b[2])/2, (b[1]+b[3])/2])) return false;
    for (let i = 0; i < 4; i++) { const a = quad[i], c = quad[(i+1)%4]; for (let k = 0; k <= 16; k++) { const t = k/16; if (inside([a[0]+(c[0]-a[0])*t, a[1]+(c[1]-a[1])*t], b)) return false; } }
  }
  return true;
}
function aim(now, dt) {
  const inRoom = !!table; let el, th, dist, ly = 0, ox = 0, oy = 0, fov = 32;
  const shuffleCam = inRoom && !topView && (prac || table.G.ph === PH.wash);
  const stirCam = inRoom && !topView && table.G.ph === PH.stir;
  if (inRoom) { el = topView ? (P5(table.G.ph) ? 1.3 : 1.5) : W < H ? .62 : .58; if (shuffleCam) el = Math.min(1.02, el + .22); fov = topView ? 32 : W < H ? 62 : 50; th = mySeat()*Math.PI/2; }
  else { el = .62; th = .5 + (calm ? 0 : Math.sin(now/9000)*.16); if (lobbySide.matches) ox = -Math.min(420, W*.46)/2; else oy = H*.3; }
  if (inRoom) { // 整張桌子剛好放進 HUD 之間
    const playMobileLand = land && isMobile() && P5(table.G.ph) && !topView;
    const t = Math.tan(fov*Math.PI/360), top = land ? (topView ? 3 : 62) : 118, bot = land ? (topView ? 3 : playMobileLand ? Math.max(46, Math.round(H * 0.12)) : 8) : W < 760 ? 235 : 165, kx = t*cam.aspect*(land ? .9 : .985), s = H/2/t, sn = Math.sin(el), cs = Math.cos(el);
    // a、b：畫面要涵蓋到離自己多近、多遠。打牌時的俯視只取對面牌牆到自己手牌
    const a = topView ? 36 : 38, b = topView ? (P5(table.G.ph) ? 23.5 : 35.5) : 38, near = d => s*a*sn/(d - a*cs), far = d => s*b*sn/(d + b*cs), u = topView ? 35.5 : 32;
    const shift = d => (near(d) + bot - H/2 + (H/2 - top - far(d)))/2, keys = land && (prac || hot(table.G.ph) || table.G.ph === PH.turn) ? sideKeys(now) : [];
    const hits = d => keys.some(([x, y]) => { const v = y - H/2 + shift(d), z = Math.min(37, v*d/(s*sn + v*cs)); return z > -37 && s*37/(d - z*cs) > x; }); // 按鈕底部那一列，桌緣有沒有碰到按鈕
    for (dist = 50; dist < 420 && (near(dist) + far(dist) > H-top-bot || hits(dist) || u/(dist - 35*cs) > kx || 36.5/(dist + 37*cs) > kx); dist += .5);
    if (shuffleCam) { dist *= 1.10; while (dist < 420 && (hits(dist) || !shuffleFrame(dist, el, th, fov, shift(dist)))) dist += .5; }
    oy = shift(dist);
    if (playMobileLand && !shuffleCam) {
      const shot = mobilePlayCamera(mySeat());
      if (shot) { el = shot.el; th = shot.th; dist = shot.dist; fov = shot.fov; oy = shot.oy; ly = shot.ly; }
    }
  } else dist = W < 760 ? 62 : 84;
  let tx = 0, tz = 0; if (peek && inRoom) { el = 1.36; fov = 32; dist = 58; ox = oy = 0; const a = Math.cos(th), b = Math.sin(th); tx = peek.u*a + peek.o*b; tz = -peek.u*b + peek.o*a; }
  document.body.classList.toggle('peek', !!peek);
  diceCamNow = null;
  if (inRoom && !peek) {
    const G = table.G, dc = (diceShown && diceShown.length >= 21) ? diceShown : G.dc, thrown = !!(dc && G.ph === PH.dice && !G.dv && (dc[1] > 70 || dc[8] > 70 || dc[15] > 70 || Math.abs(dc[0]) > 80 || Math.abs(dc[7]) > 80));
    if (G.ph !== PH.dice) { diceSettledAt = 0; diceRollSeen = 0; }
    else {
      if (thrown) diceRollSeen = now;
      if (G.dv && !diceSettledAt) diceSettledAt = now;
      if (!G.dv) diceSettledAt = 0;
    }
    const settledMs = diceSettledAt ? now - diceSettledAt : -1;
    if (diceCloseupWanted({ ph: G.ph, rolling: thrown || (!!diceRollSeen && !G.dv), settledMs, topView })) {
      const shot = diceCloseupShot({ dc, W, H, land, seat: mySeat(), rolling: thrown || !G.dv, settledMs });
      if (shot) { diceCamNow = shot; el = shot.el; th = shot.th; dist = shot.dist; tx = shot.tx; tz = shot.tz; fov = shot.fov; ox = shot.ox; oy = shot.oy; ly = shot.ly; }
    } else if (stirCam) {
      const shot = stirCloseShot({ W, H, land, seat: mySeat(), topView });
      if (shot) { el = shot.el; th = shot.th; dist = shot.dist; tx = shot.tx; tz = shot.tz; fov = shot.fov; ox = shot.ox; oy = shot.oy; ly = shot.ly; }
    }
  }
  const go = { el, th, dist, ox, oy, fov, tx, tz }; const f = camT ? 1 - Math.exp(-dt*(peek ? 9 : diceCamNow ? 3.4 : stirCam ? 7.2 : 6)) : 1;
  for (const k in go) { let d = go[k] - (camPos[k] ?? go[k]); if (k === 'th') d = Math.atan2(Math.sin(d), Math.cos(d)); camPos[k] = camT ? camPos[k] + d*f : go[k]; } camT = 1;
  const c = camPos; cam.fov = c.fov; cam.position.set(c.tx + Math.sin(c.th)*Math.cos(c.el)*c.dist, Math.sin(c.el)*c.dist, c.tz + Math.cos(c.th)*Math.cos(c.el)*c.dist);
  cam.up.set(-Math.sin(c.th)*.001, 1, -Math.cos(c.th)*.001); cam.lookAt(c.tx, ly, c.tz); cam.setViewOffset(W, H, c.ox, c.oy, W, H); cam.updateMatrixWorld();
  scene.fog.near = c.dist*1.5; scene.fog.far = c.dist*3.2;
}

/* ---------- 每一格 ---------- */
let last = performance.now(), sentT = 0, lastS = '', mixT = 0, hitSeen = 0, syncT = 0;
const visPos = new Float32Array(N*3), HAND_BOOST = 1.29, HAND_BOOST_MOBILE = 1.32;
let handBoostLock = 0, handULimLock = 0, handFitKey = '', handFitSpan1 = 0;
const handWantScale = () => isMobile() ? HAND_BOOST_MOBILE : HAND_BOOST;
const handULimNow = () => handULimLock || (handULimLock = isMobile() ? 34.15 : LAY_U_LIM);
const handBoostNow = () => handBoostLock || handWantScale();
const seatUO = (s, x, z) => { const c = Math.cos(s*Math.PI/2), n = Math.sin(s*Math.PI/2); return [x*c - z*n, x*n + z*c]; };
const seatXZ = (s, u, o) => { const c = Math.cos(s*Math.PI/2), n = Math.sin(s*Math.PI/2); return [u*c + o*n, -u*n + o*c]; };
let handSlotU = [];
const handVisU = new Map(), handVisS = new Map();
let handTargetSig = '', handTargetAt = 0, handCamDist = 0, handPlayAt = 0;
function projectStageX(x, y, z) {
  if (!cam) return W / 2;
  const v = new THREE.Vector3(x, y, z).project(cam);
  return (v.x + 1) / 2 * W;
}
function measureHandSpanPx(scale) {
  const me = mySeat(), vis = stableHandVisual(17, true, 1, 80, scale);
  if (!vis.tiles.length) return 0;
  const o = Math.min(LAY_HAND_O, 34.92 - 1.22 * scale), half = LAY_TW / 2 * scale;
  const y = 2.2 + 0.7 * (scale - 1);
  const left = vis.tiles[0].u - half, right = vis.tiles[vis.tiles.length - 1].u + half;
  const [x0, z0] = seatXZ(me, left, o), [x1, z1] = seatXZ(me, right, o);
  return Math.abs(projectStageX(x1, y, z1) - projectStageX(x0, y, z0));
}
function lockHandFitScale() {
  if (!cam || !W || !H) return handBoostNow();
  if (!table || table.G.ph !== PH.play || topView || diceCamNow) { handPlayAt = 0; return handBoostNow(); }
  const key = W + 'x' + H + ':' + (rot ? 1 : 0) + ':' + (isMobile() ? 1 : 0) + ':' + mySeat();
  if (handBoostLock && handFitKey === key) return handBoostLock;
  const now = performance.now();
  if (!handPlayAt) handPlayAt = now;
  if (now - handPlayAt < 480) return handBoostNow();
  if (handCamDist && Math.abs((camPos.dist || 0) - handCamDist) > 0.35) return handBoostNow();
  const span1 = measureHandSpanPx(1);
  handFitSpan1 = span1;
  if (land && isMobile()) {
    const safe = stageSafeInsets();
    const margin = Math.max(84, safe.l + 40, safe.r + 40, Math.round(W * 0.11));
    const target = Math.max(120, Math.min(W * 0.72, W - margin * 2));
    let scale = target / Math.max(1, span1);
    scale = Math.max(scale, 1.16);
    scale = Math.max(1.08, Math.min(1.72, scale));
    const fit = (W - margin * 2) / Math.max(1, span1);
    scale = Math.min(scale, Math.max(1.08, fit));
    const spanCap = (W * 0.73) / Math.max(1, span1);
    scale = Math.min(scale, Math.max(1.08, spanCap));
    handULimLock = Math.max(34.15, handSpan17(scale) / 2 + 0.6);
    handBoostLock = scale;
  } else {
    const want = Math.min(handWantScale(), stableHandScale(handWantScale(), handULimNow()));
    const margin = isMobile() ? Math.max(14, Math.round(W * 0.028)) : 18;
    handBoostLock = fitHandScaleToView(want, span1, W, margin);
  }
  handFitKey = key;
  return handBoostLock;
}
function pinLocalHandShown() {
  const t = table, E = t?.E, me = mySeat();
  if (!t || !E || t.G.ph !== PH.play || t.G.seats[me] !== t.me || E.r || drag?.hand) return;
  const insts = [];
  let sig = '';
  for (const id of (t.view?.hid?.[me] || [])) {
    const i = instOf.get(id); if (i === undefined) continue;
    insts.push(i);
    const o = i * 7;
    sig += id + ':' + target[o].toFixed(2) + ',' + target[o + 1].toFixed(2) + ',' + target[o + 2].toFixed(2) + ';';
    if (handTileFlying(seatUO(me, shown[o], shown[o + 2])[1], shown[o + 1], LAY_HAND_O) || handTileFlying(seatUO(me, target[o], target[o + 2])[1], target[o + 1], LAY_HAND_O)) return;
  }
  const now = performance.now();
  if (sig !== handTargetSig) { handTargetSig = sig; handTargetAt = now; return; }
  if (now - handTargetAt < 90) return;
  pinRestingTiles(shown, target, insts, 0.12);
}
function concealOpponentHandsTop(M) { // 俯視時別人未攤開的手牌蓋著，綠背朝上，不可露出空白牌面
  const t = table, E = t?.E, me = mySeat();
  if (!topView || !t || !E || t.G.ph < PH.play || E.r) return;
  const mine = new Set(t.view?.hid?.[me] || []);
  for (let s = 0; s < 4; s++) {
    if (s === me) continue;
    const q = qmul(qy(s * Math.PI / 2), DOWN), x = q[0], y = q[1], z = q[2], w = q[3];
    for (let i = 0; i < N; i++) {
      if (mine.has(idAt[i])) continue;
      const [, o] = seatUO(s, shown[i * 7], shown[i * 7 + 2]);
      if (o < 31.2 || shown[i * 7 + 1] < 1.45 || shown[i * 7 + 1] > 4.4) continue;
      M[i * 16] = 1 - 2 * (y * y + z * z); M[i * 16 + 1] = 2 * (x * y + z * w); M[i * 16 + 2] = 2 * (x * z - y * w); M[i * 16 + 3] = 0;
      M[i * 16 + 4] = 2 * (x * y - z * w); M[i * 16 + 5] = 1 - 2 * (x * x + z * z); M[i * 16 + 6] = 2 * (y * z + x * w); M[i * 16 + 7] = 0;
      M[i * 16 + 8] = 2 * (x * z + y * w); M[i * 16 + 9] = 2 * (y * z - x * w); M[i * 16 + 10] = 1 - 2 * (x * x + y * y); M[i * 16 + 11] = 0;
      M[i * 16 + 13] = 1.05;
    }
  }
}
function paintOwnHand(M) { // 只重排自己看到的手牌位置，桌上真實座標仍由伺服器決定
  const t = table, E = t?.E, me = mySeat();
  if (!t || !E || (t.G.ph !== PH.deal && t.G.ph !== PH.play) || t.G.seats[me] !== t.me || E.r) { handSlotU = []; return; }
  const ids = refreshHandOrder(false); if (ids.length < 1) { handSlotU = []; return; }
  const drawn = drawnHid();
  const vis = stableHandVisual(ids.length, drawn >= 0 && ids[ids.length - 1] === drawn, 1, handULimNow());
  if (vis.tiles.length !== ids.length) return;
  handSlotU = vis.tiles.map(s => s.u);
  ids.forEach((id, k) => {
    const i = instOf.get(id), sl = vis.tiles[k]; if (i === undefined || !sl) return;
    const y = shown[i * 7 + 1], o = seatUO(me, shown[i * 7], shown[i * 7 + 2])[1];
    if (handKeepFlight(o, y, LAY_HAND_O)) return;
    const [x, z] = seatXZ(me, sl.u, LAY_HAND_O);
    M[i*16+12] = x; M[i*16+14] = z;
  });
}
function scaleInst(M, i, s) { const o = i*16; M[o] *= s; M[o+1] *= s; M[o+2] *= s; M[o+4] *= s; M[o+5] *= s; M[o+6] *= s; M[o+8] *= s; M[o+9] *= s; M[o+10] *= s; }
function boostOwnHand(M, dt) { // 只放大自己看到的手牌，桌上真實位置不變
  for (let i = 0; i < N; i++) { visPos[i*3] = M[i*16+12]; visPos[i*3+1] = M[i*16+13]; visPos[i*3+2] = M[i*16+14]; }
  const t = table, E = t?.E, me = mySeat();
  if (!t || !E || (t.G.ph !== PH.deal && t.G.ph !== PH.play) || t.G.seats[me] !== t.me || E.r) { handVisU.clear(); handVisS.clear(); return; }
  const hid = refreshHandOrder(false), dragI = drag?.moved && drag.mode !== 'horiz' ? instOf.get(drag.i) : undefined;
  const live = new Set(hid);
  for (const id of [...handVisU.keys()]) if (!live.has(id)) { handVisU.delete(id); handVisS.delete(id); }
  const scale = lockHandFitScale();
  if (dragI !== undefined) { scaleInst(M, dragI, scale); visPos[dragI*3] = M[dragI*16+12]; visPos[dragI*3+1] = M[dragI*16+13]; visPos[dragI*3+2] = M[dragI*16+14]; }
  if (hid.length < 1) return;
  const drawn = drawnHid();
  const vis = stableHandVisual(hid.length, drawn >= 0 && hid[hid.length - 1] === drawn, scale, handULimNow(), scale);
  const oVis = Math.min(LAY_HAND_O, 34.92 - 1.22 * vis.scale);
  hid.forEach((id, k) => {
    const i = instOf.get(id), sl = vis.tiles[k]; if (i === undefined || !sl || i === dragI) return;
    const y0 = shown[i * 7 + 1], oPhys = seatUO(me, shown[i * 7], shown[i * 7 + 2])[1];
    const flying = handTileFlying(oPhys, y0, LAY_HAND_O);
    const approach = flying ? handApproach(oPhys, y0, LAY_HAND_O) : 1;
    const uPhys = seatUO(me, shown[i * 7], shown[i * 7 + 2])[0];
    if (handKeepFlight(oPhys, y0, LAY_HAND_O)) {
      handVisU.set(id, uPhys); handVisS.set(id, 1);
      visPos[i*3] = M[i*16+12]; visPos[i*3+1] = M[i*16+13]; visPos[i*3+2] = M[i*16+14];
      return;
    }
    if (!handVisU.has(id)) handVisU.set(id, uPhys);
    const uTarget = flying ? (uPhys + (sl.u - uPhys) * approach) : sl.u;
    const sTarget = flying ? (1 + (vis.scale - 1) * approach) : vis.scale;
    const u = lerpHandValue(handVisU.get(id), uTarget, dt, flying ? 11 : 16);
    const s = lerpHandValue(handVisS.get(id), sTarget, dt, flying ? 10 : 18);
    handVisU.set(id, u); handVisS.set(id, s);
    const lift = .7 * (s - 1);
    const oDraw = oPhys + (oVis - oPhys) * (flying ? approach : 1);
    const [x, z] = seatXZ(me, u, oDraw);
    const yKeep = M[i*16+13];
    scaleInst(M, i, s); M[i*16+12] = x; M[i*16+14] = z; M[i*16+13] = yKeep + lift;
    visPos[i*3] = x; visPos[i*3+1] = M[i*16+13]; visPos[i*3+2] = z;
  });
}
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(.05, (now-last)/1000); last = now; const t = table;
  if (t && now - syncT > 120) { syncT = now; sync(); }
  if (t?.G.ph === PH.dice && diceInterp) diceShown = diceInterp.sample(now);
  else if (!t || t.G.ph !== PH.dice) diceShown = null;
  washTick();
  if (t) { paintWashCountdown(); paintCallout(calloutTick(callClock, now)); }
  voiceWatchdog(now);
  const hw = !!t && (!!prac || hot(t.G.ph)); document.body.classList.toggle('hotw', hw); document.body.classList.toggle('rub', hw && !prac && ptr.size > 0); // 手還在牌上時，另一隻手碰到按鈕不算
  if (gatherAnim && (t?.G.ph === PH.build || diceHold)) {
    gatherAnim.t += dt; const plan = gatherAnim.plan, P0 = gatherAnim.P;
    let finished = 1;
    for (let i = 0; i < N; i++) { const w = plan[i]; if (!w) continue;
      const at = (o, y) => [w.u*w.c + o*w.n, y, -w.u*w.n + o*w.c], wait = w.j*.03 + w.side*.05;
      let p = [...P0.subarray(i*7, i*7+3)], q = [...P0.subarray(i*7+3, i*7+7)];
      const st = [{ t: wait, d: .95, p: at(w.up ? WD + 3.7 : WD, TH/2), q: w.q, h: 4.5 }];
      if (w.up) st.push({ t: 1.95 + w.j*.018, d: .55, p: at(WD, TH*1.5), q: w.q, h: 2.6 });
      const endT = st[st.length-1].t + st[st.length-1].d;
      if (gatherAnim.t < endT) finished = 0;
      for (const s of st) { if (gatherAnim.t <= s.t) break; const k = Math.min(1, (gatherAnim.t - s.t)/s.d), e = ease(k); p = [0,1,2].map(j => p[j] + (s.p[j]-p[j])*e); p[1] += Math.sin(Math.PI*k)*s.h; q = slerp(q, s.q, e); }
      target.set([...p, ...q], i*7);
      const up = 1 - 2 * (q[0] * q[0] + q[2] * q[2]);
      if (up <= -0.25) kindAt[i] = -1; }
    if (finished) { snapGatherPose(plan); gatherAnim.done = 1; }
  }
  const src = prac ? prac.P : gatherAnim ? target : null, M = body.instanceMatrix.array;
  if (src) shown.set(src); else if (!tickWash(now, dt) && !tickStir(now, dt) && !tickPredict(now, dt)) {
    if (diceHold) { shown.set(target); diceHold = 0; }
    else sampleShown(now);
    pinStirShown();
    pinLocalHandShown();
  }
  const f = prac || gatherAnim || diceHold ? 1 : 1 - Math.exp(-dt*18);
  syncShadow();
  for (let i = 0; i < N; i++) { const o = i*7, x = shown[o+3], y = shown[o+4], z = shown[o+5], w = shown[o+6], m = i*16;
    M[m] = 1-2*(y*y+z*z); M[m+1] = 2*(x*y+z*w); M[m+2] = 2*(x*z-y*w); M[m+3] = 0;
    M[m+4] = 2*(x*y-z*w); M[m+5] = 1-2*(x*x+z*z); M[m+6] = 2*(y*z+x*w); M[m+7] = 0;
    M[m+8] = 2*(x*z+y*w); M[m+9] = 2*(y*z-x*w); M[m+10] = 1-2*(x*x+y*y); M[m+11] = 0;
    M[m+12] = shown[o]; M[m+13] = shown[o+1]; M[m+14] = shown[o+2]; M[m+15] = 1; }
  const E = t?.E, mv = (i, x, y, z) => { M[i*16+12] = x; M[i*16+13] = y; M[i*16+14] = z; };
  if (topView && E && t.G.ph >= PH.play && t.G.seats[mySeat()] === t.me && !E.r) { // 俯視時自己的手牌放平給自己看，位置不變
    const th = mySeat()*Math.PI/2, [x, y, z, w] = qmul(qy(th), [Math.sin(.11), 0, 0, Math.cos(.11)]); for (const id of (t.view?.hid?.[mySeat()] || [])) { const i = instOf.get(id); if (i === undefined || shown[i*7+1] >= 2.6) continue; M.set([1-2*(y*y+z*z), 2*(x*y+z*w), 2*(x*z-y*w), 0, 2*(x*y-z*w), 1-2*(x*x+z*z), 2*(y*z+x*w), 0, 2*(x*z+y*w), 2*(y*z-x*w), 1-2*(x*x+y*y), 0, shown[i*7], 1.6, shown[i*7+2], 1], i*16); } }
  concealOpponentHandsTop(M);
  if (cam) { aim(now, dt); handCamDist = camPos.dist || handCamDist; lockHandFitScale(); }
  paintOwnHand(M);
  if (t && E && t.G.ph === PH.play) { if (sel >= 0 && !(t.view?.hid?.[mySeat()] || []).includes(sel)) sel = -1; const inst = instOf.get(sel); if (drag?.moved && drag.mode !== 'horiz') { const di = instOf.get(drag.i); if (di !== undefined) mv(di, drag.x, 4, drag.z); } else if (drag?.hand && drag.mode === 'horiz') { const di = instOf.get(drag.i); if (di !== undefined) { const [u, o] = seatUO(mySeat(), drag.x, drag.z); const [x, z] = seatXZ(mySeat(), u, Math.max(o, 32.4)); mv(di, x, 3.4, z); } } else if (inst !== undefined) M[inst*16+13] += 1.3; }
  boostOwnHand(M, dt);
  let mk = -1; if (t && t.G.ph === PH.play && E) { if (E.s === 'draw') mk = instOf.get(E.w[0]) ?? -1; else if (E.l >= 0 && (E.s === 'claim' || E.s === 'rob')) { for (let i = 0; i < N; i++) if (kindAt[i] === kOf(E.l) && shown[i*7+1] < 1.6) { mk = i; break; } } }
  glow.visible = mk >= 0;
  if (mk >= 0) { glow.position.set(shown[mk*7], E.s === 'draw' ? shown[mk*7+1] + 1.06 : .06, shown[mk*7+2]); glow.scale.setScalar(E.s === 'draw' ? .85 : 1); glow.rotation.y = Math.atan2(2*(shown[mk*7+6]*shown[mk*7+4]+shown[mk*7+3]*shown[mk*7+5]), 1-2*(shown[mk*7+3]**2+shown[mk*7+4]**2)); glow.material.opacity = .75 + .25*Math.sin(now/160); }
  const dc = (diceShown && diceShown.length >= 21) ? diceShown : t?.G.dc; diceM.forEach((m, k) => { m.visible = !!dc && !!t && Array.isArray(dc); if (!m.visible) return; const a = dc.slice(k*7, k*7+7); m.position.set(a[0]/50, a[1]/50, a[2]/50); m.quaternion.set(a[3], a[4], a[5], a[6]).normalize();
    if (drag?.dice) { const pose = diceHoldPose(drag.x, drag.z, drag.vx || 0, drag.vz || 0, now)[k]; m.position.set(pose.p[0], pose.p[1], pose.p[2]); m.quaternion.set(pose.q[0], pose.q[1], pose.q[2], pose.q[3]); } }); diceM.forEach(m => m.userData.on = m.visible);
  body.instanceMatrix.needsUpdate = true; face.instanceMatrix.array.set(M);
  if (face) { const F = face.instanceMatrix.array, off = face.geometry.getAttribute('aOff');
    for (let i = 0; i < N; i++) { const k = prac ? kindOf(i) : (washOn && washView ? washRenderKind(i, washView, washFlip, washKind, kindAt) : kindAt[i]);
      if (k < 0) { F.fill(0, i*16, i*16+15); if (off) { off.array[i*2] = 0; off.array[i*2+1] = 0; } }
      else if (off) { off.array[i*2] = (k % 8)/8; off.array[i*2+1] = 1 - (Math.floor(k/8)+1)/6; } }
    if (off) off.needsUpdate = true; }
  face.instanceMatrix.needsUpdate = true;
  handM.forEach(h => h.visible = false); if (prac) pracTick(now, dt);
  if (t && hot(t.G.ph)) {
    { const s = mySeat(), lim = handLim(); for (let i = 0; i < 2; i++) { const h = mine.hands[i]; if (!Array.isArray(h)) continue; const m = handM[s*2+i], x = num(h[0], -lim, lim), z = num(h[1], -lim, lim), y = h[2] === 1 ? 10 : 3.4;
        m.visible = true; m.rotation.y = s*Math.PI/2; m.position.set(x, y, z); } }
    if (t.hh) for (const q in t.hh) { const s = q & 3; if (s === mySeat()) continue; const hs = bhHands(t.hh[q]); hs.forEach((h, i) => { const m = handM[s*2+i]; if (!m || m.visible) return; const k = m.userData.on ? 1-Math.exp(-dt*18) : 1, lim = handLim(); m.visible = true; m.rotation.y = s*Math.PI/2; m.position.set(m.position.x+(num(h[0], -lim, lim)-m.position.x)*k, h[2] === 1 ? 10 : 3.4, m.position.z+(num(h[1], -lim, lim)-m.position.z)*k); }); }
    if (t.G.ph === PH.wash && nb && now - mixT > 500) { mixT = now; mix = mixed(predOn ? shown : target, nb); hudMix(); }
  }
  if (t && (hot(t.G.ph) || P5(t.G.ph))) {
    if (t.G.st[1] !== hitSeen) { const d = t.G.st[1]-hitSeen; hitSeen = t.G.st[1]; if (d > 0 && d < 400) clack(d, t.G.h); }
  }
  handM.forEach(h => h.userData.on = h.visible);
  if (t) { placeSeats(); paintDecisionBars(); } if (typeof tickTing === 'function') tickTing(now); ren.render(scene, cam);
}
const picker = G => { for (let k = 0; k < 4; k++) { const s = ((G.po || 0) + k) % 4; if (G.pk[s] < 0 && G.seats[s]) return s; } return -1; };
const stats0 = G => { if (G.ph === PH.wash) { G.st = [0, 0, 0]; hitSeen = 0; } };

/* ---------- 聲音：牌撞牌 ---------- */
let ac, nz;
let micSys = null;
let sfxLive = 0, audioUnlocked = false;
const audioRetry = makeRetryQueue();
function syncAudioSession() {
  applyAudioSession(desiredAudioSessionType(!!(micSys?.wantsCapture || micSys?.capturing)));
}
function fillNoise(ctx) {
  nz = ctx.createBuffer(1, 2400, ctx.sampleRate);
  const d = nz.getChannelData(0);
  let s = 11;
  for (let i = 0; i < d.length; i++) { s = s*16807 % 2147483647; d[i] = (s/1073741823-1)*Math.exp(-i/260); }
}
function recoverSharedContext(ctx) {
  return recoverAudioContext(ctx || ac).then(ok => {
    if (ok || (ctx || ac)?.state === 'running') { warmVoices(); flushAudioRetries(); }
    return ok;
  });
}
function flushAudioRetries() {
  if (!sound || playbackBlocked(ac)) return;
  const jobs = takeRetries(audioRetry);
  let clackJob = null;
  for (const job of jobs) {
    if (job.kind === 'clack') clackJob = job;
    else if (job.kind === 'voice') voiceQ.push(job.preview ? { pack: job.pack, clip: job.clip, preview: true } : [job.pack, job.clip, job.fallback || '']);
  }
  if (voiceQ.length) {
    trimVoiceQueue(voiceQ, ROOM_VOICE_QUEUE_MAX);
    drainVoice();
  }
  if (clackJob) clack(clackJob.n, clackJob.loud);
}
function audio(gesture) {
  try {
    syncAudioSession();
    const Ctor = audioContextCtor(window);
    if (!Ctor) return ac;
    if (!ac || ac.state === 'closed') {
      ac = new Ctor();
      fillNoise(ac);
    }
    ac.__mjOnRecovered = flushAudioRetries;
    bindAudioContextRecovery(ac, recoverSharedContext);
    if (gesture && (!audioUnlocked || playbackBlocked(ac))) playSilentUnlock(ac);
    if (gesture) audioUnlocked = true;
    if (audioNeedsResume(ac.state) || ac.state !== 'running') recoverSharedContext(ac);
    else if (!vWarm) warmVoices();
    return ac;
  } catch { return ac; }
}
function unlockAudioGesture() { audio(true); voiceWatchdog(performance.now()); }
function resumeAudioSoon() {
  if (typeof document !== 'undefined' && document.hidden) return;
  audio(false);
  voiceWatchdog(performance.now());
}
addEventListener('pointerdown', unlockAudioGesture, true);
addEventListener('touchstart', unlockAudioGesture, true);
addEventListener('keydown', unlockAudioGesture, true);
document.addEventListener('visibilitychange', () => { if (!document.hidden) resumeAudioSoon(); });
addEventListener('focus', resumeAudioSoon);
addEventListener('pageshow', resumeAudioSoon);
bindRouteRecovery(() => { if (!document.hidden) resumeAudioSoon(); });
try { applyAudioSession(AUDIO_SESSION_PLAYBACK); } catch {}
let clackAt = 0;
let duckGame = false, callVol = 1, chatVol = 1;
function gameGain() { return calloutGain(sound, callVol, duckGame) * capturePlaybackGain(!!micSys?.capturing); }
function clack(n, loud) {
  if (!sound) return;
  if (!ac) audio(false);
  if (!ac) return;
  if (playbackBlocked(ac)) {
    enqueueRetry(audioRetry, { kind: 'clack', n, loud });
    recoverSharedContext(ac);
    return;
  }
  if (!canStartSfx(sfxLive, isMobile())) return;
  const t = ac.currentTime; if (t - clackAt < (isMobile() ? 0.04 : 0.028)) return; clackAt = t;
  n = Math.min(isMobile() ? 3 : 4, n);
  for (let i = 0; i < n; i++) { const a = t + i*.011, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), v = (hitSeen*31 + i*57) % 100/100;
    s.buffer = nz; s.playbackRate.value = .8 + v*.7; f.type = 'bandpass'; f.frequency.value = 1700 + v*2300; f.Q.value = 3.2; g.gain.value = gameGain() * (.12 + num(loud, 0, 1)*.8)/Math.sqrt(n); s.connect(f).connect(g).connect(ac.destination); sfxLive++; s.start(a); s.onended = () => { sfxLive = Math.max(0, sfxLive - 1); try { s.disconnect(); f.disconnect(); g.disconnect(); } catch {} }; }
}

/* ---------- 語音：打牌、吃碰槓、補花、胡牌 ---------- */
const VOICE_PACKS = [['auto', '四家各配不同聲'], ['xiaobao', '小寶（熱血實況）'], ['lucy', 'Lucy（元氣女聲）'], ['tiffy', 'Tiffy（自信女聲）'], ['hardy', 'Hardy（豪邁阿伯）'], ['xiaobai', '小白（俏皮戲精）'], ['djallen', 'DJ Allen（燃系DJ）'], ['off', '關閉語音']];
const VOICE_IDS = ['xiaobao', 'lucy', 'tiffy', 'hardy', 'xiaobai', 'djallen'];
const VOICE_SHORT = { auto: '各家聲', xiaobao: '小寶', lucy: 'Lucy', tiffy: 'Tiffy', hardy: 'Hardy', xiaobai: '小白', djallen: 'DJ', off: '語音關' };
const MELD_SAY = { c: 'chi', p: 'pon', k: 'kong', a: 'ankong', j: 'addkong' };
const VOICE_VER = (typeof window !== 'undefined' && window.__VOICE_VER__) || '';
function voiceUrl(pack, clip) { return '/voices/' + pack + '/' + clip + '.mp3' + (VOICE_VER ? '?v=' + VOICE_VER : ''); }
let voiceMode = VOICE_PACKS.some(x => x[0] === store('mj-voice')) ? store('mj-voice') : 'auto';
window.__mjVoice = voiceMode;
let voiceReady = false, voicePrev = null, voiceBusy = false, vSrc = null, vGain = null, vHtml = null, vWarm = 0, vClip = '';
const voicePlay = makeVoicePlayState();
let voiceWatchTimer = 0;
const voiceQ = [], vBuf = new Map(), vWait = new Map(), vRaw = new Map();
const phaseVoiceTrack = makePhaseVoiceTracker();
const roomVoiceTrack = makeRoomVoiceTracker();
const tileClip = k => k < 0 || k > 33 ? '' : k < 9 ? 'm' + (k + 1) : k < 18 ? 'p' + (k - 8) : k < 27 ? 's' + (k - 17) : 'z' + (k - 26);
function localSeat() { return table ? table.G.seats.indexOf(table.me) : -1; }
function myVoicePack() {
  if (voiceMode === 'off') return '';
  if (VOICE_IDS.includes(voiceMode)) return voiceMode;
  const seat = localSeat();
  const v = seat >= 0 ? table?.G?.voices?.[seat] : '';
  if (VOICE_IDS.includes(v)) return v;
  return VOICE_IDS[0];
}
function packForSeat(seat) {
  if (voiceMode === 'off') return '';
  const v = table?.G?.voices?.[seat];
  if (VOICE_IDS.includes(v)) return v;
  if (VOICE_IDS.includes(voiceMode) && seat === localSeat()) return voiceMode;
  const n = parseInt(table?.code, 10) || 0;
  return VOICE_IDS[((n + (seat | 0)) % 6 + 6) % 6];
}
function fillVoiceSelect(el, short) {
  if (!el) return;
  el.replaceChildren(...VOICE_PACKS.map(([id, lab]) => { const o = document.createElement('option'); o.value = id; o.textContent = short ? VOICE_SHORT[id] : lab; return o; }));
  el.value = voiceMode;
}
function bindVoiceUi() {
  fillVoiceSelect($('voice'), false); fillVoiceSelect($('voice2'), true);
  const on = e => { audio(); setVoiceMode(e.target.value, true); };
  if ($('voice')) $('voice').onchange = on;
  if ($('voice2')) $('voice2').onchange = on;
}
function setVoiceMode(id, preview) {
  voiceMode = VOICE_PACKS.some(x => x[0] === id) ? id : 'auto';
  store('mj-voice', voiceMode);
  window.__mjVoice = voiceMode;
  if ($('voice') && $('voice').value !== voiceMode) $('voice').value = voiceMode;
  if ($('voice2') && $('voice2').value !== voiceMode) $('voice2').value = voiceMode;
  if (table) say({ k: 'voice', v: voiceMode });
  vWarm = 0; warmVoices();
  if (preview && voiceMode !== 'auto' && voiceMode !== 'off') { voiceQ.length = 0; playLocalVoicePreview(voiceMode); }
}
function playLocalVoicePreview(pack) {
  if (!pack || pack === 'auto' || pack === 'off' || !sound) return;
  playVoiceClip(pack, 'hello', true);
}
function warmVoices() {
  if (voiceMode === 'off') return;
  const packs = voiceMode === 'auto' ? VOICE_IDS : [voiceMode];
  const clips = ['m1', 'pon', 'hu', 'hello', 'zimo', 'chi', 'kong', 'bh_manguan', 'bh_dasanyuan', 'bh_qingyise', 'ph_seat', 'ph_wash', 'ph_gather', 'ph_dice', 'ph_deal', 'ph_draw_game', 'ph_next_round', 'ph_add_bot', 'ph_start_seat', 'ph_stir_winds', 'ph_tap_wash'];
  if (!vWarm) {
    vWarm = 1;
    const kick = () => { for (const p of packs) for (const c of clips) loadVoice(p, c); };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(kick, { timeout: 800 });
    else setTimeout(kick, 0);
    return;
  }
  if (!ac) return;
  for (const p of packs) for (const c of clips) {
    const key = p + '/' + c;
    if (vRaw.has(key) && !isDecodedBuffer(vBuf.get(key))) loadVoice(p, c);
  }
}
function loadVoice(pack, clip) {
  const key = pack + '/' + clip;
  if (isDecodedBuffer(vBuf.get(key))) return Promise.resolve(vBuf.get(key));
  if (vWait.has(key)) return vWait.get(key);
  const job = (async () => {
    let raw = vRaw.get(key);
    if (!raw) {
      const r = await fetch(voiceUrl(pack, clip));
      if (!r.ok) throw new Error('voice');
      raw = await r.arrayBuffer();
      vRaw.set(key, raw);
    }
    if (!ac) audio(false);
    if (ac && playbackBlocked(ac)) await recoverAudioContext(ac);
    if (ac) {
      const buf = await decodeAudioBytes(ac, raw);
      if (buf) { vBuf.set(key, buf); return buf; }
    }
    return null;
  })().catch(() => null).finally(() => vWait.delete(key));
  vWait.set(key, job); return job;
}
function stopVoice(hard) {
  const now = ac?.currentTime || 0;
  if (vGain && ac && !hard) { try { vGain.gain.cancelScheduledValues(now); vGain.gain.setValueAtTime(Math.max(.001, vGain.gain.value), now); vGain.gain.linearRampToValueAtTime(.001, now + .07); vSrc?.stop(now + .08); } catch {} }
  else { try { vSrc?.stop(); } catch {} }
  try { vSrc?.disconnect(); vGain?.disconnect(); } catch {}
  vSrc = vGain = null;
  if (vHtml) { try { vHtml.pause(); } catch {} vHtml = null; }
  try { speechSynthesis.cancel(); } catch {}
  voiceBusy = false; vClip = '';
  voicePlayFinish(voicePlay, voicePlay.gen);
  if (voiceWatchTimer) { clearTimeout(voiceWatchTimer); voiceWatchTimer = 0; }
  micSys?.noteGameVoice(false);
}
function voiceWatchdog(now) {
  if (voicePlayWatchdog(voicePlay, now) || (voiceBusy && voicePlay.watchdogAt && now >= voicePlay.watchdogAt)) {
    stopVoice(true); drainVoice();
  }
}
function armVoiceWatch(durationSec) {
  const gen = voicePlayStart(voicePlay, vClip, performance.now(), durationSec);
  if (voiceWatchTimer) clearTimeout(voiceWatchTimer);
  voiceWatchTimer = setTimeout(() => { if (voicePlay.gen === gen) { stopVoice(true); drainVoice(); } }, clipWatchdogMs(durationSec));
}
function speakZh(text) {
  if (!text || !sound || voiceMode === 'off') { voiceBusy = false; vClip = ''; drainVoice(); return; }
  try {
    const u = new SpeechSynthesisUtterance(String(text));
    u.lang = 'zh-TW'; u.rate = 1.02;
    voiceBusy = true; vClip = 'tts';
    armVoiceWatch(2.2);
    micSys?.noteGameVoice(true, 'tts');
    u.onend = u.onerror = () => { voiceBusy = false; vClip = ''; voicePlayFinish(voicePlay, voicePlay.gen); micSys?.noteGameVoice(false); drainVoice(); };
    speechSynthesis.speak(u);
  } catch { voiceBusy = false; vClip = ''; micSys?.noteGameVoice(false); drainVoice(); }
}
function playDecodedClip(buf) {
  const src = ac.createBufferSource(), g = ac.createGain();
  src.buffer = buf; g.gain.value = gameGain(); src.connect(g).connect(ac.destination); src.start();
  vSrc = src; vGain = g;
  armVoiceWatch(buf.duration);
  src.onended = () => { if (vSrc === src) { vSrc = vGain = null; voiceBusy = false; vClip = ''; voicePlayFinish(voicePlay, voicePlay.gen); micSys?.noteGameVoice(false); drainVoice(); } };
}
function queueVoiceRetry(pack, clip, preview, fallback) {
  enqueueRetry(audioRetry, { kind: 'voice', pack, clip, preview: !!preview, fallback: fallback || '' });
}
async function playVoiceClip(pack, clip, preview, fallback) {
  if (!pack && !fallback) return;
  if (!preview && (!sound || voiceMode === 'off')) return;
  if (preview && !sound) return;
  audio(false);
  stopVoice(false);
  voiceBusy = true; vClip = clip || 'tts';
  armVoiceWatch(1.6);
  micSys?.noteGameVoice(true, clip);
  if (ac && playbackBlocked(ac)) await recoverAudioContext(ac);
  if (!ac || playbackBlocked(ac)) {
    queueVoiceRetry(pack, clip, preview, fallback);
    voiceBusy = false; vClip = ''; voicePlayFinish(voicePlay, voicePlay.gen); micSys?.noteGameVoice(false);
    return;
  }
  let data = pack && clip ? await Promise.race([loadVoice(pack, clip), new Promise(ok => setTimeout(() => ok(null), VOICE_LOAD_TIMEOUT_MS))]) : null;
  if (!isDecodedBuffer(data) && pack && clip) data = await loadVoice(pack, clip);
  if (!isDecodedBuffer(data)) {
    if (fallback) { speakZh(fallback); return; }
    if (pack && clip && vRaw.has(pack + '/' + clip)) queueVoiceRetry(pack, clip, preview, fallback);
    voiceBusy = false; vClip = ''; micSys?.noteGameVoice(false); drainVoice(); return;
  }
  if (!preview && (!sound || voiceMode === 'off')) { voiceBusy = false; vClip = ''; micSys?.noteGameVoice(false); drainVoice(); return; }
  if (ac && playbackBlocked(ac)) await recoverAudioContext(ac);
  if (ac && !playbackBlocked(ac) && isDecodedBuffer(data)) {
    try { playDecodedClip(data); return; } catch {}
  }
  if (!ac || playbackBlocked(ac)) {
    queueVoiceRetry(pack, clip, preview, fallback);
    voiceBusy = false; vClip = ''; voicePlayFinish(voicePlay, voicePlay.gen); micSys?.noteGameVoice(false);
    return;
  }
  const url = voiceUrl(pack, clip);
  try {
    const a = new Audio(url);
    a.playsInline = true;
    a.setAttribute?.('playsinline', '');
    a.volume = htmlAudioVolume(gameGain());
    vHtml = a;
    a.onended = a.onerror = a.onabort = () => { if (vHtml === a) { vHtml = null; voiceBusy = false; vClip = ''; voicePlayFinish(voicePlay, voicePlay.gen); micSys?.noteGameVoice(false); drainVoice(); } };
    await a.play();
    armVoiceWatch(a.duration);
  } catch { voiceBusy = false; vClip = ''; voicePlayFinish(voicePlay, voicePlay.gen); micSys?.noteGameVoice(false); drainVoice(); }
}
function drainVoice() {
  if (voiceBusy || !voiceQ.length) return;
  if (ac && playbackBlocked(ac)) {
    recoverSharedContext(ac);
    return;
  }
  const item = voiceQ.shift();
  if (Array.isArray(item)) playVoiceClip(item[0], item[1], false, item[2]);
  else if (item && item.text) { stopVoice(false); speakZh(item.text); }
  else if (item) playVoiceClip(item.pack, item.clip, !!item.preview, item.fallback);
}
function cueVoice(cues, seat, clip) {
  const pack = packForSeat(seat); if (pack && clip) cues.push([pack, clip]);
}
function meldSig(E) { return (E?.m || [[], [], [], []]).map(ms => ms.map(m => m.t).join('')); }
function queueRoomCues(cues) {
  if (!cues || !cues.length) return;
  if (voiceMode === 'off' || !sound) return;
  const pack = myVoicePack();
  for (const c of cues) {
    if (c.clip) voiceQ.push([pack, c.clip, c.text || ROOM_VOICE_FALLBACK[c.clip] || '']);
    else if (c.text) voiceQ.push({ text: c.text });
  }
  trimVoiceQueue(voiceQ, ROOM_VOICE_QUEUE_MAX);
  drainVoice();
}
function roomSeatSnap() {
  const t = table, G = t?.G; if (!t || !G) return null;
  const humans = [], bots = [];
  (G.seats || []).forEach((id, i) => {
    if (!id) return;
    if (isBot(id)) bots.push(id);
    else if (!isAuto(id)) humans.push({ id, name: id === t.me ? t.name : nick(G.names?.[i] || '牌友') });
  });
  return { me: t.me, humans, bots };
}
function hearRoom() {
  const t = table; if (!t) return;
  queueRoomCues(roomVoiceTrack.step(roomSeatSnap(), voiceMode === 'off' || !sound));
}
function hearPhase() {
  const t = table, G = t?.G; if (!t || !G) return;
  const clips = phaseVoiceTrack.step(phaseVoiceSnap(G, t.E, { picker: picker(G), mySeat: localSeat() }), voiceMode === 'off' || !sound);
  if (!clips.length) return;
  const cues = [], pack = myVoicePack();
  for (const clip of clips) if (clip) cues.push([pack, clip, ROOM_VOICE_FALLBACK[clip] || '']);
  if (!cues.length) return;
  if (voiceBusy && isUrgentVoice(vClip)) { voiceQ.push(...cues); trimVoiceQueue(voiceQ, ROOM_VOICE_QUEUE_MAX); return; }
  voiceQ.push(...cues); trimVoiceQueue(voiceQ, ROOM_VOICE_QUEUE_MAX);
  drainVoice();
}
function hearTable() {
  const t = table, E = t?.E, G = t?.G; if (!t) return;
  hearPhase();
  if (!E) { voiceReady = false; voicePrev = null; return; }
  const snap = { dlen: E.d?.length || 0, lk: E.l >= 0 ? kOf(E.l) : -1, lf: E.lf ?? -1, melds: meldSig(E), fx: Array.isArray(G?.fx) ? G.fx[0] : 0, fxSeat: Array.isArray(G?.fx) ? G.fx[1] : 0, win: E.r ? E.q + E.r.k + E.r.w.map(x => x.s + ':' + x.f).join() : '' };
  if (!voiceReady) { voicePrev = snap; voiceReady = true; return; }
  const prev = voicePrev || snap; voicePrev = snap;
  if (voiceMode === 'off' || !sound) return;
  const cues = [];
  if (snap.win && snap.win !== prev.win && E.r?.k === 'hu') { const clip = huVoiceKey(E); for (const w of E.r.w) cueVoice(cues, w.s, clip || (w.f < 0 ? 'zimo' : 'hu')); }
  else {
    if (snap.dlen > prev.dlen && snap.lk >= 0 && snap.lk < 34) cueVoice(cues, snap.lf, tileClip(snap.lk));
    for (let s = 0; s < 4; s++) {
      const a = prev.melds[s] || '', b = snap.melds[s] || '';
      if (a === b) continue;
      if (b.length > a.length) cueVoice(cues, s, MELD_SAY[b[b.length - 1]]);
      else for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] === 'p' && b[i] === 'j') cueVoice(cues, s, 'addkong');
    }
    if (snap.fx > prev.fx) cueVoice(cues, snap.fxSeat, 'flower');
  }
  if (!cues.length) return;
  const incoming = clipOfVoiceItem(cues[0]);
  if (voiceBusy && !shouldInterruptVoice(vClip, incoming)) {
    voiceQ.push(...cues); trimVoiceQueue(voiceQ, TABLE_VOICE_QUEUE_MAX); return;
  }
  if (voiceBusy) stopVoice(false);
  const kept = voiceQ.filter(item => isUrgentClip(clipOfVoiceItem(item)));
  voiceQ.length = 0;
  voiceQ.push(...kept, ...cues);
  trimVoiceQueue(voiceQ, TABLE_VOICE_QUEUE_MAX);
  drainVoice();
}

/* ---------- 手勢 ---------- */
const ptr = new Map(), cv = $('view');
function at(e, y) { const [px, py] = local(e), v = new THREE.Vector2(px/W*2-1, 1-py/H*2); ray.setFromCamera(v, cam); const o = ray.ray.origin, d = ray.ray.direction, k = (y-o.y)/d.y, lim = handLim(); return [Math.round(num(o.x+d.x*k, -lim, lim)*50)/50, Math.round(num(o.z+d.z*k, -lim, lim)*50)/50]; }
const hold = e => { try { cv.setPointerCapture(e.pointerId); } catch {} };
/* 每個畫面都能往上滑看特寫；搓牌時桌面是用來搓的，所以從桌邊的木框開始滑 */
function look(e, tap) { if (drag) return; const [px, py] = local(e); hold(e); drag = { peek: 1, px, py, b: -1, tap, id: e.pointerId }; }
function offFelt(e) { const [px, py] = local(e); ray.setFromCamera(new THREE.Vector2(px/W*2-1, 1-py/H*2), cam); const o = ray.ray.origin, d = ray.ray.direction; if (d.y > -.02) return true; const k = -o.y/d.y, lim = washReach() ? HALF + 1.6 : HALF; return Math.abs(o.x + d.x*k) > lim || Math.abs(o.z + d.z*k) > lim; }
function pickWind([x, z], px, py) { // 風牌用伺服器給的臨時代號對到畫面上的牌，牌面仍然蓋著
  const G = table.G; if (G.ph !== PH.pick || picker(G) !== mySeat()) return; let best = -1, d = 7;
  for (let w = 0; w < 4; w++) {
    if (G.pk.includes(w)) continue;
    const id = table.view?.windIds?.[w], inst = id !== undefined ? instOf.get(id) : undefined; if (inst === undefined) continue;
    const k = Math.hypot(shown[inst*7]-x, shown[inst*7+2]-z); if (k < d) { d = k; best = w; }
  }
  if (best < 0 && Number.isFinite(px) && cam) { let bd = 34; for (let w = 0; w < 4; w++) { if (G.pk.includes(w)) continue; const id = table.view?.windIds?.[w], inst = id !== undefined ? instOf.get(id) : undefined; if (inst === undefined) continue; const v = new THREE.Vector3(shown[inst*7], shown[inst*7+1], shown[inst*7+2]).project(cam), dx = (v.x+1)/2*W-px, dy = (1-v.y)/2*H-py, k = Math.hypot(dx, dy); if (k < bd) { bd = k; best = w; } } }
  if (best >= 0) { mine.pt = [mine.pt[0]+1, best]; say({ pt: mine.pt }); }
}
for (const id of ['panel', 'res']) $(id).addEventListener('pointerdown', e => { if (table && ren && !e.target.closest('button')) look(e); }); // 面板的空白處也可以滑
cv.addEventListener('pointerdown', e => {
  audio(); if (!table || !ren) return;
  const G = table.G, seated = table.G.seats.indexOf(table.me) >= 0, edge = offFelt(e);
  if (hot(G.ph) && drag?.peek) { drag = null; peek = null; }
  if (drag?.peek) return;
  if (seated && P5(G.ph) && !(edge && G.ph === PH.dice)) { hold(e); if (!drag && grab(e)) { drag.id = e.pointerId; return; } if (drag) return; }
  if (prac && !edge) { if (prac.run?.kind === 'play') return; } else if (!seated || edge || !hot(G.ph)) { look(e, seated && !edge && G.ph === PH.pick && picker(G) === mySeat() ? at(e, 1) : null); return; }
  if (!hot(G.ph) && !prac) return; const mode = G.ph === PH.stir || prac ? 0 : tool;
  const slot = [0, 1].find(i => ![...ptr.values()].some(p => p.slot === i)); if (slot === undefined) return;
  const [x, z] = at(e, 1.5); try { cv.setPointerCapture(e.pointerId); } catch {}
  if (mode === 2) { mine.sl = [mine.sl[0]+1, x, z]; say({ sl: mine.sl }); return; }
  const p = { slot, m: mode, t: performance.now(), x: e.clientX, y: e.clientY, id: 0 };
  if (mode === 1) { const hit = ray.intersectObject(body)[0]; if (!hit) return; p.id = idAt[hit.instanceId] || hit.instanceId; }
  else { mine.hands[slot] = [x, z, 0]; send(); }
  ptr.set(e.pointerId, p);
});
const moveWashPointer = e => { if (drag && drag.id === e.pointerId) { haul(e); return; } const p = ptr.get(e.pointerId); if (!p) return;
  if (p.m === 1 && !p.up && Math.hypot(e.clientX-p.x, e.clientY-p.y) < 7) return; p.up = true;
  mine.hands[p.slot] = p.m === 1 ? [...at(e, 7.5), 1, p.id] : [...at(e, 1.5), 0]; send(); };
cv.addEventListener('pointermove', moveWashPointer);
addEventListener('pointermove', moveWashPointer);
const end = e => { if (drag && table && drag.id === e.pointerId) { release(e); return; } const p = ptr.get(e.pointerId); if (!p) return; ptr.delete(e.pointerId); mine.hands[p.slot] = 0; send();
  if (p.m === 1 && !p.up && e.type === 'pointerup') { mine.fl = [mine.fl[0]+1, p.id]; say({ k: 'fl', id: p.id }); } };
for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) cv.addEventListener(k, end);
addEventListener('pointerup', end); addEventListener('pointercancel', end);
const send = () => {
  if (prac) return 0;
  say({ h: mine.hands.some(Boolean) ? [...mine.hands] : 0 });
  if (table?.G.ph === PH.wash) {
    const inp = localWashInput();
    say({ k: 'wi', tick: washServerTick || 0, active: inp.active, x: inp.x, z: inp.z, vx: inp.vx, vz: inp.vz, h: mine.hands.some(Boolean) ? [...mine.hands] : 0 });
  }
};

/* ---------- 介面 ---------- */
$('pseats').innerHTML = [0,1,2,3].map(i => `<div class="ps" id="ps${i}" style="--c:${COL[i]}"><button type="button" class="psmain"><b></b><span></span></button><span class="bub" hidden></span><button type="button" class="kick" hidden>×</button></div>`).join('');
$('seats').innerHTML = [0,1,2,3].map(i => `<div class="seat" id="seat${i}" style="--c:${COL[i]}" role="button" tabindex="0" aria-label="查看本場正負點數"><i class="av" aria-hidden="true"></i><span class="n"></span><div><b></b><em></em><u>莊</u></div><i class="spk" aria-hidden="true"></i><span class="dai" hidden>代打中</span><span class="bub" hidden></span><button type="button" class="kick" hidden>×</button><i class="dtbar" hidden aria-hidden="true"><b></b></i></div>`).join('');
function washRemainMs() {
  const t = table, timer = t?.washTimer;
  if (!timer || t?.G?.ph !== PH.wash) return 0;
  const now = estimateServerNow(t.serverNow, t.serverAt, performance.now());
  return remainingMs(timer, now);
}
function paintWashCountdown() {
  const el = $('washcd'); if (!el) return;
  const on = !!(table && table.G?.ph === PH.wash && table.washTimer);
  el.hidden = !on;
  if (!on) return;
  const sec = Math.max(0, Math.ceil(washRemainMs() / 1000));
  const text = String(sec);
  if (el.textContent !== text) el.textContent = text;
  el.setAttribute('aria-label', '洗牌剩餘 ' + sec + ' 秒');
  el.classList.toggle('urgent', sec <= 5);
}
function paintDecisionBars() {
  const t = table, timer = t?.decisionTimer;
  const now = estimateServerNow(t?.serverNow, t?.serverAt, performance.now());
  const view = decisionBarView(timer, now);
  const live = new Set(view.visible ? view.seats : []);
  for (let i = 0; i < 4; i++) {
    const el = $('seat' + i), bar = el?.querySelector('.dtbar'), fill = bar?.querySelector('b');
    if (!bar || !fill) continue;
    const on = live.has(i) && !el.hidden && !$('seats')?.hidden;
    bar.hidden = !on;
    if (!on) continue;
    fill.style.width = (view.fill * 100) + '%';
    fill.style.background = view.color;
  }
}
function placeSeats() {
  if (!THREE || !cam || !table) return;
  document.body.classList.toggle('top', topView);
  if (table.G.ph === 0) { const a = mySeat()*Math.PI/2, v = new THREE.Vector3(Math.sin(a)*24.5, 0, Math.cos(a)*24.5).project(cam), ph = $('panel').offsetHeight; // 四家同一個高度；等待畫面，壓到牌沒關係
    $('panel').style.transform = `translate(-50%,0) translate(${(v.x+1)/2*W}px,${Math.min((1-v.y)/2*H - ph/2, H-ph-4)}px)`; return; }
  const rim = [[-38, -38], [38, -38], [38, 38], [-38, 38]].map(([x, z]) => { const v = new THREE.Vector3(x, 1, z).project(cam); return [(v.x+1)/2*W, (1-v.y)/2*H]; });
  const minX = Math.min(...rim.map(p => p[0])), maxX = Math.max(...rim.map(p => p[0])), minY = Math.min(...rim.map(p => p[1])), maxY = Math.max(...rim.map(p => p[1]));
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const btnBox = id => stageRect($(id));
  for (let i = 0; i < 4; i++) { const a = i*Math.PI/2, rel = (i-mySeat()+4) % 4, el = $('seat'+i); const ck = el.className; if (el.dataset.szk !== ck) { el.dataset.szk = ck; el.dataset.szw = String(el.offsetWidth); el.dataset.szh = String(el.offsetHeight); } const w = (+el.dataset.szw || el.offsetWidth)/2 + 4, h = (+el.dataset.szh || el.offsetHeight)/2 + 3; let u = 0, o = 46;
    if (rel === 2) o = -48; else if (rel) { u = rel === 1 ? 48 : -48; o = -16; } // 名牌放在桌沿外側，讓開兩側按鈕
    const th = mySeat()*Math.PI/2, v = new THREE.Vector3(u*Math.cos(th) + o*Math.sin(th), 1, -u*Math.sin(th) + o*Math.cos(th)).project(cam); let x = (v.x+1)/2*W, y = (1-v.y)/2*H;
    if (rel === 2) { // 對家名牌貼在頂欄下方，避開左右按鈕；橫式自動代打在左側，不算頂欄
      const leftIds = ['leave', 'copy', 'infob'], rightIds = ['mic', 'snd'];
      const topBtn = b => b && b.r > b.l && b.t < 72;
      const lefts = leftIds.map(btnBox).filter(topBtn), rights = rightIds.map(id => $(id) && !$(id).hidden ? btnBox(id) : null).filter(topBtn);
      const barB = Math.max(50, ...lefts.map(b => b.b), ...rights.map(b => b.b));
      y = Math.max(54, barB + 4) + h;
      x = W / 2;
      const minX = (lefts.length ? Math.max(...lefts.map(b => b.r)) : 0) + w + 8;
      const maxX = (rights.length ? Math.min(...rights.map(b => b.l)) : W) - w - 8;
      if (minX <= maxX) x = num(x, minX, maxX);
      else x = num(W / 2, w + 6, W - w - 6);
      if (land && isMobile() && P5(table.G.ph) && !topView && cam && shown) { // 對家名牌讓開對面牌牆，能放右側就放右側
        const th2 = mySeat() * Math.PI / 2, c = Math.cos(th2), n = Math.sin(th2);
        let wallL = W, wallR = 0, wallT = H, wallB = 0, hits = 0;
        let riverL = W, riverR = 0, riverT = H, riverB = 0, rivers = 0;
        for (let i = 0; i < shown.length / 7; i++) {
          const px = shown[i * 7], py = shown[i * 7 + 1], pz = shown[i * 7 + 2];
          if (!Number.isFinite(px)) continue;
          const o = px * n + pz * c, u = px * c - pz * n;
          const far = o <= -28, river = o > -24 && o < -6 && Math.abs(u) < 18;
          if (!far && !river) continue;
          for (const dx of [-1.8, 1.8]) for (const dy of [-2.2, 2.6]) for (const dz of [-1.8, 1.8]) {
            const v = new THREE.Vector3(px + dx, py + dy, pz + dz).project(cam);
            const sx = (v.x + 1) / 2 * W, sy = (1 - v.y) / 2 * H;
            if (far) { wallL = Math.min(wallL, sx); wallR = Math.max(wallR, sx); wallT = Math.min(wallT, sy); wallB = Math.max(wallB, sy); }
            else { riverL = Math.min(riverL, sx); riverR = Math.max(riverR, sx); riverT = Math.min(riverT, sy); riverB = Math.max(riverB, sy); }
          }
          if (far) hits++; else rivers++;
        }
        const hitsBox = (cx, cy, L, R, T, B, nHit) => nHit && !(cx + w < L - 3 || cx - w > R + 3 || cy + h < T - 2 || cy - h > B + 2);
        const covers = (cx, cy) => hitsBox(cx, cy, wallL, wallR, wallT, wallB, hits) || hitsBox(cx, cy, riverL, riverR, riverT, riverB, rivers);
        if (hits) {
          y = Math.max(y, wallB + 22 + h, 76 + h);
          x = W / 2;
          if (minX <= maxX) x = num(x, minX, maxX);
          if (covers(x, y)) {
            let sideL = W;
            for (let i = 0; i < shown.length / 7; i++) {
              const px = shown[i * 7], pz = shown[i * 7 + 2];
              if (!Number.isFinite(px) || px * c - pz * n < 28) continue;
              const v = new THREE.Vector3(px, shown[i * 7 + 1], pz).project(cam);
              sideL = Math.min(sideL, (v.x + 1) / 2 * W);
            }
            const rightX = wallR + 8 + w;
            if (rightX + w <= sideL - 8) { x = rightX; y = Math.max(barB + 6 + h, wallB + 5 + h); }
          }
        }
      }
    } else {
      if (x > minX - 2 && x < maxX + 2 && y > minY - 2 && y < maxY + 2) { const dx = x - cx, dy = y - cy, L = Math.hypot(dx, dy) || 1; x = cx + dx / L * ((maxX - minX) / 2 + w + 10); y = cy + dy / L * ((maxY - minY) / 2 + h + 10); }
      if (rel === 0 && topView && land) { x = w + 8; y = H - h - 6; }
      const topMin = land ? (P5(table.G.ph) ? 62 : 54) + h : 58;
      const botMax = H - (land ? h + 10 : W < 760 ? 200 : 136);
      const safe = stageSafeInsets();
      x = num(x, Math.max(w, safe.l + w), W - Math.max(w, safe.r + w) - (rel === 1 && land && !P5(table.G.ph) ? 124 : 0)); y = num(y, topMin, botMax);
      if (land && (rel === 1 || rel === 3) && (prac || hot(table.G.ph) || P5(table.G.ph))) { // 洗牌與擲骰／打牌時名牌讓開兩側按鈕
        const pads = (prac ? [rel === 3 ? 'pslots' : 'pacts'] : hot(table.G.ph) ? (rel === 3 ? ['tools'] : ['ready', 'meter']) : (rel === 3 ? ['tingbtn'] : ['tingdock'])).filter(id => $(id) && !$(id).hidden && $(id).offsetWidth).map(btnBox);
        const hit = () => pads.some(b => x + w > b.l - 6 && x - w < b.r + 6 && y + h > b.t - 6 && y - h < b.b + 6);
        if (pads.length && hit()) {
          const span = y => { const xs = []; for (let k = 0; k < 4; k++) { const a = rim[k], b = rim[(k+1)%4]; if ((a[1]-y)*(b[1]-y) > 0) continue; const t = (y-a[1])/((b[1]-a[1]) || 1); xs.push(a[0] + (b[0]-a[0])*t); } return xs.length ? [Math.min(...xs), Math.max(...xs)] : [minX, maxX]; };
          x = rel === 3 ? Math.max(...pads.map(b => b.r)) + 8 + w : Math.min(...pads.map(b => b.l)) - 8 - w;
          const [tl, tr] = span(y);
          if (x + w > tl - 6 && x - w < tr + 6) { y = Math.max(...pads.map(b => b.b)) + 8 + h; x = rel === 3 ? w + 8 : W - w - 8; }
          x = num(x, w, W - w); y = num(y, topMin, botMax);
        }
      }
    }
    el.style.transform = `translate(-50%,-50%) translate(${x}px,${y}px)`; seatXY[i] = [x, y]; }
  if (land && isMobile() && table.G.ph === PH.play && !topView) {
    const me = mySeat(), left = (me + 3) % 4, right = (me + 1) % 4;
    const hand = typeof handScreenBox === 'function' ? handScreenBox() : null;
    const leftEl = $('seat' + left), rightEl = $('seat' + right);
    const lh = (leftEl?.offsetHeight || 64) / 2, rh = (rightEl?.offsetHeight || 64) / 2;
    const safe = stageSafeInsets();
    if (typeof placeQuickHud === 'function') placeQuickHud(hand ? H - hand.top + 8 : 86);
    const hud = $('quickhud');
    const hudH = hud && !hud.hidden ? (hud.offsetHeight || 70) : 0;
    const bar = $('bar'), barB = bar && !bar.hidden ? stageRect(bar).b : 50;
    const hudBot = hudH ? Math.max(barB + 6, safe.t + 4) + hudH : 0;
    let y = Math.round(H * 0.40);
    if (hudBot) y = Math.max(y, hudBot + Math.max(lh, rh) + 8);
    if (hand) y = Math.min(y, hand.top - Math.max(lh, rh) - 10);
    y = Math.max(Math.max(58, safe.t + 50) + Math.max(lh, rh), y);
    const lx = Math.max((leftEl?.offsetWidth || 52) / 2 + 10, safe.l + (leftEl?.offsetWidth || 52) / 2 + 6);
    const rx = Math.min(W - (rightEl?.offsetWidth || 52) / 2 - 10, W - safe.r - (rightEl?.offsetWidth || 52) / 2 - 6);
    seatXY[left] = [lx, y]; seatXY[right] = [rx, y];
    leftEl.style.transform = `translate(-50%,-50%) translate(${lx}px,${y}px)`;
    rightEl.style.transform = `translate(-50%,-50%) translate(${rx}px,${y}px)`;
    if (typeof placeQuickHud === 'function') placeQuickHud(hand ? H - hand.top + 8 : 86);
  }
  placeBadge();
  if (typeof placeClock === 'function') placeClock();
  if (typeof placeDiscardHint === 'function') placeDiscardHint();
  if (typeof placeScorePop === 'function') placeScorePop();
  placeToast();
}
function handBoxRect(box) {
  return box ? { l: box.left, t: box.top, r: box.right, b: box.bot } : null;
}
function placeClock() {
  const el = $('clock');
  if (!el || el.hidden) return;
  const box = typeof handScreenBox === 'function' ? handScreenBox() : null;
  const safe = stageSafeInsets();
  const me = mySeat();
  const seat = $('seat' + me);
  const seatR = seat && !seat.hidden && seat.offsetWidth ? stageRect(seat) : null;
  const h = el.offsetHeight || 6;
  const span = box ? Math.max(96, Math.min(220, (box.right - box.left) * 0.46)) : 180;
  el.style.width = Math.round(span) + 'px';
  const w = el.offsetWidth || span;
  let left = (box ? (box.left + box.right) / 2 : W / 2) - w / 2;
  left = num(left, safe.l + 4, W - safe.r - w - 4);
  let top = box ? box.bot + 4 : (seatR ? seatR.t - h - 4 : H - safe.b - h - 8);
  if (box && seatR && seatR.t - box.bot >= h + 4) top = box.bot + (seatR.t - box.bot - h) / 2;
  else if (seatR) top = seatR.t + Math.max(2, (seatR.b - seatR.t - h) / 2);
  if (box && top < box.bot + 2) top = seatR ? seatR.t + 2 : box.bot + 3;
  top = num(top, safe.t + 2, H - safe.b - h - 2);
  if (box && hudHits({ l: left, t: top, r: left + w, b: top + h }, handBoxRect(box), 1)) {
    top = seatR ? Math.min(H - safe.b - h - 2, Math.max(box.bot + 3, seatR.t + 2)) : box.bot + 3;
    if (hudHits({ l: left, t: top, r: left + w, b: top + h }, handBoxRect(box), 1) && seatR) top = seatR.t + 2;
  }
  el.style.left = left + 'px';
  el.style.top = top + 'px';
  el.style.right = 'auto';
  el.style.bottom = 'auto';
}
function placeDiscardHint() {
  const el = $('discardhint');
  if (!el || el.hidden) return;
  const box = typeof handScreenBox === 'function' ? handScreenBox() : null;
  const safe = stageSafeInsets();
  const w = el.offsetWidth || 88, h = el.offsetHeight || 28;
  let left = (box ? (box.left + box.right) / 2 : W / 2) - w / 2;
  let top = box ? box.top - h - 10 : H * 0.42;
  const blockers = ['bar', 'seat0', 'seat1', 'seat2', 'seat3', 'acts', 'sayb', 'quickhud', 'clock', 'tingbtn', 'tingdock']
    .map(id => $(id)).filter(s => s && !s.hidden && s.offsetWidth);
  const clear = (x, y) => {
    const r = { l: x, t: y, r: x + w, b: y + h };
    if (x < safe.l + 4 || x + w > W - safe.r - 4 || y < safe.t + 4 || y + h > H - safe.b - 4) return false;
    if (box && hudHits(r, handBoxRect(box), 2)) return false;
    return !blockers.some(s => hudHits(r, stageRect(s), 3));
  };
  left = num(left, safe.l + 4, W - safe.r - w - 4);
  top = num(top, safe.t + 4, H - safe.b - h - 4);
  if (!clear(left, top)) {
    let placed = false;
    const sayb = $('sayb');
    const sayR = sayb && !sayb.hidden && sayb.offsetWidth ? stageRect(sayb) : null;
    const xs = [left];
    if (sayR) {
      xs.push(sayR.l - w - 8, sayR.r + 8);
    }
    xs.push(Math.max(safe.l + 4, W * 0.18), Math.min(W - safe.r - w - 4, W * 0.64));
    const yStart = sayR ? Math.min(top, sayR.t - h - 6) : (box ? box.top - h - 8 : top);
    for (const x0 of xs) {
      const x = num(x0, safe.l + 4, W - safe.r - w - 4);
      for (let y = yStart; y >= safe.t + 4; y -= 6) {
        if (!clear(x, y)) continue;
        left = x; top = y; placed = true; break;
      }
      if (placed) break;
      if (sayR) {
        const ySide = num(sayR.t, safe.t + 4, (box ? box.top - h - 6 : H - safe.b - h - 4));
        if (clear(x, ySide)) { left = x; top = ySide; placed = true; break; }
      }
    }
    if (!placed && sayR) {
      top = num(sayR.t - h - 6, safe.t + 4, H - safe.b - h - 4);
      left = num((W - w) / 2, safe.l + 4, W - safe.r - w - 4);
    }
  }
  el.style.left = left + 'px';
  el.style.top = top + 'px';
  el.style.right = 'auto';
  el.style.bottom = 'auto';
  el.style.transform = 'none';
}
const set = (el, s) => { if (el.textContent !== s) el.textContent = s; };
let infoOpen = false;
$('infob').onclick = e => { e.stopPropagation(); infoOpen = !infoOpen; hud(); };
addEventListener('pointerdown', e => { if (!infoOpen || $('info').contains(e.target)) return; infoOpen = false; if (table) hud(); });
function hudMix() { const G = table?.G; if (!G) return; const pc = Math.round(mix*100); $('mixbar').style.width = pc + '%'; set($('mixt'), `洗勻度 ${pc}%${land ? '\n' : '　'}碰撞 ${G.st[1]}${land ? '\n' : '　'}翻面 ${G.st[2]}`); }
function hud() {
  const t = table; if (!t) return; const G = t.G, seated = G.seats.includes(t.me), ids = G.seats.filter(Boolean), ok = ids.filter(id => rdOf(id) === G.k).length, pressed = myReadyOn(), act = BTN.includes(G.ph), named = G.ph !== 0 && !(G.ph >= PH.clear && G.ph <= PH.open) && !(G.ph === PH.dice && G.dp === 'pos');
  const who = id => { const i = G.seats.indexOf(id); if (isAuto(id) || (i >= 0 && G.ap?.[i])) return '託管中'; if (isBot(id)) return G.personas?.[i] || G.names?.[i] || ('電腦' + id[3]); if (id === t.me) return t.name; if (i >= 0 && G.names?.[i] && G.names[i] !== '代打中') return nick(G.names[i]); return nick(peers.find(p => p.peer === id)?.presence?.n); };
  const hostId = G.host || G.owner, amHost = hostId === t.me;
  for (let i = 0; i < 4; i++) { const id = G.seats[i], el = $('seat'+i), p = peers.find(p => p.peer === id); const kickable = tableSeatKickVisible();
    const dai = !!(id && autopilotOn(G, i) && !(isAuto(id) || G.ap?.[i]));
    el.className = 'seat' + (id ? '' : ' free') + (id && act && rdOf(id) === G.k ? ' ok' : '') + (id === t.me ? ' me' : '') + (G.ph ? ' on' : '') + (dealerBadgeOn(G, t.E, i) ? ' boss' : '') + (G.ph === PH.play && t.E && t.E.t === i && t.E.s !== 'claim' ? ' turn' : '') + ((i-mySeat()+4) % 2 ? ' side' : '') + (dai ? ' dai' : '');
    const nm = el.querySelector('.n'), windEl = el.querySelector('div > b'), scEl = el.querySelector('em'), av = el.querySelector('.av');
    const label = id ? who(id) : '沒人';
    set(nm, label); set(windEl, named ? WIND[i] : ''); set(scEl, id && G.m && P5(G.ph) ? ((G.m.sc[i] > 0 ? '+' : '') + G.m.sc[i]) : '');
    if (av) set(av, id ? ([...label][0] || WIND[i]) : '');
    const badge = el.querySelector('.dai'); if (badge) badge.hidden = !dai;
    const kb = el.querySelector('.kick'); if (kb) { kb.hidden = !kickable; kb.dataset.seat = String(i); kb.dataset.id = id || ''; } }
  $('meter').hidden = !hot(G.ph) && G.ph !== PH.pick; $('meter').className = G.ph === PH.wash ? '' : 'draw'; $('tools').hidden = G.ph !== PH.wash || !seated;
  const b = $('ready'); b.hidden = !seated || !act || G.ph === PH.end; b.setAttribute('aria-pressed', pressed);
  const lab = G.ph === 0 && !pressed ? (`開始抽位（${ids.length}/4 人）`) : pressed && act ? `等大家（${ok}/${ids.length}）` : G.ph === PH.seated ? '開始洗牌' : G.ph === 2 ? '洗好了，砌牌' : '';
  set(b, land || G.ph === 0 ? lab.replace('，', '\n').replace('（', '\n（') : lab);
  const line = t.note && performance.now()-t.noteT < 6000 ? t.note : !seated && t.me && G.seats.some(Boolean) ? '四個位子都滿了，你在旁邊觀戰。' : '';
  set($('say'), line); $('say').hidden = !line;
  // 開洗前，座位和開始鍵都在桌面上的房間介面
  const home = G.ph === 0 ? $('panel') : $('dockrow'); if (b.parentNode !== home) home.append(b);
  drawRules(); $('panel').hidden = G.ph !== 0 || rulesOpen; $('seats').hidden = G.ph === 0;
  if (G.ph === 0) for (let i = 0; i < 4; i++) { const id = G.seats[i], el = $('ps'+i), p = peers.find(p => p.peer === id), main = el.querySelector('.psmain') || el, kickable = lobbySeatKickVisible(G.ph, amHost, id, t.me);
    el.className = 'ps' + (id ? '' : ' free') + (id && rdOf(id) === G.k ? ' ok' : '') + (kickable ? ' hostkick' : ''); set(main.querySelector('b'), id ? [...who(id)][0] : ''); set(main.querySelector('span'), id ? who(id) : '等人'); main.disabled = !amHost || !isBot(id); main.title = amHost && isBot(id) ? '點一下請電腦離開' : '';
    const kb = el.querySelector('.kick'); if (kb) { kb.hidden = !kickable; kb.dataset.seat = String(i); kb.dataset.id = id || ''; } }
  hudKickDrawer(who, amHost);
  $('bot').hidden = !amHost; $('bot').disabled = !amHost || !seated || ids.length > 3; b.disabled = G.ph === 0 && ids.length < 4 && !pressed;
  hudPlay(who); hudWash(); hudAutoPlay(); paintWashCountdown(); if (typeof hudTing === 'function') hudTing(); hudSetPlay(); if (G.ph === PH.stir || G.ph === PH.pick) { $('mixbar').style.width = G.ph === PH.stir ? G.sr*100 + '%' : '100%'; set($('mixt'), G.ph === PH.stir ? '搓亂四張風牌' : !seated || picker(G) !== mySeat() ? (picker(G) < 0 ? '抽完了' : '輪到 ' + who(G.seats[picker(G)])) : '點一張抽位'); }
  if (typeof maybeShowRoomEnd === 'function') maybeShowRoomEnd();
  if (typeof hudScorePop === 'function') hudScorePop();
  placeToast();
}
const askBot = i => { if (!table || (table.G.host || table.G.owner) !== table.me) return; mine.ab = [mine.ab[0]+1, i]; say({ k: 'ab', i }); sync(); };
$('bot').onclick = () => askBot(-1);
[0,1,2,3].forEach(i => { const el = $('ps'+i), main = el.querySelector('.psmain') || el; main.onclick = () => table && (table.G.host || table.G.owner) === table.me && isBot(table.G.seats[i]) && askBot(i); });
function hudKickDrawer(who, amHost) {
  const box = $('kicklist'); if (!box) return;
  const G = table?.G;
  if (!G || !infoOpen || G.ph === 0 || !amHost) { box.hidden = true; box.replaceChildren(); return; }
  const rows = [];
  for (let i = 0; i < 4; i++) {
    const id = G.seats[i];
    if (!drawerKickVisible(G.ph, amHost, id, table.me)) continue;
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'kick'; b.hidden = false;
    b.dataset.seat = String(i); b.dataset.id = id;
    b.textContent = '移出 ' + who(id);
    rows.push(b);
  }
  box.replaceChildren(...rows);
  box.hidden = !rows.length;
}
function hudSetPlay() {
  const box = $('setplay'); if (!box) return;
  const any = ['sortb', 'playautoSet', 'autowaitSet', 'auto', 'endroom'].some(id => $(id) && !$(id).hidden);
  box.hidden = !any;
}
function paintAutoPlayBtn(btn, show, on) {
  if (!btn) return;
  btn.hidden = !show;
  btn.setAttribute('aria-pressed', on);
  set(btn, on ? '自動代打on' : '自動代打off');
}
function hudAutoPlay() {
  const t = table, G = t?.G, seated = !!(G && G.seats.includes(t.me));
  const show = seated && G && (G.ph === PH.play || G.ph === PH.deal || G.ph === PH.dice);
  const on = autopilotOn(G, localSeat());
  paintAutoPlayBtn($('playauto'), show, on);
  paintAutoPlayBtn($('playautoSet'), show, on);
  const hud = $('quickhud'); if (hud) hud.hidden = !show;
}
function toggleAutoPlay() {
  audio(); if (!table || localSeat() < 0) return;
  const on = !(table.G.au && table.G.au[localSeat()]);
  say({ k: 'autoplay', on: on ? 1 : 0 });
}
if ($('playauto')) $('playauto').onclick = toggleAutoPlay;
if ($('playautoSet')) $('playautoSet').onclick = toggleAutoPlay;
let kickTarget = null;
const askKick = (on, seat) => {
  const box = $('kickask'); if (!box) return;
  if (!on) { box.hidden = true; kickTarget = null; return; }
  const G = table?.G, id = G?.seats?.[seat], name = !id ? '' : isAuto(id) || G.ap?.[seat] ? '託管中' : isBot(id) ? '電腦' + id[3] : (id === table.me ? table.name : nick(G.names?.[seat] || '這位玩家'));
  kickTarget = { seat, id };
  $('kickt').textContent = G?.ph ? `要把 ${name} 移出牌桌嗎？開局後會由無腦託管接手，牌局繼續。` : `要把 ${name} 移出牌桌嗎？`;
  box.hidden = false; $('kickstay').focus({ preventScroll: true });
};
function bindKick(root) {
  root.addEventListener('click', e => {
    const b = e.target.closest('.kick'); if (!b || b.hidden || !table) return;
    e.preventDefault(); e.stopPropagation();
    const seat = +b.dataset.seat;
    askKick(true, seat);
  });
}
bindKick($('seats')); bindKick($('pseats')); if ($('kicklist')) bindKick($('kicklist'));
$('kickstay').onclick = () => askKick(false);
$('kickgo').onclick = () => { const t = kickTarget; askKick(false); if (!t || !table) return; window.claude?.table?.kick({ seat: t.seat, id: t.id }); };
$('kickask').onclick = e => { if (e.target === $('kickask')) askKick(false); };
/* 規則面板 */
$('rules').innerHTML = `<div id="rhead"><b>這桌的規則</b><span id="rnote"></span><button class="tile" id="rok">好了</button></div><div id="rbody"><div id="rleft">` +
  Object.keys(RULE).map(k => `<div class="rr"><span>${RNAME[k]}</span><div>${RULE[k].map(v => `<button class="chip" data-k="${k}" data-v="${v[0]}">${v[1]}</button>`).join('')}</div></div>`).join('') +
  `</div><div id="rflags">${FLAGS.map(([i, n, d]) => `<button class="chip" data-f="${i}">${n}<small>${d}</small></button>`).join('')}</div></div>`;
let rulesOpen = false;
$('rule').onclick = () => { rulesOpen = true; hud(); };
$('rok').onclick = () => { rulesOpen = false; hud(); };
$('rules').onclick = e => { const c = e.target.closest('.chip'), t = table; if (!c || (t.G.host || t.G.owner) !== t.me || t.G.ph !== 0) return; const g = t.G.rule;
  if (c.dataset.k) g[c.dataset.k] = +c.dataset.v; else { const b = +c.dataset.f; g.f ^= 1 << b; if (g.f >> b & 1) { if (b === 1) g.f &= ~512; if (b === 9) g.f &= ~2; } }
  store('mj-rule', JSON.stringify(g)); say({ k: 'rule', rule: g }); hud(); };
function drawRules() {
  const t = table, g = t.G.rule = cleanRule(t.G.rule), show = rulesOpen && t.G.ph === 0; $('rules').hidden = !show;
  set($('rsum'), `${RULE.q.find(v => v[0] === g.q)[1]} ${g.b}/${g.t}`); if (!show) return;
  const hostId = t.G.host || t.G.owner;
  set($('rnote'), hostId === t.me ? '' : '由桌主設定');
  for (const c of $('rules').querySelectorAll('.chip')) { c.disabled = hostId !== t.me; c.setAttribute('aria-pressed', c.dataset.k ? g[c.dataset.k] === +c.dataset.v : !!(g.f >> c.dataset.f & 1)); }
}
$('ready').onclick = () => { audio(); $('ready').classList.remove('nudge'); nudgeKey = ''; pressReady(); };
$('tools').onclick = e => { const b = e.target.closest('[data-m]'); if (!b) return; tool = +b.dataset.m; for (const x of $('tools').children) x.setAttribute('aria-pressed', x === b); hud(); };
const askLeave = on => { $('bye').hidden = !on; if (on) $('stay').focus({ preventScroll: true }); };
$('leave').onclick = () => { const G = table?.G; if (!G) return; const playing = G.ph !== 0 && G.seats.includes(table.me);
  $('byet').textContent = !playing ? '會回到大廳，之後可以再用桌號進來。' : '暫時離開會保留座位，由無腦託管接手；永久離桌後就不能再坐回。';
  if ($('go')) $('go').textContent = playing ? '暫時離開' : '離桌';
  if ($('abandon')) $('abandon').hidden = !playing;
  askLeave(true); };
$('stay').onclick = () => askLeave(false); $('go').onclick = () => { askLeave(false); exit(false); };
if ($('abandon')) $('abandon').onclick = () => { askLeave(false); exit(true); };
if ($('rejoin')) $('rejoin').onclick = () => { const s = readPlaySession(); if (!s) return; audio(); kickNotice = ''; if (s.nickname) $('name').value = s.nickname; enter(s.roomCode, false); };
$('bye').onclick = e => { if (e.target === $('bye')) askLeave(false); };
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('bye').hidden) askLeave(false); if (e.key === 'Escape' && $('kickask') && !$('kickask').hidden) askKick(false); });
$('cam').onclick = () => { topView = !topView; $('cam').textContent = topView ? '入座' : '俯視'; };
if (typeof bindSummaryUi === 'function') bindSummaryUi();
function toggleMasterSound() { sound = !sound; if ($('sndmaster')) { $('sndmaster').textContent = sound ? '聲音開' : '聲音關'; $('sndmaster').setAttribute('aria-pressed', sound); } audio(true); if (!sound) { voiceQ.length = 0; takeRetries(audioRetry); stopVoice(true); } else flushAudioRetries(); }
function setHudMenu(on) {
  const p = $('sndpanel'), b = $('snd'); if (!p) return;
  p.hidden = !on;
  if (b) { b.setAttribute('aria-expanded', on ? 'true' : 'false'); b.setAttribute('aria-pressed', on ? 'true' : 'false'); }
}
$('copy').onclick = async () => { const t = table; try { await navigator.clipboard.writeText(t.code); t.note = '桌號複製好了，朋友在大廳輸入就能入座。'; } catch { t.note = `桌號是 ${t.code}，請朋友在大廳輸入。`; } t.noteT = performance.now(); hud(); };
$('open').onclick = () => { audio(); kickNotice = ''; const u = crypto.getRandomValues(new Uint16Array(1))[0]; enter(String(1000 + u % 9000), true); };
$('joinf').onsubmit = e => { e.preventDefault(); audio(); kickNotice = ''; const c = $('code').value.replace(/[０-９]/g, d => String.fromCharCode(d.charCodeAt(0)-65248)).replace(/\D/g, ''); if (c.length === 4) enter(c, false); else { $('net').textContent = '桌號是四個數字。'; $('code').focus(); } };
$('name').value = store('mj-name') || '';
$('name').onchange = () => store('mj-name', nick($('name').value));
bindVoiceUi();
micSys = makeMicSystem({
  sendRtc: m => window.claude?.table?.rtc?.(m),
  sendSpeech: text => window.claude?.table?.speech?.(text),
  sendBargeIn: () => window.claude?.table?.bargeIn?.(),
  aiChatPref: on => window.claude?.table?.aiChat?.(on),
  aiWarmup: () => window.claude?.table?.aiWarmup?.(),
  tablePersonas: () => table?.G?.personas || [],
  tableSeats: () => table?.G?.seats || [],
  memoryPref: (mem, memOn) => window.claude?.table?.memoryPref?.(mem, memOn),
  memoryWipe: mem => window.claude?.table?.memoryWipe?.(mem),
  localSeat: () => localSeat(),
  getAudioContext: () => { if (!ac || ac.state === 'closed') audio(false); return ac; },
  unlockAudio: () => audio(audioUnlocked),
  toggleSound: () => toggleMasterSound(),
  setDuck: on => { duckGame = !!on; if (vGain) try { vGain.gain.value = gameGain(); } catch {} if (vHtml) vHtml.volume = gameGain(); },
  setCallVol: v => { callVol = v; if (vGain) try { vGain.gain.value = gameGain(); } catch {} if (vHtml) vHtml.volume = gameGain(); },
  setChatVol: v => { chatVol = v; },
  note: msg => { if (table) { table.note = msg; table.noteT = performance.now(); hud(); } }
});
window.mjMic = micSys;
document.addEventListener('visibilitychange', () => { // 主機切走畫面時，交棒給還在看的人
  const t = table; if (!t || t.room.solo) return; const others = peers.some(p => !p.sameTab && !p.presence.away);
  if (document.hidden) { mine.hands = [0, 0]; if (t.host && others) stepDown({ away: true, h: 0 }); else say({ away: true, h: 0 }); } else { t.lost = performance.now(); say({ away: false }); sync(); }
});
addEventListener('pagehide', () => { if (table && window.MJ_SELF_HOSTED) { // 自架版：重新整理或切走不算離桌，伺服器會保留座位；先把主機交給別人
  if (!table.room.solo) try { sessionStorage.setItem('mj-keep', JSON.stringify({ code: table.code, G: table.G, s: pack(target), name: table.name, at: Date.now() })); } catch {}
  if (table.host) stepDown({ away: true, h: 0 }); else say({ away: true, h: 0 }); table.room.flush?.(); return; }
  if (table) { say({ e: 0 }); table.room.leave().catch(() => {}); } });
try {
  const keptRoom = JSON.parse(localStorage.getItem('mj-room') || 'null');
  if (keptRoom?.code && $('code') && !$('code').value) $('code').value = keptRoom.code;
} catch {}
paintRejoin();

/* 改版重新載入時，回到原本那一桌 */
window.claude?.hot?.snapshot?.(() => table ? { code: table.code, G: table.G, s: pack(target), name: table.name } : {});
const bootNow = d => { const h = /^#table-(\d{4})$/.exec(location.hash)?.[1]; if (window.MJ_SELF_HOSTED && h) try { const k = JSON.parse(sessionStorage.getItem('mj-keep')); sessionStorage.removeItem('mj-keep'); if (k?.code === h && Date.now()-k.at < 60000) d = k; } catch {} if (d?.name) $('name').value = d.name;
  const sess = readPlaySession();
  const nav = performance.getEntriesByType?.('navigation')?.[0]?.type;
  const reload = nav === 'reload' || !!h;
  if (!d?.code && reload && sess?.roomCode) d = { ...(d || {}), code: sess.roomCode, name: sess.nickname || d?.name };
  if (d?.name) $('name').value = d.name;
  if (d?.code) { enter.kept = d; enter(d.code, false); } else if (h) { $('code').value = h; enter(h, false); } else paintRejoin(); };
const boot = d => {
  if (window.mjTutorial?.shouldHold?.()) {
    const code = window.mjTutorial.readInvite?.();
    if (code && $('code') && !$('code').value) $('code').value = code;
    paintRejoin();
    window.mjTutorial.whenPlay(() => bootNow(d));
    return;
  }
  bootNow(d);
};
window.claude?.hot?.ready ? window.claude.hot.ready(boot) : boot(window.claude?.hot?.data);

fit(); addEventListener('resize', fit);
addEventListener('orientationchange', () => { fit(); setTimeout(fit, 80); setTimeout(fit, 320); });
if (window.visualViewport) { visualViewport.addEventListener('resize', fit); visualViewport.addEventListener('scroll', fit); }
setTimeout(fit, 120); setTimeout(fit, 480);
/* 擋住 iOS 雙擊／捏合放大；不攔截單指點擊、搓牌或雙指兩隻手 */
const stopGesture = e => e.preventDefault();
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, stopGesture, { passive: false });
function unlockStuckZoom() {
  const vv = window.visualViewport;
  if (!vv || vv.scale <= 1.01) return;
  const meta = document.querySelector('meta[name=viewport]');
  if (!meta) return;
  meta.setAttribute('content', 'width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no,viewport-fit=cover');
  fit();
}
visualViewport?.addEventListener('resize', unlockStuckZoom);
visualViewport?.addEventListener('scroll', unlockStuckZoom);
const CDN = 'https://cdn.jsdelivr.net/npm/';
import(CDN + 'three@0.170.0/build/three.module.min.js').then(m => { THREE = m; stage(); requestAnimationFrame(frame);
  return import(CDN + '@dimforge/rapier3d-compat@0.14.0/rapier.es.js'); })
  .then(async m => { R = m.default?.init ? m.default : m; await R.init(); sim = makeSim(R); hud(); })
  .catch(e => { console.error(e); $('net').textContent = '3D 牌桌載入失敗，請重新整理再試一次。'; if (table) { table.note = '3D 牌桌載入失敗，請重新整理再試一次。'; table.noteT = performance.now() + 1e9; hud(); } });
window.mj = { faces: () => { const E = table.E, F = face.instanceMatrix.array; return E.h.map(h => h.filter(i => F[i*16] || F[i*16+5] || F[i*16+9]).length); }, tileFaceUp: i => body ? body.instanceMatrix.array[i * 16 + 5] : 0, options, bot, ting: () => typeof tingDebugState === 'function' ? tingDebugState() : null, setTingPreview: p => typeof setTingPreview === 'function' ? setTingPreview(p) : null, get mic() { return micSys; }, get table() { return table; }, decisionBarView: (timer, now) => decisionBarView(timer, now), paintDecisionBars, get sim() { return sim; }, get target() { return target; }, shown, get peers() { return peers; }, get poseBin() { return poseBin; }, get poseDelay() { return poseDelay; }, get poseCount() { return poseCount; }, get predOn() { return predOn; }, get pred() { return pred; }, get washOn() { return washOn; }, get washSim() { return washView; }, get washView() { return washView; }, get washFace() { return washView?.face; }, get washInterp() { return washInterp; }, get washRollbackWork() { return washRollbackWork; }, get idAt() { return idAt; }, get washKind() { return washKind; }, get washFlip() { return washFlip; }, get washServerTick() { return washServerTick; }, washRenderKind: i => washRenderKind(i, washView, washFlip, washKind, kindAt), get hands() { return mine.hands; }, get handOrder() { return handOrder.slice(); }, get autoSort() { return autoSort; }, setAutoSort, sortHand: sortHandNow, huTier, huVoiceKey, huTags, hud, ico, paintCry, handLim, get diceCam() { return diceCamNow; }, get diceShown() { return diceShown; }, get diceInterpDelay() { return diceInterp?.delay || 0; }, get cam() { return cam ? { x: cam.position.x, y: cam.position.y, z: cam.position.z, dist: camPos.dist, fov: cam.fov } : null; }, get handView() { return { scale: handBoostNow(), span1: handFitSpan1, W, H, slots: handSlotU.slice(), vis: [...handVisU.entries()] }; }, handScreen() { const me = mySeat(), hid = refreshHandOrder(false), out = []; for (const id of hid) { const i = instOf.get(id); if (i === undefined) continue; const x = visPos[i*3], y = visPos[i*3+1], z = visPos[i*3+2]; const [sx, sy] = this.at([x, y, z]); out.push({ id, x, y, z, sx, sy, scale: handVisS.get(id) || handBoostNow() }); } return out; }, handBox() { return typeof handScreenBox === 'function' ? handScreenBox() : null; }, placeSortBtn() { if (typeof placeSortBtn === 'function') placeSortBtn(); }, placeBadge() { if (typeof placeBadge === 'function') placeBadge(); }, placeSeats() { if (typeof placeSeats === 'function') placeSeats(); }, placeClock() { if (typeof placeClock === 'function') placeClock(); }, placeDiscardHint() { if (typeof placeDiscardHint === 'function') placeDiscardHint(); }, at: p => { const v = new THREE.Vector3(...p).project(cam); return [(v.x+1)/2*W, (1-v.y)/2*H]; }, client: p => { const [x, y] = mj.at(p); return rot ? [H-y, x] : [x, y]; } };
}
