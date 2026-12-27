// AI 牌咖：人設分配、冷卻、公開桌況防作弊、備援台詞
import assert from 'node:assert';
import { loadEngine } from '../src/engine.js';
import { Table, isBot } from '../src/table.js';
import {
  assignPersonas, publicContextFromTable, sanitizePublicContext, fallbackReply,
  makeDirector, detectIntent, pickReplySeat, PERSONAS, EVENT_COOLDOWN_MS, diffChatEvents
} from '../server/aiChat.js';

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
assert.equal(detectIntent('今天好衰'), 'luck');
assert.equal(pickReplySeat(table, '阿凱你怎麼看', -1), botPersonas.find(p => p.name === '阿凱').seat);

const line = fallbackReply(botPersonas[0], 'greet', [], 1);
assert.ok(line.length >= 4 && line.length <= 28);
const line2 = fallbackReply(botPersonas[0], 'greet', [line], 1);
assert.notEqual(line2, line);

let now = 1_000_000;
const spoken = [];
const director = makeDirector({ now: () => now, rng: () => 0, tts: { apiKey: '' } });
const first = await director.onPlayerSpeech(table, '阿雄你好啊', p => spoken.push(p));
assert.ok(first);
assert.equal(first.t, 'ai_speak');
assert.equal(first.name, '阿雄');
assert.equal(first.audioB64, null);
assert.ok(first.text.length <= 28);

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
console.log('ai chat ok');
