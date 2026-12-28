/* 每位玩家一份私有角色記憶：只記公開對話與公開牌局結果，絕不寫入手牌或牌牆。 */
import fs from 'node:fs';
import path from 'node:path';
import { defaultRoster, normalizeRoster, templateByActor, AI_TEMPLATES } from '../shared/aiTemplates.js';

export const MEMORY_ID_RE = /^[a-zA-Z0-9_-]{8,48}$/;
export const MAX_FACTS = 8;
export const MAX_GRUDGES = 4;
export const MAX_SHARED = 8;
export const MAX_RECENT = 10;
export const MAX_SUMMARY = 300;
export const SUMMARIZE_EVERY = 8;
export const CAPTURE_EVERY = 3;

const TILE = ['一萬', '二萬', '三萬', '四萬', '五萬', '六萬', '七萬', '八萬', '九萬', '一筒', '二筒', '三筒', '四筒', '五筒', '六筒', '七筒', '八筒', '九筒', '一條', '二條', '三條', '四條', '五條', '六條', '七條', '八條', '九條', '東風', '南風', '西風', '北風', '紅中', '發財', '白板', '春', '夏', '秋', '冬', '梅', '蘭', '竹', '菊'];
const LEAK_KEYS = /^(h|hand|hands|wallTiles|wall|hidden|concealed|tiles)$/i;
const ACTORS = ['hardy', 'lucy', 'xiaobao', 'xiaobai', 'djallen', 'tiffy'];

export function memoryDataDir(env = process.env) {
  return env.MEMORY_DATA_DIR || path.join(process.cwd(), 'data', 'memory');
}

export function sanitizeMemoryId(id) {
  const s = String(id || '').trim();
  return MEMORY_ID_RE.test(s) ? s : '';
}

export function memoryFilePath(playerMemoryId, env = process.env) {
  const id = sanitizeMemoryId(playerMemoryId);
  if (!id) return '';
  const dir = path.resolve(memoryDataDir(env));
  const file = path.resolve(dir, id + '.json');
  if (!file.startsWith(dir + path.sep)) return '';
  return file;
}

function clip(s, n) {
  return String(s || '').replace(/[\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
}

function tileHits(text) {
  const t = String(text || '');
  let n = 0;
  for (const name of TILE) if (t.includes(name)) n++;
  return n;
}

export function looksLikeHiddenTiles(value) {
  if (value == null) return false;
  if (Array.isArray(value)) {
    if (value.length >= 8 && value.every(x => Number.isInteger(x) || TILE.includes(String(x)))) return true;
    return value.some(looksLikeHiddenTiles);
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (LEAK_KEYS.test(k)) return true;
      if (looksLikeHiddenTiles(v)) return true;
    }
    return false;
  }
  if (typeof value === 'string') {
    if (/"h"\s*:|"hands?"\s*:|"wallTiles"\s*:|"concealed"\s*:/.test(value)) return true;
    if (tileHits(value) >= 8) return true;
  }
  return false;
}

export function sanitizeMemoryText(text, max = 80) {
  const t = clip(text, max);
  if (!t || looksLikeHiddenTiles(t)) return '';
  return t;
}

function emptyPersona() {
  return { summary: '', facts: [], grudges: [], turnsCount: 0 };
}

export function emptyMemory(playerMemoryId, nickname = '') {
  const personas = {};
  for (const a of ACTORS) personas[a] = emptyPersona();
  return {
    playerId: sanitizeMemoryId(playerMemoryId),
    nickname: clip(nickname, 10),
    updatedAt: 0,
    memoryEnabled: true,
    chatTurns: 0,
    playerUtterances: 0,
    sharedTableNotes: [],
    personas,
    recentTurns: [],
    roster: defaultRoster()
  };
}

function cleanList(list, maxItems, maxLen) {
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    const t = sanitizeMemoryText(item, maxLen);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= maxItems) break;
  }
  return out;
}

function normalizePersona(raw) {
  const p = raw && typeof raw === 'object' ? raw : {};
  return {
    summary: sanitizeMemoryText(p.summary, MAX_SUMMARY),
    facts: cleanList(p.facts, MAX_FACTS, 40),
    grudges: cleanList(p.grudges, MAX_GRUDGES, 48),
    turnsCount: Math.max(0, p.turnsCount | 0)
  };
}

