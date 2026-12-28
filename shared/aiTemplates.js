/* 六位台灣麻將牌咖模板：每位對應一個既有 ElevenLabs 聲線與報牌語音包。 */
export const VOICE_ACTORS = ['hardy', 'lucy', 'xiaobao', 'tiffy', 'xiaobai', 'djallen'];
export const VOICE_IDS = {
  xiaobao: 'H5cwfyNzXJCflQ525hPa',
  lucy: 'r4thHOi5MAZw256OxDPJ',
  tiffy: '1AKkSX7KMPHIWuz76m0n',
  hardy: 'FS8UtxyDrvYcNCxVaziq',
  xiaobai: 'YaHyfWIwVxVEIhSTnKOi',
  djallen: 'lcRaSg5QsH61bfHjo8qM'
};
export const DEFAULT_ROSTER_ACTORS = ['hardy', 'lucy', 'xiaobao'];
export const BANTER_LEVELS = ['安靜', '適中', '愛嘴'];
export const MAX_CUSTOM_NAME = 10;
export const MAX_CUSTOM_NOTE = 80;

export const AI_TEMPLATES = [
  {
    key: 'hardy', actor: 'hardy', name: '阿雄', title: '熱血大叔',
    style: '熱血愛嘴砲的台灣大叔，輸牌嘴硬「讓你們的啦」，最愛吐槽大家打太保守。',
    defaultSlot: 1, banter: '適中'
  },
  {
    key: 'lucy', actor: 'lucy', name: '小柔', title: '迷信小姊姊',
    style: '迷信手氣又愛尖叫的小姊姊，摸花就喊開運、被碰就撒嬌哀嚎「不要搶我的牌啦」。',
    defaultSlot: 2, banter: '適中'
  },
  {
    key: 'xiaobao', actor: 'xiaobao', name: '阿凱', title: '毒舌軍師',
    style: '冷靜毒舌的算牌軍師，講話短促冷幽默，專酸放槍與連莊。',
    defaultSlot: 3, banter: '適中'
  },
  {
    key: 'tiffy', actor: 'tiffy', name: '美玲姐', title: '鄰居阿姨',
    style: '刀子嘴豆腐心的鄰居阿姨，一邊關心你吃飽沒、穿暖沒，一邊手氣超旺狂自摸。',
    defaultSlot: 0, banter: '適中'
  },
  {
    key: 'xiaobai', actor: 'xiaobai', name: '阿白', title: '呆萌新手',
    style: '狀況外又愛跟風的呆萌新手，常常搞不清楚幾台卻莫名其妙胡大牌。',
    defaultSlot: 0, banter: '適中'
  },
  {
    key: 'djallen', actor: 'djallen', name: 'DJ 艾倫', title: '夜店主持',
    style: '把牌桌當夜店綜藝現場的浮誇主持，每碰一張都像在炒熱全場氣氛。',
    defaultSlot: 0, banter: '適中'
  }
];

const ACTOR_SET = new Set(VOICE_ACTORS);

export function templateByActor(actor) {
  return AI_TEMPLATES.find(t => t.actor === actor) || null;
}

export function templateByName(name) {
  const n = String(name || '').trim();
  return AI_TEMPLATES.find(t => t.name === n || t.title === n) || null;
}

export function clipName(s) {
  return String(s || '').replace(/[\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_CUSTOM_NAME);
}

export function clipNote(s) {
  return String(s || '').replace(/[\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_CUSTOM_NOTE);
}

export function clipBanter(s) {
  return BANTER_LEVELS.includes(s) ? s : '適中';
}

export function defaultRoster() {
  return DEFAULT_ROSTER_ACTORS.map(actor => {
    const t = templateByActor(actor);
    return { actor, name: t.name, note: '', banter: t.banter || '適中' };
  });
}

export function rosterHasDuplicateActors(roster) {
  const seen = new Set();
  for (const slot of Array.isArray(roster) ? roster : []) {
    const actor = slot?.actor;
    if (!actor) continue;
    if (seen.has(actor)) return true;
    seen.add(actor);
  }
  return false;
}

export function normalizeRoster(raw) {
  const fallback = defaultRoster();
  const src = Array.isArray(raw) ? raw : [];
  const used = new Set();
  const out = [];
  for (let i = 0; i < 3; i++) {
    const row = src[i] && typeof src[i] === 'object' ? src[i] : {};
    let actor = ACTOR_SET.has(row.actor) ? row.actor : '';
    if (!actor || used.has(actor)) {
      actor = fallback[i].actor;
      if (used.has(actor)) actor = VOICE_ACTORS.find(a => !used.has(a)) || fallback[i].actor;
    }
    used.add(actor);
    const t = templateByActor(actor) || fallback[i];
    const custom = clipName(row.name);
    out.push({
      actor,
      name: custom || t.name,
      note: clipNote(row.note),
      banter: clipBanter(row.banter || t.banter)
    });
  }
  return out;
}

export function validateRoster(raw) {
  if (!Array.isArray(raw) || raw.length !== 3) return { ok: false, why: '需要剛好三個座位模板' };
  const used = new Set();
  const roster = [];
  for (const row of raw) {
    if (!row || typeof row !== 'object') return { ok: false, why: '座位資料不完整' };
    const actor = String(row.actor || '');
    if (!ACTOR_SET.has(actor)) return { ok: false, why: '未知的角色聲線' };
    if (used.has(actor)) return { ok: false, why: '同一桌不能重複同一個角色' };
    used.add(actor);
    const t = templateByActor(actor);
    roster.push({
      actor,
      name: clipName(row.name) || t.name,
      note: clipNote(row.note),
      banter: clipBanter(row.banter || t.banter)
    });
  }
  return { ok: true, roster };
}

export function publicTemplateCatalog() {
  return AI_TEMPLATES.map(t => ({
    key: t.key,
    actor: t.actor,
    name: t.name,
    title: t.title,
    style: t.style,
    defaultSlot: t.defaultSlot,
    banter: t.banter,
    voiceId: VOICE_IDS[t.actor]
  }));
}

export function personasFromRoster(roster) {
  return normalizeRoster(roster).map((slot, i) => {
    const t = templateByActor(slot.actor);
    return {
      key: t?.key || slot.actor,
      actor: slot.actor,
      name: slot.name || t?.name || '',
      title: t?.title || '',
      style: t?.style || '',
      note: slot.note || '',
      banter: slot.banter || '適中',
      defaultName: t?.name || '',
      slot: i + 1
    };
  });
}
