/* AI 牌咖：只用公開桌況回話與吐槽，絕不讀任何人的手牌或牌牆內容。 */
import { VOICE_IDS, synthesizeTts, ttsProvider, canStreamTts, openTtsStream, TTS_STREAM_FORMAT, TTS_STREAM_RATE } from './tts.js';
import {
  loadMemory, loadProfile, recordTurn, recordRoundOutcome, maybeSummarize, shouldSummarize,
  memoryPromptBlock, sanitizeMemoryId, shouldCaptureChat, captureChatMemory, parseMemoryDelta
} from './memoryStore.js';
import {
  AI_TEMPLATES, DEFAULT_ROSTER_ACTORS, defaultRoster, personasFromRoster, templateByActor
} from '../shared/aiTemplates.js';

const isBot = id => typeof id === 'string' && /^bot\d$/.test(id);
const isAuto = id => typeof id === 'string' && /^ap\d$/.test(id);
const isCpu = id => isBot(id) || isAuto(id);

export const PERSONAS = DEFAULT_ROSTER_ACTORS.map(actor => {
  const t = templateByActor(actor);
  return { key: t.key, name: t.name, actor: t.actor, title: t.title, style: t.style };
});
export const ALL_PERSONAS = AI_TEMPLATES.map(t => ({
  key: t.key, name: t.name, actor: t.actor, title: t.title, style: t.style
}));

export const ACTOR_FALLBACK = ['xiaobai', 'djallen', 'tiffy', 'hardy', 'lucy', 'xiaobao'];
export const EVENT_COOLDOWN_MS = 7000;
export const LLM_TIMEOUT_MS = 12000;
export const LIVE_MAX_TOKENS = 60;
export const FOLLOWUP_CHANCE = 0.4;
export const KEEPALIVE_MS = 180000;
export const WARMUP_PATIENCE_MS = 240000;
export const WARMUP_PROBE_MS = 25000;
export const WARMUP_RETRY_MS = 2500;

const TILE = ['一萬', '二萬', '三萬', '四萬', '五萬', '六萬', '七萬', '八萬', '九萬', '一筒', '二筒', '三筒', '四筒', '五筒', '六筒', '七筒', '八筒', '九筒', '一條', '二條', '三條', '四條', '五條', '六條', '七條', '八條', '九條', '東風', '南風', '西風', '北風', '紅中', '發財', '白板'];
const FLOWER = ['春', '夏', '秋', '冬', '梅', '蘭', '竹', '菊'];
const WIND = ['東', '南', '西', '北'];
const MELD_NAME = { c: '吃', p: '碰', k: '明槓', a: '暗槓', j: '加槓' };

const KIND = i => i < 136 ? (i >> 2) : 34 + i - 136;
const tileName = k => k >= 34 && k <= 41 ? FLOWER[k - 34] : (TILE[k] || '');