export function normalizeMemory(raw, playerMemoryId, nickname = '') {
  const base = emptyMemory(playerMemoryId, nickname);
  if (!raw || typeof raw !== 'object' || looksLikeHiddenTiles(raw)) {
    if (raw && typeof raw === 'object') {
      base.nickname = clip(raw.nickname || nickname, 10);
      base.updatedAt = Number(raw.updatedAt) || 0;
      base.memoryEnabled = raw.memoryEnabled !== false;
      base.chatTurns = Math.max(0, raw.chatTurns | 0);
      base.playerUtterances = Math.max(0, raw.playerUtterances | 0);
      base.roster = normalizeRoster(raw.roster);
    }
    return base;
  }
  base.nickname = clip(raw.nickname || nickname, 10);
  base.updatedAt = Number(raw.updatedAt) || 0;
  base.memoryEnabled = raw.memoryEnabled !== false;
  base.chatTurns = Math.max(0, raw.chatTurns | 0);
  base.playerUtterances = Math.max(0, raw.playerUtterances | 0);
  base.roster = normalizeRoster(raw.roster);
  base.sharedTableNotes = cleanList(raw.sharedTableNotes, MAX_SHARED, 48);
  const src = raw.personas && typeof raw.personas === 'object' ? raw.personas : {};
  for (const [actor, persona] of Object.entries(src)) {
    if (!/^[a-zA-Z0-9_-]{2,24}$/.test(actor)) continue;
    base.personas[actor] = normalizePersona(persona);
  }
  const turns = [];
  for (const row of Array.isArray(raw.recentTurns) ? raw.recentTurns : []) {
    if (!row || typeof row !== 'object') continue;
    const text = sanitizeMemoryText(row.text, 80);
    if (!text) continue;
    turns.push({
      speaker: clip(row.speaker, 12) || '玩家',
      actor: clip(row.actor, 16),
      text,
      ts: Number(row.ts) || 0
    });
  }
  base.recentTurns = turns.slice(-MAX_RECENT);
  return base;
}

function ensureDir(env) {
  const dir = memoryDataDir(env);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function loadProfile(playerMemoryId, opts = {}) {
  const env = opts.env || process.env;
  const id = sanitizeMemoryId(playerMemoryId);
  if (!id) return null;
  const file = memoryFilePath(id, env);
  if (!file) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return normalizeMemory(raw, id, opts.nickname || '');
  } catch {
    return emptyMemory(id, opts.nickname || '');
  }
}

export function loadMemory(playerMemoryId, opts = {}) {
  const env = opts.env || process.env;
  const id = sanitizeMemoryId(playerMemoryId);
  if (!id) return null;
  if (opts.memoryEnabled === false) return null;
  const mem = loadProfile(id, opts);
  if (!mem) return null;
  if (opts.memoryEnabled === false || mem.memoryEnabled === false) return null;
  return mem;
}

export function saveMemory(playerMemoryId, data, opts = {}) {
  const env = opts.env || process.env;
  const id = sanitizeMemoryId(playerMemoryId);
  if (!id) return false;
  if (opts.memoryEnabled === false) return false;
  const file = memoryFilePath(id, env);
  if (!file) return false;
  ensureDir(env);
  const mem = normalizeMemory({ ...data, playerId: id, updatedAt: Date.now() }, id, data?.nickname || '');
  if (looksLikeHiddenTiles(mem)) return false;
  const tmp = file + '.' + process.pid + '.' + Date.now() + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(mem));
  fs.renameSync(tmp, file);
  return true;
}

export function deleteMemory(playerMemoryId, opts = {}) {
  const env = opts.env || process.env;
  const id = sanitizeMemoryId(playerMemoryId);
  if (!id) return false;
  const file = memoryFilePath(id, env);
  if (!file) return false;
  try { fs.unlinkSync(file); } catch (e) { if (e.code !== 'ENOENT') return false; }
  try {
    const dir = memoryDataDir(env);
    for (const name of fs.readdirSync(dir)) {
      if (name.startsWith(id + '.json.') && name.endsWith('.tmp')) {
        try { fs.unlinkSync(path.join(dir, name)); } catch {}
      }
    }
  } catch {}
  return true;
}

