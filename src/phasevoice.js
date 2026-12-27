/* 流程語音：只在階段真正切換時給一次提示，重新整理或重複同步不重播。 */
const PHASE_PH = { look: 0, wash: 2, build: 3, clear: 5, stir: 6, pick: 8, seated: 10, dice: 11, deal: 12, end: 14 };
const PHASE_VOICE_KEYS = ['ph_seat', 'ph_wash', 'ph_gather', 'ph_dice', 'ph_deal', 'ph_draw_game', 'ph_next_round'];
const ROOM_VOICE_FALLBACK = {
  ph_add_bot: '加入電腦',
  ph_start_seat: '開始抽位',
  ph_stir_winds: '請搓亂風牌',
  ph_tap_wash: '點擊開始洗牌'
};
function roomCodeSpeech(code) {
  const digits = String(code || '').replace(/\D/g, '').slice(0, 4);
  return digits ? ('進入房間 ' + digits.split('').join(' ')) : '進入房間';
}
function playerJoinSpeech(name) {
  const n = String(name || '').trim() || '牌友';
  return n + ' 已加入';
}
function roomSeatCues(prev, next) {
  const cues = [];
  if (!next) return cues;
  if (!prev) return cues;
  const prevHumans = new Set((prev.humans || []).map(x => x.id));
  const prevBots = new Set(prev.bots || []);
  for (const id of next.bots || []) if (!prevBots.has(id)) cues.push({ clip: 'ph_add_bot', text: ROOM_VOICE_FALLBACK.ph_add_bot });
  for (const h of next.humans || []) {
    if (!h || !h.id || h.id === next.me) continue;
    if (!prevHumans.has(h.id)) cues.push({ text: playerJoinSpeech(h.name) });
  }
  return cues;
}
function makeRoomVoiceTracker() {
  let ready = false, prev = null, entered = '';
  return {
    reset() { ready = false; prev = null; entered = ''; },
    enter(code, muted) {
      const c = String(code || '');
      if (!c || entered === c) return [];
      entered = c;
      return muted ? [] : [{ text: roomCodeSpeech(c) }];
    },
    step(snap, muted) {
      if (!snap) { ready = false; prev = null; return []; }
      if (!ready) { prev = snap; ready = true; return []; }
      const cues = roomSeatCues(prev, snap);
      prev = snap;
      return muted ? [] : cues;
    }
  };
}
const VOICE_URGENT = new Set(['chi', 'pon', 'kong', 'ankong', 'addkong', 'hu', 'zimo']);

function isUrgentVoice(clip) {
  return VOICE_URGENT.has(clip) || String(clip || '').startsWith('bh_');
}
function phaseVoiceSnap(G, E, extra) {
  const ph = G && Number.isFinite(G.ph) ? G.ph | 0 : -1;
  const draw = ph === PHASE_PH.end && E && E.r && E.r.k === 'draw' ? 1 : 0;
  const mySeat = extra && Number.isFinite(extra.mySeat) ? extra.mySeat | 0 : (G && Number.isFinite(G.mySeat) ? G.mySeat | 0 : -1);
  let picker = extra && Number.isFinite(extra.picker) ? extra.picker | 0 : -1;
  if (picker < 0 && G && ph === PHASE_PH.pick && Array.isArray(G.pk)) {
    for (let k = 0; k < 4; k++) {
      const s = ((G.po || 0) + k) % 4;
      if (G.pk[s] < 0 && G.seats?.[s]) { picker = s; break; }
    }
  }
  const ds = G && Number.isFinite(G.ds) ? G.ds | 0 : -1;
  return { ph, draw, picker, mySeat, ds };
}
function phaseVoiceCues(prev, next) {
  if (!prev || !next || next.ph < 0) return [];
  const cues = [];
  const myPick = next.ph === PHASE_PH.pick && next.mySeat >= 0 && next.picker === next.mySeat;
  const wasMyPick = prev.ph === PHASE_PH.pick && prev.mySeat >= 0 && prev.picker === prev.mySeat;
  if (myPick && !wasMyPick) cues.push('ph_seat');
  if (next.ph !== prev.ph) {
    if (prev.ph === PHASE_PH.look && next.ph === PHASE_PH.clear) cues.push('ph_start_seat');
    else if (prev.ph === PHASE_PH.clear && next.ph === PHASE_PH.stir) cues.push('ph_stir_winds');
    else if (next.ph === PHASE_PH.seated) cues.push('ph_tap_wash');
    else if (next.ph === PHASE_PH.wash) cues.push(prev.ph === PHASE_PH.end ? 'ph_next_round' : 'ph_wash');
    else if (next.ph === PHASE_PH.build) cues.push('ph_gather');
    else if (next.ph === PHASE_PH.deal) cues.push('ph_deal');
  }
  const myDice = next.ph === PHASE_PH.dice && next.mySeat >= 0 && next.ds === next.mySeat;
  const wasMyDice = prev.ph === PHASE_PH.dice && prev.mySeat >= 0 && prev.ds === prev.mySeat;
  if (myDice && !wasMyDice) cues.push('ph_dice');
  if (next.draw && !prev.draw) cues.push('ph_draw_game');
  return cues;
}
function makePhaseVoiceTracker() {
  let ready = false, prev = null;
  return {
    reset() { ready = false; prev = null; },
    step(snap, muted) {
      if (!snap) { ready = false; prev = null; return []; }
      if (!ready) { prev = snap; ready = true; return []; }
      const cues = phaseVoiceCues(prev, snap);
      prev = snap;
      return muted ? [] : cues;
    }
  };
}