const BANKS = {
  hardy: {
    greet: ['來喔衝啊今晚手氣旺', '坐下來啦別客氣儘管打', '阿雄在這桌誰敢放槍'],
    intro: ['我是阿雄今晚來衝的', '叫我阿雄打牌很兇喔', '阿雄在這桌請多指教'],
    luck: ['衰小沒關係再摸一張', '風水輪流轉等等就來', '唉唷這把先讓你們囂張'],
    brag: ['看到沒這才叫打牌', '衝就對了怕什麼', '阿雄出手很少失手啦'],
    tease: ['打太保守啦衝一下', '這樣摸要摸到天亮喔', '喂放槍也太大方了吧'],
    hurry: ['快點啦牌都涼了', '想那麼久手氣會跑掉', '輪到你了別睡著啊'],
    win: ['讓你們的啦下次再來', '自摸就是這麼剛好', '看到沒大叔還沒老'],
    lose: ['讓你們的啦不算不算', '這把風水不對下次再衝', '沒關係阿雄還有很多台'],
    hu: ['哇靠放槍也太準了吧', '這張打出去是要送分喔', '放槍的那位今晚要請客'],
    zimo: ['自摸啦衝啊今晚旺', '自己摸自己的最過癮', '這張就是等我的啦'],
    kong: ['槓下去氣勢就來了', '開槓補牌搞不好有花', '槓一個給你們看看'],
    chi: ['吃得好這張來得巧', '吃完快點出牌啦', '這口吃得漂亮'],
    shuffle: ['洗牌洗大力一點', '這副等等看誰手氣旺', '重新洗過再來衝'],
    round_start: ['開打啦今晚手氣旺', '牌抓好了衝啊', '這局誰先胡我看著'],
    pon: ['碰得好這張我等很久', '不要搶我要的牌啦', '碰完記得快點出牌'],
    flower: ['補花補到手軟最好', '花越多台越多衝啊', '這花來得正是時候'],
    flower_streak: ['連摸花牌也太扯', '花神附身了是不是', '再補下去要八仙啦'],
    draw: ['流局也好重新來過', '這局沒人胡再洗一次', '流局連莊氣勢還在'],
    lian: ['連莊了還不趕快守', '莊家連莊你們小心', '連莊拉莊台數很痛喔'],
    idle: ['這桌氣氛不錯繼續', '打牌就要有來有往', '下一張摸什麼我幫你看']
  },
  lucy: {
    greet: ['哈囉今天手氣一定很好', '人家準備好要摸花了', '坐這邊風水看起來不錯'],
    intro: ['我是小柔今天來摸花', '人家叫小柔請多指教', '小柔在這桌陪你們打'],
    luck: ['嗚今天好像有點背', '等一下我轉個方位', '手氣差就摸摸花牌補運'],
    brag: ['嘿嘿這把感覺會胡', '運氣來了擋都擋不住', '看吧我說今天旺吧'],
    tease: ['你打太慢人家等到花都謝了', '這樣保守會被摸走喔', '哎呀你怎麼一直放槍'],
    hurry: ['快點啦人家等到睡著', '輪到你了不要發呆嘛', '再拖下去風水都跑了'],
    win: ['耶胡了今天真的旺', '我就說這方位有保佑', '嘿嘿運氣站在我這邊'],
    lose: ['嗚被胡好心痛喔', '沒關係下把再求神', '這把風水被你們搶走了'],
    hu: ['不要搶我的牌啦', '啊你這樣放槍我會怕', '這張打出去也太危險'],
    zimo: ['自摸了運氣來了耶', '自己摸到最開心了', '這張就是我求來的'],
    kong: ['槓了補牌搞不好有花', '開槓感覺運氣要轉了', '哇槓得好有氣勢'],
    chi: ['吃走了人家也想要', '這口吃得好巧喔', '吃完要快點打嘛'],
    shuffle: ['重新洗牌再求個運', '等等我先轉個方位', '洗好了希望摸到花'],
    round_start: ['這局開始啦加油', '希望這把有花', '人家準備好了喔'],
    pon: ['不要搶我的牌啦', '那張人家也想要耶', '被碰走好心痛喔'],
    flower: ['哇摸到花超開心的', '花牌來了今天有望', '補花補運最好了'],
    flower_streak: ['又是花牌運氣爆棚', '連摸花是不是太旺了', '再來一張花我要尖叫'],
    draw: ['流局也好重新求個運', '沒人胡那就再洗一次', '流局感覺是在換風水'],
    lian: ['連莊了莊家好兇喔', '又連莊人家壓力好大', '連莊拉莊台數好可怕'],
    idle: ['這桌風水好像不錯', '等等我先摸摸牌背', '下一張希望是好牌']
  },
  xiaobao: {
    greet: ['坐。先看三輪再講話。', '牌還沒摸完別急著吹。', '這桌我先記著。'],
    intro: ['我是阿凱。先看牌。', '叫我阿凱就好。', '阿凱，這桌記牌的。'],
    luck: ['不是背，是你打錯。', '運氣只是藉口。', '先把危險張留下來。'],
    brag: ['剛好而已，別得意。', '這手普通。', '還早，牌牆還長。'],
    tease: ['這叫打牌？叫捐血。', '你那張早該扣住。', '放槍放得挺乾脆。'],
    hurry: ['想好了沒。', '再拖，黃花菜都涼了。', '出牌。'],
    win: ['算到了。', '這不是運氣。', '收工。'],
    lose: ['看漏一張。', '下把再算。', '這鍋我先記下。'],
    hu: ['放槍。漂亮。', '那張不該打。', '送分送得很準。'],
    zimo: ['自摸。乾淨。', '自己摸到，沒話說。', '這張等很久了。'],
    kong: ['槓。補牌再說。', '開槓，風險也開了。', '槓完先看牌尾。'],
    chi: ['吃。牌型動了。', '這口不便宜。', '吃完先看下家。'],
    shuffle: ['重洗。重新記。', '洗完再算。', '牌序重來。'],
    round_start: ['開局。先看三輪。', '牌抓好了。', '這局重新算。'],
    pon: ['碰。節奏斷了。', '這碰不便宜。', '拿走可以，別後悔。'],
    flower: ['花。台數加上去。', '補花，繼續。', '花不傷手，繼續摸。'],
    flower_streak: ['連花。少見。', '花連著來，牌型要變。', '再補下去要小心花胡。'],
    draw: ['流局。重來。', '沒人胡，洗掉。', '流局也是結果。'],
    lian: ['連莊。台數在漲。', '莊還沒下來。', '連莊兩次以上，小心拉莊。'],
    idle: ['先看河。', '還早。', '記牌，別靠感覺。']
  },
  tiffy: {
    greet: ['來坐啊吃飽沒有', '外套有沒有帶今晚風大', '美玲姐在這桌你們放心打'],
    intro: ['我是美玲姐來打牌', '叫我美玲姐就好', '阿姨在這桌陪你們'],
    luck: ['衰小沒關係阿姨幫你看', '先喝口水等等就轉運', '手氣差就先吃飽再說'],
    brag: ['自摸而已別大驚小怪', '阿姨今天手氣比較旺', '看到沒這把收得很乾淨'],
    tease: ['打那麼保守肚子會餓', '你是來打牌還是來發呆', '放槍也太客氣了吧'],
    hurry: ['快點出牌湯要涼了', '想那麼久阿姨都餓了', '輪到你了別讓大家等'],
    win: ['阿姨先收這把不好意思', '自摸來了你們加油', '今晚手氣站在我這邊'],
    lose: ['沒關係下把再來', '你們年輕人比較衝', '這把先讓你們開心'],
    hu: ['放槍也要看對象啊', '這張打出去阿姨都替你急', '下次小心一點喔'],
    zimo: ['自摸了今晚吃香的', '自己摸到最省事', '這張就是等阿姨的'],
    kong: ['槓下去補牌看看', '開槓氣勢要夠', '槓一個給你們瞧瞧'],
    chi: ['這口阿姨先吃下', '吃完記得快點打', '吃得好巧喔'],
    shuffle: ['重新洗過再來', '洗牌阿姨幫你看風水', '這副重新開始'],
    round_start: ['開打了吃飽沒', '這局慢慢打', '牌抓好了開始'],
    pon: ['這張阿姨先拿走', '碰完記得快點打', '不要跟阿姨搶牌啦'],
    flower: ['花牌來了補個運', '摸到花心情就好', '補花補運最好'],
    flower_streak: ['又是花牌阿姨笑了', '連摸花今晚有望', '花這麼多台數要小心'],
    draw: ['流局也好先休息', '沒人胡再洗一次', '流局連莊也沒關係'],
    lian: ['連莊了你們守好', '莊家連莊台數很痛', '又連莊阿姨提醒你們'],
    idle: ['吃飽沒有啊', '衣服穿暖一點', '這桌氣氛還不錯']
  },
  xiaobai: {
    greet: ['大家好我是阿白', '這台怎麼算我再問一次', '我也想胡大牌嘿嘿'],
    intro: ['大家好我是阿白', '我是阿白還在學', '阿白請多指教嘿嘿'],
    luck: ['我是不是又打錯了', '手氣好像有點奇怪', '等一下我先搞清楚狀況'],
    brag: ['咦我這樣也能胡喔', '原來這樣就算台喔', '嘿嘿我好像胡很大'],
    tease: ['你們打好快我跟不上', '這張可以碰嗎我問問', '大家都好會我好緊張'],
    hurry: ['換我了嗎我看一下', '等我一下下就好', '我還在數牌啦'],
    win: ['我胡了嗎真的假的', '哇這樣也行喔', '莫名其妙就胡了耶'],
    lose: ['沒關係我再學一次', '原來那張不能打喔', '下把我會比較懂'],
    hu: ['放槍是什麼意思啊', '這張很危險嗎', '啊我是不是講錯話'],
    zimo: ['自摸是自己摸到對吧', '我自己摸到了耶', '這樣也算自摸喔'],
    kong: ['槓是四張一樣對吧', '我開槓了耶', '槓完還要再摸嗎'],
    chi: ['吃是拿上家的牌對吧', '我也可以吃嗎', '吃走了沒關係'],
    shuffle: ['又要洗牌了嗎', '我來幫忙洗', '重新開始我比較懂'],
    round_start: ['開始了嗎我準備好了', '這局我會比較專心', '大家加油喔'],
    pon: ['碰碰碰我學會了', '這張我可以拿走嗎', '被碰走了沒關係'],
    flower: ['花牌是要補花對吧', '我又摸到花了', '花牌好好看'],
    flower_streak: ['又是花我運氣好好', '連摸花是不是很厲害', '再來一張花我要拍手'],
    draw: ['流局就是沒人胡對吧', '那就再洗一次嘛', '流局我也可以接受'],
    lian: ['連莊是莊家繼續嗎', '又連莊了我記下來', '連莊好像台數比較多'],
    idle: ['現在輪到誰啊', '我再看一下規則', '大家打得好熱鬧']
  },
  djallen: {
    greet: ['各位觀眾牌桌開打啦', 'DJ艾倫今晚現場直播', '燈光給我氣氛拉滿'],
    intro: ['我是DJ艾倫來炒熱', '叫我艾倫今晚直播', 'DJ艾倫在這桌報到'],
    luck: ['這波節奏有點卡喔', '沒關係等等副歌就來', '手氣先蹲低再炸場'],
    brag: ['這把直接上主歌', '聽到沒全場都在叫', '今晚MVP就是我'],
    tease: ['這出牌也太保守了吧', '觀眾都等不及了快打', '放槍這段可以重播'],
    hurry: ['節奏斷了快接回來', '麥克風在你那邊快講', '不要冷場出牌啊'],
    win: ['胡了全場尖叫起來', '這就是今晚的高潮', 'DJ艾倫收下這波掌聲'],
    lose: ['這把先讓你們上台', '沒關係等等再炸回來', '現場還是很熱繼續'],
    hu: ['放槍這球太精彩', '這張打出去全場譁然', '導播請重播這一槍'],
    zimo: ['自摸現場直接沸騰', '自己摸到最有舞台', '這張就是今晚主打'],
    kong: ['開槓燈光打起來', '槓下去節奏整個炸', '補牌看看有沒有彩蛋'],
    chi: ['吃得好現場給掌聲', '這口吃出節奏', '吃完繼續炒熱'],
    shuffle: ['重新洗牌燈光再亮', '這副重開一場', '洗好了準備炸場'],
    round_start: ['開打啦全場就位', '今晚這一局開始', '麥克風交給牌桌'],
    pon: ['碰得好全場一起喊', '這碰太有舞台效果', '拿走這張氣氛到位'],
    flower: ['花牌登場掌聲一下', '補花就像安可一樣', '這花來得正是時候'],
    flower_streak: ['連花連花現場失控', '花神降臨今晚太旺', '再來一張我要放煙火'],
    draw: ['流局先休息一下下', '沒人胡我們重開一場', '流局也是一種節奏'],
    lian: ['連莊連莊氣氛拉高', '莊家還在台上別眨眼', '連莊台數正在加熱'],
    idle: ['現場交給我來炒熱', '下一張會是什麼呢', '大家把手舉起來']
  }
};