function personaOf(mem, actor) {
  const key = ACTORS.includes(actor) || /^[a-zA-Z0-9_-]{2,24}$/.test(actor || '') ? actor : 'hardy';
  if (!mem.personas[key]) mem.personas[key] = emptyPersona();
  return mem.personas[key];
}

function pushUnique(list, item, max) {
  const t = sanitizeMemoryText(item, 48);
  if (!t) return list;
  const next = [t, ...list.filter(x => x !== t)];
  return next.slice(0, max);
}

export function recordTurn(playerMemoryId, turn, opts = {}) {
  if (opts.memoryEnabled === false) return null;
  const id = sanitizeMemoryId(playerMemoryId);
  if (!id) return null;
  const mem = loadMemory(id, { ...opts, memoryEnabled: true }) || emptyMemory(id, turn?.nickname || '');
  if (opts.nickname) mem.nickname = clip(opts.nickname, 10);
  const text = sanitizeMemoryText(turn?.text, 80);
  if (!text) return mem;
  const actor = clip(turn?.actor, 16);
  mem.recentTurns.push({
    speaker: clip(turn?.speaker, 12) || '玩家',
    actor,
    text,
    ts: Number(turn?.ts) || Date.now()
  });
  mem.recentTurns = mem.recentTurns.slice(-MAX_RECENT);
  if (turn?.speaker === '玩家' || !turn?.actor) {
    mem.chatTurns = (mem.chatTurns | 0) + 1;
    mem.playerUtterances = (mem.playerUtterances | 0) + 1;
  }
  if (actor) {
    const p = personaOf(mem, actor);
    p.turnsCount = (p.turnsCount | 0) + 1;
  }
  saveMemory(id, mem, opts);
  return mem;
}

export function recordRoundOutcome(playerMemoryId, outcome, opts = {}) {
  if (opts.memoryEnabled === false) return null;
  const id = sanitizeMemoryId(playerMemoryId);
  if (!id) return null;
  const mem = loadMemory(id, { ...opts, memoryEnabled: true }) || emptyMemory(id, opts.nickname || '');
  if (opts.nickname) mem.nickname = clip(opts.nickname, 10);
  const note = sanitizeMemoryText(outcome?.note, 48);
  if (note) {
    mem.sharedTableNotes = pushUnique(mem.sharedTableNotes, note, MAX_SHARED);
    const actors = Array.isArray(outcome?.actors) && outcome.actors.length ? outcome.actors : ACTORS.slice(0, 3);
    for (const actor of actors) {
      const p = personaOf(mem, actor);
      p.grudges = pushUnique(p.grudges, note, MAX_GRUDGES);
    }
  }
  saveMemory(id, mem, opts);
  return mem;
}

export function ruleSummarize(mem) {
  const next = normalizeMemory(mem, mem.playerId, mem.nickname);
  const recent = next.recentTurns || [];
  const playerLines = recent.filter(t => t.speaker === '玩家').map(t => t.text);
  for (const actor of Object.keys(next.personas)) {
    const p = next.personas[actor];
    const mine = recent.filter(t => t.actor === actor || t.speaker === '玩家');
    for (const line of playerLines.slice(-4)) {
      if (line.length >= 2) p.facts = pushUnique(p.facts, line, MAX_FACTS);
    }
    const bits = [];
    if (next.nickname) bits.push(next.nickname);
    if (p.facts[0]) bits.push('記得「' + p.facts[0] + '」');
    if (p.grudges[0]) bits.push(p.grudges[0]);
    if (mine.length) bits.push('最近聊過' + mine.length + '句');
    p.summary = sanitizeMemoryText(bits.join('，'), MAX_SUMMARY) || p.summary;
  }
  if (playerLines.length >= 2) {
    next.sharedTableNotes = pushUnique(next.sharedTableNotes, playerLines[playerLines.length - 1], MAX_SHARED);
  }
  return next;
}

