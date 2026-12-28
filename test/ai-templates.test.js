// 六位牌咖模板、預設三人陣容、邊聊邊記、記憶檢視 API
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadEngine } from '../src/engine.js';
import { Table, isBot } from '../src/table.js';
import {
  AI_TEMPLATES, VOICE_IDS, DEFAULT_ROSTER_ACTORS, defaultRoster, validateRoster,
  normalizeRoster, rosterHasDuplicateActors, publicTemplateCatalog
} from '../shared/aiTemplates.js';
import { VOICE_IDS as TTS_VOICE_IDS } from '../server/tts.js';
import { assignPersonas, makeDirector, ALL_PERSONAS } from '../server/aiChat.js';
import {
  emptyMemory, saveMemory, loadMemory, loadProfile, saveRoster, deleteMemoryEntry,
  extractChatFacts, parseMemoryDelta, captureChatMemory, shouldCaptureChat,
  looksLikeHiddenTiles, CAPTURE_EVERY
} from '../server/memoryStore.js';

assert.equal(AI_TEMPLATES.length, 6);
assert.deepEqual(AI_TEMPLATES.map(t => t.actor), ['hardy', 'lucy', 'xiaobao', 'tiffy', 'xiaobai', 'djallen']);
assert.equal(new Set(AI_TEMPLATES.map(t => t.actor)).size, 6);
assert.equal(new Set(AI_TEMPLATES.map(t => t.name)).size, 6);
for (const t of AI_TEMPLATES) {
  assert.equal(VOICE_IDS[t.actor], TTS_VOICE_IDS[t.actor]);
  assert.ok(VOICE_IDS[t.actor]);
  assert.ok(t.style.length >= 8);
}
assert.deepEqual(DEFAULT_ROSTER_ACTORS, ['hardy', 'lucy', 'xiaobao']);
assert.deepEqual(defaultRoster().map(s => s.name), ['阿雄', '小柔', '阿凱']);
assert.equal(publicTemplateCatalog().every(t => t.voiceId === TTS_VOICE_IDS[t.actor]), true);
assert.equal(ALL_PERSONAS.length, 6);
assert.equal(validateRoster(defaultRoster()).ok, true);
assert.equal(validateRoster([
  { actor: 'hardy', name: '老王', note: '是我嘴砲表哥，最愛跟我搶碰', banter: '愛嘴' },
  { actor: 'hardy', name: '小柔' },
  { actor: 'xiaobao', name: '阿凱' }
]).ok, false);
assert.equal(rosterHasDuplicateActors([{ actor: 'lucy' }, { actor: 'lucy' }]), true);
assert.deepEqual(normalizeRoster([{ actor: 'tiffy' }, { actor: 'tiffy' }, { actor: 'nope' }]).map(s => s.actor).length, 3);
assert.equal(new Set(normalizeRoster([{ actor: 'tiffy' }, { actor: 'tiffy' }, { actor: 'nope' }]).map(s => s.actor)).size, 3);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mj-tpl-'));
const env = { MEMORY_DATA_DIR: dir };
process.env.MEMORY_DATA_DIR = dir;
const memId = 'mem_templates_0001';
saveMemory(memId, emptyMemory(memId, '阿明'), { env });
const custom = validateRoster([
  { actor: 'tiffy', name: '美玲姐', note: '是我鄰居阿姨', banter: '適中' },
  { actor: 'xiaobai', name: '阿白', note: '', banter: '安靜' },
  { actor: 'djallen', name: 'DJ 艾倫', note: '愛炒熱氣氛', banter: '愛嘴' }
]);
assert.equal(custom.ok, true);
saveRoster(memId, custom.roster, { env });
const stored = loadProfile(memId, { env });
assert.equal(stored.roster[0].actor, 'tiffy');
assert.equal(stored.roster[0].note, '是我鄰居阿姨');
assert.equal(stored.roster[2].banter, '愛嘴');

const X = await loadEngine();
const table = new Table(X, '8811', { fast: true });
const host = { id: 'h1', token: 't1', ws: { readyState: 1 }, memoryId: memId, memoryEnabled: true };
table.join(host, '阿明', 'hardy');
table.players.get(host.id).memoryId = memId;
table.intent(host.id, { k: 'ab', i: -1 });
table.intent(host.id, { k: 'ab', i: -1 });
table.intent(host.id, { k: 'ab', i: -1 });
assert.equal(table.G.seats.filter(isBot).length, 3);
const customPersonas = assignPersonas(table).filter(Boolean);
assert.deepEqual(customPersonas.map(p => p.name).sort(), ['DJ 艾倫', '美玲姐', '阿白'].sort());
assert.deepEqual(customPersonas.map(p => p.actor).sort(), ['djallen', 'tiffy', 'xiaobai'].sort());
assert.equal(customPersonas.find(p => p.name === '美玲姐').note, '是我鄰居阿姨');