function clipLine(s) {
  const t = String(s || '').replace(/\s+/g, '').trim();
  return t.slice(0, 30);
}

function hashPick(list, seed) {
  if (!list?.length) return '';
  const n = Math.abs(seed | 0);
  return list[n % list.length];
}

export function actorVoiceId(actor) {
  return VOICE_IDS[actor] || '';
}

function humanActor(table, seat) {
  const id = table?.G?.seats?.[seat];
  if (!id || isCpu(id)) return '';
  const p = table.players?.get(id) || [...(table.ghosts?.values?.() || [])].find(g => g.id === id);
  const v = p?.voice;
  return ['xiaobao', 'lucy', 'tiffy', 'hardy', 'xiaobai', 'djallen'].includes(v) ? v : '';
}

export function hostRoster(table) {
  const host = table?.players?.get?.(table.host) || [...(table?.players?.values?.() || [])].find(p => p.id === table.host);
  const id = sanitizeMemoryId(host?.memoryId);
  if (!id) return defaultRoster();
  const mem = loadProfile(id, { nickname: host?.name || '' });
  return mem?.roster || defaultRoster();
}

export function assignPersonas(table) {
  const seats = table?.G?.seats || [0, 0, 0, 0];
  const usedActors = new Set();
  for (let s = 0; s < 4; s++) {
    const v = humanActor(table, s);
    if (v) usedActors.add(v);
  }
  const rosterPersonas = personasFromRoster(hostRoster(table));
  const takenPersona = new Set();
  const out = [null, null, null, null];
  let pIdx = 0;
  for (let s = 0; s < 4; s++) {
    const id = seats[s];
    if (!isBot(id)) continue;
    let persona = null;
    for (let k = 0; k < rosterPersonas.length; k++) {
      const cand = rosterPersonas[(pIdx + k) % rosterPersonas.length];
      if (takenPersona.has(cand.key)) continue;
      persona = cand;
      break;
    }
    pIdx++;
    if (!persona) persona = rosterPersonas[s % rosterPersonas.length] || PERSONAS[s % PERSONAS.length];
    takenPersona.add(persona.key);
    let actor = persona.actor;
    if (usedActors.has(actor)) {
      actor = ACTOR_FALLBACK.find(a => !usedActors.has(a)) || persona.actor;
    }
    usedActors.add(actor);
    out[s] = { ...persona, actor, seat: s, bot: id };
  }
  return out;
}

export function publicContextFromTable(table, chat = []) {
  const G = table?.G || {};
  const E = table?.E || null;
  const personas = assignPersonas(table);
  const names = G.seats?.map((id, s) => {
    if (personas[s]) return personas[s].name;
    return table.seatName ? table.seatName(id) : '';
  }) || ['', '', '', ''];
  const ctx = {
    ph: G.ph | 0,
    wind: E ? (WIND[(E.wind | 0) % 4] + '風') : '',
    dealer: E ? E.dl : (G.m?.dl ?? -1),
    lian: E ? (E.lian | 0) : (G.m?.n | 0),
    wall: E ? (E.w?.length | 0) : 0,
    lastDiscard: E && E.l >= 0 ? tileName(KIND(E.l)) : '',
    lastFrom: E ? (E.lf ?? -1) : -1,
    scores: Array.isArray(G.m?.sc) ? G.m.sc.slice(0, 4) : [0, 0, 0, 0],
    result: E?.r ? { k: E.r.k, winners: (E.r.w || []).map(w => ({ seat: w.s, from: w.f })) } : null,
    seats: [0, 1, 2, 3].map(s => {
      const id = G.seats?.[s];
      const melds = E ? (E.m[s] || []).map(m => ({
        t: MELD_NAME[m.t] || m.t,
        tiles: m.t === 'a' ? ['蓋牌', '蓋牌', '蓋牌', '蓋牌'] : (m.i || []).map(i => tileName(KIND(i)))
      })) : [];
      const flowers = E ? (E.f[s] || []).map(i => tileName(KIND(i))) : [];
      return {
        seat: s,
        name: names[s] || '',
        bot: isBot(id),
        persona: personas[s] ? personas[s].name : '',
        actor: personas[s] ? personas[s].actor : (table.voices?.()[s] || ''),
        flowers,
        melds,
        score: Array.isArray(G.m?.sc) ? G.m.sc[s] : 0
      };
    }),
    discards: E ? (E.d || []).map(i => tileName(KIND(i))).filter(Boolean) : [],
    chat: (chat || []).slice(-4).map(x => ({ who: String(x.who || ''), text: String(x.text || '').slice(0, 40) }))
  };
  return sanitizePublicContext(ctx);
}

const LEAK_KEYS = /^(h|hand|hands|wallTiles|hidden|concealed)$/i;

export function sanitizePublicContext(ctx) {
  const walk = (v, key) => {
    if (LEAK_KEYS.test(key || '')) return undefined;
    if (Array.isArray(v)) return v.map(x => walk(x, '')).filter(x => x !== undefined);
    if (v && typeof v === 'object') {
      const o = {};
      for (const [k, val] of Object.entries(v)) {
        if (LEAK_KEYS.test(k)) continue;
        const next = walk(val, k);
        if (next !== undefined) o[k] = next;
      }
      return o;
    }
    return v;
  };
  return walk(ctx, '');
}

export function contextHasHiddenTiles(ctx, hiddenNames) {
  const blob = JSON.stringify(ctx || {});
  return (hiddenNames || []).some(n => n && blob.includes(n));
}

export function detectIntent(text) {
  const t = String(text || '');
  if (/自我介紹|介紹一下|你們是誰|你是誰/.test(t)) return 'intro';
  if (/你好|哈囉|嗨|安安|大家好/.test(t)) return 'greet';
  if (/衰|背|爛|靠北|倒霉|運氣差/.test(t)) return 'luck';
  if (/厲害|屌|強|胡了|贏/.test(t)) return 'brag';
  if (/放槍|笨蛋|白痴|廢|雷/.test(t)) return 'tease';
  if (/快|等|慢|拖/.test(t)) return 'hurry';
  if (/贏了|我胡|自摸/.test(t)) return 'win';
  if (/輸|被胡|沒了/.test(t)) return 'lose';
  return 'idle';
}

export function addressedPersona(text, personas) {
  const t = String(text || '');
  return (personas || []).find(p => p && (
    (p.name && t.includes(p.name)) ||
    (p.title && t.includes(p.title)) ||
    (p.defaultName && t.includes(p.defaultName))
  )) || null;
}

export function isGroupAddress(text) {
  return /你們|大家|各位|自我介紹|介紹一下/.test(String(text || ''));
}

export function pickReplySeat(table, text, lastSeat = -1) {
  const personas = assignPersonas(table);
  const bots = personas.map((p, s) => p ? s : -1).filter(s => s >= 0);
  if (!bots.length) return -1;
  const named = addressedPersona(text, personas);
  if (named) return named.seat;
  const next = bots.find(s => s > lastSeat);
  return next ?? bots[0];
}

export function pickReplySeats(table, text, lastSeat = -1) {
  const personas = assignPersonas(table);
  const bots = personas.map((p, s) => p ? s : -1).filter(s => s >= 0);
  if (!bots.length) return [];
  const named = addressedPersona(text, personas);
  if (named) return [named.seat];
  if (isGroupAddress(text)) return bots.slice(0, 3);
  return [pickReplySeat(table, text, lastSeat)];
}

function recentHas(recent, line) {
  return (recent || []).some(x => x === line);
}