export function memoryPromptBlock(mem, actor) {
  if (!mem) return '';
  const p = mem.personas?.[actor] || emptyPersona();
  const parts = [];
  if (mem.nickname) parts.push('玩家暱稱：' + mem.nickname);
  if (p.summary) parts.push('關係：' + p.summary);
  if (p.facts?.length) parts.push('記得：' + p.facts.slice(0, MAX_FACTS).join('；'));
  if (p.grudges?.length) parts.push('恩怨：' + p.grudges.slice(0, MAX_GRUDGES).join('；'));
  if (mem.sharedTableNotes?.length) parts.push('牌桌：' + mem.sharedTableNotes.slice(0, 4).join('；'));
  const blob = parts.join('\n').slice(0, 350);
  if (looksLikeHiddenTiles(blob)) return mem.nickname ? ('玩家暱稱：' + mem.nickname) : '';
  return blob;
}

export function memoryHasHiddenTiles(mem, hiddenNames = []) {
  const blob = JSON.stringify(mem || {});
  if (looksLikeHiddenTiles(mem)) return true;
  return (hiddenNames || []).some(n => n && blob.includes(n));
}

export async function maybeSummarize(playerMemoryId, opts = {}) {
  if (opts.memoryEnabled === false) return null;
  const id = sanitizeMemoryId(playerMemoryId);
  if (!id) return null;
  const mem = loadMemory(id, { ...opts, memoryEnabled: true });
  if (!mem) return null;
  const force = !!opts.force;
  if (!force && (mem.chatTurns | 0) % SUMMARIZE_EVERY !== 0) return mem;
  let next = mem;
  if (typeof opts.llmSummarize === 'function') {
    try {
      const drafted = await opts.llmSummarize(mem);
      if (drafted && typeof drafted === 'object') next = normalizeMemory({ ...mem, ...drafted, personas: { ...mem.personas, ...(drafted.personas || {}) } }, id, mem.nickname);
    } catch { next = ruleSummarize(mem); }
  } else {
    next = ruleSummarize(mem);
  }
  if (looksLikeHiddenTiles(next)) next = ruleSummarize(mem);
  saveMemory(id, next, opts);
  return next;
}

export function shouldSummarize(mem, { roundEnd = false } = {}) {
  if (!mem) return false;
  if (roundEnd) return true;
  return (mem.chatTurns | 0) > 0 && (mem.chatTurns | 0) % SUMMARIZE_EVERY === 0;
}

export function shouldCaptureChat(mem, { roundEnd = false } = {}) {
  if (!mem) return false;
  if (roundEnd) return true;
  const n = mem.playerUtterances | 0;
  return n > 0 && n % CAPTURE_EVERY === 0;
}

const BOT_NAMES = AI_TEMPLATES.map(t => t.name);

function clipFact(s, n = 40) {
  return sanitizeMemoryText(s, n);
}

