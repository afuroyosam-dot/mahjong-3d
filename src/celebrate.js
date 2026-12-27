/* 胡牌慶祝：依台數與大牌台型選畫面層級、標籤與語音。 */
const BH_TIER3 = ['天胡', '地胡', '大四喜', '字一色', '大三元', '清一色', '小四喜', '八仙過海', '七搶一'];
const BH_TIER2 = ['碰碰胡', '混一色', '門清自摸', '槓上開花', '海底撈月', '河底撈魚', '小三元', '搶槓', '五暗刻', '四暗刻'];
const BH_TAGS = ['天胡', '地胡', '大四喜', '字一色', '大三元', '清一色', '小四喜', '八仙過海', '七搶一', '小三元', '碰碰胡', '混一色', '五暗刻', '四暗刻', '門清自摸', '槓上開花', '搶槓', '海底撈月', '河底撈魚'];
const BH_TAG_LABEL = { 門清自摸: '門清一摸三', 搶槓: '搶槓胡' };
function huNames(E) {
  const w = E && E.r && E.r.w || [];
  return [...new Set(w.flatMap(x => (x.l || []).map(t => t[0])))];
}
function huTai(E) {
  const w = E && E.r && E.r.w || [];
  return w.reduce((a, x) => Math.max(a, x.n || 0), 0);
}
function huTier(E) {
  if (!E || !E.r || E.r.k !== 'hu' || !E.r.w.length) return 0;
  const names = huNames(E), n = huTai(E), multi = E.r.w.length > 1;
  if (multi || n >= 8 || names.some(x => BH_TIER3.includes(x))) return 3;
  if (n >= 5 || names.some(x => BH_TIER2.includes(x))) return 2;
  return 1;
}
function huTags(E) {
  if (!E || !E.r || E.r.k !== 'hu') return [];
  const names = huNames(E), tags = [];
  if (E.r.w.length > 1) tags.push('一炮多響');
  for (const t of BH_TAGS) if (names.includes(t)) tags.push(BH_TAG_LABEL[t] || t);
  if (huTai(E) >= 8 && !tags.includes('滿貫')) tags.push('滿貫');
  return tags;
}
function huVoiceKey(E) {
  if (!E || !E.r || E.r.k !== 'hu' || !E.r.w.length) return '';
  const names = new Set(huNames(E)), n = huTai(E), multi = E.r.w.length > 1, self = E.r.w[0].f < 0;
  if (names.has('天胡')) return 'bh_tianhu';
  if (names.has('地胡')) return 'bh_dihu';
  if (names.has('大四喜')) return 'bh_dasixi';
  if (names.has('字一色')) return 'bh_ziyise';
  if (names.has('大三元')) return 'bh_dasanyuan';
  if (names.has('清一色')) return 'bh_qingyise';
  if (names.has('小四喜')) return 'bh_xiaosixi';
  if (multi) return 'bh_yipaoduoxiang';
  if (names.has('小三元')) return 'bh_xiaosanyuan';
  if (names.has('碰碰胡')) return 'bh_pengpenghu';
  if (names.has('混一色')) return 'bh_hunyise';
  if (names.has('槓上開花')) return 'bh_gangshang';
  if (names.has('搶槓')) return 'bh_qianggang';
  if (names.has('海底撈月') || names.has('河底撈魚')) return 'bh_haidi';
  if (names.has('門清自摸')) return 'bh_menqing_zimo';
  if (n >= 8) return 'bh_manguan';
  return self ? 'zimo' : 'hu';
}