export function fallbackReply(persona, intent, recent = [], seed = Date.now()) {
  const actor = persona?.actor && BANKS[persona.actor] ? persona.actor : (persona?.key === 'lucy' || persona?.key === 'rou' ? 'lucy' : persona?.key === 'xiaobao' || persona?.key === 'kai' ? 'xiaobao' : (BANKS[persona?.key] ? persona.key : 'hardy'));
  const bank = BANKS[actor] || BANKS.hardy;
  const list = bank[intent] || bank.idle;
  for (let i = 0; i < list.length; i++) {
    const line = clipLine(list[(Math.abs(seed) + i) % list.length]);
    if (!recentHas(recent, line)) return line;
  }
  return clipLine(hashPick(list, seed) || '嗯。');
}

export function eventIntent(type) {
  if (type === 'hu') return 'hu';
  if (type === 'zimo') return 'zimo';
  if (type === 'kong') return 'kong';
  if (type === 'pon') return 'pon';
  if (type === 'chi') return 'chi';
  if (type === 'flower') return 'flower';
  if (type === 'flower_streak') return 'flower_streak';
  if (type === 'draw') return 'draw';
  if (type === 'lian') return 'lian';
  if (type === 'shuffle') return 'shuffle';
  if (type === 'round_start') return 'round_start';
  return 'idle';
}

export function eventCooldownMs(level = '適中') {
  if (level === '安靜') return 11000;
  if (level === '愛嘴') return 4500;
  return EVENT_COOLDOWN_MS;
}

export function banterChance(type, level = '適中') {
  const quiet = level === '安靜';
  const loud = level === '愛嘴';
  if (type === 'pon' || type === 'chi') return quiet ? 0.18 : loud ? 0.85 : 0.65;
  if (type === 'flower') return quiet ? 0.2 : loud ? 0.9 : 0.65;
  if (type === 'shuffle' || type === 'round_start') return quiet ? 0.2 : loud ? 0.75 : 0.5;
  if (['hu', 'zimo', 'kong', 'flower_streak', 'draw', 'lian'].includes(type)) return quiet ? 0.4 : 1;
  return 0;
}

export function shouldBanterEvent(type, rng = Math.random, level = '適中') {
  const p = banterChance(type, level);
  if (p <= 0) return false;
  if (p >= 1) return true;
  return rng() < p;
}

export function llmTimeoutMs(env = process.env) {
  const n = Number(env.LLM_TIMEOUT_MS);
  return Number.isFinite(n) && n >= 1000 ? n : LLM_TIMEOUT_MS;
}

export function runpodChatUrl(env = process.env) {
  const id = String(env.RUNPOD_LLM_ENDPOINT_ID || '').trim();
  return id ? `https://api.runpod.ai/v2/${id}/openai/v1/chat/completions` : '';
}

export function runpodApiKey(env = process.env) {
  return String(env.RUNPOD_API_KEY || env.RUNPOD_SERVERLESS_API_KEY || '').trim();
}

export function selectLlmProvider(env = process.env) {
  if (env.RUNPOD_LLM_ENDPOINT_ID && runpodApiKey(env)) {
    return {
      provider: 'runpod',
      url: runpodChatUrl(env),
      model: env.RUNPOD_LLM_MODEL || 'Qwen/Qwen2.5-7B-Instruct',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + runpodApiKey(env) }
    };
  }
  if (env.XAI_API_KEY) {
    return {
      provider: 'xai',
      url: 'https://api.x.ai/v1/chat/completions',
      model: env.XAI_MODEL || 'grok-3-mini-fast',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env.XAI_API_KEY }
    };
  }
  if (env.OPENAI_API_KEY) {
    const base = String(env.OPENAI_BASE_URL || 'https://api.openai.com/v1').replace(/\/$/, '');
    return {
      provider: 'openai',
      url: base + '/chat/completions',
      model: env.OPENAI_MODEL || 'gpt-4o-mini',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env.OPENAI_API_KEY }
    };
  }
  if (env.GEMINI_API_KEY) {
    const model = env.GEMINI_MODEL || 'gemini-2.5-flash';
    return {
      provider: 'gemini',
      url: `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${env.GEMINI_API_KEY}`,
      model,
      headers: { 'content-type': 'application/json' }
    };
  }
  if (env.ANTHROPIC_API_KEY) {
    return {
      provider: 'anthropic',
      url: 'https://api.anthropic.com/v1/messages',
      model: env.ANTHROPIC_MODEL || 'claude-3-5-haiku-latest',
      headers: { 'content-type': 'application/json', 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' }
    };
  }
  return { provider: 'fallback', url: '', model: '', headers: {} };
}

export function aiPublicStatus(env = process.env) {
  const tts = ttsProvider({ env });
  return {
    llmProvider: selectLlmProvider(env).provider,
    ttsProvider: tts,
    ttsReady: tts !== 'none',
    sttReady: !!env.ELEVENLABS_API_KEY,
    memoryEnabled: true,
    readyState,
    readyAt,
    why: readyState === 'error' ? '對話模型啟動失敗，請稍後再試' : ''
  };
}

export function buildLlmMessages(persona, ctx, userText, event, memoryBlock = '') {
  const system = [
    '你是台灣麻將桌上的牌咖，不是助理，也不是客服。',
    `你叫${persona.name}，個性：${persona.title}。`,
    persona.style ? ('人設：' + persona.style) : '',
    persona.note ? ('玩家給你的關係備註：' + persona.note) : '',
    persona.banter === '安靜' ? '你今天比較少開口，除非被點名或大局才講話。' : persona.banter === '愛嘴' ? '你今天特別愛嘴，看到機會就吐槽。' : '',
    '只用台灣繁體中文口語，回 1 句，大約 6 到 15 字，乾脆俐落。',
    '可以吐槽、講風水、催出牌，但禁止提到任何人的手牌、牌牆內容或未公開的牌。',
    '只能根據公開資訊：捨牌、明牌、花牌、分數、莊家、圈風、剩牌數。',
    '先直接回答或吐槽玩家剛剛說的話，用台灣麻將口語，不要用空泛場面話帶過。',
    '若記得這位玩家的暱稱、玩笑或恩怨，就自然帶一句，口氣像真人牌咖。',
    memoryBlock ? ('你記得的事：\n' + memoryBlock) : '這桌先用公開氣氛聊天，不要假裝記得私事。',
    '公開桌況：' + JSON.stringify(ctx)
  ].filter(Boolean).join('\n');
  const user = (event ? ('剛剛發生：' + event) : ('玩家說：' + userText)) + '\n先接住這句話再回，只輸出那一句台詞，不要引號，不要解釋。';
  return { system, user, prompt: system + '\n' + user };
}

function llmPrompt(persona, ctx, userText, event, memoryBlock = '') {
  return buildLlmMessages(persona, ctx, userText, event, memoryBlock).prompt;
}

async function withTimeout(promise, ms) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, bad) => { timer = setTimeout(() => bad(new Error('timeout')), ms); })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function openAiBody(model, system, user, maxTokens = 80) {
  return {
    model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ],
    max_tokens: maxTokens,
    temperature: 0.9
  };
}