export function extractChatFacts(text, opts = {}) {
  const raw = String(text || '').replace(/[\u0000-\u001f]/g, '').trim();
  const out = { nickname: '', facts: [], grudges: [], summary: '' };
  if (!raw || looksLikeHiddenTiles(raw)) return out;
  const templates = opts.templates || AI_TEMPLATES;
  const roster = Array.isArray(opts.roster) ? opts.roster : [];

  const nickHit = raw.match(/(?:叫我|我叫|大家都叫我|你可以叫我|我是)\s*([^\s，。！？,.!?我在你他她今]{1,6})/);
  if (nickHit) {
    const nick = clip(nickHit[1], 10);
    if (nick && !/^(誰|什麼|怎樣|幹嘛|做)/.test(nick)) out.nickname = nick;
  }

  const food = raw.match(/我(?:在|剛|正在)?(?:吃|喝)\s*([^\s，。！？,.!?]{1,10})/);
  if (food) out.facts.push(clipFact('玩家在吃喝：' + food[1]));

  const job = raw.match(/我(?:在|是做)\s*([^\s，。！？,.!?]{1,10})(?:上班|工作)?/) || raw.match(/我的工作是\s*([^\s，。！？,.!?]{1,12})/);
  if (job && !/吃|喝/.test(job[0])) out.facts.push(clipFact('玩家工作：' + job[1]));

  if (/好累|累死|加班|想睡/.test(raw)) out.facts.push('玩家說今天好累');
  if (/超衰|好衰|手氣差|運氣差|倒霉|好背/.test(raw)) {
    out.facts.push('玩家抱怨今天手氣差');
    out.grudges.push('玩家剛抱怨手氣');
  }
  if (/好旺|手氣好|運氣來了/.test(raw)) out.facts.push('玩家說今天手氣不錯');
  if (/吃飽|吃飯沒|肚子餓/.test(raw)) out.facts.push('玩家提到吃飯');

  const names = [
    ...templates.map(t => t.name),
    ...roster.map(s => s?.name).filter(Boolean),
    ...BOT_NAMES
  ];
  for (const name of names) {
    if (!name || !raw.includes(name)) continue;
    const nickBot = raw.match(new RegExp('(?:叫你|以後叫你|你就叫)\\s*([^\\s，。！？,.!?]{1,8})'));
    if (nickBot) out.facts.push(clipFact('玩家叫' + name + '「' + nickBot[1] + '」'));
    if (/笨|廢|雷|放槍|白痴|靠北|討厭/.test(raw)) out.grudges.push(clipFact('玩家吐槽' + name));
    else out.facts.push(clipFact('玩家點名' + name));
  }

  if (out.nickname) out.summary = '玩家要大家叫他' + out.nickname;
  else if (out.facts[0]) out.summary = out.facts[0];
  out.facts = [...new Set(out.facts.filter(Boolean))];
  out.grudges = [...new Set(out.grudges.filter(Boolean))];
  return out;
}

export function parseMemoryDelta(raw) {
  const text = String(raw || '').replace(/^```json\s*/i, '').replace(/```$/g, '').trim();
  if (!text) return null;
  let obj = null;
  try { obj = JSON.parse(text); } catch {
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try { obj = JSON.parse(m[0]); } catch { return null; }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj) || looksLikeHiddenTiles(obj)) return null;
  const delta = {
    nickname: clip(obj.nickname, 10),
    fact: clipFact(obj.fact, 40),
    grudge: clipFact(obj.grudge, 48),
    summary: sanitizeMemoryText(obj.summary, MAX_SUMMARY)
  };
  if (looksLikeHiddenTiles(delta.nickname) || looksLikeHiddenTiles(delta.fact) || looksLikeHiddenTiles(delta.grudge) || looksLikeHiddenTiles(delta.summary)) {
    return { nickname: '', fact: '', grudge: '', summary: '' };
  }
  if (!delta.nickname && !delta.fact && !delta.grudge && !delta.summary) return null;
  return delta;
}

export function applyMemoryDelta(mem, actor, delta) {
  if (!mem || !delta) return mem;
  const next = normalizeMemory(mem, mem.playerId, mem.nickname);
  if (delta.nickname && !looksLikeHiddenTiles(delta.nickname)) next.nickname = clip(delta.nickname, 10);
  const key = actor && (next.personas[actor] || /^[a-zA-Z0-9_-]{2,24}$/.test(actor)) ? actor : 'hardy';
  const p = personaOf(next, key);
  if (delta.fact) p.facts = pushUnique(p.facts, delta.fact, MAX_FACTS);
  if (delta.grudge) p.grudges = pushUnique(p.grudges, delta.grudge, MAX_GRUDGES);
  if (delta.summary) p.summary = sanitizeMemoryText(delta.summary, MAX_SUMMARY) || p.summary;
  else {
    const bits = [];
    if (next.nickname) bits.push(next.nickname);
    if (p.facts[0]) bits.push('記得「' + p.facts[0] + '」');
    if (p.grudges[0]) bits.push(p.grudges[0]);
    p.summary = sanitizeMemoryText(bits.join('，'), MAX_SUMMARY) || p.summary;
  }
  return next;
}

export function applyExtractedFacts(mem, actor, extracted) {
  if (!extracted) return mem;
  let next = mem;
  if (extracted.nickname) next = applyMemoryDelta(next, actor, { nickname: extracted.nickname });
  for (const fact of extracted.facts || []) next = applyMemoryDelta(next, actor, { fact });
  for (const grudge of extracted.grudges || []) next = applyMemoryDelta(next, actor, { grudge });
  if (extracted.summary) next = applyMemoryDelta(next, actor, { summary: extracted.summary });
  return next;
}