const table2 = new Table(X, '8812', { fast: true });
const host2 = { id: 'h2', token: 't2', ws: { readyState: 1 } };
table2.join(host2, '路人', 'xiaobao');
table2.intent(host2.id, { k: 'ab', i: -1 });
table2.intent(host2.id, { k: 'ab', i: -1 });
table2.intent(host2.id, { k: 'ab', i: -1 });
assert.deepEqual(assignPersonas(table2).filter(Boolean).map(p => p.name).sort(), ['阿凱', '阿雄', '小柔'].sort());

const nick = extractChatFacts('叫我阿明，我在吃滷肉飯');
assert.equal(nick.nickname, '阿明');
assert.ok(nick.facts.some(f => f.includes('滷肉飯')));
const mood = extractChatFacts('今天超衰好累');
assert.ok(mood.facts.some(f => /手氣|累/.test(f)));
const tease = extractChatFacts('阿雄你放槍也太雷了吧');
assert.ok(tease.grudges.some(g => g.includes('阿雄')) || tease.facts.some(f => f.includes('阿雄')));
assert.equal(extractChatFacts('我手牌是一萬二萬三萬四萬五萬六萬七萬八萬九萬').facts.length, 0);

const parsed = parseMemoryDelta('```json\n{"nickname":"阿明","fact":"愛喝珍奶","grudge":"","summary":"阿明愛喝珍奶"}\n```');
assert.equal(parsed.nickname, '阿明');
assert.equal(parsed.fact, '愛喝珍奶');
assert.equal(parseMemoryDelta('{"fact":"手牌一萬二萬三萬四萬五萬六萬七萬八萬九萬"}'), null);
assert.equal(parseMemoryDelta('not json'), null);

const capId = 'mem_capture_000001';
saveMemory(capId, emptyMemory(capId, ''), { env });
assert.equal(CAPTURE_EVERY, 3);
for (let i = 0; i < 2; i++) {
  const { recordTurn } = await import('../server/memoryStore.js');
  recordTurn(capId, { speaker: '玩家', actor: 'hardy', text: '閒聊第' + i + '句' }, { env });
}
assert.equal(shouldCaptureChat(loadMemory(capId, { env })), false);
{
  const { recordTurn } = await import('../server/memoryStore.js');
  recordTurn(capId, { speaker: '玩家', actor: 'hardy', text: '叫我阿明我在喝珍奶' }, { env });
}
assert.equal(shouldCaptureChat(loadMemory(capId, { env })), true);
const captured = await captureChatMemory(capId, { env, actor: 'hardy', texts: ['叫我阿明我在喝珍奶'] });
assert.equal(captured.nickname, '阿明');
assert.ok(captured.personas.hardy.facts.some(f => f.includes('珍奶')));
assert.equal(looksLikeHiddenTiles(captured), false);

const llmCap = await captureChatMemory(capId, {
  env, actor: 'lucy', texts: ['隨便聊聊'],
  llmCapture: async () => ({ nickname: '', fact: '玩家喜歡小柔喊開運', grudge: '', summary: '小柔記得玩家愛聽開運' })
});
assert.ok(llmCap.personas.lucy.facts.includes('玩家喜歡小柔喊開運'));
assert.equal(llmCap.personas.lucy.summary, '小柔記得玩家愛聽開運');

const poisoned = await captureChatMemory(capId, {
  env, actor: 'xiaobao',
  texts: ['我手牌是一萬二萬三萬四萬五萬六萬七萬八萬九萬'],
  llmCapture: async () => ({ fact: '手牌一萬二萬三萬四萬五萬六萬七萬八萬', summary: '牌牆內容' })
});
assert.equal(JSON.stringify(poisoned).includes('一萬') && JSON.stringify(poisoned).includes('九萬'), false);

saveMemory(capId, { ...loadProfile(capId, { env }), personas: { ...loadProfile(capId, { env }).personas, hardy: { summary: '摘要', facts: ['事實A', '事實B'], grudges: ['恩怨A'], turnsCount: 1 } } }, { env });
const afterDel = deleteMemoryEntry(capId, { actor: 'hardy', kind: 'fact', index: 0 }, { env });
assert.equal(afterDel.personas.hardy.facts.includes('事實A'), false);
assert.equal(afterDel.personas.hardy.facts.includes('事實B'), true);