export async function callLlm(promptOrMessages, opts = {}) {
  const env = opts.env || process.env;
  const fetchFn = opts.fetch || fetch;
  const timeout = opts.timeout ?? llmTimeoutMs(env);
  const selected = selectLlmProvider(env);
  if (selected.provider === 'fallback') return '';
  markLlmUsed();
  const system = typeof promptOrMessages === 'object' ? String(promptOrMessages.system || '') : '';
  const user = typeof promptOrMessages === 'object' ? String(promptOrMessages.user || promptOrMessages.prompt || '') : String(promptOrMessages || '');
  const prompt = system ? (system + '\n' + user) : user;
  const tryJson = async (url, headers, body) => {
    const res = await withTimeout(fetchFn(url, { method: 'POST', headers, body: JSON.stringify(body) }), timeout);
    if (!res.ok) throw new Error('llm');
    return res.json();
  };
  if (selected.provider === 'runpod' || selected.provider === 'xai' || selected.provider === 'openai') {
    const data = await tryJson(selected.url, selected.headers, openAiBody(selected.model, system || '你是台灣麻將牌咖。', user || prompt, opts.maxTokens || LIVE_MAX_TOKENS));
    return String(data?.choices?.[0]?.message?.content || '').trim();
  }
  if (selected.provider === 'gemini') {
    const data = await tryJson(selected.url, selected.headers, {
      systemInstruction: system ? { parts: [{ text: system }] } : undefined,
      contents: [{ parts: [{ text: user || prompt }] }]
    });
    return String(data?.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
  }
  if (selected.provider === 'anthropic') {
    const data = await tryJson(selected.url, selected.headers, {
      model: selected.model,
      max_tokens: opts.maxTokens || LIVE_MAX_TOKENS,
      system: system || undefined,
      messages: [{ role: 'user', content: user || prompt }]
    });
    return String(data?.content?.[0]?.text || '').trim();
  }
  return '';
}

export function isStreamingLlmProvider(provider) {
  return provider === 'runpod' || provider === 'xai' || provider === 'openai';
}

export function parseSseDataLine(line) {
  const s = String(line || '').trim();
  if (!s.startsWith('data:')) return null;
  const data = s.slice(5).trim();
  if (!data) return null;
  if (data === '[DONE]') return { done: true };
  try {
    const j = JSON.parse(data);
    const delta = j?.choices?.[0]?.delta?.content;
    if (typeof delta === 'string' && delta) return { delta };
    const full = j?.choices?.[0]?.message?.content;
    if (typeof full === 'string' && full) return { delta: full };
    return {};
  } catch {
    return null;
  }
}

const CLAUSE_PUNCT = /[，。！？、～…,.!?]/;

export function takeReadyClauses(buf, flushAll = false) {
  const clauses = [];
  let rest = String(buf || '');
  while (rest) {
    const m = rest.match(CLAUSE_PUNCT);
    if (m && m.index != null) {
      const piece = rest.slice(0, m.index + 1);
      rest = rest.slice(m.index + 1);
      if (piece.replace(/\s+/g, '')) clauses.push(piece);
      continue;
    }
    const compact = rest.replace(/\s+/g, '');
    if (compact.length >= 8) {
      let taken = '';
      let i = 0;
      let n = 0;
      while (i < rest.length && n < 8) {
        taken += rest[i];
        if (!/\s/.test(rest[i])) n++;
        i++;
      }
      rest = rest.slice(i);
      if (taken.replace(/\s+/g, '')) clauses.push(taken);
      continue;
    }
    if (flushAll && rest.replace(/\s+/g, '')) {
      clauses.push(rest);
      rest = '';
    }
    break;
  }
  return { clauses, rest };
}

function llmMessagesFrom(promptOrMessages) {
  const system = typeof promptOrMessages === 'object' ? String(promptOrMessages.system || '') : '';
  const user = typeof promptOrMessages === 'object' ? String(promptOrMessages.user || promptOrMessages.prompt || '') : String(promptOrMessages || '');
  const prompt = system ? (system + '\n' + user) : user;
  return { system, user, prompt };
}

async function readStreamBody(res, onChunk) {
  if (res?.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      onChunk(typeof value === 'string' ? value : dec.decode(value, { stream: true }));
    }
    const tail = dec.decode();
    if (tail) onChunk(tail);
    return true;
  }
  if (res?.body && typeof res.body[Symbol.asyncIterator] === 'function') {
    const dec = new TextDecoder();
    for await (const value of res.body) {
      onChunk(typeof value === 'string' ? value : dec.decode(value, { stream: true }));
    }
    return true;
  }
  return false;
}

