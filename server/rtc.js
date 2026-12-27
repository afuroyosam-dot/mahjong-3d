/* 房間內 WebRTC 信令：只轉給同桌、已入座的真人。 */
const isBot = id => typeof id === 'string' && /^bot\d$/.test(id);
const isAuto = id => typeof id === 'string' && /^ap\d$/.test(id);
const isCpu = id => isBot(id) || isAuto(id);

export const DEFAULT_ICE = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' }
];

export function iceServersFromEnv(env = process.env) {
  const raw = env.ICE_SERVERS_JSON;
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length) return parsed;
    } catch {}
  }
  return DEFAULT_ICE.slice();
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