export function saveRoster(playerMemoryId, roster, opts = {}) {
  const id = sanitizeMemoryId(playerMemoryId);
  if (!id) return null;
  const mem = loadProfile(id, opts) || emptyMemory(id, opts.nickname || '');
  mem.roster = normalizeRoster(roster);
  saveMemory(id, mem, { ...opts, memoryEnabled: true });
  return mem.roster;
}

export function deleteMemoryEntry(playerMemoryId, entry, opts = {}) {
  const id = sanitizeMemoryId(playerMemoryId);
  if (!id) return null;
  const mem = loadProfile(id, opts);
  if (!mem) return null;
  const actor = String(entry?.actor || '');
  const kind = String(entry?.kind || '');
  if (!mem.personas[actor]) return mem;
  const p = mem.personas[actor];
  if (kind === 'summary') p.summary = '';
  else if (kind === 'fact' || kind === 'grudge') {
    const list = kind === 'fact' ? p.facts : p.grudges;
    const idx = Number.isInteger(entry?.index) ? entry.index : list.indexOf(String(entry?.text || ''));
    if (idx >= 0 && idx < list.length) list.splice(idx, 1);
    if (kind === 'fact') p.facts = list;
    else p.grudges = list;
  } else return mem;
  saveMemory(id, mem, { ...opts, memoryEnabled: true });
  return loadProfile(id, opts);
}

export function publicMemoryView(mem) {
  if (!mem) return null;
  const personas = {};
  for (const t of AI_TEMPLATES) {
    const p = mem.personas?.[t.actor] || { summary: '', facts: [], grudges: [] };
    const slot = (mem.roster || []).find(s => s.actor === t.actor);
    personas[t.actor] = {
      actor: t.actor,
      name: slot?.name || t.name,
      defaultName: t.name,
      summary: p.summary || '',
      facts: [...(p.facts || [])],
      grudges: [...(p.grudges || [])]
    };
  }
  return {
    playerId: mem.playerId,
    nickname: mem.nickname || '',
    memoryEnabled: mem.memoryEnabled !== false,
    roster: normalizeRoster(mem.roster),
    personas,
    updatedAt: mem.updatedAt || 0
  };
}

export async function captureChatMemory(playerMemoryId, opts = {}) {
  if (opts.memoryEnabled === false) return null;
  const id = sanitizeMemoryId(playerMemoryId);
  if (!id) return null;
  const mem = loadMemory(id, { ...opts, memoryEnabled: true });
  if (!mem) return null;
  const actor = String(opts.actor || 'hardy');
  const texts = (Array.isArray(opts.texts) ? opts.texts : [opts.text]).map(t => sanitizeMemoryText(t, 80)).filter(Boolean);
  if (!texts.length && !opts.roundNote) return mem;
  let next = mem;
  let usedLlm = false;
  if (typeof opts.llmCapture === 'function') {
    try {
      const drafted = await opts.llmCapture(mem, actor, texts);
      const delta = drafted && typeof drafted === 'object' && !Array.isArray(drafted)
        ? parseMemoryDelta(JSON.stringify(drafted))
        : parseMemoryDelta(drafted);
      if (delta) {
        next = applyMemoryDelta(next, actor, delta);
        usedLlm = true;
      }
    } catch { usedLlm = false; }
  }
  if (!usedLlm) {
    for (const line of texts) {
      next = applyExtractedFacts(next, actor, extractChatFacts(line, { roster: next.roster }));
    }
  }
  if (opts.roundNote) {
    const note = sanitizeMemoryText(opts.roundNote, 48);
    if (note) {
      next.sharedTableNotes = pushUnique(next.sharedTableNotes, note, MAX_SHARED);
      const actors = Array.isArray(opts.actors) && opts.actors.length ? opts.actors : [actor];
      for (const a of actors) {
        const p = personaOf(next, a);
        p.grudges = pushUnique(p.grudges, note, MAX_GRUDGES);
      }
    }
  }
  if (looksLikeHiddenTiles(next)) return mem;
  saveMemory(id, next, opts);
  return next;
}