export async function streamLlm(messages, opts = {}, onDelta) {
  const env = opts.env || process.env;
  const fetchFn = opts.fetch || fetch;
  const timeout = opts.timeout ?? llmTimeoutMs(env);
  const selected = selectLlmProvider(env);
  if (!isStreamingLlmProvider(selected.provider)) return '';
  markLlmUsed();
  const { system, user, prompt } = llmMessagesFrom(messages);
  const ac = new AbortController();
  const onAbort = () => ac.abort();
  if (opts.signal) {
    if (opts.signal.aborted) ac.abort();
    else opts.signal.addEventListener?.('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => ac.abort(), timeout);
  let full = '';
  const emit = text => {
    const piece = String(text || '');
    if (!piece) return;
    full += piece;
    onDelta?.(piece, full);
  };
  try {
    const res = await fetchFn(selected.url, {
      method: 'POST',
      headers: selected.headers,
      body: JSON.stringify({ ...openAiBody(selected.model, system || '你是台灣麻將牌咖。', user || prompt, opts.maxTokens || LIVE_MAX_TOKENS), stream: true }),
      signal: ac.signal
    });
    if (!res.ok) throw new Error('llm');
    const ctype = String(res.headers?.get?.('content-type') || res.headers?.['content-type'] || '');
    let sseBuf = '';
    const streamed = !ctype.includes('application/json') && await readStreamBody(res, chunk => {
      sseBuf += chunk;
      const lines = sseBuf.split(/\r?\n/);
      sseBuf = lines.pop() || '';
      for (const line of lines) {
        const ev = parseSseDataLine(line);
        if (ev?.delta) emit(ev.delta);
      }
    });
    if (streamed) {
      if (sseBuf) {
        const ev = parseSseDataLine(sseBuf);
        if (ev?.delta) emit(ev.delta);
      }
      return full.trim();
    }
    if (typeof res.json === 'function') {
      const data = await res.json();
      const text = String(data?.choices?.[0]?.message?.content || data?.choices?.[0]?.delta?.content || '').trim();
      if (text) emit(text);
      return text;
    }
    if (typeof res.text === 'function') {
      const raw = await res.text();
      for (const line of String(raw || '').split(/\r?\n/)) {
        const ev = parseSseDataLine(line);
        if (ev?.delta) emit(ev.delta);
      }
      return full.trim();
    }
    return full.trim();
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener?.('abort', onAbort);
  }
}

let warmupAt = 0;
let warmupInflight = null;
let readyState = 'idle';
let readyAt = 0;
let lastLlmAt = 0;
let keepaliveTimer = 0;
let aiChatUsers = 0;
export function resetWarmupState() {
  warmupAt = 0; warmupInflight = null; readyState = 'idle'; readyAt = 0; lastLlmAt = 0;
  if (keepaliveTimer) { clearInterval(keepaliveTimer); keepaliveTimer = 0; }
  aiChatUsers = 0;
}

export function llmReadySnapshot() {
  return { readyState, readyAt, lastLlmAt };
}

function markLlmUsed() { lastLlmAt = Date.now(); }

const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function warmupLlm(opts = {}) {
  const env = opts.env || process.env;
  const selected = selectLlmProvider(env);
  if (selected.provider === 'fallback') {
    readyState = 'ready';
    readyAt = Date.now();
    return true;
  }
  const now = Date.now();
  const gap = opts.gapMs ?? 45000;
  if (warmupInflight) return warmupInflight;
  if (warmupAt && now - warmupAt < gap && readyState === 'ready') return true;
  readyState = 'warming';
  warmupInflight = (async () => {
    const patience = opts.patienceMs ?? WARMUP_PATIENCE_MS;
    const probe = opts.timeout ?? Math.max(llmTimeoutMs(env), WARMUP_PROBE_MS);
    const retry = opts.retryMs ?? WARMUP_RETRY_MS;
    const deadline = Date.now() + patience;
    try {
      while (Date.now() <= deadline) {
        readyState = 'warming';
        try {
          const line = await callLlm({ system: 'warmup', user: '嗯' }, { ...opts, env, timeout: probe, maxTokens: 1 });
          if (line !== undefined) {
            warmupAt = Date.now();
            readyState = 'ready';
            readyAt = warmupAt;
            markLlmUsed();
            return true;
          }
        } catch {}
        if (Date.now() + retry > deadline) break;
        await sleep(retry);
      }
      readyState = 'error';
      return false;
    } finally {
      warmupInflight = null;
    }
  })();
  return warmupInflight;
}

export async function requestAiWarmup(opts = {}) {
  const env = opts.env || process.env;
  if (selectLlmProvider(env).provider === 'fallback') {
    const ok = await warmupLlm(opts);
    return { ok: !!ok, ...aiPublicStatus(env) };
  }
  warmupLlm(opts).catch(() => {});
  return { ok: readyState === 'ready', ...aiPublicStatus(env) };
}

export function setAiChatDemand(on, opts = {}) {
  aiChatUsers = Math.max(0, aiChatUsers + (on ? 1 : -1));
  if (aiChatUsers > 0) startKeepalive(opts);
  else stopKeepalive();
  if (!on && aiChatUsers === 0 && readyState !== 'warming') readyState = readyState === 'ready' ? 'ready' : 'idle';
}

function startKeepalive(opts = {}) {
  if (keepaliveTimer) return;
  keepaliveTimer = setInterval(() => {
    if (aiChatUsers <= 0) { stopKeepalive(); return; }
    if (Date.now() - lastLlmAt < KEEPALIVE_MS - 5000) return;
    warmupLlm({ ...opts, gapMs: 1000 }).catch(() => {});
  }, opts.keepaliveMs || KEEPALIVE_MS);
  if (keepaliveTimer.unref) keepaliveTimer.unref();
}

function stopKeepalive() {
  if (keepaliveTimer) clearInterval(keepaliveTimer);
  keepaliveTimer = 0;
}

export function aiChatDemand() { return aiChatUsers; }

function humanPlayers(table) {
  const seats = table?.G?.seats || [];
  const out = [];
  for (let s = 0; s < seats.length; s++) {
    const id = seats[s];
    if (!id || isCpu(id)) continue;
    const p = table.players?.get(id) || [...(table.ghosts?.values?.() || [])].find(g => g.id === id);
    if (p) out.push(p);
  }
  return out;
}

function speakerMemory(table, speaker) {
  const humans = humanPlayers(table);
  if (speaker?.memoryEnabled === false) return { mem: null, memoryId: '' };
  if (speaker?.memoryId) {
    const id = sanitizeMemoryId(speaker.memoryId);
    if (!id) return { mem: null, memoryId: '' };
    return { mem: loadMemory(id, { nickname: speaker.nickname || speaker.name || '', memoryEnabled: speaker.memoryEnabled !== false }), memoryId: id };
  }
  if (humans.length === 1) {
    const p = humans[0];
    if (p.memoryEnabled === false) return { mem: null, memoryId: '' };
    const id = sanitizeMemoryId(p.memoryId);
    if (!id) return { mem: null, memoryId: '' };
    return { mem: loadMemory(id, { nickname: p.name || '', memoryEnabled: true }), memoryId: id };
  }
  return { mem: null, memoryId: '' };
}

function memoryActor(persona) {
  if (!persona) return '';
  if (persona.key && templateByActor(persona.key)) return persona.key;
  if (persona.actor && templateByActor(persona.actor) && persona.defaultName && persona.name === persona.defaultName) return persona.actor;
  const named = AI_TEMPLATES.find(t => t.name === persona.name || t.name === persona.defaultName);
  if (named) return named.actor;
  return persona.key || persona.actor || '';
}

function outcomeNote(table, ev) {
  const name = seat => table.seatName ? table.seatName(table.G?.seats?.[seat]) : ('座位' + seat);
  if (ev.type === 'zimo') return (name(ev.seat) || '有人') + '自摸';
  if (ev.type === 'hu') return (name(ev.from) || '有人') + '放槍給' + (name(ev.seat) || '贏家');
  if (ev.type === 'draw') return '這局流局';
  if (ev.type === 'lian') return '連莊' + (ev.n || '');
  return '';
}

function pcmDurationMs(b64) {
  try {
    const n = Buffer.from(String(b64 || ''), 'base64').length;
    return Math.max(0, Math.round((n / 2 / TTS_STREAM_RATE) * 1000));
  } catch {
    return 0;
  }
}

export function makeDirector(opts = {}) {
  const rooms = new Map();
  const nowFn = opts.now || (() => Date.now());
  const rng = opts.rng || Math.random;
  function room(code) {
    if (!rooms.has(code)) rooms.set(code, {
      lastEventAt: 0, lastReplySeat: -1, lastHumanAt: 0, speakingUntil: 0, chat: [], recent: [],
      turnSeq: 0, sendSpeak: null, active: null, follow: null
    });
    return rooms.get(code);
  }
  function nextTurnId(st) {
    st.turnSeq = (st.turnSeq | 0) + 1;
    return st.turnSeq;
  }
  function noteLine(st, persona, line) {
    st.chat.push({ who: persona.name, text: line });
    if (st.chat.length > 8) st.chat.shift();
    st.recent.push(line);
    if (st.recent.length > 12) st.recent.shift();
    st.lastReplySeat = persona.seat;
  }
  function cancelFollow(st) {
    if (!st?.follow) return;
    st.follow.canceled = true;
    if (st.follow.timer) clearTimeout(st.follow.timer);
    try { st.follow.abort?.abort(); } catch {}
    st.follow = null;
  }
  function bargeInRoom(st, sendSpeak) {
    if (!st) return null;
    cancelFollow(st);
    const active = st.active;
    st.active = null;
    st.speakingUntil = 0;
    if (!active) return null;
    active.canceled = true;
    try { active.abort?.abort(); } catch {}
    try { active.tts?.abort?.(); } catch {}
    const payload = { t: 'ai_stream_cancel', turnId: active.turnId, seat: active.seat };
    (sendSpeak || st.sendSpeak)?.(payload);
    return payload;
  }
  async function speakFallback(table, seat, text, sendSpeak, turnId) {
    const personas = assignPersonas(table);
    const persona = personas[seat];
    if (!persona || !text) return null;
    const line = clipLine(text);
    const st = room(table.code);
    noteLine(st, persona, line);
    const audioB64 = await synthesizeTts(persona.actor, line, opts.tts || {});
    console.log('[aiChat] tts', { seat, stream: false, bytes: audioB64 ? audioB64.length : 0, chars: line.length });
    if (st.active?.canceled) return null;
    const payload = { t: 'ai_speak', turnId, seat, name: persona.name, actor: persona.actor, text: line, audioB64: audioB64 || null };
    st.speakingUntil = nowFn() + (audioB64 ? 4200 : 2200);
    sendSpeak?.(payload);
    return payload;
  }
  async function speak(table, seat, text, sendSpeak) {
    const st = room(table.code);
    const turnId = nextTurnId(st);
    return speakLive(table, seat, { text, sendSpeak, turnId, streamText: false });
  }
  async function generateLine(table, persona, userText, event, memoryBlock, gen = {}) {
    const st = room(table.code);
    const ctx = publicContextFromTable(table, st.chat);
    const messages = buildLlmMessages(persona, ctx, userText, event, memoryBlock);
    const llmOpts = { ...(opts.llm || {}), maxTokens: LIVE_MAX_TOKENS, signal: gen.signal };
    const provider = selectLlmProvider(llmOpts.env || process.env).provider;
    let line = '';
    if (isStreamingLlmProvider(provider) && gen.onDelta) {
      try { line = clipLine(await streamLlm(messages, llmOpts, gen.onDelta)); } catch { line = ''; }
    }
    if (!line) {
      try { line = clipLine(await callLlm(messages, llmOpts)); } catch { line = ''; }
    }
    if (!line) line = fallbackReply(persona, event ? eventIntent(event) : detectIntent(userText), st.recent, nowFn());
    return line;
  }
  async function replyText(table, persona, userText, event, memoryBlock = '', gen = {}) {
    return generateLine(table, persona, userText, event, memoryBlock, gen);
  }
  async function speakLive(table, seat, job) {
    const personas = assignPersonas(table);
    const persona = personas[seat];
    if (!persona) return null;
    const st = room(table.code);
    const sendSpeak = job.sendSpeak;
    st.sendSpeak = sendSpeak;
    const turnId = job.turnId || nextTurnId(st);
    const abort = job.abort || new AbortController();
    const active = { turnId, seat, abort, tts: null, canceled: false };
    st.active = active;
    const ttsOpts = opts.tts || {};
    const wantStream = canStreamTts(ttsOpts) && !job.forceFallback;
    if (!wantStream) {
      let line = job.text || '';
      if (!line) line = await generateLine(table, persona, job.userText || '', job.event || '', job.memoryBlock || '', { signal: abort.signal });
      if (active.canceled) return null;
      const spoken = await speakFallback(table, seat, line, sendSpeak, turnId);
      if (st.active === active) st.active = null;
      return spoken;
    }
    let session = null;
    let seq = 0;
    let pcmMs = 0;
    let gotAudio = false;
    let started = false;
    let progressive = '';
    const startStream = () => {
      if (started || active.canceled) return;
      started = true;
      sendSpeak?.({
        t: 'ai_stream_start', turnId, seat, name: persona.name, actor: persona.actor,
        format: TTS_STREAM_FORMAT, sampleRate: TTS_STREAM_RATE
      });
    };
    const pushText = text => {
      progressive = clipLine(text);
      sendSpeak?.({ t: 'ai_stream_text', turnId, seat, text: progressive });
    };
    try {
      session = await openTtsStream(persona.actor, {
        ...ttsOpts,
        onAudio: audioB64 => {
          if (active.canceled) return;
          gotAudio = true;
          startStream();
          pcmMs += pcmDurationMs(audioB64);
          sendSpeak?.({ t: 'ai_stream_chunk', turnId, seat, seq: seq++, audioB64 });
        }
      });
      active.tts = session;
    } catch {
      session = null;
    }
    if (active.canceled) {
      try { session?.abort(); } catch {}
      return null;
    }
    if (!session) {
      let line = job.text || '';
      if (!line) line = await generateLine(table, persona, job.userText || '', job.event || '', job.memoryBlock || '', { signal: abort.signal });
      if (active.canceled) return null;
      const spoken = await speakFallback(table, seat, line, sendSpeak, turnId);
      if (st.active === active) st.active = null;
      return spoken;
    }
    let clauseBuf = '';
    const flushClauses = (flushAll = false) => {
      const taken = takeReadyClauses(clauseBuf, flushAll);
      clauseBuf = taken.rest;
      for (const c of taken.clauses) session.sendText(c);
    };
    let line = job.text || '';
    if (line) {
      startStream();
      pushText(line);
      clauseBuf = line;
      flushClauses(true);
    } else {
      line = await generateLine(table, persona, job.userText || '', job.event || '', job.memoryBlock || '', {
        signal: abort.signal,
        onDelta: (_piece, full) => {
          if (active.canceled) return;
          startStream();
          pushText(full);
          clauseBuf += _piece;
          flushClauses(false);
        }
      });
      if (!progressive && line) {
        startStream();
        pushText(line);
        clauseBuf += line;
      }
      flushClauses(true);
    }
    if (active.canceled) {
      try { session.abort(); } catch {}
      return null;
    }
    line = clipLine(line);
    session.end();
    const done = await session.done;
    if (active.canceled || done?.aborted) return null;
    if (!gotAudio) {
      try { session.abort(); } catch {}
      console.log('[aiChat] tts fallback', { seat, reason: 'empty-stream', chars: line.length });
      const spoken = await speakFallback(table, seat, line, sendSpeak, turnId);
      if (st.active === active) st.active = null;
      return spoken;
    }
    console.log('[aiChat] tts', { seat, stream: true, pcmMs, chars: line.length });
    noteLine(st, persona, line);
    const payload = { t: 'ai_stream_end', turnId, seat, text: line };
    const playMs = Math.max(pcmMs, 400);
    st.speakingUntil = nowFn() + playMs;
    sendSpeak?.(payload);
    if (st.active === active) st.active = null;
    return payload;
  }
  function startFollowUpPrep(table, firstSeat, sendSpeak, cue) {
    if (rng() >= FOLLOWUP_CHANCE) return null;
    const bots = assignPersonas(table).map((p, s) => p ? s : -1).filter(s => s >= 0 && s !== firstSeat);
    if (!bots.length) return null;
    const seat = bots[Math.abs((nowFn() + firstSeat) | 0) % bots.length];
    const st = room(table.code);
    cancelFollow(st);
    const abort = new AbortController();
    const follow = { canceled: false, seat, cue, abort, timer: 0, line: null };
    follow.prep = (async () => {
      try {
        const persona = assignPersonas(table)[seat];
        if (!persona || follow.canceled) return '';
        const pack = speakerMemory(table, null);
        const memoryBlock = pack.mem ? memoryPromptBlock(pack.mem, memoryActor(persona)) : '';
        const line = await replyText(table, persona, cue || '接一句', '', memoryBlock, { signal: abort.signal });
        follow.line = line;
        return line;
      } catch {
        return '';
      }
    })();
    st.follow = follow;
    st.sendSpeak = sendSpeak;
    return follow;
  }
  function scheduleFollowUpPlay(table, sendSpeak) {
    const st = room(table.code);
    const follow = st.follow;
    if (!follow || follow.canceled) return;
    const wait = Math.max(250, (st.speakingUntil || 0) - nowFn() + 250);
    follow.timer = setTimeout(async () => {
      try {
        if (follow.canceled || st.follow !== follow) return;
        const line = follow.line || await follow.prep;
        if (follow.canceled || !line) return;
        st.follow = null;
        await speakLive(table, follow.seat, { text: line, sendSpeak, streamText: false });
      } catch {}
    }, wait);
    if (follow.timer.unref) follow.timer.unref();
  }
  async function rememberSpeech(table, speaker, persona, userText, reply) {
    const pack = speakerMemory(table, speaker);
    if (!pack.memoryId || speaker?.memoryEnabled === false) return;
    const nick = speaker?.nickname || speaker?.name || '';
    recordTurn(pack.memoryId, { speaker: '玩家', actor: memoryActor(persona), text: userText, nickname: nick }, { nickname: nick, memoryEnabled: true });
    if (reply) recordTurn(pack.memoryId, { speaker: persona?.name || '牌咖', actor: memoryActor(persona), text: reply }, { nickname: nick, memoryEnabled: true });
    const mem = loadMemory(pack.memoryId, { nickname: nick });
    const actor = memoryActor(persona);
    const capture = () => captureChatMemory(pack.memoryId, {
      nickname: nick,
      actor,
      texts: (mem?.recentTurns || []).filter(t => t.speaker === '玩家').slice(-3).map(t => t.text).concat(userText).filter((t, i, a) => t && a.indexOf(t) === i),
      env: opts.llm?.env,
      llmCapture: opts.llmCapture || (selectLlmProvider(opts.llm?.env || process.env).provider === 'fallback' ? null : (async () => {
        const raw = await callLlm({
          system: '從台灣麻將牌桌閒聊抽出可記住的私事。只輸出 JSON，禁止手牌、牌牆或未公開的牌。沒有新資訊就輸出空欄。',
          user: JSON.stringify({ nickname: nick, actor, text: userText, recentTurns: mem?.recentTurns || [] }) + '\n只輸出 {"nickname":"","fact":"","grudge":"","summary":""}'
        }, { ...(opts.llm || {}), maxTokens: 120 });
        return parseMemoryDelta(raw);
      }))
    });
    if (shouldCaptureChat(mem)) capture().catch(() => {});
    if (shouldSummarize(mem)) {
      maybeSummarize(pack.memoryId, {
        nickname: nick,
        llmSummarize: opts.llmSummarize || (async current => {
          const raw = await callLlm({
            system: '把麻將牌桌對話壓成 JSON，不要手牌或牌牆。',
            user: JSON.stringify({ nickname: current.nickname, recentTurns: current.recentTurns, personas: current.personas }) + '\n只輸出 {"personas":{"hardy":{"summary":"","facts":[],"grudges":[]}}}'
          }, opts.llm || {});
          try { return JSON.parse(String(raw || '').replace(/^```json|```$/g, '').trim()); } catch { return null; }
        })
      }).catch(() => {});
    }
  }
  async function rememberRound(table, ev) {
    const note = outcomeNote(table, ev);
    if (!note) return;
    const actors = assignPersonas(table).filter(Boolean).map(p => memoryActor(p));
    for (const p of humanPlayers(table)) {
      if (p.memoryEnabled === false) continue;
      const id = sanitizeMemoryId(p.memoryId);
      if (!id) continue;
      recordRoundOutcome(id, { note, actors }, { nickname: p.name || '', memoryEnabled: true });
      captureChatMemory(id, {
        nickname: p.name || '',
        actor: actors[0] || 'hardy',
        actors,
        roundNote: note,
        texts: [note],
        llmCapture: opts.llmCapture
      }).catch(() => {});
      maybeSummarize(id, { force: true, nickname: p.name || '' }).catch(() => {});
    }
  }
  return {
    room,
    drop(code) {
      const st = rooms.get(code);
      if (st) bargeInRoom(st, st.sendSpeak);
      rooms.delete(code);
    },
    bargeIn(code, sendSpeak) {
      const st = rooms.get(code);
      if (!st) return null;
      return bargeInRoom(st, sendSpeak || st.sendSpeak);
    },
    async onPlayerSpeech(table, text, sendSpeak, speaker) {
      const clean = String(text || '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 80);
      if (!clean || !table) return null;
      const st = room(table.code);
      if (st.active || (st.speakingUntil && nowFn() < st.speakingUntil) || st.follow) {
        bargeInRoom(st, sendSpeak);
      }
      const now = nowFn();
      st.lastHumanAt = now;
      st.chat.push({ who: '玩家', text: clean });
      if (st.chat.length > 8) st.chat.shift();
      const seats = pickReplySeats(table, clean, st.lastReplySeat);
      if (!seats.length) return null;
      console.log('[aiChat] speech', { text: clean.slice(0, 40), seats });
      const pack = speakerMemory(table, speaker);
      let spoken = null;
      for (let i = 0; i < seats.length; i++) {
        const seat = seats[i];
        const persona = assignPersonas(table)[seat];
        sendSpeak?.({ t: 'ai_thinking', seat, name: persona?.name || '', actor: persona?.actor || '', from: 'speech' });
        const memoryBlock = pack.mem ? memoryPromptBlock(pack.mem, memoryActor(persona)) : '';
        if (i === 0) startFollowUpPrep(table, seat, sendSpeak, clean);
        const t0 = nowFn();
        spoken = await speakLive(table, seat, {
          sendSpeak, userText: clean, event: '', memoryBlock
        });
        console.log('[aiChat] reply', { seat, ms: nowFn() - t0, text: String(spoken?.text || '').slice(0, 40), ok: !!spoken });
        rememberSpeech(table, speaker, persona, clean, spoken?.text || '').catch?.(() => {});
        if (!spoken) break;
      }
      if (spoken && seats.length === 1) scheduleFollowUpPlay(table, sendSpeak);
      else cancelFollow(st);
      return spoken;
    },
    async onGameEvent(table, ev, sendSpeak) {
      if (!table || !ev) return null;
      rememberRound(table, ev).catch?.(() => {});
      const st = room(table.code);
      const now = nowFn();
      const preview = assignPersonas(table);
      const previewSeat = preview.map((p, s) => p ? s : -1).find(s => s >= 0);
      const level = preview[previewSeat]?.banter || '適中';
      if (now - st.lastEventAt < eventCooldownMs(level)) return null;
      if (now < st.speakingUntil) return null;
      if (st.active) return null;
      if (now - st.lastHumanAt < 4000) return null;
      if (!shouldBanterEvent(ev.type, rng, level)) return null;
      const bots = assignPersonas(table).map((p, s) => p ? s : -1).filter(s => s >= 0);
      if (!bots.length) return null;
      let seat = bots.find(s => s !== ev.seat);
      if (ev.type === 'hu' || ev.type === 'zimo') seat = bots.includes(ev.seat) ? ev.seat : (bots[0]);
      if ((ev.type === 'pon' || ev.type === 'chi') && bots.includes(ev.from)) seat = ev.from;
      if (seat == null || seat < 0) seat = bots[0];
      const persona = assignPersonas(table)[seat];
      sendSpeak?.({ t: 'ai_thinking', seat, name: persona?.name || '', actor: persona?.actor || '', from: 'event' });
      const pack = speakerMemory(table, null);
      const memoryBlock = pack.mem ? memoryPromptBlock(pack.mem, memoryActor(persona)) : '';
      st.lastEventAt = now;
      if (['hu', 'zimo', 'kong'].includes(ev.type)) startFollowUpPrep(table, seat, sendSpeak, ev.type);
      const spoken = await speakLive(table, seat, {
        sendSpeak, userText: '', event: ev.type, memoryBlock
      });
      if (spoken && ['hu', 'zimo', 'kong'].includes(ev.type)) scheduleFollowUpPlay(table, sendSpeak);
      else cancelFollow(st);
      return spoken;
    }
  };
}

export function chatPublicSnap(table) {
  const E = table?.E;
  const G = table?.G;
  if (!E || !G) return { ph: G?.ph | 0, melds: ['', '', '', ''], fx: G?.fx?.[0] | 0, fxSeat: G?.fx?.[1] ?? -1, win: '', lian: G?.m?.n | 0 };
  return {
    ph: G.ph | 0,
    melds: (E.m || [[], [], [], []]).map(ms => ms.map(m => m.t).join('')),
    fx: Array.isArray(G.fx) ? G.fx[0] | 0 : 0,
    fxSeat: Array.isArray(G.fx) ? G.fx[1] : -1,
    win: E.r ? E.q + E.r.k + (E.r.w || []).map(x => x.s + ':' + x.f).join() : '',
    result: E.r ? { k: E.r.k, w: (E.r.w || []).map(x => ({ s: x.s, f: x.f })) } : null,
    lian: E.lian | 0,
    dealer: E.dl
  };
}

export function diffChatEvents(prev, next, flowerRun) {
  const events = [];
  if (!next) return { events, flowerRun: flowerRun || { seat: -1, n: 0 } };
  let run = flowerRun || { seat: -1, n: 0 };
  if (next.win && next.win !== prev?.win) {
    if (next.result?.k === 'draw') events.push({ type: 'draw' });
    else if (next.result?.k === 'hu') {
      for (const w of next.result.w || []) events.push({ type: w.f < 0 ? 'zimo' : 'hu', seat: w.s, from: w.f });
    }
    if ((next.lian | 0) >= 2) events.push({ type: 'lian', n: next.lian });
  }
  if (prev && next.ph !== prev.ph) {
    if (next.ph === 2) events.push({ type: 'shuffle' });
    if (next.ph === 13) events.push({ type: 'round_start' });
  }
  if (prev) {
    for (let s = 0; s < 4; s++) {
      const a = prev.melds?.[s] || '', b = next.melds?.[s] || '';
      if (b.length > a.length) {
        const t = b[b.length - 1];
        if (t === 'c') events.push({ type: 'chi', seat: s });
        if (t === 'p') events.push({ type: 'pon', seat: s });
        if (t === 'k' || t === 'a' || t === 'j') events.push({ type: 'kong', seat: s });
      } else {
        for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] === 'p' && b[i] === 'j') events.push({ type: 'kong', seat: s });
      }
    }
    if ((next.fx | 0) > (prev.fx | 0)) {
      const seat = next.fxSeat;
      if (run.seat === seat) run = { seat, n: run.n + 1 };
      else run = { seat, n: 1 };
      events.push({ type: run.n >= 2 ? 'flower_streak' : 'flower', seat, n: run.n });
    }
  }
  return { events, flowerRun: run };
}
