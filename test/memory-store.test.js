// 私人角色記憶：路徑穿越、原子寫入、角色隔離、清除、關閉、防作弊
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  sanitizeMemoryId, memoryFilePath, saveMemory, loadMemory, deleteMemory,
  recordTurn, recordRoundOutcome, maybeSummarize, memoryPromptBlock,
  memoryHasHiddenTiles, looksLikeHiddenTiles, emptyMemory
} from '../server/memoryStore.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mj-mem-'));
const env = { MEMORY_DATA_DIR: dir };
const idA = 'mem_aaaaaaaaaaaaaaaa';
const idB = 'mem_bbbbbbbbbbbbbbbb';

assert.equal(sanitizeMemoryId('../etc/passwd'), '');
assert.equal(sanitizeMemoryId('mem_abc/../../x'), '');
assert.equal(sanitizeMemoryId('short'), '');
assert.equal(sanitizeMemoryId('mem_ok_01'), 'mem_ok_01');
assert.equal(memoryFilePath('../etc/passwd', env), '');
assert.equal(memoryFilePath(idA, env).startsWith(path.resolve(dir) + path.sep), true);
assert.equal(saveMemory('../evil_id', emptyMemory('x'), { env }), false);

const mem = emptyMemory(idA, '阿明');
mem.personas.hardy.facts = ['愛講衝啊'];
mem.personas.lucy.facts = ['喜歡補花'];
mem.personas.xiaobao.grudges = ['阿明放槍給小柔'];
assert.equal(saveMemory(idA, mem, { env }), true);
assert.equal(fs.existsSync(path.join(dir, idA + '.json')), true);
assert.equal(fs.readdirSync(dir).some(n => n.endsWith('.tmp')), false);

const loaded = loadMemory(idA, { env, nickname: '阿明' });
assert.equal(loaded.nickname, '阿明');
assert.deepEqual(loaded.personas.hardy.facts, ['愛講衝啊']);
assert.deepEqual(loaded.personas.lucy.facts, ['喜歡補花']);
assert.equal(loaded.personas.hardy.facts.includes('喜歡補花'), false);
assert.equal(loaded.personas.xiaobao.grudges[0], '阿明放槍給小柔');

const reloaded = loadMemory(idA, { env });
assert.equal(reloaded.personas.hardy.facts[0], '愛講衝啊');

saveMemory(idB, emptyMemory(idB, '小華'), { env });
recordTurn(idA, { speaker: '玩家', actor: 'hardy', text: '阿雄今晚手氣如何' }, { env, nickname: '阿明' });
recordTurn(idB, { speaker: '玩家', actor: 'lucy', text: '小柔幫我看風水' }, { env, nickname: '小華' });
const a = loadMemory(idA, { env });
const b = loadMemory(idB, { env });
assert.equal(a.recentTurns.some(t => t.text.includes('風水')), false);
assert.equal(b.recentTurns.some(t => t.text.includes('手氣')), false);
assert.equal(JSON.stringify(a).includes(idB), false);

assert.equal(loadMemory(idA, { env, memoryEnabled: false }), null);
const before = fs.readFileSync(path.join(dir, idA + '.json'), 'utf8');
recordTurn(idA, { speaker: '玩家', actor: 'hardy', text: '這句不該寫入' }, { env, memoryEnabled: false });
assert.equal(fs.readFileSync(path.join(dir, idA + '.json'), 'utf8'), before);

const poisoned = emptyMemory(idA, '阿明');
poisoned.hands = [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]];
poisoned.h = poisoned.hands;
poisoned.wallTiles = new Array(40).fill(30);
assert.equal(looksLikeHiddenTiles(poisoned), true);
saveMemory(idA, poisoned, { env });
const cleaned = loadMemory(idA, { env });
assert.equal('hands' in cleaned, false);
assert.equal('h' in cleaned, false);
assert.equal('wallTiles' in cleaned, false);
assert.equal(memoryHasHiddenTiles(cleaned, ['一萬', '二萬']), false);
recordTurn(idA, { speaker: '玩家', text: '我手牌是一萬二萬三萬四萬五萬六萬七萬八萬九萬' }, { env });
const afterTalk = loadMemory(idA, { env });
assert.equal(afterTalk.recentTurns.some(t => t.text.includes('一萬') && t.text.includes('九萬')), false);
const prompt = memoryPromptBlock(afterTalk, 'hardy');
assert.equal(prompt.includes('一萬'), false);
assert.equal(/手牌|牌牆|記憶檔/.test(prompt), false);

recordRoundOutcome(idA, { note: '阿明放槍給阿凱', actors: ['hardy', 'lucy', 'xiaobao'] }, { env, nickname: '阿明' });
const afterRound = loadMemory(idA, { env });
assert.ok(afterRound.personas.hardy.grudges.includes('阿明放槍給阿凱'));
assert.ok(afterRound.sharedTableNotes.includes('阿明放槍給阿凱'));

for (let i = 0; i < 8; i++) recordTurn(idA, { speaker: '玩家', actor: 'lucy', text: '小柔再來一局' + i }, { env, nickname: '阿明' });
const summarized = await maybeSummarize(idA, { env, force: true });
assert.ok(summarized.personas.lucy.summary.length <= 300);
assert.ok(summarized.personas.lucy.facts.length <= 8);

assert.equal(deleteMemory(idA, { env }), true);
assert.equal(fs.existsSync(path.join(dir, idA + '.json')), false);
assert.equal(deleteMemory('../../etc/passwd', { env }), false);
assert.equal(fs.existsSync(path.join(dir, idB + '.json')), true);

fs.rmSync(dir, { recursive: true, force: true });
console.log('memory store ok');
