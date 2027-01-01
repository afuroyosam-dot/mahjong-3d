/* 連線層：只送意圖、只收伺服器算好的畫面。 */
window.MJ_SELF_HOSTED = true;
window.claude = (() => {
  const URL_ = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
  let ws = null, me = '', token = '', up = false, wait = 500, ready;
  const first = new Promise(r => ready = r);
  const conn = new Set(), lobbySubs = new Set();
  let lobbyTables = [], tableHandler = null, poseHandler = null, rejectHandler = null, kickHandler = null, washHandler = null, rtcHandler = null, archHandler = null, tableCode = '', lastSt = null, lastPose = null;
  const tabId = (() => { try { let id = sessionStorage.getItem('mj-tab'); if (!id) { id = Math.random().toString(36).slice(2) + Date.now().toString(36); sessionStorage.setItem('mj-tab', id); } return id; } catch { return 'tab'; } })();
  const readToken = () => {
    try {
      const ss = sessionStorage.getItem('mj-token') || '';
      if (ss) return ss;
      const ls = localStorage.getItem('mj-token') || '';
      const owner = localStorage.getItem('mj-token-tab') || '';
      if (ls && (!owner || owner === tabId)) return ls;
    } catch { try { return sessionStorage.getItem('mj-token') || ''; } catch {} }
    return '';
  };
  const writeToken = t => {
    try { sessionStorage.setItem('mj-token', t); localStorage.setItem('mj-token', t); localStorage.setItem('mj-token-tab', tabId); } catch { try { sessionStorage.setItem('mj-token', t); } catch {} }
  };
  token = readToken();
  const SESSION_KEY = 'mj-session';
  const readSession = () => {
    try {
      const s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
      if (s && /^\d{4}$/.test(String(s.roomCode || '')) && s.playerToken) return s;
    } catch {}
    return null;
  };
  const writeSession = s => {
    try {
      if (!s) { localStorage.removeItem(SESSION_KEY); return; }
      localStorage.setItem(SESSION_KEY, JSON.stringify({
        roomCode: String(s.roomCode || '').replace(/^table-/, ''),
        playerToken: s.playerToken || '',
        seat: Number.isInteger(s.seat) ? s.seat : -1,
        nickname: s.nickname || '',
        savedAt: s.savedAt || Date.now()
      }));
    } catch {}
  };
  const clearSession = () => { try { localStorage.removeItem(SESSION_KEY); localStorage.removeItem('mj-room'); } catch {} };
  const sessionJoin = code => {
    const s = readSession();
    if (!(s && String(s.roomCode) === String(code).replace(/^table-/, '') && s.playerToken)) return {};
    const mine = String(window.__mjName || '').trim();
    const saved = String(s.nickname || '').trim();
    if (mine && saved && mine !== saved) return {};
    return { playerToken: s.playerToken };
  };
  const post = m => { if (up) ws.send(JSON.stringify(m)); };
  const memJoin = () => {
    let mem = window.__mjMemoryId || '';
    let memOn = window.__mjMemoryOn !== false;
    try {
      if (!mem) mem = localStorage.getItem('mj-player-memory-id') || '';
      if (localStorage.getItem('mj-memory-on') === '0') memOn = false;
    } catch {}
    return { mem, memOn };
  };
  function open() {
    ws = new WebSocket(URL_);
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => ws.send(JSON.stringify({ t: 'hello', token }));
    ws.onmessage = e => {
      const raw = e.data;
      if (raw && typeof raw !== 'string') { lastPose = raw; poseHandler?.(raw); return; }
      let m; try { m = JSON.parse(raw); } catch { return; }
      if (m.t === 'hi') {
        me = m.id; token = m.token; writeToken(token);
        up = true; wait = 500; conn.forEach(f => f(true)); ready(true);
        post({ t: 'join', r: 'lobby' });
        if (tableCode) post({ t: 'join', r: 'table-' + tableCode, n: window.__mjName || '', v: window.__mjVoice || '', ...memJoin(), ...sessionJoin(tableCode) });
        return;
      }
      if (m.t === 'lb') { lobbyTables = m.tables || []; lobbySubs.forEach(f => f(lobbyTables)); return; }
      if (m.t === 'st') {
        lastSt = m;
        if (m.ended || m.roomEnded) clearSession();
        else if (m.playerToken && (m.code || tableCode)) {
          writeSession({ roomCode: String(m.code || tableCode).replace(/^table-/, ''), playerToken: m.playerToken, seat: m.seat, nickname: window.__mjName || '', savedAt: Date.now() });
        }
        tableHandler?.(m); return;
      }
      if (m.t === 'arch' || m.t === 'replay') { archHandler?.(m); return; }
      if (m.t === 'wi' || m.t === 'wc' || m.t === 'w0' || m.t === 'wp') { washHandler?.(m); return; }
      if (m.t === 'pong') return;
      if (m.t === 'no') { if (/重連憑證/.test(m.why || '')) { clearSession(); tableCode = ''; } rejectHandler?.(m); return; }
      if (m.t === 'kick') { tableCode = ''; tableHandler = null; clearSession(); kickHandler?.(m); post({ t: 'join', r: 'lobby' }); return; }
      if (String(m.t || '').startsWith('ai_') || String(m.t || '').startsWith('rtc_')) { rtcHandler?.(m); return; }
    };
    ws.onclose = e => {
      if (e.code === 4000) { up = false; conn.forEach(f => f(false)); return; }
      if (up) { up = false; conn.forEach(f => f(false)); }
      setTimeout(open, wait); wait = Math.min(8000, wait * 1.7);
    };
  }
  open();
  setInterval(() => { if (up) post({ t: 'ping' }); }, 8000);
  const lobbyApi = {
    peers: () => [],
    connected: () => up,
    async presence() {},
    onPeers(f) { lobbySubs.add(f); setTimeout(() => f(lobbyTables)); return () => lobbySubs.delete(f); },
    onConnection(f) { conn.add(f); setTimeout(() => f(up)); return () => conn.delete(f); },
    async leave() { post({ t: 'leave' }); tableCode = ''; },
    async join(n) {
      const code = String(n).replace(/^table-/, '');
      tableCode = code; lastSt = null; lastPose = null;
      post({ t: 'join', r: 'table-' + code, n: window.__mjName || '', v: window.__mjVoice || '', ...memJoin(), ...sessionJoin(code) });
      return tableApi;
    }
  };
  const tableApi = {
    peers: () => [],
    connected: () => up,
    async presence() {},
    onPeers() { return () => {}; },
    onConnection(f) { conn.add(f); setTimeout(() => f(up)); return () => conn.delete(f); },
    async leave(abandon) { post({ t: 'leave', abandon: !!abandon }); tableCode = ''; tableHandler = null; },
    send(intent) { post({ t: 'in', ...intent }); },
    kick(target) { post({ t: 'kick', ...(target && typeof target === 'object' ? target : { id: target }) }); },
    onState(f) { tableHandler = f; if (f && lastSt) f(lastSt); },
    onPose(f) { poseHandler = f; if (f && lastPose) f(lastPose); },
    onWash(f) { washHandler = f; },
    onReject(f) { rejectHandler = f; },
    onKick(f) { kickHandler = f; },
    onRtc(f) { rtcHandler = f; },
    onArch(f) { archHandler = f; },
    async fetchArchive(code) {
      const c = String(code || tableCode).replace(/^table-/, '');
      const r = await fetch('/api/archive/' + c);
      return r.json();
    },
    async fetchReplay(code, round) {
      const c = String(code || tableCode).replace(/^table-/, '');
      const r = await fetch('/api/archive/' + c + '/replay/' + round);
      return r.json();
    },
    rtc(m) { post(m); },
    speech(text) { post({ t: 'player_speech', text }); },
    bargeIn() { post({ t: 'ai_barge_in' }); },
    aiChat(on) { post({ t: 'ai_chat', on: !!on }); },
    aiWarmup() { post({ t: 'ai_warmup' }); },
    memoryPref(mem, memOn) { post({ t: 'memory_pref', mem, memOn }); },
    memoryWipe(mem) { post({ t: 'memory_wipe', mem }); }
  };
  return {
    use: async n => n === 'room' ? (await Promise.race([first, new Promise(r => setTimeout(() => r(false), 8000))])) && lobbyApi : null,
    me: () => me, token: () => token, table: tableApi,
    session: readSession, saveSession: writeSession, clearSession
  };
})();
