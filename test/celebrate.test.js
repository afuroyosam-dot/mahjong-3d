// 胡牌慶祝層級與大牌語音鍵：大牌優先，8 台以上落到滿貫，1–4 台用一般胡／自摸
import assert from 'node:assert';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const M = require('./load.cjs')(['celebrate.js'], 'huTier,huVoiceKey,huTags,huTai');

const win = (l, n, extra = {}) => ({ r: { k: 'hu', w: [{ s: 0, f: extra.f ?? -1, id: 0, l, n, ...extra }] } });

assert.equal(M.huTier(win([['自摸', 1]], 1)), 1);
assert.equal(M.huVoiceKey(win([['自摸', 1]], 1)), 'zimo');
assert.equal(M.huVoiceKey(win([['門清', 1]], 2, { f: 1 })), 'hu');

assert.equal(M.huTier(win([['門清自摸', 3], ['碰碰胡', 4]], 7)), 2);
assert.ok(M.huTags(win([['門清自摸', 3], ['碰碰胡', 4]], 7)).includes('門清一摸三'));
assert.equal(M.huVoiceKey(win([['門清自摸', 3], ['碰碰胡', 4]], 7)), 'bh_pengpenghu');

assert.equal(M.huVoiceKey(win([['混一色', 4], ['自摸', 1]], 5)), 'bh_hunyise');
assert.equal(M.huVoiceKey(win([['小三元', 4], ['門清', 1]], 5, { f: 2 })), 'bh_xiaosanyuan');
assert.equal(M.huVoiceKey(win([['槓上開花', 1], ['自摸', 1]], 2)), 'bh_gangshang');
assert.equal(M.huVoiceKey(win([['搶槓', 1]], 2, { f: 1 })), 'bh_qianggang');
assert.equal(M.huVoiceKey(win([['海底撈月', 1], ['自摸', 1]], 2)), 'bh_haidi');
assert.equal(M.huVoiceKey(win([['門清自摸', 3]], 3)), 'bh_menqing_zimo');

assert.equal(M.huTier(win([['清一色', 8], ['自摸', 1]], 9)), 3);
assert.equal(M.huVoiceKey(win([['清一色', 8], ['自摸', 1]], 9)), 'bh_qingyise');
assert.equal(M.huTier(win([['大三元', 8], ['碰碰胡', 4]], 12)), 3);
assert.equal(M.huVoiceKey(win([['大三元', 8], ['碰碰胡', 4]], 12)), 'bh_dasanyuan');
assert.equal(M.huVoiceKey(win([['大四喜', 16]], 16)), 'bh_dasixi');
assert.equal(M.huVoiceKey(win([['小四喜', 8]], 8)), 'bh_xiaosixi');
assert.equal(M.huVoiceKey(win([['字一色', 16], ['碰碰胡', 4]], 20)), 'bh_ziyise');
assert.equal(M.huVoiceKey(win([['天胡', 24]], 24)), 'bh_tianhu');
assert.equal(M.huVoiceKey(win([['地胡', 16]], 16)), 'bh_dihu');
assert.equal(M.huVoiceKey(win([['自摸', 1], ['平胡', 2], ['無字無花', 2], ['花牌', 3]], 8)), 'bh_manguan');
assert.equal(M.huTier(win([['自摸', 1], ['平胡', 2], ['無字無花', 2], ['花牌', 3]], 8)), 3);
assert.ok(M.huTags(win([['大三元', 8]], 8)).includes('大三元'));
assert.ok(M.huTags(win([['大三元', 8]], 8)).includes('滿貫'));

const multi = { r: { k: 'hu', w: [
  { s: 0, f: 2, id: 1, l: [['門清', 1]], n: 1 },
  { s: 1, f: 2, id: 1, l: [['自摸', 1]], n: 1 }
] } };
assert.equal(M.huTier(multi), 3);
assert.equal(M.huVoiceKey(multi), 'bh_yipaoduoxiang');
assert.ok(M.huTags(multi).includes('一炮多響'));

assert.equal(M.huTier({ r: { k: 'draw', w: [] } }), 0);
assert.equal(M.huVoiceKey({ r: { k: 'draw', w: [] } }), '');
console.log('celebrate ok');
