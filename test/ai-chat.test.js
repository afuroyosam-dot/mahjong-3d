// AI 牌咖：人設分配、冷卻、公開桌況防作弊、備援台詞
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table, isBot } from '../src/table.js';
import {
  assignPersonas, publicContextFromTable, sanitizePublicContext, fallbackReply,
  makeDirector, detectIntent, pickReplySeat, pickReplySeats, isGroupAddress, PERSONAS, EVENT_COOLDOWN_MS, diffChatEvents,
  selectLlmProvider, runpodChatUrl, buildLlmMessages, warmupLlm, resetWarmupState,
  aiPublicStatus, callLlm
} from '../server/aiChat.js';
import { saveMemory, emptyMemory, loadMemory } from '../server/memoryStore.js';
import { synthesizeTts, clearTtsCache, customTtsRequest } from '../server/tts.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const X = await loadEngine();
const table = new Table(X, '8801', { fast: true });
const host = { id: 'h1', token: 't1', ws: { readyState: 1 } };
table.join(host, '阿明', 'hardy');
table.intent(host.id, { k: 'ab', i: -1 });
table.intent(host.id, { k: 'ab', i: -1 });
table.intent(host.id, { k: 'ab', i: -1 });
assert.equal(table.G.seats.filter(isBot).length, 3);

const personas = assignPersonas(table);
const botPersonas = personas.filter(Boolean);
assert.equal(botPersonas.length, 3);
assert.deepEqual(botPersonas.map(p => p.name).sort(), ['阿凱', '阿雄', '小柔'].sort());
const hardyBot = botPersonas.find(p => p.name === '阿雄');
assert.ok(hardyBot);
assert.notEqual(hardyBot.actor, 'hardy', '玩家已選 Hardy 時，阿雄不可再搶同一個聲線');
const voices = table.voices();
for (const p of botPersonas) assert.equal(voices[p.seat], p.actor);
assert.equal(table.seatName(table.G.seats[hardyBot.seat]), '阿雄');

table.E = {
  q: 3, s: 'act', t: 0, dl: 0, lian: 2, wind: 0,
  h: [[0, 1, 2, 3], [4, 5, 6, 7], [8, 9, 10, 11], [12, 13, 14, 15]],
  f: [[136], [], [], []],
  m: [[{ t: 'p', i: [16, 17, 18] }], [], [{ t: 'a', i: [20, 21, 22, 23] }], []],
  d: [24, 25],
  w: new Array(40).fill(30),
  l: 25, lf: 1, r: null
};
table.G.ph = 13;
table.G.m = { dl: 0, n: 2, q: 0, sc: [10, -4, -3, -3] };

const ctx = publicContextFromTable(table, [{ who: '玩家', text: '你好' }]);
const blob = JSON.stringify(ctx);
assert.equal(blob.includes('"h"'), false);
assert.equal('h' in ctx, false);
assert.equal(ctx.seats.some(s => 'hand' in s || 'hands' in s), false);
assert.equal(ctx.wall, 40);
assert.equal(ctx.lastDiscard, '七萬');
assert.ok(ctx.discards.includes('七萬'));
assert.ok(ctx.seats[2].melds[0]?.tiles?.every(t => t === '蓋牌'), '暗槓不可洩漏牌面');
assert.deepEqual(ctx.seats[0].melds[0].tiles, ['五萬', '五萬', '五萬']);
assert.equal(ctx.seats[0].flowers[0], '春');
const hiddenKinds = table.E.h.flat().map(i => i);
assert.ok(hiddenKinds.length >= 16);
const leaked = sanitizePublicContext({ ...ctx, h: table.E.h, hands: table.E.h, wallTiles: table.E.w });
assert.equal('h' in leaked, false);
assert.equal('hands' in leaked, false);
assert.equal('wallTiles' in leaked, false);

assert.equal(detectIntent('哈囉大家好'), 'greet');
assert.equal(detectIntent('你們可以自我介紹一下嗎'), 'intro');
assert.equal(isGroupAddress('你們可以自我介紹一下嗎'), true);
assert.ok(pickReplySeats(table, '你們可以自我介紹一下嗎', -1).length >= 2, '對大家提問時應有多位牌咖輪流回');
assert.equal(pickReplySeats(table, '阿凱你怎麼看', -1).length, 1);
assert.equal(detectIntent('今天好衰'), 'luck');
assert.equal(pickReplySeat(table, '阿凱你怎麼看', -1), botPersonas.find(p => p.name === '阿凱').seat);

