// 切換語音只在本機播放 hello，不可把試聽廣播給其他玩家，也不可再播胡了
import assert from 'node:assert';
import fs from 'node:fs';
import { loadEngine } from '../src/engine.js';
import { Table } from '../src/table.js';

const app = fs.readFileSync(new URL('../src/app.js', import.meta.url), 'utf8');
assert.match(app, /playLocalVoicePreview\(voiceMode\)/);
assert.match(app, /playVoiceClip\(pack, 'hello', true\)/);
assert.doesNotMatch(app, /playVoiceClip\(voiceMode, 'hu', true\)/);
assert.match(app, /say\(\{ k: 'voice', v: voiceMode \}\)/);

const X = await loadEngine();
const table = new Table(X, '7781', { fast: true });
const a = { id: 'a', token: 'ta', ws: { readyState: 1 } };
const b = { id: 'b', token: 'tb', ws: { readyState: 1 } };
table.join(a, 'Ann', 'hardy');
table.join(b, 'Ben', 'tiffy');
const before = table.snapshot(b.id);
assert.equal(before.g.voices[0], 'hardy');
assert.equal(before.g.voices[1], 'tiffy');
assert.equal(table.intent(a.id, { k: 'voice', v: 'lucy' }).ok, true);
const afterA = table.snapshot(a.id);
const afterB = table.snapshot(b.id);
assert.equal(afterA.g.voices[0], 'lucy');
assert.equal(afterB.g.voices[0], 'lucy', '其他玩家只同步聲線偏好');
assert.equal(afterB.g.voices[1], 'tiffy', '其他玩家自己的聲線不可被試聽改掉');
assert.equal(JSON.stringify(afterB).includes('hello'), false, '同步快照不可夾帶試聽播放');
assert.equal(JSON.stringify(afterB).includes('preview'), false);
assert.equal(afterB.g.ph, before.g.ph);

console.log('voice preview ok');
