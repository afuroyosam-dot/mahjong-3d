/* 房間內 WebRTC 信令：只轉給同桌、已入座的真人。 */
const isBot = id => typeof id === 'string' && /^bot\d$/.test(id);
const isAuto = id => typeof id === 'string' && /^ap\d$/.test(id);
const isCpu = id => isBot(id) || isAuto(id);

export const DEFAULT_ICE = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' }
];

const iceCache = { key: '', at: 0, servers: null };
const ICE_CACHE_MS = 10 * 60 * 1000;

function splitUrls(raw) {
  return String(raw || '').split(',').map(s => s.trim()).filter(Boolean);
}

export function iceServersFromEnv(env = process.env) {
  const raw = env.ICE_SERVERS_JSON;
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length) return parsed;
    } catch {}
  }
  const servers = DEFAULT_ICE.map(s => ({ ...s }));
  const urls = splitUrls(env.TURN_URLS || env.TURN_URL);
  if (urls.length) {
    const entry = { urls: urls.length === 1 ? urls[0] : urls };
    if (env.TURN_USERNAME) entry.username = env.TURN_USERNAME;
    const cred = env.TURN_CREDENTIAL || env.TURN_PASSWORD;
    if (cred) entry.credential = cred;
    servers.push(entry);
  }
  return servers;
}

export function iceUrlsOf(server) {
  if (!server) return [];
  if (Array.isArray(server.urls)) return server.urls.map(String);
  if (server.urls) return [String(server.urls)];
  if (server.url) return [String(server.url)];
  return [];
}

export function hasTurnServer(servers) {
  return (servers || []).some(s => iceUrlsOf(s).some(u => /^turns?:/i.test(u)));
}

function iceCacheKey(env) {
  return [
    env.ICE_SERVERS_JSON || '',
    env.TURN_URLS || env.TURN_URL || '',
    env.TURN_USERNAME || '',
    env.TURN_CREDENTIAL || env.TURN_PASSWORD || '',
    env.CLOUDFLARE_TURN_KEY_ID || '',
    env.CLOUDFLARE_TURN_API_TOKEN ? 'cf' : '',
    env.METERED_APP_NAME || '',
    env.METERED_TURN_API_KEY ? 'metered' : ''
  ].join('|');
}

async function fetchJson(fetchFn, url, opts, ms = 6000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  try {
    const res = await fetchFn(url, { ...opts, signal: ac.signal });
    if (!res?.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function cloudflareTurnServers(env, fetchFn) {
  const id = env.CLOUDFLARE_TURN_KEY_ID;
  const token = env.CLOUDFLARE_TURN_API_TOKEN;
  if (!id || !token) return [];
  const data = await fetchJson(
    fetchFn,
    'https://rtc.live.cloudflare.com/v1/turn/keys/' + encodeURIComponent(id) + '/credentials/generate-ice-servers',
    {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ ttl: 86400 })
    }
  );
  return Array.isArray(data?.iceServers) ? data.iceServers : [];
}

async function meteredTurnServers(env, fetchFn) {
  const app = env.METERED_APP_NAME;
  const key = env.METERED_TURN_API_KEY;
  if (!app || !key) return [];
  const data = await fetchJson(
    fetchFn,
    'https://' + encodeURIComponent(app) + '.metered.live/api/v1/turn/credentials?apiKey=' + encodeURIComponent(key)
  );
  return Array.isArray(data) ? data : [];
}

export async function resolveIceServers(env = process.env, fetchFn = fetch) {
  if (env.ICE_SERVERS_JSON) return iceServersFromEnv(env);
  const key = iceCacheKey(env);
  if (iceCache.servers && iceCache.key === key && Date.now() - iceCache.at < ICE_CACHE_MS) {
    return iceCache.servers;
  }
  const servers = iceServersFromEnv(env);
  const extra = [
    ...(await cloudflareTurnServers(env, fetchFn)),
    ...(await meteredTurnServers(env, fetchFn))
  ];
  const merged = extra.length ? servers.concat(extra) : servers;
  iceCache.key = key;
  iceCache.at = Date.now();
  iceCache.servers = merged;
  return merged;
}

export function resetIceCache() {
  iceCache.key = '';
  iceCache.at = 0;
  iceCache.servers = null;
}

export function humanSeatOf(table, userId) {
  if (!table || !userId) return -1;
  const seat = table.G.seats.indexOf(userId);
  if (seat < 0) return -1;
  const id = table.G.seats[seat];
  if (!id || isCpu(id)) return -1;
  const p = table.players.get(userId);
  if (!p || p.gone) return -1;
  return seat;
}

export function humanTarget(table, toSeat) {
  const s = toSeat | 0;
  if (s < 0 || s > 3) return null;
  const id = table?.G?.seats?.[s];
  if (!id || isCpu(id)) return null;
  const p = table.players.get(id);
  if (!p || p.gone || !p.ws) return null;
  return { id, seat: s, player: p };
}

export function relayRtc(table, fromUser, msg) {
  if (!table || !fromUser || !msg) return { ok: false, why: '不在桌上' };
  const fromSeat = humanSeatOf(table, fromUser.id);
  if (fromSeat < 0) return { ok: false, why: '還沒入座' };
  const t = String(msg.t || '');
  if (t === 'rtc_mic_state') {
    const on = !!msg.on;
    table.micOn = table.micOn || [0, 0, 0, 0];
    table.micOn[fromSeat] = on ? 1 : 0;
    return { ok: true, broadcast: { t: 'rtc_mic_state', seat: fromSeat, on } };
  }
  if (t !== 'rtc_offer' && t !== 'rtc_answer' && t !== 'rtc_ice') return { ok: false, why: '未知信令' };
  const dest = humanTarget(table, msg.toSeat);
  if (!dest) return { ok: false, why: '對方不在這桌' };
  if (dest.seat === fromSeat) return { ok: false, why: '不能傳給自己' };
  const out = { t, fromSeat, toSeat: dest.seat };
  if (t === 'rtc_ice') out.candidate = msg.candidate ?? null;
  else out.sdp = msg.sdp || null;
  return { ok: true, toId: dest.id, relay: out };
}

export function micSnapshot(table) {
  const on = table?.micOn || [0, 0, 0, 0];
  return {
    t: 'rtc_peers',
    seats: [0, 1, 2, 3].map(seat => {
      const id = table?.G?.seats?.[seat];
      const human = !!(id && !isCpu(id) && table.players.get(id) && !table.players.get(id).gone);
      return { seat, human, on: human ? !!on[seat] : false };
    })
  };
}

export function dropSeat(table, seat) {
  if (!table) return null;
  table.micOn = table.micOn || [0, 0, 0, 0];
  if (seat >= 0 && seat < 4) table.micOn[seat] = 0;
  return { t: 'rtc_drop', seat };
}