const line = fallbackReply(botPersonas[0], 'greet', [], 1);
assert.ok(line.length >= 4 && line.length <= 30);
const line2 = fallbackReply(botPersonas[0], 'greet', [line], 1);
assert.notEqual(line2, line);

let now = 1_000_000;
const spoken = [];
const director = makeDirector({ now: () => now, rng: () => 0.5, tts: { apiKey: '' } });
const first = await director.onPlayerSpeech(table, '阿雄你好啊', p => spoken.push(p));
assert.ok(first);
assert.equal(first.t, 'ai_speak');
assert.equal(first.name, '阿雄');
assert.equal(first.audioB64, null);
assert.ok(first.text.length <= 30);

now += 1000;
const group = [];
const intro = await director.onPlayerSpeech(table, '你們可以自我介紹一下嗎', p => group.push(p));
assert.ok(intro, '對大家提問時不可沉默');
assert.ok(group.filter(p => p.t === 'ai_speak').length >= 2, '自我介紹應有多位牌咖輪流回');

now += 1000;
const skip = await director.onGameEvent(table, { type: 'zimo', seat: 1 }, p => spoken.push(p));
assert.equal(skip, null, '玩家剛講完話時不要插播自動吐槽');

now += 5000;
const ev = await director.onGameEvent(table, { type: 'zimo', seat: 1 }, p => spoken.push(p));
assert.ok(ev, '自摸應觸發吐槽');
now += 1000;
const cool = await director.onGameEvent(table, { type: 'hu', seat: 2, from: 0 }, p => spoken.push(p));
assert.equal(cool, null, '自動吐槽需間隔冷卻');
now += EVENT_COOLDOWN_MS + 10;
director.room(table.code).lastHumanAt = 0;
director.room(table.code).speakingUntil = 0;
const again = await director.onGameEvent(table, { type: 'draw' }, p => spoken.push(p));
assert.ok(again, '冷卻過後流局可以再吐槽');

const d1 = diffChatEvents(
  { melds: ['', '', '', ''], fx: 0, win: '', lian: 0 },
  { melds: ['p', '', '', ''], fx: 0, win: '', lian: 0 },
  { seat: -1, n: 0 }
);
assert.equal(d1.events[0].type, 'pon');
const d2 = diffChatEvents(
  { melds: ['', '', '', ''], fx: 1, fxSeat: 2, win: '', lian: 0 },
  { melds: ['', '', '', ''], fx: 2, fxSeat: 2, win: '1hu0:-1', result: { k: 'hu', w: [{ s: 0, f: -1 }] }, lian: 2 },
  { seat: 2, n: 1 }
);
assert.ok(d2.events.some(e => e.type === 'flower_streak'));
assert.ok(d2.events.some(e => e.type === 'zimo'));
assert.ok(d2.events.some(e => e.type === 'lian'));

assert.equal(PERSONAS[0].actor, 'hardy');
assert.equal(PERSONAS[1].actor, 'lucy');
assert.equal(PERSONAS[2].actor, 'xiaobao');

const runpodEnv = {
  RUNPOD_LLM_ENDPOINT_ID: 'ep123',
  RUNPOD_API_KEY: 'rp-secret-key',
  RUNPOD_LLM_MODEL: 'Qwen/Qwen2.5-7B-Instruct',
  XAI_API_KEY: 'xai-should-not-win',
  OPENAI_API_KEY: 'openai-should-not-win'
};
const picked = selectLlmProvider(runpodEnv);
assert.equal(picked.provider, 'runpod');
assert.equal(picked.url, 'https://api.runpod.ai/v2/ep123/openai/v1/chat/completions');
assert.equal(runpodChatUrl(runpodEnv), picked.url);
assert.equal(picked.model, 'Qwen/Qwen2.5-7B-Instruct');
assert.equal(picked.headers.authorization, 'Bearer rp-secret-key');
assert.equal(selectLlmProvider({ RUNPOD_LLM_ENDPOINT_ID: 'ep123', RUNPOD_SERVERLESS_API_KEY: 'srv-key' }).headers.authorization, 'Bearer srv-key');
assert.equal(selectLlmProvider({ XAI_API_KEY: 'x' }).provider, 'xai');
assert.equal(selectLlmProvider({ OPENAI_API_KEY: 'o' }).provider, 'openai');
assert.equal(selectLlmProvider({}).provider, 'fallback');

const memDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mj-ai-mem-'));
const memEnv = { MEMORY_DATA_DIR: memDir };
const memId = 'mem_cccccccccccccccc';
const stored = emptyMemory(memId, '阿明');
stored.personas.hardy.summary = '阿明愛催阿雄快點衝';
stored.personas.hardy.facts = ['阿明暱稱阿明'];
stored.personas.hardy.grudges = ['上把阿明放槍'];
saveMemory(memId, stored, { env: memEnv });
table.players.get(host.id).memoryId = memId;
table.players.get(host.id).memoryEnabled = true;
table.players.get(host.id).name = '阿明';

const hardy = botPersonas.find(p => p.name === '阿雄');
const injected = buildLlmMessages(hardy, ctx, '阿雄你好', '', '玩家暱稱：阿明\n關係：阿明愛催阿雄快點衝');
assert.match(injected.system, /台灣繁體中文口語/);
assert.match(injected.system, /阿明愛催阿雄快點衝/);
assert.equal(/記憶檔|as an AI/i.test(injected.system), false);
assert.match(injected.system, /真人牌咖/);
assert.equal(injected.system.includes('一萬') && injected.system.includes('"h"'), false);

let seenLlm = null;
const llmFetch = async (url, opt) => {
  seenLlm = { url, headers: opt.headers, body: JSON.parse(opt.body) };
  return { ok: true, json: async () => ({ choices: [{ message: { content: '阿明又來催阿雄衝了' } }] }) };
};
const spokenMem = [];
const directorMem = makeDirector({
  now: () => now + 40000,
  rng: () => 0.5,
  tts: { apiKey: '', env: {} },
  llm: { env: { ...runpodEnv, MEMORY_DATA_DIR: memDir, LLM_TIMEOUT_MS: '12000' }, fetch: llmFetch, timeout: 2000 }
});
process.env.MEMORY_DATA_DIR = memDir;
const memReply = await directorMem.onPlayerSpeech(table, '阿雄還記得我嗎', p => spokenMem.push(p), {
  memoryId: memId, memoryEnabled: true, nickname: '阿明', name: '阿明'
});
assert.ok(memReply);
assert.equal(seenLlm.url, 'https://api.runpod.ai/v2/ep123/openai/v1/chat/completions');
assert.equal(seenLlm.headers.authorization, 'Bearer rp-secret-key');
assert.equal(seenLlm.body.model, 'Qwen/Qwen2.5-7B-Instruct');
assert.match(JSON.stringify(seenLlm.body), /阿明愛催阿雄快點衝/);
assert.equal(JSON.stringify(seenLlm.body).includes('"h"'), false);
assert.equal(loadMemory(memId, { env: memEnv }).recentTurns.some(t => t.text.includes('還記得我嗎')), true);

resetWarmupState();
let warmCalls = 0;
const warmFetch = async () => { warmCalls++; return { ok: true, json: async () => ({ choices: [{ message: { content: '嗯' } }] }) }; };
await warmupLlm({ env: runpodEnv, fetch: warmFetch, timeout: 1000, gapMs: 60000 });
await warmupLlm({ env: runpodEnv, fetch: warmFetch, timeout: 1000, gapMs: 60000 });
assert.equal(warmCalls, 1, 'warmup ping 需要去重');

