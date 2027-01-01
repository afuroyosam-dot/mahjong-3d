// AI 啟動就緒、思考泡泡、吃牌／洗牌事件、雙人接話
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadEngine } from '../src/engine.js';
import { Table, isBot } from '../src/table.js';
import {
  makeDirector, diffChatEvents, EVENT_COOLDOWN_MS, eventCooldownMs, banterChance,
  warmupLlm, resetWarmupState, requestAiWarmup, aiPublicStatus, setAiChatDemand, WARMUP_PATIENCE_MS,
  aiChatDemand, buildLlmMessages, LIVE_MAX_TOKENS, FOLLOWUP_CHANCE
} from '../server/aiChat.js';

assert.equal(EVENT_COOLDOWN_MS, 7000);
assert.equal(eventCooldownMs('適中'), 7000);
assert.ok(eventCooldownMs('愛嘴') < eventCooldownMs('適中'));
assert.ok(eventCooldownMs('安靜') > eventCooldownMs('適中'));
assert.equal(banterChance('pon', '適中'), 0.65);
assert.equal(banterChance('flower', '適中'), 0.65);
assert.equal(banterChance('chi', '適中'), 0.65);
assert.equal(LIVE_MAX_TOKENS, 60);
assert.equal(FOLLOWUP_CHANCE, 0.4);

const chi = diffChatEvents(
  { ph: 13, melds: ['', '', '', ''], fx: 0, win: '', lian: 0 },
  { ph: 13, melds: ['c', '', '', ''], fx: 0, win: '', lian: 0 },
  { seat: -1, n: 0 }
);
assert.equal(chi.events[0].type, 'chi');
const shuf = diffChatEvents(
  { ph: 1, melds: ['', '', '', ''], fx: 0, win: '', lian: 0 },
  { ph: 2, melds: ['', '', '', ''], fx: 0, win: '', lian: 0 },
  { seat: -1, n: 0 }
);
assert.ok(shuf.events.some(e => e.type === 'shuffle'));
const start = diffChatEvents(
  { ph: 12, melds: ['', '', '', ''], fx: 0, win: '', lian: 0 },
  { ph: 13, melds: ['', '', '', ''], fx: 0, win: '', lian: 0 },
  { seat: -1, n: 0 }
);
assert.ok(start.events.some(e => e.type === 'round_start'));

const prompt = buildLlmMessages({ name: '阿雄', title: '熱血大叔' }, { wall: 40 }, '今天好衰', '');
assert.match(prompt.system, /先直接回答或吐槽玩家剛剛說的話/);
assert.match(prompt.user, /先接住這句話再回/);
assert.equal(prompt.system.includes('"h"'), false);

resetWarmupState();
assert.equal(aiPublicStatus({}).readyState, 'idle');
const fallbackWarm = await requestAiWarmup({ env: {} });
assert.equal(fallbackWarm.ok, true);
assert.equal(fallbackWarm.readyState, 'ready');
assert.ok(fallbackWarm.readyAt > 0);

resetWarmupState();
let warmCalls = 0;
const runpodEnv = { RUNPOD_LLM_ENDPOINT_ID: 'ep123', RUNPOD_API_KEY: 'rp-secret' };
const warmFetch = async () => { warmCalls++; return { ok: true, json: async () => ({ choices: [{ message: { content: '嗯' } }] }) }; };
const warming = warmupLlm({ env: runpodEnv, fetch: warmFetch, timeout: 1000, gapMs: 60000 });
assert.equal(aiPublicStatus(runpodEnv).readyState, 'warming');
assert.equal(await warming, true);
assert.equal(aiPublicStatus(runpodEnv).readyState, 'ready');
assert.equal(warmCalls, 1);

resetWarmupState();
const failFetch = async () => { throw new Error('cold'); };
assert.equal(WARMUP_PATIENCE_MS, 240000);
const cold = warmupLlm({ env: runpodEnv, fetch: failFetch, timeout: 80, gapMs: 10, patienceMs: 280, retryMs: 40 });
assert.equal(aiPublicStatus(runpodEnv).readyState, 'warming', '冷啟動探測失敗時應維持 warming，不可立刻變 error');
assert.equal(await cold, false);
assert.equal(aiPublicStatus(runpodEnv).readyState, 'error');

resetWarmupState();
let recoverCalls = 0;
const recoverFetch = async () => {
  recoverCalls++;
  if (recoverCalls < 3) throw new Error('cold');
  return { ok: true, json: async () => ({ choices: [{ message: { content: '嗯' } }] }) };
};
assert.equal(await warmupLlm({ env: runpodEnv, fetch: recoverFetch, timeout: 80, gapMs: 10, patienceMs: 800, retryMs: 30 }), true);
assert.equal(aiPublicStatus(runpodEnv).readyState, 'ready');
assert.ok(recoverCalls >= 3);

resetWarmupState();
setAiChatDemand(true, { keepaliveMs: 50 });
assert.equal(aiChatDemand(), 1);
setAiChatDemand(false);
assert.equal(aiChatDemand(), 0);

const X = await loadEngine();
const table = new Table(X, '8822', { fast: true });
const host = { id: 'h1', token: 't1', ws: { readyState: 1 } };
table.join(host, '阿明', 'hardy');
table.intent(host.id, { k: 'ab', i: -1 });
table.intent(host.id, { k: 'ab', i: -1 });
table.intent(host.id, { k: 'ab', i: -1 });
assert.equal(table.G.seats.filter(isBot).length, 3);

let now = 3_000_000;
const seen = [];
const director = makeDirector({ now: () => now, rng: () => 0.1, tts: { apiKey: '' } });
const first = await director.onPlayerSpeech(table, '阿雄你好啊', p => seen.push(p));
assert.ok(seen.some(x => x.t === 'ai_thinking'));
assert.equal(first.t, 'ai_speak');
await new Promise(r => setTimeout(r, 2600));
assert.ok(seen.filter(x => x.t === 'ai_speak').length >= 2, '玩家講話後應有機會出現第二位牌咖接話');

const PORT = 3977;
const sv = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
  env: { ...process.env, PORT, MJ_FAST: '1' }
});
await new Promise(r => setTimeout(r, 800));
try {
  const live = await fetch(`http://127.0.0.1:${PORT}/api/ai-status`);
  const body = await live.json();
  assert.ok(['idle', 'warming', 'ready', 'error'].includes(body.readyState));
  assert.equal(typeof body.ttsReady, 'boolean');
  assert.equal(typeof body.sttReady, 'boolean');
  assert.equal(typeof body.why, 'string');
  const warm = await fetch(`http://127.0.0.1:${PORT}/api/ai-warmup`, { method: 'POST' });
  assert.equal(warm.status, 200);
  const warmed = await warm.json();
  assert.equal(warmed.readyState, 'ready');
  const again = await fetch(`http://127.0.0.1:${PORT}/api/ai-status`);
  assert.equal((await again.json()).readyState, 'ready');
} finally {
  sv.kill();
}

resetWarmupState();
console.log('ai ux ok');
