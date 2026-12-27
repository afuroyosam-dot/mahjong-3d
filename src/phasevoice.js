/* 流程語音：只在階段真正切換時給一次提示，重新整理或重複同步不重播。 */
const PHASE_PH = { wash: 2, build: 3, pick: 8, dice: 11, deal: 12, end: 14 };
const PHASE_VOICE_KEYS = ['ph_seat', 'ph_wash', 'ph_gather', 'ph_dice', 'ph_deal', 'ph_draw_game', 'ph_next_round'];
const VOICE_URGENT = new Set(['chi', 'pon', 'kong', 'ankong', 'addkong', 'hu', 'zimo']);

function isUrgentVoice(clip) {
  return VOICE_URGENT.has(clip) || String(clip || '').startsWith('bh_');
}
function phaseVoiceSnap(G, E) {
  const ph = G && Number.isFinite(G.ph) ? G.ph | 0 : -1;
  const draw = ph === PHASE_PH.end && E && E.r && E.r.k === 'draw' ? 1 : 0;
  return { ph, draw };
}
function phaseVoiceCues(prev, next) {
  if (!prev || !next || next.ph < 0) return [];
  const cues = [];
  if (next.ph !== prev.ph) {
    if (next.ph === PHASE_PH.pick) cues.push('ph_seat');
    else if (next.ph === PHASE_PH.wash) cues.push(prev.ph === PHASE_PH.end ? 'ph_next_round' : 'ph_wash');
    else if (next.ph === PHASE_PH.build) cues.push('ph_gather');
    else if (next.ph === PHASE_PH.dice) cues.push('ph_dice');
    else if (next.ph === PHASE_PH.deal) cues.push('ph_deal');
  }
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