clearTtsCache();
let customSeen = null;
const customFetch = async (url, opt) => {
  customSeen = { url, headers: opt.headers, body: JSON.parse(opt.body) };
  return {
    ok: true,
    headers: { get: () => 'application/json' },
    json: async () => ({ audioB64: Buffer.alloc(90, 7).toString('base64') })
  };
};
const customB64 = await synthesizeTts('hardy', '衝啊今晚旺', {
  env: { CUSTOM_TTS_URL: 'https://tts.example/speak', CUSTOM_TTS_API_KEY: 'tts-secret', ELEVENLABS_API_KEY: 'el-secret' },
  fetch: customFetch, timeout: 1000
});
assert.ok(customB64);
assert.equal(customSeen.url, 'https://tts.example/speak');
assert.equal(customSeen.body.language, 'zh-TW');
assert.equal(customSeen.body.actor, 'hardy');
assert.equal(customSeen.body.text, '衝啊今晚旺');
assert.equal(customSeen.headers.authorization, 'Bearer tts-secret');
assert.equal(JSON.stringify(customSeen.body).includes('記憶'), false);
const req = customTtsRequest('lucy', '摸到花了', { env: { CUSTOM_TTS_URL: 'https://tts.example/speak' } });
assert.equal(req.body.voiceId, 'r4thHOi5MAZw256OxDPJ');

clearTtsCache();
let elevenSeen = null;
const elevenFetch = async (url, opt) => {
  elevenSeen = { url, headers: opt.headers };
  return { ok: true, headers: { get: () => 'audio/mpeg' }, arrayBuffer: async () => Uint8Array.from({ length: 120 }, (_, i) => i + 1).buffer };
};
const elevenB64 = await synthesizeTts('lucy', '摸到花了', { env: { ELEVENLABS_API_KEY: 'el-secret' }, apiKey: 'el-secret', fetch: elevenFetch, timeout: 1000 });
assert.ok(elevenB64);
assert.match(elevenSeen.url, /elevenlabs\.io/);

const status = aiPublicStatus({
  RUNPOD_LLM_ENDPOINT_ID: 'ep123',
  RUNPOD_API_KEY: 'rp-secret-key',
  ELEVENLABS_API_KEY: 'el-secret',
  CUSTOM_TTS_API_KEY: 'tts-secret'
});
assert.equal(status.llmProvider, 'runpod');
assert.equal(status.ttsProvider, 'elevenlabs');
assert.equal(status.memoryEnabled, true);
assert.ok(['idle', 'warming', 'ready', 'error'].includes(status.readyState));
assert.equal(typeof status.readyAt, 'number');
const statusBlob = JSON.stringify(status);
assert.equal(statusBlob.includes('rp-secret-key'), false);
assert.equal(statusBlob.includes('el-secret'), false);
assert.equal(statusBlob.includes('tts-secret'), false);

const PORT = 3955;
const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
  env: {
    ...process.env, PORT, MJ_FAST: '1', MEMORY_DATA_DIR: memDir,
    RUNPOD_LLM_ENDPOINT_ID: 'ep123', RUNPOD_API_KEY: 'rp-secret-live',
    ELEVENLABS_API_KEY: 'el-secret-live'
  }
});
await new Promise(r => setTimeout(r, 800));
try {
  const live = await fetch(`http://127.0.0.1:${PORT}/api/ai-status`);
  assert.equal(live.status, 200);
  const body = await live.json();
  assert.equal(body.llmProvider, 'runpod');
  assert.equal(body.ttsProvider, 'elevenlabs');
  assert.equal(body.memoryEnabled, true);
  assert.ok(['idle', 'warming', 'ready', 'error'].includes(body.readyState));
  assert.equal(typeof body.readyAt, 'number');
  const liveBlob = JSON.stringify(body);
  assert.equal(liveBlob.includes('rp-secret-live'), false);
  assert.equal(liveBlob.includes('el-secret-live'), false);
  const wipe = await fetch(`http://127.0.0.1:${PORT}/api/memory-wipe`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ playerMemoryId: memId })
  });
  assert.equal((await wipe.json()).ok, true);
  const bad = await fetch(`http://127.0.0.1:${PORT}/api/memory-wipe`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ playerMemoryId: '../etc/passwd' })
  });
  assert.equal(bad.status, 400);
} finally {
  sv.kill();
}

const reply = await callLlm({ system: 's', user: 'u' }, { env: {}, fetch: async () => { throw new Error('no'); } });
assert.equal(reply, '');

fs.rmSync(memDir, { recursive: true, force: true });
delete process.env.MEMORY_DATA_DIR;
console.log('ai chat ok');
