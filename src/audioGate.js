/* 防自觸：報牌／流程語音／AI 聊天播放期間暫停收音，並過濾剛唸過的牌名回音。 */
export const GATE_TAIL_MS = 400;
export const AI_GATE_TAIL_MS = 250;
export const ECHO_WINDOW_MS = 1500;

export const TILE_SPEECH = {
  m1: '一萬', m2: '二萬', m3: '三萬', m4: '四萬', m5: '五萬', m6: '六萬', m7: '七萬', m8: '八萬', m9: '九萬',
  p1: '一筒', p2: '二筒', p3: '三筒', p4: '四筒', p5: '五筒', p6: '六筒', p7: '七筒', p8: '八筒', p9: '九筒',
  s1: '一條', s2: '二條', s3: '三條', s4: '四條', s5: '五條', s6: '六條', s7: '七條', s8: '八條', s9: '九條',
  z1: '東風', z2: '南風', z3: '西風', z4: '北風', z5: '紅中', z6: '發財', z7: '白板',
  chi: '吃', pon: '碰', kong: '槓', ankong: '暗槓', addkong: '加槓', flower: '補花',
  ting: '聽', hu: '胡', zimo: '自摸', pass: '過', draw: '流局'
};

const TILE_ALIASES = {
  一萬: ['一萬', '1萬'], 二萬: ['二萬', '2萬'], 三萬: ['三萬', '3萬'], 四萬: ['四萬', '4萬'], 五萬: ['五萬', '5萬'],
  六萬: ['六萬', '6萬'], 七萬: ['七萬', '7萬'], 八萬: ['八萬', '8萬'], 九萬: ['九萬', '9萬'],
  一筒: ['一筒', '一餅', '1筒'], 二筒: ['二筒', '二餅'], 三筒: ['三筒', '三餅'], 四筒: ['四筒', '四餅'], 五筒: ['五筒', '五餅'],
  六筒: ['六筒', '六餅'], 七筒: ['七筒', '七餅'], 八筒: ['八筒', '八餅'], 九筒: ['九筒', '九餅'],
  一條: ['一條', '一索', '1條'], 二條: ['二條', '二索'], 三條: ['三條', '三索'], 四條: ['四條', '四索'], 五條: ['五條', '五索'],
  六條: ['六條', '六索'], 七條: ['七條', '七索'], 八條: ['八條', '八索'], 九條: ['九條', '九索'],
  東風: ['東風', '東'], 南風: ['南風', '南'], 西風: ['西風', '西'], 北風: ['北風', '北'],
  紅中: ['紅中', '中'], 發財: ['發財', '發'], 白板: ['白板', '白']
};

export function makeAudioGate() {
  return {
    gameVoiceBusy: false,
    aiVoiceBusy: false,
    busyUntil: 0,
    recentCallouts: [],
    recentAiLines: []
  };
}

export function clipSpeech(clip) {
  return TILE_SPEECH[clip] || '';
}

export function noteCallout(gate, now, clipOrName) {
  if (!gate) return;
  const name = TILE_SPEECH[clipOrName] || String(clipOrName || '').trim();
  if (!name) return;
  gate.recentCallouts.push({ name, at: now });
  if (gate.recentCallouts.length > 12) gate.recentCallouts.splice(0, gate.recentCallouts.length - 12);
}

export function setGameVoiceBusy(gate, busy, now, clip) {
  if (!gate) return;
  gate.gameVoiceBusy = !!busy;
  if (busy && clip) noteCallout(gate, now, clip);
}

export function setAiVoiceBusy(gate, busy, now) {
  if (!gate) return;
  gate.aiVoiceBusy = !!busy;
  if (!busy) gate.busyUntil = now + AI_GATE_TAIL_MS;
}

export function noteAiSpeech(gate, now, text) {
  if (!gate) return;
  const line = String(text || '').trim();
  if (!line) return;
  gate.recentAiLines = gate.recentAiLines || [];
  gate.recentAiLines.push({ text: line, at: now });
  if (gate.recentAiLines.length > 8) gate.recentAiLines.splice(0, gate.recentAiLines.length - 8);
}

export function pruneAiLines(gate, now) {
  if (!gate) return;
  gate.recentAiLines = (gate.recentAiLines || []).filter(x => now - x.at <= ECHO_WINDOW_MS + 2500);
}

export function isAiSpeechEcho(gate, now, text) {
  if (!gate) return false;
  pruneAiLines(gate, now);
  const raw = normSpeech(text);
  if (!raw) return false;
  for (const item of gate.recentAiLines || []) {
    const line = normSpeech(item.text);
    if (!line) continue;
    if (raw === line) return true;
    if (raw.length >= 2 && line.includes(raw)) return true;
    if (line.length >= 2 && raw.includes(line) && raw.length <= line.length + 2) return true;
  }
  return false;
}

export function gateBusy(gate, now) {
  if (!gate) return false;
  pruneCallouts(gate, now);
  return now < gate.busyUntil;
}

export function pruneCallouts(gate, now) {
  if (!gate) return;
  gate.recentCallouts = (gate.recentCallouts || []).filter(x => now - x.at <= ECHO_WINDOW_MS);
}

function normSpeech(text) {
  return String(text || '').replace(/[\s，。！？、,.!?~～…]/g, '');
}

export function isCalloutEcho(gate, now, text) {
  if (!gate) return false;
  pruneCallouts(gate, now);
  const raw = normSpeech(text);
  if (!raw) return false;
  for (const item of gate.recentCallouts) {
    const aliases = TILE_ALIASES[item.name] || [item.name];
    if (aliases.some(a => raw === a)) return true;
    if (raw.length <= 3 && aliases.some(a => raw.includes(a) && raw.length <= a.length + 1)) return true;
  }
  return false;
}

export function isBareCalloutSpeech(text) {
  const raw = normSpeech(text);
  if (!raw) return false;
  const names = Object.values(TILE_SPEECH);
  if (names.some(n => raw === n)) return true;
  for (const aliases of Object.values(TILE_ALIASES)) {
    if (aliases.some(a => raw === a)) return true;
  }
  return false;
}

export function shouldAcceptSpeech(gate, now, text) {
  if (gateBusy(gate, now) && !gate?.aiVoiceBusy) return false;
  if (isCalloutEcho(gate, now, text)) return false;
  if (isAiSpeechEcho(gate, now, text)) return false;
  if (gate?.gameVoiceBusy && isBareCalloutSpeech(text)) return false;
  const t = String(text || '').trim();
  return t.length >= 1;
}

export function micHudLabel(on, gated, ptt, holding) {
  if (!on) return '麥克風關';
  if (gated) return '播報中暫停收音';
  if (ptt && !holding) return '按住說話';
  return '麥克風開';
}