const spoken = [];
let now = 2_000_000;
const director = makeDirector({ now: () => now, rng: () => 0.5, tts: { apiKey: '' }, llm: { env: { MEMORY_DATA_DIR: dir } } });
table2.players.get(host2.id).memoryId = capId;
table2.players.get(host2.id).memoryEnabled = true;
await director.onPlayerSpeech(table2, '哈囉大家好', p => spoken.push(p), { memoryId: capId, memoryEnabled: true, nickname: '阿明', name: '阿明' });
now += 1000;
await director.onPlayerSpeech(table2, '今天天氣不錯', p => spoken.push(p), { memoryId: capId, memoryEnabled: true, nickname: '阿明', name: '阿明' });
now += 1000;
await director.onPlayerSpeech(table2, '叫我阿明我在吃牛肉麵', p => spoken.push(p), { memoryId: capId, memoryEnabled: true, nickname: '阿明', name: '阿明' });
await new Promise(r => setTimeout(r, 80));
const afterChat = loadMemory(capId, { env });
assert.ok((afterChat.playerUtterances | 0) >= 3);
assert.equal(afterChat.nickname, '阿明');

await director.onGameEvent(table2, { type: 'zimo', seat: 1 }, p => spoken.push(p));
await new Promise(r => setTimeout(r, 80));
const afterRound = loadMemory(capId, { env });
assert.ok(afterRound.sharedTableNotes.length >= 1 || afterRound.personas.hardy.grudges.length >= 1);

const PORT = 3966;
const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
  env: { ...process.env, PORT, MJ_FAST: '1', MEMORY_DATA_DIR: dir }
});
await new Promise(r => setTimeout(r, 800));
try {
  const cat = await fetch(`http://127.0.0.1:${PORT}/api/ai-templates`);
  assert.equal(cat.status, 200);
  const catBody = await cat.json();
  assert.equal(catBody.templates.length, 6);
  assert.deepEqual(catBody.defaultRoster.map(s => s.actor), ['hardy', 'lucy', 'xiaobao']);

  const got = await fetch(`http://127.0.0.1:${PORT}/api/ai-memory/${memId}`);
  assert.equal(got.status, 200);
  const gotBody = await got.json();
  assert.equal(gotBody.roster[0].actor, 'tiffy');
  assert.ok(gotBody.personas.hardy);
  assert.ok(Array.isArray(gotBody.personas.lucy.facts));

  const put = await fetch(`http://127.0.0.1:${PORT}/api/ai-memory/${memId}/roster`, {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ roster: [
      { actor: 'hardy', name: '老王', note: '是我嘴砲表哥，最愛跟我搶碰', banter: '愛嘴' },
      { actor: 'lucy', name: '小柔', note: '', banter: '適中' },
      { actor: 'xiaobao', name: '阿凱', note: '', banter: '安靜' }
    ] })
  });
  assert.equal(put.status, 200);
  const putBody = await put.json();
  assert.equal(putBody.roster[0].name, '老王');
  assert.equal(putBody.roster[0].note, '是我嘴砲表哥，最愛跟我搶碰');

  const dup = await fetch(`http://127.0.0.1:${PORT}/api/ai-memory/${memId}/roster`, {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ roster: [
      { actor: 'lucy', name: '小柔' },
      { actor: 'lucy', name: '小柔' },
      { actor: 'hardy', name: '阿雄' }
    ] })
  });
  assert.equal(dup.status, 400);

  const del = await fetch(`http://127.0.0.1:${PORT}/api/ai-memory/${capId}/entry`, {
    method: 'DELETE', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ actor: 'hardy', kind: 'fact', index: 0 })
  });
  assert.equal(del.status, 200);

  const bad = await fetch(`http://127.0.0.1:${PORT}/api/ai-memory/${encodeURIComponent('../etc/passwd')}`);
  assert.equal(bad.status, 400);
  const bad2 = await fetch(`http://127.0.0.1:${PORT}/api/ai-memory/short`);
  assert.equal(bad2.status, 400);
  const bad3 = await fetch(`http://127.0.0.1:${PORT}/api/ai-memory/${encodeURIComponent('mem_abc/../../x')}`);
  assert.equal(bad3.status, 400);
  const bad4 = await fetch(`http://127.0.0.1:${PORT}/api/ai-memory/..%2F..%2Fetc%2Fpasswd`);
  assert.equal(bad4.status, 400);
} finally {
  sv.kill();
}

fs.rmSync(dir, { recursive: true, force: true });
delete process.env.MEMORY_DATA_DIR;
console.log('ai templates ok');
