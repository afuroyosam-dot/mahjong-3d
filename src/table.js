/* 伺服器權威牌桌：物理、規則、計時、電腦都在這裡跑。瀏覽器只送意圖。 */
import { Fog, commitWall, visibleKinds, occluded, wallSlots, filterGame, packTiles, synthId, shuffleOrder, isFaceUpTile } from './fog.js';
import { assignPersonas, chatPublicSnap, diffChatEvents } from '../server/aiChat.js';
import { poseStreaming, poseMoved, encodeKeyframe, encodeDelta, makePoseBuf, qPos, qQuat } from './pose.js';
import { washSeed, autoHandsFor } from './autoshuffle.js';
import {
  makeWashSim, makeWashLockstep, emptyFrame, emptyInput, cloneInput, frameFromHands,
  washSeed as washPhysSeed, WASH_CHECK_EVERY, ACT_SLAP, ACT_FLIP, quantizeHand, toQ,
  makeStirSim
} from '../shared/wash-physics.js';
import { clampDiceThrow } from './dice-physics.js';
import { randomBytes } from 'node:crypto';
import { tokensEqual, serializeHistory, restoreHistory } from '../server/roomStore.js';
import {
  makeHistory, startRoundCapture, captureKeyframe, noteDeal, noteHands, noteWall,
  finishRound, endRoomHistory, publicHistMeta, publicArchive, publicReplay, canRevealRound
} from './history.js';

export const PH = { look: 0, turn: 1, wash: 2, build: 3, done: 4, clear: 5, stir: 6, line: 7, pick: 8, open: 9, seated: 10, dice: 11, deal: 12, play: 13, end: 14 };
const STIR = 5, BTN = [PH.look, PH.seated, PH.wash, PH.end];
const hot = p => p === PH.wash || p === PH.stir;
const P5 = p => p >= PH.dice;
const isBot = id => typeof id === 'string' && /^bot\d$/.test(id);
const isAuto = id => typeof id === 'string' && /^ap\d$/.test(id);
const isCpu = id => isBot(id) || isAuto(id);
const VOICE_IDS = ['xiaobao', 'lucy', 'tiffy', 'hardy', 'xiaobai', 'djallen'];
const cleanVoice = v => VOICE_IDS.includes(v) ? v : (v === 'off' || v === 'auto' ? v : 'auto');
const RDEF = { q: 1, b: 100, t: 20, s: 12, f: 0b0011111101 };
const RULE = { q: [1, 2, 4, 8], b: [30, 50, 100, 200, 300, 500], t: [10, 20, 50, 100], s: [3, 6, 12, 24] };
export const cleanRule = x => {
  const o = {};
  for (const k in RULE) o[k] = RULE[k].includes(x?.[k]) ? x[k] : RDEF[k];
  o.f = (Number.isInteger(x?.f) ? x.f & 1023 : RDEF.f) | 0b10100;
  if (o.f & 2) o.f &= ~512;
  return o;
};
const newGame = () => ({ rule: { ...RDEF }, ph: 0, k: 1, seats: [0, 0, 0, 0], st: [0, 0, 0], h: 0, pk: [-1, -1, -1, -1], sr: 0, m: 0, e: 0, dc: 0 });
const nick = v => String(v || '').replace(/[\u0000-\u001f\u200b-\u200f\u202a-\u202e]/g, '').trim().slice(0, 10) || '牌友';
const num = (v, a, b) => Number.isFinite(v) ? Math.max(a, Math.min(b, v)) : 0;
const HAND_WASH = 34.6, HAND_PLAY = 33.5;
const handLim = ph => (ph === PH.wash || ph === PH.stir) ? HAND_WASH : HAND_PLAY;
export const WASH_LIMIT_MS = 30000;

export class Table {
  constructor(X, code, opts = {}) {
    this.X = X; this.code = code; this.fast = !!opts.fast;
    this.now = opts.now || (() => Date.now());
    this.G = newGame(); this.E = null; this.fog = new Fog();
    this.sim = X.makeSim(X.R); this.P = X.freshLayout();
    this.sim.load(this.P); this.sim.read(this.P);
    this.players = new Map(); // id → player
    this.ghosts = new Map(); // token → {id, seat, name, bot}
    this.host = null; this.ord = 0; this.kicked = new Set(); this.goal = {}; this.loose = {};
    this.washT = 0; this.idle = {}; this.seenActs = {};
    this.washStartedAt = 0; this.washDeadlineAt = 0;
    this.rollT = 0; this.askT = 0; this.gotT = 0; this.dealT = 0; this.stepT = 0; this.pickT = 0; this.openT = 0; this.diceHold = null;
    this.claimKey = ''; this.claimT = 0;
    this.hash = null; this.salt = null; this.wallOrder = null; this.proof = null;
    this.gathering = false; this.dirty = true; this.forcePush = true; this.lastPush = 0; this.lastJson = 0; this.nb = null;
    this._hide = null; this.hh = null; this.poseSeq = 0; this.poseKeyAt = 0; this.posePh = -1; this.poseGather = -1;
    this.poseOrder = new Uint8Array(144); this.poseIds = new Uint16Array(144); this.poseHide = new Uint8Array(144);
    this.poseQ = new Int16Array(144 * 7); this.poseHas = new Uint8Array(144); this.poseBuf = makePoseBuf();
    this.poseSlots = Array.from({ length: 144 }, () => ({ id: 0, p: [0, 0, 0, 0, 0, 0, 1], o: 0, g: 0, k: undefined }));
    this.poseDelta = Array.from({ length: 144 }, () => ({ slot: 0, p: [0, 0, 0, 0, 0, 0, 1], o: 0, g: 0, k: undefined }));
    this.poseKinds = new Map(); this.poseReady = new Set();
    this.awayT = +process.env.AWAY || 4000; this.graceT = +process.env.GRACE || 60000;
    this.botAt = {}; this.note = '';
    this.wash = null; this.washLock = null; this.washAcc = 0; this.washGen = 0;
    this.washTick = 0; this.washSeed0 = 1; this.washAuto = 0; this.washStart = null;
    this.autoStir = false; this.autoT0 = 0;
    this.washActs = [null, null, null, null]; this.washCanon = null; this.washSum = 0;
    this.washFace = new Int8Array(144); this.washNeedSnap = false; this.lastWp = 0; this.washPrevH = [null, null, null, null];
    this.washHoldV = [[null, null], [null, null], [null, null], [null, null]];
    this.washFacePrev = new Uint8Array(144);
    this.X.washFace = this.washFace;
    this.stir = null; this.stirAcc = 0; this.stirPrevH = [null, null, null, null];
    this.stirHoldV = [[null, null], [null, null], [null, null], [null, null]];
    this.chatEvents = []; this.chatPrev = null; this.flowerRun = { seat: -1, n: 0 }; this.micOn = [0, 0, 0, 0];
    this.hist = makeHistory(); this.roomEnded = false; this.roomEndWhy = '';
    this.seatAuth = [null, null, null, null];
    this.timersFrozen = false; this.frozenAt = 0; this.lastActiveAt = this.now();
    this.persistKey = true; this.persistSoft = false;
  }
  t() { return this.timersFrozen ? this.frozenAt : this.now(); }
  touch() { this.lastActiveAt = this.now(); }
  markPersist(key = true) { if (key) this.persistKey = true; else this.persistSoft = true; this.touch(); }
  newPlayerToken() { return randomBytes(24).toString('hex'); }
  freezeTimers(at = this.now()) { this.timersFrozen = true; this.frozenAt = at || this.now(); }
  resumeTimers() {
    if (!this.timersFrozen) return;
    const delta = Math.max(0, this.now() - (this.frozenAt || this.now()));
    const bump = v => (v ? v + delta : v);
    this.washT = bump(this.washT); this.rollT = bump(this.rollT); this.askT = bump(this.askT);
    this.gotT = bump(this.gotT); this.dealT = bump(this.dealT); this.stepT = bump(this.stepT);
    this.pickT = bump(this.pickT); this.openT = bump(this.openT); this.claimT = bump(this.claimT);
    this.autoT0 = bump(this.autoT0); this.endT = bump(this.endT); this.poseKeyAt = bump(this.poseKeyAt);
    for (const p of this.players.values()) { if (p.disc) p.disc += delta; if (p.lastHT) p.lastHT += delta; if (p.slT) p.slT += delta; }
    for (const k of Object.keys(this.loose || {})) this.loose[k] += delta;
    this.timersFrozen = false; this.frozenAt = 0; this.dirty = true;
  }
  findAuthByPlayerToken(token) {
    if (!token || this.kicked.has(token)) return null;
    let found = null;
    for (let s = 0; s < 4; s++) {
      const a = this.seatAuth[s];
      if (a?.playerToken && tokensEqual(a.playerToken, token)) found = { ...a, seat: s };
    }
    const live = [...this.players.values()].find(p => p.playerToken && tokensEqual(p.playerToken, token));
    if (live) {
      const seat = live.seat >= 0 ? live.seat : (found?.seat ?? -1);
      found = { ...(found || {}), playerToken: live.playerToken, name: live.name, voice: live.voice, ord: live.ord, id: live.id, token: live.token, seat };
    }
    const ghost = [...this.ghosts.values()].find(g => g.playerToken && tokensEqual(g.playerToken, token));
    if (ghost && ghost.seat >= 0) found = { ...(found || {}), ...ghost, seat: ghost.seat };
    return found && found.seat >= 0 ? found : found;
  }
  remapSeatAuth(pk) {
    const next = [null, null, null, null];
    for (let i = 0; i < 4; i++) {
      const w = pk?.[i];
      if (w >= 0 && w < 4) next[w] = this.seatAuth[i];
    }
    this.seatAuth = next;
    for (const p of this.players.values()) {
      if (p.seat >= 0 && p.playerToken) this.bindSeatAuth(p);
    }
  }
  hasPlayerToken(token) { return !!this.findAuthByPlayerToken(token); }
  bindSeatAuth(p) {
    if (!p || p.seat < 0 || p.seat > 3) return;
    const cur = this.seatAuth[p.seat];
    if (!p.playerToken) {
      if (cur?.playerToken && !this.kicked.has(cur.playerToken) && (!cur.id || cur.id === p.id)) p.playerToken = cur.playerToken;
      else p.playerToken = this.newPlayerToken();
    }
    this.seatAuth[p.seat] = { playerToken: p.playerToken, name: p.name, voice: p.voice, ord: p.ord, id: p.id, token: p.token };
  }
  clearSeatAuth(seat, token) {
    if (seat >= 0 && seat < 4) this.seatAuth[seat] = null;
    if (token) this.kicked.add(token);
  }
  get owner() { return this.host; }
  set owner(v) { this.host = v; }
  humanCount() { return [...this.players.values()].filter(p => p.seat >= 0 && !p.gone).length; }
  seatedPlayers() { return this.G.seats.map(id => isCpu(id) ? null : this.players.get(id)).filter(Boolean); }
  playerByToken(token) { return [...this.players.values()].find(p => p.token === token) || null; }
  isKicked(user) { return !!(user && (this.kicked.has(user.token) || this.kicked.has(user.id) || (user.playerToken && this.kicked.has(user.playerToken)))); }
  connectedHumans() {
    return [...this.players.values()].filter(p => !p.gone && p.ws).sort((a, b) => (a.ord || 0) - (b.ord || 0));
  }
  transferHost() {
    const next = this.connectedHumans()[0];
    this.host = next ? next.id : this.host;
  }
  hostGonePastGrace() {
    if (!this.host) return false;
    const p = this.players.get(this.host);
    if (!p) return true;
    if (!p.gone) return false;
    return !!(p.disc && this.t() - p.disc > this.graceT);
  }

  findGhost(user, name) {
    if (user?.playerToken) {
      const auth = this.findAuthByPlayerToken(user.playerToken);
      if (auth) {
        const live = [...this.players.values()].find(p => p.seat === auth.seat && !p.gone && p.ws && p.id !== user.id);
        if (live) return null;
        const g = [...this.ghosts.values()].find(x => x.seat === auth.seat) || { id: auth.id, token: auth.token, playerToken: auth.playerToken, seat: auth.seat, name: auth.name, bot: isAuto(this.G.seats[auth.seat]) ? this.G.seats[auth.seat] : null, ord: auth.ord, voice: auth.voice };
        return g;
      }
    }
    if (user?.token && this.ghosts.has(user.token)) return this.ghosts.get(user.token);
    if (user?.playerToken && this.ghosts.has(user.playerToken)) return this.ghosts.get(user.playerToken);
    if (user?.id) {
      const byId = [...this.ghosts.values()].find(g => g.id === user.id);
      if (byId) return byId;
    }
    const want = nick(name);
    if (!want || want === '牌友') return null;
    const seen = new Set();
    const matches = [...this.ghosts.values()].filter(g => {
      const key = g.id || g.playerToken || g.token;
      if (seen.has(key)) return false;
      seen.add(key);
      if (g.seat < 0 || !isAuto(this.G.seats[g.seat])) return false;
      if (nick(g.name) !== want) return false;
      if (this.kicked.has(g.id) || (g.token && this.kicked.has(g.token)) || (g.playerToken && this.kicked.has(g.playerToken))) return false;
      const live = [...this.players.values()].find(p => p.seat === g.seat && !p.gone && p.ws);
      if (live) return false;
      return true;
    });
    return matches.length === 1 ? matches[0] : null;
  }
  join(user, name, voice) {
    if (this.isKicked(user)) return null;
    if (user?.playerToken && !this.findAuthByPlayerToken(user.playerToken) && (this.seatAuth.some(Boolean) || this.kicked.has(user.playerToken))) return null;
    const now = this.t();
    const ghost = this.findGhost(user, name);
    if (ghost) {
      if (this.kicked.has(ghost.id) || (ghost.token && this.kicked.has(ghost.token))) return null;
      const p = this.reclaim(user, name, ghost);
      if (p && voice) p.voice = cleanVoice(voice);
      if (p) { if (user.memoryId) p.memoryId = user.memoryId; if (user.memoryEnabled != null) p.memoryEnabled = user.memoryEnabled !== false; }
      if (p) { this.resumeTimers(); this.markPersist(true); }
      return p;
    }
    let p = this.players.get(user.id);
    if (!p) {
      p = { id: user.id, token: user.token, playerToken: user.playerToken || '', name: nick(name), seat: -1, away: false, gone: false, rd: 0, hands: [0, 0], fl: [0, 0], sl: [0, 0, 0], pt: [0, 0], ab: [0, -1], act: [0], lastH: [null, null], lastHT: now, disc: 0, ws: user.ws, ord: ++this.ord, voice: cleanVoice(voice), autoplay: false, memoryId: user.memoryId || '', memoryEnabled: user.memoryEnabled !== false };
      this.players.set(user.id, p);
    } else { p.gone = false; p.away = false; p.ws = user.ws; p.disc = 0; if (name) p.name = nick(name); if (!p.ord) p.ord = ++this.ord; if (voice) p.voice = cleanVoice(voice); if (p.autoplay == null) p.autoplay = false; if (user.memoryId) p.memoryId = user.memoryId; if (user.memoryEnabled != null) p.memoryEnabled = user.memoryEnabled !== false; if (user.playerToken) p.playerToken = user.playerToken; }
    if (!this.host) this.host = user.id;
    else if (this.hostGonePastGrace() || !this.players.has(this.host)) this.transferHost();
    this.seatHuman(p);
    if (p.seat >= 0) this.bindSeatAuth(p);
    this.poseReady.delete(p.id);
    this.dirty = true;
    this.resumeTimers();
    this.markPersist(true);
    return p;
  }
  seatHuman(p) {
    if (p.seat >= 0) return;
    if (this.G.ph >= PH.clear && this.G.ph <= PH.open) return;
    let f = this.G.seats.indexOf(0);
    if (f < 0 && this.G.ph === 0) f = this.G.seats.findLastIndex(isBot);
    if (f < 0) { // 進行中：只坐回自己被託管的位子
      const g = this.findGhost(p, p.name);
      if (g && g.seat >= 0 && isAuto(this.G.seats[g.seat])) f = g.seat;
    }
    if (f >= 0) { this.G.seats[f] = p.id; p.seat = f; this.bindSeatAuth(p); }
  }
  reclaim(user, name, ghost) {
    if (this.isKicked(user) || this.kicked.has(ghost.id)) return null;
    const now = this.t();
    let p = this.players.get(ghost.id) || this.players.get(user.id);
    if (!p) {
      p = { id: user.id, token: user.token, playerToken: user.playerToken || ghost.playerToken || '', name: nick(name || ghost.name), seat: -1, away: false, gone: false, rd: 0, hands: [0, 0], fl: [0, 0], sl: [0, 0, 0], pt: [0, 0], ab: [0, -1], act: [0], lastH: [null, null], lastHT: now, disc: 0, ws: user.ws, ord: ghost.ord || ++this.ord, voice: cleanVoice(ghost.voice), autoplay: false, memoryId: user.memoryId || '', memoryEnabled: user.memoryEnabled !== false };
      this.players.set(user.id, p);
    }
    p.id = user.id; p.token = user.token; p.ws = user.ws; p.gone = false; p.away = false; p.disc = 0;
    p.autoplay = false;
    if (ghost.playerToken) p.playerToken = ghost.playerToken;
    else if (user.playerToken) p.playerToken = user.playerToken;
    if (user.memoryId) p.memoryId = user.memoryId;
    if (user.memoryEnabled != null) p.memoryEnabled = user.memoryEnabled !== false;
    if (!p.ord) p.ord = ghost.ord || ++this.ord;
    if (name) p.name = nick(name);
    const seat = ghost.seat;
    if (seat >= 0 && seat < 4) {
      const cur = this.G.seats[seat];
      if (!cur || isCpu(cur) || cur === ghost.id || cur === user.id) {
        if (p.seat >= 0 && p.seat !== seat && this.G.seats[p.seat] === p.id) this.G.seats[p.seat] = 0;
        this.G.seats[seat] = user.id; p.seat = seat;
      }
    }
    if (p.seat >= 0) this.bindSeatAuth(p);
    this.players.delete(ghost.id); this.players.set(user.id, p);
    for (const [tok, g] of [...this.ghosts]) if (g === ghost || g.id === ghost.id || tok === user.token || (p.playerToken && tok === p.playerToken)) this.ghosts.delete(tok);
    if (this.host === ghost.id) this.host = user.id;
    else if (!this.host || this.hostGonePastGrace() || !this.players.has(this.host)) this.transferHost();
    this.poseReady.delete(user.id); this.poseReady.delete(ghost.id);
    this.dirty = true;
    return p;
  }
  rememberGhost(p) {
    if (!p) return;
    const g = { id: p.id, token: p.token, playerToken: p.playerToken || '', seat: p.seat, name: p.name, bot: null, ord: p.ord, voice: p.voice };
    if (p.token) this.ghosts.set(p.token, g);
    if (p.playerToken) this.ghosts.set(p.playerToken, g);
  }
  leave(id, explicit, opts = {}) {
    const p = this.players.get(id); if (!p) return;
    p.hands = [0, 0]; p.ws = null;
    const abandon = !!opts.abandon;
    if (explicit) {
      const seat = p.seat;
      if (seat >= 0) {
        if (this.G.ph === 0 || abandon) {
          if (this.G.ph === 0) this.G.seats[seat] = 0;
          else this.replaceWithAuto(p);
          this.clearSeatAuth(seat, p.playerToken);
        } else {
          this.rememberGhost(p);
          this.replaceWithAuto(p);
        }
      }
      if (this.G.ph === 0 || seat < 0 || abandon) {
        this.players.delete(id);
        if (p.token) this.ghosts.delete(p.token);
        if (p.playerToken) this.ghosts.delete(p.playerToken);
      } else { p.gone = true; p.away = true; p.disc = this.t(); }
      if (this.host === id) this.transferHost();
    } else {
      p.away = true; p.disc = this.t(); p.gone = true;
      this.rememberGhost(p);
      if (this.G.ph !== 0 && p.seat >= 0) this.replaceWithAuto(p);
    }
    this.dirty = true;
    this.markPersist(true);
  }
  resolveKickTarget(m) {
    const G = this.G;
    if (m == null) return null;
    if (typeof m === 'string' || typeof m === 'number') m = { id: m };
    if (Number.isInteger(m.seat) && m.seat >= 0 && m.seat < 4) {
      const id = G.seats[m.seat];
      return id ? { id, seat: m.seat } : null;
    }
    const raw = m.id ?? m.who ?? m.target;
    if (raw == null || raw === '') return null;
    const id = String(raw);
    if (isBot(id) || isAuto(id)) {
      const seat = G.seats.indexOf(id);
      return seat >= 0 ? { id, seat } : null;
    }
    const p = this.players.get(id);
    if (p) return { id: p.id, seat: p.seat, player: p };
    const ghost = [...this.ghosts.values()].find(g => g.id === id || g.bot === id);
    if (ghost) return { id: ghost.id, seat: ghost.seat, ghost };
    const seat = G.seats.indexOf(id);
    if (seat >= 0) return { id, seat };
    return null;
  }
  kick(hostId, m) {
    if (hostId !== this.host) return { ok: false, why: '只有房主能踢人' };
    const host = this.players.get(hostId);
    if (!host || host.gone) return { ok: false, why: '只有房主能踢人' };
    const target = this.resolveKickTarget(m);
    if (!target) return { ok: false, why: '找不到這個人' };
    if (target.id === hostId) return { ok: false, why: '不能踢自己' };
    if (isBot(target.id)) {
      if (this.G.ph !== 0) return { ok: false, why: '開局後不能請電腦離開' };
      if (target.seat < 0 || !isBot(this.G.seats[target.seat])) return { ok: false, why: '找不到這個人' };
      this.G.seats[target.seat] = 0; this.G.k++; this.clearReady(); this.dirty = true;
      return { ok: true, bot: true, id: target.id, seat: target.seat };
    }
    const ghost = target.ghost || [...this.ghosts.values()].find(g => g.id === target.id || g.bot === target.id || (target.seat >= 0 && g.seat === target.seat));
    const p = target.player || this.players.get(target.id) || (ghost && this.players.get(ghost.id));
    if (!p && !ghost) return { ok: false, why: '找不到這個人' };
    const kid = p?.id || ghost.id, token = p?.token || [...this.ghosts.entries()].find(([, g]) => g === ghost)?.[0];
    if (kid === hostId) return { ok: false, why: '不能踢自己' };
    this.kicked.add(kid); if (token) this.kicked.add(token);
    const ptok = p?.playerToken || ghost?.playerToken || (target.seat >= 0 ? this.seatAuth[target.seat]?.playerToken : '');
    if (ptok) this.kicked.add(ptok);
    if (p?.seat >= 0) {
      if (this.G.ph === 0) this.G.seats[p.seat] = 0;
      else this.replaceWithAuto(p);
      this.clearSeatAuth(p.seat, ptok);
    } else if (target.seat >= 0) this.clearSeatAuth(target.seat, ptok);
    if (p) this.players.delete(p.id);
    if (token) this.ghosts.delete(token);
    if (ptok) this.ghosts.delete(ptok);
    if (this.host === kid) this.transferHost();
    if (this.G.ph === 0) { this.G.k++; this.clearReady(); }
    this.dirty = true;
    this.markPersist(true);
    return { ok: true, id: kid, token, name: p?.name || ghost?.name, seat: target.seat };
  }
  replaceWithAuto(p) {
    if (p.seat < 0) return;
    const n = [1, 2, 3, 4].find(n => !this.G.seats.includes('ap' + n));
    if (!n) return;
    const id = 'ap' + n;
    this.G.seats[p.seat] = id;
    const g = (p.token && this.ghosts.get(p.token)) || (p.playerToken && this.ghosts.get(p.playerToken));
    if (g) g.bot = id;
    p.seat = -1;
  }
  replaceWithBot(p) { this.replaceWithAuto(p); }
  mindlessSeat(s) {
    const id = this.G.seats[s];
    if (!id) return false;
    if (isAuto(id)) return true;
    const p = this.players.get(id);
    return !!(p && p.gone);
  }
  mindlessPlay(E, s) {
    if (!E) return null;
    if (E.s === 'draw' && E.t === s) return ['draw'];
    if (E.s === 'act' && E.t === s) {
      const tile = E.dr >= 0 && E.h[s].includes(E.dr) ? E.dr : E.h[s][E.h[s].length - 1];
      return tile >= 0 ? ['d', tile] : null;
    }
    return null;
  }
  seatName(id) {
    if (isAuto(id)) return '託管中';
    if (isBot(id)) {
      const seat = this.G.seats.indexOf(id);
      const persona = seat >= 0 ? assignPersonas(this)[seat] : null;
      return persona?.name || ('電腦' + id[3]);
    }
    const p = this.players.get(id);
    if (p?.autoplay) return '代打中';
    return p?.name || [...this.ghosts.values()].find(x => x.id === id)?.name || '';
  }
  autoPlaySeat(s) {
    const id = this.G.seats[s];
    if (!id || isCpu(id)) return false;
    const p = this.players.get(id);
    return !!(p && p.autoplay && !p.gone);
  }
  humanWaiting(s) {
    const id = this.G.seats[s];
    if (!id || isCpu(id) || this.mindlessSeat(s) || this.autoPlaySeat(s)) return false;
    const p = this.players.get(id);
    return !!(p && !p.gone);
  }
  discardLimitMs() { return this.fast ? 800 : (this.G.rule?.s || 12) * 1000; }
  claimLimitMs() { return this.fast ? 250 : Math.min(5, this.G.rule?.s || 12) * 1000 + 600; }
  diceLimitMs() { return this.fast ? 400 : 12000; }
  pickLimitMs() { return this.fast ? 300 : 12000; }
  washLimitMs() { return WASH_LIMIT_MS; }
  armWashDeadline(now = this.t()) {
    if (this.G.ph !== PH.wash) return;
    if (this.washDeadlineAt) return;
    this.washStartedAt = now;
    this.washDeadlineAt = now + this.washLimitMs();
  }
  clearWashDeadline() { this.washStartedAt = 0; this.washDeadlineAt = 0; }
  washTimer(now = this.t()) {
    if (this.G.ph !== PH.wash || !this.washDeadlineAt) return null;
    const totalMs = this.washLimitMs();
    return {
      startedAt: this.washStartedAt,
      deadlineAt: this.washDeadlineAt,
      totalMs,
      remainingMs: Math.max(0, this.washDeadlineAt - now)
    };
  }
  forceWashGather(now = this.t()) {
    if (this.G.ph !== PH.wash || !this.washDeadlineAt || now < this.washDeadlineAt) return false;
    this.advance();
    return this.G.ph !== PH.wash;
  }
  packDecisionTimer(seats, startedAt, totalMs) {
    const list = (seats || []).filter(s => Number.isInteger(s) && s >= 0 && s < 4);
    if (!list.length || !Number.isFinite(startedAt) || !(totalMs > 0)) return null;
    return { seats: list, startedAt, deadlineAt: startedAt + totalMs, totalMs };
  }
  decisionTimer(now = this.t()) {
    const G = this.G, E = this.E;
    if (G.ph === PH.pick) {
      const b = this.picker();
      if (b >= 0 && this.pickT && this.humanWaiting(b)) return this.packDecisionTimer([b], this.pickT, this.pickLimitMs());
      return null;
    }
    if (G.ph === PH.dice) {
      if (!this.rollT && !G.dv && this.askT && this.humanWaiting(G.ds)) return this.packDecisionTimer([G.ds], this.askT, this.diceLimitMs());
      return null;
    }
    if (G.ph !== PH.play || !E || E.r) return null;
    if (E.s === 'act' && this.stepT && this.humanWaiting(E.t)) return this.packDecisionTimer([E.t], this.stepT, this.discardLimitMs());
    if (E.s === 'claim' || E.s === 'rob') {
      const seats = [];
      for (let s = 0; s < 4; s++) {
        if (!this.humanWaiting(s) || E.rs?.[s]) continue;
        try { if (this.X.options(E, s)) seats.push(s); } catch {}
      }
      const key = E.s + ':' + E.l + ':' + E.lf;
      const startedAt = (this.claimKey === key && this.claimT) ? this.claimT : (this.claimT || this.stepT);
      return startedAt ? this.packDecisionTimer(seats, startedAt, this.claimLimitMs()) : null;
    }
    return null;
  }
  voices() {
    const used = new Set();
    const out = ['', '', '', ''];
    for (let s = 0; s < 4; s++) {
      const id = this.G.seats[s];
      if (!id || isCpu(id)) continue;
      const p = this.players.get(id) || [...this.ghosts.values()].find(g => g.id === id);
      const v = cleanVoice(p?.voice);
      if (VOICE_IDS.includes(v)) { out[s] = v; used.add(v); }
    }
    const personas = assignPersonas(this);
    let k = 0;
    for (let s = 0; s < 4; s++) {
      if (out[s]) continue;
      const id = this.G.seats[s];
      if (!id) continue;
      if (personas[s]?.actor) { out[s] = personas[s].actor; used.add(out[s]); continue; }
      while (k < 12 && used.has(VOICE_IDS[k % 6])) k++;
      out[s] = VOICE_IDS[k % 6];
      used.add(out[s]);
      k++;
    }
    return out;
  }
  noteChat() {
    const next = chatPublicSnap(this);
    const prev = this.chatPrev;
    this.chatPrev = next;
    if (!prev) return;
    const diff = diffChatEvents(prev, next, this.flowerRun);
    this.flowerRun = diff.flowerRun;
    if (diff.events.length) this.chatEvents.push(...diff.events);
  }
  drainChatEvents() {
    const ev = this.chatEvents; this.chatEvents = [];
    return ev;
  }
  intent(id, m) {
    const p = this.players.get(id); if (!p || p.gone) return { ok: false, why: '不在桌上' };
    const k = m.k, G = this.G, now = this.t();
    if (this.roomEnded && k !== 'arch' && k !== 'replay' && k !== 'n' && k !== 'endroom') return { ok: false, why: '房間已結束' };
    if (k === 'n') { p.name = nick(m.n); this.dirty = true; return { ok: true }; }
    if (k === 'voice') { p.voice = cleanVoice(m.v); this.dirty = true; return { ok: true }; }
    if (k === 'autoplay') {
      if (p.seat < 0) return { ok: false, why: '還沒入座' };
      p.autoplay = m.on === undefined ? !p.autoplay : !!Number(m.on);
      this.dirty = true; this.forcePush = true; this.forceJson = true; return { ok: true };
    }
    if (k === 'h') return this.setHands(p, m.h);
    if (k === 'au') {
      if (!hot(G.ph) || p.seat < 0) return { ok: false, why: '現在不能代搓' };
      const on = m.on === undefined ? !this.autoStir : !!Number(m.on);
      this.setAutoStir(on, now);
      this.dirty = true;
      return { ok: true };
    }
    if (k === 'fl') {
      if (G.ph !== PH.wash) return { ok: false, why: '現在不能翻牌' };
      const real = this.fog.of(m.id | 0); if (real < 0) return { ok: false, why: '沒有這張牌' };
      if (p.seat >= 0) this.washActs[p.seat] = { action: ACT_FLIP, aid: real, ax: 0, az: 0 };
      else this.sim.flip(real);
      this.dirty = true; return { ok: true };
    }
    if (k === 'sl') {
      if (G.ph !== PH.wash) return { ok: false, why: '現在不能拍桌' };
      if (now - (p.slT || 0) < 500) return { ok: false, why: '拍太快' };
      p.slT = now; const lim = handLim(G.ph);
      const x = num(m.x, -lim, lim), z = num(m.z, -lim, lim);
      if (p.seat >= 0) this.washActs[p.seat] = { action: ACT_SLAP, ax: toQ(x), az: toQ(z), aid: 0 };
      else this.sim.slap(x, z);
      this.dirty = true; return { ok: true };
    }
    if (k === 'wi') {
      if (G.ph !== PH.wash || p.seat < 0) return { ok: false, why: '現在不能洗牌' };
      p.washIn = m;
      if (Array.isArray(m.h)) this.setHands(p, m.h);
      this.dirty = true; return { ok: true };
    }
    if (k === 'pt') {
      const seat = p.seat, w = num(m.w, 0, 3) | 0;
      if (G.ph !== PH.pick || seat !== this.picker() || G.pk.includes(w)) return { ok: false, why: '現在不能抽這張' };
      G.pk[seat] = w; this.pickT = now; this.sim.takeWinds(G.pk); this.dirty = true; return { ok: true };
    }
    if (k === 'ab') {
      if (p.id !== this.host) return { ok: false, why: '只有房主可以新增或移除電腦' };
      if (G.ph !== 0 || p.seat < 0) return { ok: false, why: '現在不能調整電腦' };
      const i = m.i | 0;
      if (i < 0) { const f = G.seats.indexOf(0), n = [1, 2, 3, 4].find(n => !G.seats.includes('bot' + n)); if (f >= 0 && n) G.seats[f] = 'bot' + n; }
      else if (i < 4 && isBot(G.seats[i])) G.seats[i] = 0;
      G.k++; this.clearReady(); this.dirty = true; this.markPersist(true); return { ok: true };
    }
    if (k === 'rd') {
      if (p.seat < 0) return { ok: false, why: '還沒入座' };
      if (!BTN.includes(G.ph)) return { ok: false, why: '現在不能準備' };
      if (m.on === undefined) p.rd = p.rd === G.k ? 0 : G.k;
      else p.rd = Number(m.on) ? G.k : 0;
      this.dirty = true;
      this.referee();
      return { ok: true };
    }
    if (k === 'rule') {
      if (p.id !== this.owner || G.ph !== 0) return { ok: false, why: '只有桌主能改規則' };
      G.rule = cleanRule(m.rule); G.k++; this.clearReady(); this.dirty = true; this.markPersist(true); return { ok: true };
    }
    if (k === 'dh') {
      if (G.ph !== PH.dice || p.seat !== G.ds || this.rollT || G.dv || !Array.isArray(m.v)) return { ok: false, why: '現在不能搖骰' };
      const v = m.v;
      this.diceHold = { x: num(v[0], -13, 13), z: num(v[1], -13, 13), vx: num(v[2], -180, 180), vz: num(v[3], -180, 180), t: num(v[4], 0, 1e9) || now };
      this.sim.holdDice(this.diceHold.x, this.diceHold.z, this.diceHold.vx, this.diceHold.vz, this.diceHold.t);
      G.dc = this.packDice(); this.dirty = true; return { ok: true };
    }
    if (k === 'dice') {
      if (G.ph !== PH.dice || p.seat !== G.ds || this.rollT || !Array.isArray(m.v)) return { ok: false, why: '現在不能擲骰' };
      const v = m.v, c = clampDiceThrow(v[0], v[1], v[2], v[3]);
      this.diceHold = null;
      this.sim.throwDice(c.x, c.z, c.vx, c.vz, num(v[4], 0, 1e9));
      this.rollT = now; this.dirty = true; return { ok: true };
    }
    if (k === 'show') {
      if (G.ph !== PH.end || !this.E?.r || p.seat < 0) return { ok: false, why: '現在不能攤牌' };
      G.sh ||= [0, 0, 0, 0]; if (!G.sh[p.seat]) { G.sh[p.seat] = 1; this.spread(this.E); this.dirty = true; }
      return { ok: true };
    }
    if (k === 'a') return this.command(p, m);
    if (k === 'kick') return this.kick(id, m);
    if (k === 'endroom') return this.hostEndRoom(id);
    if (k === 'arch') return { ok: true, archive: this.archivePayload() };
    if (k === 'replay') return this.replayPayload(m.r | 0);
    return { ok: false, why: '不認識的動作' };
  }
  hostEndRoom(id) {
    if (id !== this.host) return { ok: false, why: '只有房主能結束房間' };
    if (this.roomEnded) return { ok: true };
    this.closeRoom('host');
    return { ok: true };
  }
  namesNow() { return this.G.seats.map(id => this.seatName(id) || ''); }
  beginRoundCapture() {
    const G = this.G, m = G.m || {};
    startRoundCapture(this.hist, {
      i: this.hist.rounds.length + 1,
      now: this.t(),
      names: this.namesNow(),
      wind: (m.q || 0) % 4,
      dealer: m.dl >= 0 ? m.dl : 0,
      lian: m.n || 0,
      hash: this.hash || ''
    });
  }
  captureNow(ph) {
    if (this.roomEnded) return;
    captureKeyframe(this.hist, this.P, ph == null ? this.G.ph : ph, this.t());
  }
  closeRoom(why) {
    if (this.roomEnded) return;
    if (this.hist.live && this.E?.r) {
      finishRound(this.hist, { E: this.E, G: this.G, names: this.namesNow(), kindOf: this.X.kindOf, now: this.t() });
    }
    const scores = this.G.m?.sc || this.hist.scores;
    endRoomHistory(this.hist, why, this.t(), this.namesNow(), scores);
    this.roomEnded = true;
    this.roomEndWhy = why || 'end';
    this.G.roomEnded = 1;
    this.G.histN = this.hist.rounds.length;
    this.dirty = true;
    this.forcePush = true;
    this.forceJson = true;
    this.markPersist(true);
  }
  archivePayload() {
    return publicArchive(this.hist, this.roomEnded);
  }
  replayPayload(roundNo) {
    if (!canRevealRound(this.hist, roundNo, this.roomEnded)) return { ok: false, why: '這一局還沒結束，不能看回放' };
    const rec = this.hist.rounds.find(r => r.i === roundNo);
    return { ok: true, replay: publicReplay(rec), record: rec ? {
      i: rec.i, wind: rec.wind, dealer: rec.dealer, outcome: rec.outcome, winners: rec.winners,
      discarder: rec.discarder, deltas: rec.deltas, scores: rec.scores, names: rec.names
    } : null };
  }
  setHands(p, h) {
    const now = this.t(), dt = Math.max(0.008, (now - (p.lastHT || now)) / 1000), cap = 560 * dt;
    p.lastHT = now;
    const out = [0, 0];
    (Array.isArray(h) ? h : []).slice(0, 2).forEach((x, i) => {
      if (!Array.isArray(x)) { p.lastH[i] = null; return; }
      const lim = handLim(this.G.ph);
      let tx = num(x[0], -lim, lim), tz = num(x[1], -lim, lim);
      const prev = p.lastH[i];
      if (prev) { const dx = tx - prev[0], dz = tz - prev[1], d = Math.hypot(dx, dz); if (d > cap) { tx = prev[0] + dx * cap / d; tz = prev[1] + dz * cap / d; } }
      p.lastH[i] = [tx, tz];
      const mode = x[2] === 1 && this.G.ph === PH.wash ? 1 : 0;
      let id = 0; if (mode) { const real = this.fog.of(x[3] | 0); id = real < 0 ? 0 : real; }
      out[i] = [tx, tz, mode, id];
    });
    p.hands = out; this.dirty = true; return { ok: true };
  }
  command(p, m) {
    const G = this.G, E = this.E, seat = p.seat;
    if (seat < 0) return { ok: false, why: '還沒入座' };
    const a = String(m.a || ''), q = m.q | 0;
    if (a === 'dice') return this.intent(p.id, { k: 'dice', v: m.v });
    if (a === 'dh') return this.intent(p.id, { k: 'dh', v: m.v });
    if (a === 'show') return this.intent(p.id, { k: 'show' });
    if (p.autoplay) return { ok: false, why: '代打中，請先關閉自動代打' };
    if (G.ph !== PH.play || !E) return { ok: false, why: '還沒開始打牌' };
    if (q !== E.q && !(E.s === 'claim' || E.s === 'rob')) return { ok: false, why: '局面已更新' };
    let v = m.v;
    if (a === 'd') {
      let real = this.fog.of(v | 0);
      if (real < 0 && E.h[seat].includes(v | 0)) real = v | 0;
      if (real < 0 || !E.h[seat].includes(real)) return { ok: false, why: '這張不是你的牌' };
      v = real;
    }
    if (a === 'kong') v = num(v, 0, 33) | 0;
    if (a === 'chi') v = num(v, 0, 2) | 0;
    const extra = Array.isArray(m.x) ? m.x : null;
    if (!this.perform(seat, a, a === 'd' || a === 'kong' || a === 'chi' ? v : undefined, extra)) return { ok: false, why: '這個動作不合法或還沒輪到你' };
    return { ok: true };
  }
  clearReady() { for (const p of this.players.values()) p.rd = 0; }
  rdOf(id) {
    if (!id) return 0;
    if (isCpu(id) || this.G.ar?.includes(id)) return this.G.k;
    const p = this.players.get(id); return p && !p.gone ? p.rd : (p?.away ? this.G.k : 0);
  }
  referee() {
    const G = this.G; let ch = false;
    G.seats.forEach((id, i) => {
      if (id && !isCpu(id)) {
        const p = this.players.get(id);
        if (!p || p.gone) {
          if (p?.disc && this.t() - p.disc > this.graceT) { this.replaceWithAuto(p); ch = true; }
        }
      }
    });
    for (const p of this.players.values()) {
      if (p.gone) continue;
      if (!G.seats.includes(p.id) && !(G.ph >= PH.clear && G.ph <= PH.open)) this.seatHuman(p);
    }
    const ids = G.seats.filter(Boolean);
    if ((ids.some(id => !isCpu(id)) || G.ph !== 0) && (G.ph !== 0 || ids.length === 4) && ids.every(id => this.rdOf(id) === G.k)) this.advance();
    else if (ch) this.dirty = true;
  }
  advance() {
    const G = this.G, was = G.ph; if (!BTN.includes(was)) return;
    this.startSim();
    if (was === 0) { G.ph = PH.clear; G.pk = [-1, -1, -1, -1]; G.sr = 0; this.sim.clearTable(); }
    else if (was === PH.seated) { G.ph = PH.turn; this.sim.turnOver(); this.fog.remapAll(); }
    else if (was === 2) { this.stats(); this.endWash(); G.ph = PH.build; this.sim.buildWalls(); this.gathering = true; this.fog.remapAll(); }
    else this.nextHand();
    G.k++; this.clearReady(); this.phase(was); this.dirty = true; this.markPersist(true);
  }
  startSim() { this.simOn = true; }
  setAutoStir(on, now = this.t()) {
    this.autoStir = !!on;
    this.autoT0 = this.autoStir ? now : 0;
    this.washAuto = this.autoMask();
  }
  clearAutoStir() { this.setAutoStir(false, 0); }
  armWashAuto() {
    this.setAutoStir(true, this.t());
    this.dirty = true;
  }
  phase(was) {
    const p = this.G.ph;
    if (hot(p) && was !== p) { this.washT = this.t(); this.idle = {}; this.G.ar = []; this.fog.remapAll(); }
    else if (!hot(p)) { this.G.ar = []; this.clearAutoStir(); }
    if (p === PH.wash && was !== p) { this.armWashDeadline(); this.armWashAuto(); this.beginWash(); }
    else if (p !== PH.wash) this.clearWashDeadline();
    if (p === PH.end && was !== p) this.endT = this.t();
  }
  stats() { if (P5(this.G.ph)) { this.G.st = [0, this.sim.S.hits, 0]; this.G.h = this.sim.S.loud; return; } this.G.st = [Math.round(this.sim.S.secs * 10) / 10, this.sim.S.hits, this.sim.S.flips]; }
  nextHuman(s) { for (let k = 0; k < 4; k++) { const p = (s + k) % 4, id = this.G.seats[p]; if (id && !isCpu(id)) return p; } return s; }
  picker() { const G = this.G; for (let k = 0; k < 4; k++) { const s = ((G.po || 0) + k) % 4; if (G.pk[s] < 0 && G.seats[s]) return s; } return -1; }
  packDice() { return this.sim.dice.map(b => { const t = b.translation(), r = b.rotation(); return [t.x * 50, t.y * 50, t.z * 50, r.x * 999, r.y * 999, r.z * 999, r.w * 999].map(Math.round); }).flat(); }
  parkDice(s, corner) { this.sim.diceAt([0, 1, 2].map(k => { const [x, , z] = corner ? this.X.spot(s, -31 + k * 1.9, 27.6) : this.X.spot(s, (k - 1) * 2, this.X.DICE_PLAY_O); return [x, .8, z]; })); this.G.dc = this.packDice(); }
  askDice(purpose, from) {
    const G = this.G; G.ph = PH.dice; G.dp = purpose; G.df = from; G.ds = from; G.dv = 0; this.rollT = 0; this.diceHold = null; this.askT = this.t(); this.parkDice(G.ds); G.k++; this.dirty = true;
  }
  rolled(v) {
    const G = this.G, sum = v[0] + v[1] + v[2], who = (G.df + sum - 1) % 4;
    if (G.dp === 'pos') { G.po = who; this.sim.diceAt([0, 1, 2].map(k => [k * 2, -20, 0])); G.dc = 0; G.ph = PH.pick; this.pickT = this.t(); this.dirty = true; }
    else if (G.dp === 'boss') { G.m = { dl: who, first: who, n: 0, q: G.m?.q || 0, sc: G.m?.sc || [0, 0, 0, 0] }; this.askDice('open', who); }
    else this.startDeal(who, sum);
  }
  startDeal(side, skip) {
    const G = this.G, P = this.P, { slot } = wallSlots(this.X, P);
    const { E, seq } = this.X.deal(this.X.wallOrder(slot, side, skip), G.m.dl, G.m.n, G.m.q % 4, G.rule), at = {};
    seq.forEach((ids, k) => ids.forEach(i => (at[i] ||= []).push(k)));
    this.E = E; this.goal = {}; this.parkDice(G.m.dl, true); G.ph = PH.deal; G.k++;
    noteDeal(this.hist, E, this.X.kindOf);
    this.captureNow(PH.deal);
    this.spread(E, i => { const a = at[i]; return a ? a[0] * .17 : 0; }, .4);
    this.dealT = this.t() + (this.fast ? 400 : seq.length * 170 + 1100); this.dirty = true; this.phase(PH.dice); this.noteChat(); this.markPersist(true);
  }
  rowOf(E, s) {
    const X = this.X, w = E.r?.w.find(x => x.s === s), show = !!w || (E.r && this.G.sh?.[s]);
    let winId = -1, winFlat = false;
    if (w && !X.isFl(w.id) && (w.f < 0 || E.r.w[0] === w)) { winId = w.id; winFlat = true; }
    return X.layoutRowTuples(E, s, { show, ended: !!E.r, winId, winFlat, sortHand: X.byKind });
  }
  spread(E, wait, d = .28) {
    for (let s = 0; s < 4; s++) {
      const w = E.r?.w.find(x => x.s === s); let k = 0;
      for (const [i, p, q] of this.rowOf(E, s)) {
        const g = p.map(v => v.toFixed(2)) + '|' + q.map(v => v.toFixed(2)); if (this.goal[i] === g) continue; this.goal[i] = g;
        const last = w && i === w.id, drawn = !wait && !w && E.dr === i && (E.s === 'act' || E.s === 'hua');
        const dl = wait ? wait(i) : w ? (last ? 1.75 : .7 + k++ * .05) : 0; if (last) delete this.loose[i];
        const o = i * 7, fromWall = this.X.upY(this.P, i) < -0.55;
        if ((wait && !w) || (fromWall && !w && !last)) {
          // 離牆後保持原本蓋牌朝向滑進牌位，到位再以最短路徑站起，避免半空轉圈
          const qKeep = [this.P[o + 3], this.P[o + 4], this.P[o + 5], this.P[o + 6]];
          const rest = [p[0], p[1], p[2]];
          const flyD = drawn ? .50 : .56;
          this.sim.go(i, rest, qKeep, { t: dl, d: flyD, h: drawn ? 2.7 : 2.5, then2: [{ t: dl + flyD, d: .26, p, q, h: 0.2 }] });
        } else {
          const yNow = this.P[i * 7 + 1], standing = yNow > 1.7 && yNow < 3.45;
          const hop = last ? 7 : drawn ? 2.8 : wait && dl || d > .3 ? 5 : standing ? 0.05 : 1;
          this.sim.go(i, p, q, { t: dl, d: last ? .22 : drawn ? .52 : d, h: hop, then: last ? () => { this.sim.S.hits += 6; this.sim.S.loud = 1; } : undefined });
        }
      }
    }
  }
  changed() {
    this.spread(this.E); this.stepT = this.t(); this.dirty = true;
    const E = this.E;
    if (E && (E.s === 'claim' || E.s === 'rob')) {
      const key = E.s + ':' + E.l + ':' + E.lf;
      if (this.claimKey !== key) { this.claimKey = key; this.claimT = this.stepT; }
    } else this.claimKey = '';
  }
  throwOut(s, i, a) {
    const dir = [Math.sin(s * Math.PI / 2), Math.cos(s * Math.PI / 2)]; let x, z, vx, vz;
    if (a) { x = num(a[0], -16, 16); z = num(a[1], -16, 16); vx = num(a[2], -120, 120) * .55; vz = num(a[3], -120, 120) * .55; }
    else { const u = this.P[i * 7] * dir[1] - this.P[i * 7 + 2] * dir[0], v = 24 + (i % 6) * 7; [x, , z] = this.X.spot(s, num(u * .45, -this.X.WALL_RIVER, this.X.WALL_RIVER), this.X.WALL_RIVER); vx = -dir[0] * v; vz = -dir[1] * v; }
    const yaw = s * Math.PI / 2 + ((i % 7) - 3) * 0.05;
    this.goal[i] = 0; this.sim.go(i, [x, this.X.TH / 2 + .15, z], this.X.qy(yaw), { d: .16, h: 1.5, then: () => { this.sim.toss(i, x, z, yaw, vx, vz); this.loose[i] = this.t(); } });
  }
  discardWalls() {
    if (!this._discardWalls) this._discardWalls = [0, 1, 2, 3].flatMap(s => this.X.wallTilesForSeat(s));
    return this._discardWalls;
  }
  freezeDiscard(i) {
    try {
      const b = this.sim.B[i];
      b.setBodyType(2, true);
      b.setLinvel({ x: 0, y: 0, z: 0 }, true);
      b.setAngvel({ x: 0, y: 0, z: 0 }, true);
    } catch {}
  }
  nudgeDiscard(i, ids, walls) {
    const X = this.X, pose = X.settleDiscardPose(this.P, i, ids, walls, X.WALL_RIVER, X.WALL_RIVER_STAY);
    if (!pose) { this.freezeDiscard(i); return false; }
    this.sim.go(i, pose.p, pose.q, { d: .3, h: 2.2, then: () => this.freezeDiscard(i) });
    const o = i * 7;
    this.P[o] = pose.p[0]; this.P[o + 1] = pose.p[1]; this.P[o + 2] = pose.p[2];
    this.P[o + 3] = pose.q[0]; this.P[o + 4] = pose.q[1]; this.P[o + 5] = pose.q[2]; this.P[o + 6] = pose.q[3];
    return true;
  }
  tidy(now) {
    const E = this.E; if (!E) return;
    const ids = E.d || [], walls = this.discardWalls();
    for (const k of Object.keys(this.loose || {})) {
      const i = +k;
      if (!ids.includes(i)) { delete this.loose[k]; continue; }
      if (now - this.loose[k] < 700 || !this.sim.still(i)) continue;
      delete this.loose[k];
      this.nudgeDiscard(i, ids, walls);
    }
    if (Object.keys(this.loose).length || this.sim.busy()) return;
    for (const i of ids) {
      if (!this.sim.still(i)) continue;
      this.nudgeDiscard(i, ids, walls);
    }
  }
  perform(s, a, v, extra) { const E = this.E; if (!this.X.act(E, s, a, v)) return false; if (a === 'd') this.throwOut(s, v, extra); this.after(); this.markPersist(true); return true; }
  after() { const E = this.E; if (E.s === 'claim' || E.s === 'rob') { const all = [0, 1, 2, 3].every(p => !this.X.options(E, p)); if (!all || Object.keys(E.rs).length) this.X.resolve(E, false); } if (E.r) this.finishHand(); this.changed(); this.noteChat(); }
  finishHand() {
    const G = this.G; if (G.ph !== PH.play) return;
    G.last = { ...G.m }; const m = this.X.settle(G.m, this.E); G.m = m; G.sh = [0, 0, 0, 0]; G.ph = PH.end; G.k++; this.phase(PH.play);
    this.proof = this.wallOrder && this.salt ? { order: this.wallOrder, salt: this.salt, hash: this.hash } : null;
    noteHands(this.hist, this.E);
    this.captureNow(PH.end);
    finishRound(this.hist, { E: this.E, G, names: this.namesNow(), kindOf: this.X.kindOf, now: this.t() });
    G.histN = this.hist.rounds.length;
    this.clearReady();
    this.markPersist(true);
  }
  bloom(now, wait) {
    const G = this.G, E = this.E, ev = this.X.flowerStep(E);
    if (ev?.[0] === 'show') { G.fx = [(G.fx?.[0] || 0) + 1, ev[1], ...ev[2].map(this.X.kindOf)]; this.sim.S.hits += 3; this.sim.S.loud = .7; }
    if (E.r && G.ph === PH.play) this.finishHand(); this.changed(); this.noteChat(); this.markPersist(true);
    this.dealT = now + (this.fast ? 80 : (ev ? (ev[0] === 'show' ? wait + 250 : wait - 150) : 100));
  }
  nextHand() {
    const G = this.G, m = G.m; this.E = null; G.dc = 0; this.sim.diceAt([0, 1, 2].map(k => [k * 2, -20, 0]));
    this.hash = this.salt = this.wallOrder = this.proof = null; this.gathering = false;
    if (m.over) { this.closeRoom('complete'); return; }
    if (m.re) { G.ph = PH.clear; G.pk = [-1, -1, -1, -1]; G.sr = 0; this.sim.clearTable(); } else { G.ph = PH.wash; G.st = [0, 0, 0]; this.sim.topple(); this.fog.remapAll(); this.armWashAuto(); this.beginWash(); }
  }
  readHands(alive) {
    const G = this.G;
    for (const p of this.players.values()) {
      if (p.gone || p.seat < 0) continue;
      if (!hot(G.ph)) continue;
      (Array.isArray(p.hands) ? p.hands : []).slice(0, 2).forEach((h, i) => {
        if (!Array.isArray(h)) return; const k = p.id + i, m = h[2] === 1 && G.ph === PH.wash ? 1 : 0, id = h[3] | 0;
        if (m === 1 && [...this.sim.hands].some(([q, o]) => q !== k && o.m === 1 && o.id === id)) return;
        alive.add(k); let o = this.sim.hands.get(k); if (!o || o.m !== m || o.id !== id) this.sim.hands.set(k, o = { m, id });
        o.tx = h[0]; o.tz = h[1];
      });
    }
    this.hostAuto(this.t(), alive);
    for (const k of this.sim.hands.keys()) if (!alive.has(k)) this.sim.hands.delete(k);
  }
  hostAuto(now, alive) {
    const G = this.G;
    if (!hot(G.ph)) {
      this.bh = null; this.hh = null;
      this.clearAutoStir();
      return;
    }
    const winds = G.ph === PH.stir, bh = {};
    if (this.autoStir) {
      const seed = winds ? washSeed(this.autoT0 || this.washT || now, G.k, 0) : (this.washSeed0 || washSeed(this.autoT0 || this.washT || now, G.k, 0));
      const el = winds ? Math.max(0, (now - (this.autoT0 || now)) / 1000) : (this.washTick || 0) / 60;
      const hs = autoHandsFor(!winds, 0, seed, el);
      hs.forEach((h, i) => {
        const key = 'auto0' + (i ? 'b' : '');
        alive.add(key); let o = this.sim.hands.get(key); if (!o) this.sim.hands.set(key, o = { m: 0, id: 0 });
        o.tx = h[0]; o.tz = h[1];
      });
      bh[0] = hs.length === 1 ? hs[0] : hs;
    }
    this.bh = bh;
    this.hh = this.humanHands();
  }
  humanHands() {
    const hh = {};
    for (let s = 0; s < 4; s++) {
      const id = this.G.seats[s]; if (!id || isCpu(id)) continue;
      const p = this.players.get(id); if (!p || p.gone) continue;
      const hs = (Array.isArray(p.hands) ? p.hands : []).filter(h => Array.isArray(h) && h.length >= 2).map(h => [h[0], h[1], h[2] === 1 ? 1 : 0]);
      if (hs.length) hh[s] = hs.length === 1 ? hs[0] : hs;
    }
    return hh;
  }
  hostPlay(now) {
    const G = this.G, X = this.X;
    const diceWait = this.diceLimitMs(), botDice = this.fast ? 80 : 1950;
    if (G.ph === PH.dice) {
      if (!this.rollT && !G.dv && this.diceHold) {
        const h = this.diceHold; this.sim.holdDice(h.x, h.z, h.vx, h.vz, now); G.dc = this.packDice(); this.dirty = true;
      }
      if (!this.rollT && !G.dv && now - this.askT > (isCpu(G.seats[G.ds]) || this.mindlessSeat(G.ds) || this.autoPlaySeat(G.ds) || !G.seats[G.ds] ? botDice : diceWait)) {
        const [x, , z] = X.spot(G.ds, 0, X.DICE_PLAY_O), a = Math.sin(now * .0037) * .35, c = Math.cos(a), n = Math.sin(a); this.diceHold = null; this.sim.throwDice(x, z, -(x * c - z * n) * 7, -(z * c + x * n) * 7, now); this.rollT = now;
      }
      if (this.rollT && !G.dv) {
        G.dc = this.packDice();
        if (now - this.rollT > 500) { const v = this.sim.readDice(); if (v) { G.dv = v; this.gotT = now; this.dirty = true; } else if (v === 0 || now - this.rollT > 7000) { this.rollT = 0; this.askT = now; this.diceHold = null; this.parkDice(G.ds); G.bad = (G.bad || 0) + 1; this.dirty = true; } }
      }
      if (G.dv && now - this.gotT > (this.fast ? 80 : 3200)) { const v = G.dv; this.rollT = 0; this.rolled(v); }
      return;
    }
    this.tidy(now); const E = this.E; if (!E) return;
    if (G.ph === PH.deal && E.s === 'flower' && !E.r) { if (now < this.dealT || this.sim.busy()) return; this.bloom(now, this.fast ? 80 : 980); return; }
    if (G.ph === PH.deal) { if (now > this.dealT && !this.sim.busy()) { G.ph = PH.play; this.stepT = now; if (E.r) this.finishHand(); this.dirty = true; } return; }
    if (G.ph !== PH.play) return;
    if (E.s === 'hua' && !E.r) { if (now - this.stepT > (this.fast ? 40 : 850)) this.bloom(now, this.fast ? 60 : 910); return; }
    const age = now - this.stepT, robot = s => !G.seats[s] || isCpu(G.seats[s]) || this.players.get(G.seats[s])?.gone || this.autoPlaySeat(s);
    if (E.s === 'draw') {
      // 喊牌窗結束、上一張打出的牌停穩後，停一小拍再從牌頭自動摸牌，讓人看得到牌離牆入手。
      if (age < (this.fast ? 40 : 550)) return;
      if ((this.sim.busy() || Object.keys(this.loose).length) && age < (this.fast ? 120 : 1400)) return;
      this.perform(E.t, 'draw');
    }
    else if (E.s === 'act') {
      if (this.mindlessSeat(E.t)) { if (age > (this.fast ? 40 : 1000)) { const mv = this.mindlessPlay(E, E.t); if (mv) this.perform(E.t, ...mv); } }
      else if (robot(E.t)) { if (age > (this.fast ? 40 : 1300)) this.perform(E.t, ...X.bot(E, E.t)); }
      else if (age > this.discardLimitMs()) this.perform(E.t, 'd', E.dr >= 0 ? E.dr : E.h[E.t].slice().sort(X.byKind).reverse().find(i => X.kOf(i) !== E.nd));
    } else if (E.s === 'claim' || E.s === 'rob') {
      const key = E.s + ':' + E.l + ':' + E.lf;
      if (this.claimKey !== key) { this.claimKey = key; this.claimT = now; }
      const claimAge = now - this.claimT;
      if (claimAge < (this.fast ? 20 : 850)) return; let ch = false;
      for (let s = 0; s < 4; s++) if (robot(s) && !this.mindlessSeat(s)) { const b = X.bot(E, s); if (b) ch = X.act(E, s, ...b) || ch; }
      if (X.resolve(E, claimAge > this.claimLimitMs())) { this.claimKey = ''; if (E.r) this.finishHand(); this.changed(); this.markPersist(true); } else if (ch) this.dirty = true;
    }
  }
  needsSim() {
    const G = this.G, ph = G.ph;
    if (ph === PH.look || ph === PH.done) return false;
    if (hot(ph) || ph === PH.pick) return true;
    if ([PH.clear, PH.turn, PH.build, PH.line, PH.open, PH.seated, PH.stir].includes(ph)) return true;
    if (ph === PH.dice) return true;
    if (ph === PH.deal || ph === PH.end) return true;
    if (ph === PH.play) return this.sim.busy() || Object.keys(this.loose).length > 0 || this.E?.s === 'hua' || this.E?.s === 'draw';
    return false;
  }
  beginWash() {
    this.sim.read(this.P);
    this.wash = makeWashSim();
    this.wash.loadPose(this.P);
    for (let i = 0; i < 144; i++) {
      try {
        const v = this.sim.B[i].linvel();
        this.wash.vx[i] = toQ(v.x); this.wash.vz[i] = toQ(v.z);
      } catch {}
    }
    this.washGen = (this.washGen + 1) | 0;
    this.washSeed0 = washPhysSeed(this.G.k, 0, this.washGen);
    this.washAuto = this.autoMask();
    this.wash.setMeta(this.washSeed0, this.washGen, this.washAuto);
    this.washLock = makeWashLockstep(this.wash);
    this.washAcc = 0; this.washTick = 0;
    this.washActs = [null, null, null, null];
    this.washPrevH = [null, null, null, null];
    this.washHoldV = [[null, null], [null, null], [null, null], [null, null]];
    this.wash.writePose(this.P);
    this.syncWashFace();
    this.washFacePrev.fill(0);
    for (let i = 0; i < 144; i++) this.washFacePrev[i] = this.wash.face[i] > 0 ? 1 : 0;
    this.washStart = this.wash.packSnapshot();
    this.washNeedSnap = true;
    this.washCanon = emptyFrame(this.washAuto, this.washSeed0, this.washGen);
    this.sim.hands.clear();
    if (!this.hist.live) this.beginRoundCapture();
    this.captureNow(PH.wash);
    this.dirty = true;
  }
  endWash() {
    if (!this.wash) return;
    this.wash.writePose(this.P);
    this.sim.load(this.P);
    this.sim.release();
    this.wash = null; this.washLock = null; this.washStart = null; this.washNeedSnap = false;
    this.washFace.fill(-1); this.X.washFace = this.washFace; this.washFacePrev.fill(0);
  }
  autoMask() { return this.autoStir ? 1 : 0; }
  autoFlags() { return [0, 1, 2, 3].map(() => this.autoStir ? 1 : 0); }
  syncWashFace() {
    if (!this.wash) { this.washFace.fill(-1); return; }
    for (let i = 0; i < 144; i++) this.washFace[i] = this.wash.face[i] > 0 ? 1 : -1;
    this.X.washFace = this.washFace;
  }
  washHandsForSeat(s) {
    const id = this.G.seats[s];
    const p = id && this.players.get(id);
    const hs = p && Array.isArray(p.hands) ? p.hands : [];
    const prev = this.washPrevH[s];
    const hold = this.washHoldV[s] || (this.washHoldV[s] = [null, null]);
    const out = [];
    for (let i = 0; i < 2; i++) {
      const h = hs[i];
      if (!Array.isArray(h) || h.length < 2) { hold[i] = null; out.push(0); continue; }
      let vx = 0, vz = 0;
      if (prev && Array.isArray(prev[i])) {
        const dx = h[0] - prev[i][0], dz = h[1] - prev[i][1];
        if (dx || dz) { vx = dx * 60; vz = dz * 60; hold[i] = [vx, vz, 5]; }
        else if (hold[i] && hold[i][2] > 0) { vx = hold[i][0]; vz = hold[i][1]; hold[i][2]--; }
      }
      out.push([h[0], h[1], h[2] === 1 ? 1 : 0, h[3] | 0, vx, vz]);
    }
    this.washPrevH[s] = hs.map(h => Array.isArray(h) ? h.slice() : 0);
    return out;
  }
  buildWashFrame() {
    const hands = [];
    for (let s = 0; s < 4; s++) hands[s] = this.washHandsForSeat(s);
    const seats = frameFromHands(hands, this.washActs);
    this.washActs = [null, null, null, null];
    this.washAuto = this.autoMask();
    return { autoMask: this.washAuto, seed: this.washSeed0, gen: this.washGen, seats };
  }
  stepWash(dt) {
    if (!this.wash) this.beginWash();
    this.washAcc = Math.min(this.washAcc + dt, 0.08);
    let n = 0;
    while (this.washAcc >= 1 / 60 && n < 4) {
      const frame = this.buildWashFrame();
      this.washCanon = frame;
      this.wash.step(frame);
      this.washTick = this.wash.tick;
      this.washAcc -= 1 / 60;
      n++;
    }
    this.wash.writePose(this.P);
    this.syncWashFace();
    this.washSum = this.wash.checksum();
    this.sim.S.secs += n / 60;
    this.sim.S.hits += this.wash.hits; this.wash.hits = 0;
    this.sim.S.flips = this.wash.flips;
    if (n) this.dirty = true;
    if (this.noteWashFaceUps()) this.forcePush = true;
  }
  noteWashFaceUps() {
    if (!this.wash) return false;
    let up = false;
    for (let i = 0; i < 144; i++) {
      const now = this.wash.face[i] > 0 ? 1 : 0;
      if (now && !this.washFacePrev[i]) up = true;
      this.washFacePrev[i] = now;
    }
    return up;
  }
  washReveal() {
    if (!this.wash) return [];
    this.wash.writePose(this.P);
    const rev = [];
    for (let i = 0; i < 144; i++) {
      if (this.wash.face[i] <= 0) continue;
      rev.push([Math.round(this.P[i * 7] * 50) / 50, Math.round(this.P[i * 7 + 2] * 50) / 50, this.X.kindOf(i)]);
    }
    return rev;
  }
  washPublic() {
    if (!this.wash) return null;
    const snap = this.washNeedSnap ? this.washStart : null;
    return {
      tick: this.washTick, seed: this.washSeed0, gen: this.washGen, auto: this.washAuto,
      sum: this.washSum, frame: this.washCanon, start: snap, rev: this.washReveal(),
      check: 0,
      snap: null
    };
  }
  washPoseSnap() {
    if (!this.wash) return null;
    this.wash.writePose(this.P);
    this.syncWashFace();
    const packed = [];
    const ids = new Array(144);
    const fk = new Array(144);
    for (let i = 0; i < 144; i++) {
      const o = i * 7;
      packed.push(Math.round(this.P[o] * 50), Math.round(this.P[o + 2] * 50), this.wash.yaw[i] | 0, this.wash.face[i] > 0 ? 1 : 0);
      ids[i] = this.fog.eph[i];
      fk[i] = this.wash.face[i] > 0 ? this.X.kindOf(i) : -1;
    }
    return {
      t: 'wp', ts: this.t(), tk: this.washTick, seed: this.washSeed0, gen: this.washGen,
      auto: this.washAuto, p: packed, ids, fk, rev: this.washReveal()
    };
  }
  snapWalls() {
    const { slot } = wallSlots(this.X, this.P);
    for (let i = 0; i < 144; i++) {
      const s = slot[i]; if (!s) continue;
      const pose = this.X.wallPose(s.side, s.j, s.up);
      this.P.set([pose.p[0], pose.p[1], pose.p[2], pose.q[0], pose.q[1], pose.q[2], pose.q[3]], i * 7);
    }
  }
  pinStirWindsDown() {
    for (const i of this.X.WINDS) {
      const o = i * 7, yaw = Math.atan2(2 * (this.P[o + 6] * this.P[o + 4] + this.P[o + 3] * this.P[o + 5]), 1 - 2 * (this.P[o + 3] ** 2 + this.P[o + 4] ** 2));
      const q = this.X.qmul(this.X.qy(yaw), this.X.DOWN);
      this.P[o + 1] = this.X.TH / 2;
      this.P[o + 3] = q[0]; this.P[o + 4] = q[1]; this.P[o + 5] = q[2]; this.P[o + 6] = q[3];
    }
  }
  beginStir() {
    this.sim.read(this.P);
    this.pinStirWindsDown();
    this.stir = makeStirSim(this.X.WINDS);
    this.stir.loadPose(this.P);
    this.stirAcc = 0;
    this.stirPrevH = [null, null, null, null];
    this.stirHoldV = [[null, null], [null, null], [null, null], [null, null]];
    this.stir.writePose(this.P);
    this.pinStirWindsDown();
    this.dirty = true;
  }
  endStir() {
    if (!this.stir) return;
    this.stir.writePose(this.P);
    this.sim.load(this.P);
    this.stir = null; this.stirAcc = 0;
    for (const i of this.X.WINDS) this.fog.remap(i);
  }
  stirHandsForSeat(s) {
    const id = this.G.seats[s];
    const p = id && this.players.get(id);
    const hs = p && Array.isArray(p.hands) ? p.hands : [];
    const prev = this.stirPrevH[s];
    const hold = this.stirHoldV[s] || (this.stirHoldV[s] = [null, null]);
    const out = [];
    for (let i = 0; i < 2; i++) {
      const h = hs[i];
      if (!Array.isArray(h) || h.length < 2) { hold[i] = null; out.push(0); continue; }
      let vx = 0, vz = 0;
      if (prev && Array.isArray(prev[i])) {
        const dx = h[0] - prev[i][0], dz = h[1] - prev[i][1];
        if (dx || dz) { vx = dx * 60; vz = dz * 60; hold[i] = [vx, vz, 5]; }
        else if (hold[i] && hold[i][2] > 0) { vx = hold[i][0]; vz = hold[i][1]; hold[i][2]--; }
      }
      out.push([h[0], h[1], 0, 0, vx, vz]);
    }
    const prevOut = this.stirPrevH[s] || (this.stirPrevH[s] = [0, 0]);
    for (let i = 0; i < 2; i++) {
      const h = hs[i];
      if (!Array.isArray(h)) { prevOut[i] = 0; continue; }
      const slot = Array.isArray(prevOut[i]) ? prevOut[i] : (prevOut[i] = [0, 0, 0, 0]);
      slot[0] = h[0]; slot[1] = h[1]; slot[2] = h[2] || 0; slot[3] = h[3] || 0;
    }
    return out;
  }
  stepStir(dt) {
    if (!this.stir) this.beginStir();
    this.stirAcc = Math.min(this.stirAcc + dt, 0.08);
    let n = 0;
    while (this.stirAcc >= 1 / 60 && n < 4) {
      const hands = [];
      for (let s = 0; s < 4; s++) hands[s] = this.stirHandsForSeat(s);
      const seats = frameFromHands(hands, null);
      this.stir.step({ autoMask: this.autoMask(), seed: this.G.k || 1, seats });
      this.stirAcc -= 1 / 60;
      n++;
    }
    this.stir.writePose(this.P);
    this.pinStirWindsDown();
    if (n) this.dirty = true;
  }
  tick(dt = 1 / 60) {
    if (this.timersFrozen) {
      if (this.G.ph !== PH.look && this.G.ph !== PH.done) {
        try { this.sim.read(this.P); } catch {}
      }
      return false;
    }
    const now = this.t(), G = this.G, X = this.X;
    if (this.roomEnded) return false;
    for (const p of this.players.values()) {
      if (p.gone && p.disc) {
        if (!p.away && now - p.disc > this.awayT) p.away = true;
        if (p.seat >= 0 && now - p.disc > this.graceT) this.replaceWithAuto(p);
      }
    }
    if (this.hostGonePastGrace()) this.transferHost();
    this.referee();
    if (G.ph === PH.wash) {
      this.armWashDeadline(now);
      this.forceWashGather(now);
    } else this.clearWashDeadline();
    if (!hot(G.ph)) {
      this.bh = null; this.hh = null;
      this.clearAutoStir();
      if (this.wash && G.ph !== PH.wash) this.endWash();
    } else if (G.ph === PH.wash && !this.wash) this.beginWash();
    else if (G.ph === PH.stir && !this.stir) this.beginStir();
    if (G.ph !== PH.stir && this.stir) this.endStir();
    const simNeed = this.needsSim();
    const live = G.ph !== PH.look && G.ph !== PH.done;
    this.sim.setEdgePush(hot(G.ph));
    if (live) {
      if (G.ph === PH.wash) {
        this.readHands(new Set());
        this.stepWash(this.fast ? Math.max(dt, 1 / 20) : dt);
        this.captureNow(PH.wash);
      } else if (G.ph === PH.stir) {
        this.readHands(new Set());
        this.stepStir(this.fast ? Math.max(dt, 1 / 20) : dt);
      } else if (hot(G.ph) || G.ph === PH.pick || P5(G.ph)) this.readHands(new Set());
      if (P5(G.ph)) this.hostPlay(now);
      const stirNeed = this.fast ? 0.35 : STIR;
      if (G.ph === PH.stir) {
        const windMoving = this.stir && [108, 112, 116, 120].some(i => Math.hypot(this.stir.vx[i], this.stir.vz[i]) > 6 * 4096);
        const handMoving = [...this.sim.hands.values()].some(o => (o.sp || 0) > 8 || Math.hypot((o.tx || 0) - (o.x || o.tx || 0), (o.tz || 0) - (o.z || o.tz || 0)) > 0.15);
        if (windMoving || handMoving || this.fast) G.sr = Math.min(1, G.sr + dt / stirNeed);
        if (G.sr >= 1) { this.endStir(); G.ph = PH.line; this.sim.lineUp(this.nextHuman(0)); this.phase(PH.stir); this.dirty = true; }
      }
      if (G.ph === PH.pick) {
        const b = this.picker();
        if (b >= 0 && now - (this.pickT ||= now) > (isCpu(G.seats[b]) || this.mindlessSeat(b) || this.autoPlaySeat(b) ? (this.fast ? 40 : 1170) : this.pickLimitMs())) {
          this.pickT = now;
          const u = w => this.P[X.WINDS[w] * 7] * Math.cos(b * Math.PI / 2) - this.P[X.WINDS[w] * 7 + 2] * Math.sin(b * Math.PI / 2);
          G.pk[b] = [0, 1, 2, 3].filter(w => !G.pk.includes(w)).sort((x, y) => u(x) - u(y))[0]; this.sim.takeWinds(G.pk); this.dirty = true;
        }
      }
      if (G.ph === PH.pick && G.seats.every((id, i) => !id || G.pk[i] >= 0)) { this.openT ||= now + (this.fast ? 40 : 900); if (now > this.openT) { G.ph = PH.open; this.sim.openWinds(G.pk); this.dirty = true; } } else this.openT = 0;
      if (G.ph !== PH.look && G.ph !== PH.done) {
        const steps = this.fast ? 3 : 1;
        let done = false;
        this.sim.setTimestep(this.fast ? 1 / 40 : dt);
        if (G.ph !== PH.wash && G.ph !== PH.stir && (simNeed || this.sim.busy())) for (let s = 0; s < steps; s++) done = this.sim.step(this.fast ? 1 / 20 : dt) || done;
        if (done) {
          if (G.ph === PH.turn) { this.sim.read(this.P); this.nb = X.neighbours(this.P); G.ph = PH.wash; G.k++; this.sim.release(); this.fog.remapAll(); this.phase(PH.turn); }
          else if (G.ph === PH.build) {
            this.sim.read(this.P); this.snapWalls(); this.sim.load(this.P); this.sim.table(); this.goal = {}; this.loose = {}; this.gathering = false;
            const { order } = wallSlots(X, this.P); this.wallOrder = order; const c = commitWall(order); this.hash = c.hash; this.salt = c.salt; this.proof = null;
            noteWall(this.hist, this.hash); this.captureNow(PH.build);
            this.fog.remapAll(); this.markPersist(true);
            if (G.m && !G.m.re) this.askDice('open', G.m.dl); else this.askDice('boss', 0);
          } else if (G.ph === PH.clear) { G.ph = PH.stir; this.washT = now; this.idle = {}; G.st = [0, 0, 0]; this.sim.release(X.WINDS); this.beginStir(); this.fog.remapAll(); }
          else if (G.ph === PH.line) { this.sim.table(); this.askDice('pos', this.nextHuman(0)); }
          else if (G.ph === PH.open) {
            const n = [0, 0, 0, 0]; G.pk.forEach((w, i) => { if (w >= 0 && G.seats[i]) n[w] = G.seats[i]; });
            for (const p of this.players.values()) { const ns = n.indexOf(p.id); p.seat = ns; }
            this.remapSeatAuth(G.pk);
            for (const g of this.ghosts.values()) { const ns = n.indexOf(g.id); if (ns >= 0) g.seat = ns; }
            if (G.m) { const c = [0, 0, 0, 0]; G.pk.forEach((w, i) => { if (w >= 0) c[w] = G.m.sc[i]; }); G.m = { ...G.m, sc: c, dl: -1 }; }
            G.seats = n; G.ph = PH.seated; G.k++; this.sim.seatWinds(G.pk); this.clearReady(); this.markPersist(true);
          }
          if (G.ph === PH.wash) { G.st = [0, 0, 0]; }
          this.dirty = true;
        }
        if (G.ph === PH.wash && this.wash) { this.wash.writePose(this.P); this.syncWashFace(); }
        else if (G.ph === PH.stir && this.stir) { this.stir.writePose(this.P); this.pinStirWindsDown(); }
        else this.sim.read(this.P);
        if (G.ph === PH.build || G.ph === PH.dice || G.ph === PH.deal) this.captureNow(G.ph);
        if (G.ph === PH.deal && this.E && this.E.s !== 'flower') noteHands(this.hist, this.E);
        if (hot(G.ph) || P5(G.ph)) { this.stats(); G.h = this.sim.S.loud; this.sim.S.loud *= .5; }
      }
    }
    if (this.humanCount() === 0 && this.ghosts.size === 0 && G.ph !== 0) { /* keep until humans gone handled by server */ }
    return simNeed;
  }
  sharedFog() {
    const X = this.X, G = this.G, hands = [];
    if (hot(G.ph)) {
      for (const q of this.players.values()) if (!q.gone && Array.isArray(q.hands)) q.hands.forEach(h => { if (Array.isArray(h)) hands.push(h); });
      if (this.bh) for (const s in this.bh) hands.push(this.bh[s]);
    }
    const faces = G.ph === PH.wash ? this.washFace : null;
    this.fog.faceHold ||= new Uint8Array(144);
    const hide = hot(G.ph) ? occluded(this.P, hands, 8.2, faces, this.fog.faceHold) : new Uint8Array(144);
    // 搓風時手掌幾乎一直蓋住四張風牌。若依洗牌規則藏座標，客戶端收不到位移，畫面會凍住再瞬移。
    // 風牌身份本來就不下發，搓風期間改為持續傳送位置；離開搓風時再換代號，避免把軌跡帶到抽位。
    if (G.ph === PH.stir) hide.fill(0);
    for (let i = 0; i < 144; i++) {
      const up = isFaceUpTile(this.P, i, faces, this.fog.faceHold);
      this.fog.faceHold[i] = up ? 1 : 0;
      if (up) hide[i] = 0; // 正面朝上：不停代搓、不切手掌都不藏牌、不換代號
      if (hide[i] && !this.fog.occ[i]) this.fog.occ[i] = 1;
      else if (!hide[i] && this.fog.occ[i]) { this.fog.occ[i] = 0; if (!up) this.fog.remap(i); }
    }
    return hide;
  }
  poseStreaming() { return poseStreaming(this.G.ph) && this.needsSim(); }
  prepareFog() { this._hide = this.sharedFog(); return this._hide; }
  fogHide() { return this._hide || this.prepareFog(); }
  rememberPose(i, P) {
    const o = i * 7, b = i * 7;
    this.poseQ[b] = qPos(P[o]); this.poseQ[b + 1] = qPos(P[o + 1]); this.poseQ[b + 2] = qPos(P[o + 2]);
    this.poseQ[b + 3] = qQuat(P[o + 3]); this.poseQ[b + 4] = qQuat(P[o + 4]); this.poseQ[b + 5] = qQuat(P[o + 5]); this.poseQ[b + 6] = qQuat(P[o + 6]);
    this.poseHas[i] = 1;
  }
  fillSlot(rec, i, vis, hide, gather) {
    rec.id = this.fog.eph[i]; rec.o = hide[i] ? 1 : 0; rec.g = gather ? 1 : 0;
    rec.k = vis.has(i) ? vis.get(i) : undefined;
    const faceUp = this.G.ph === PH.wash ? this.washFace[i] > 0 : this.G.ph === PH.deal ? this.X.upY(this.P, i) > 0.72 : this.X.upY(this.P, i) > -0.25;
    if (faceUp) rec.o = 0;
    if (gather || (hide[i] && !faceUp)) rec.p = null;
    else { const o = i * 7, p = rec.p && rec.p.length === 7 ? rec.p : (rec.p = [0, 0, 0, 0, 0, 0, 1]); p[0] = this.P[o]; p[1] = this.P[o + 1]; p[2] = this.P[o + 2]; p[3] = this.P[o + 3]; p[4] = this.P[o + 4]; p[5] = this.P[o + 5]; p[6] = this.P[o + 6]; }
    return rec;
  }
  needKeyframe(hide, gather) {
    if (this.posePh !== this.G.ph || this.poseGather !== (gather ? 1 : 0)) return true;
    if (this.t() - this.poseKeyAt > 900) return true;
    for (let s = 0; s < 144; s++) if (this.poseIds[s] !== this.fog.eph[this.poseOrder[s]]) return true;
    return false;
  }
  binaryPose(playerId, hide, gather, key) {
    const X = this.X, G = this.G, p = this.players.get(playerId);
    const seat = p ? G.seats.indexOf(playerId) : -1;
    const vis = visibleKinds(X, G, this.E, this.P, seat);
    const flags = gather ? 1 : 0;
    const kinds = this.poseKinds.get(playerId) || new Int16Array(144).fill(-1);
    if (key) {
      for (let s = 0; s < 144; s++) this.fillSlot(this.poseSlots[s], this.poseOrder[s], vis, hide, gather);
      for (let i = 0; i < 144; i++) kinds[i] = vis.has(i) ? vis.get(i) : -1;
      this.poseKinds.set(playerId, kinds);
      return encodeKeyframe(this.poseSlots, this.poseSeq, G.ph, flags, this.poseBuf.key);
    }
    let n = 0;
    for (let s = 0; s < 144; s++) {
      const i = this.poseOrder[s];
      const kind = vis.has(i) ? vis.get(i) : -1;
      const faceUp = G.ph === PH.wash ? this.washFace[i] > 0 : X.upY(this.P, i) > -0.25;
      const hideNow = hide[i] && !faceUp ? 1 : 0;
      const moved = !gather && !hideNow && (!this.poseHas[i] || poseMoved(this.P, i, this.poseQ));
      if (!moved && kinds[i] === kind && this.poseHide[i] === hideNow) continue;
      const rec = this.poseDelta[n++];
      rec.slot = s; rec.o = hideNow; rec.g = gather ? 1 : 0; rec.k = kind >= 0 ? kind : undefined;
      rec.c = (!faceUp && kind < 0 && kinds[i] >= 0) ? 1 : 0; // 正面朝上絕不送清除牌面
      if (!gather && !hideNow) {
        const o = i * 7, q = rec.p || (rec.p = [0, 0, 0, 0, 0, 0, 1]);
        q[0] = this.P[o]; q[1] = this.P[o + 1]; q[2] = this.P[o + 2]; q[3] = this.P[o + 3]; q[4] = this.P[o + 4]; q[5] = this.P[o + 5]; q[6] = this.P[o + 6];
      } else rec.p = null;
      kinds[i] = kind;
    }
    this.poseKinds.set(playerId, kinds);
    return encodeDelta(this.poseDelta, this.poseSeq, G.ph, flags, this.poseBuf.delta, n);
  }
  binaryPoses() {
    const hide = this.fogHide();
    const gather = this.gathering || this.G.ph === PH.build;
    const key = this.needKeyframe(hide, gather);
    if (key) {
      const order = shuffleOrder();
      for (let s = 0; s < 144; s++) { const i = order[s]; this.poseOrder[s] = i; this.poseIds[s] = this.fog.eph[i]; }
      this.posePh = this.G.ph; this.poseGather = gather ? 1 : 0; this.poseKeyAt = this.t();
    }
    this.poseSeq = (this.poseSeq + 1) & 65535;
    const out = new Map();
    const copies = [];
    for (const p of this.players.values()) {
      if (p.gone || !p.ws) continue;
      const need = key || !this.poseReady.has(p.id);
      const raw = this.binaryPose(p.id, hide, gather, need);
      if (need) this.poseReady.add(p.id);
      copies.push(raw.slice());
      out.set(p.id, copies[copies.length - 1]);
    }
    if (!gather) for (let i = 0; i < 144; i++) { if (hide[i]) this.poseHas[i] = 0; else this.rememberPose(i, this.P); }
    else this.poseHas.fill(0);
    this.poseHide.set(hide);
    return out;
  }
  snapshot(playerId, hide, lite) {
    const X = this.X, G = this.G, p = this.players.get(playerId);
    const seat = p ? G.seats.indexOf(playerId) : -1;
    const vis = visibleKinds(X, G, this.E, this.P, seat);
    hide = hide || this._hide || this.sharedFog();
    for (let i = 0; i < 144; i++) {
      if (X.upY(this.P, i) < -0.4 && vis.has(i) === false && this.fog.wasUp?.[i]) this.fog.remap(i);
    }
    this.fog.wasUp ||= new Uint8Array(144);
    for (let i = 0; i < 144; i++) this.fog.wasUp[i] = X.upY(this.P, i) > -0.25 ? 1 : 0;
    const tiles = lite ? undefined : packTiles(this.fog, this.P, vis, hide, this.gathering || G.ph === PH.build);
    const hostSeat = this.G.seats.indexOf(this.host);
    const au = this.G.seats.map((_, s) => this.autoPlaySeat(s) ? 1 : 0);
    const g = filterGame(X, { ...G, seats: G.seats, names: this.G.seats.map(id => this.seatName(id)), ready: this.G.seats.map(id => this.rdOf(id) === G.k), owner: this.host, host: this.host, hostSeat, ap: this.G.seats.map((_, s) => this.mindlessSeat(s) ? 1 : 0), au, autoPlay: au, daida: au, voices: this.voices(), personas: assignPersonas(this).map(p => p ? p.name : ''), as: this.autoFlags(), autoT0: this.autoStir ? this.autoT0 : 0 }, this.E, seat, this.fog);
    const viewE = g.view;
    delete g.view;
    const view = (G.ph === PH.stir || G.ph === PH.line || G.ph === PH.pick) ? { windIds: X.WINDS.map(i => this.fog.eph[i]) } : viewE;
    return {
      t: 'st', code: this.code, me: playerId, seat, g, view, tiles,
      host: this.host, hostId: this.host, hostSeat, isHost: playerId === this.host,
      dice: G.dc || 0, hash: this.hash, proof: G.ph === PH.end || G.ph === PH.look ? this.proof : null,
      bh: hot(G.ph) ? this.bh : null, hh: hot(G.ph) ? (this.hh || this.humanHands()) : null, sim: this.needsSim(), bin: lite ? 1 : 0,
      wash: G.ph === PH.wash ? this.washPublic() : null,
      washTimer: this.washTimer(),
      decisionTimer: this.decisionTimer(),
      serverNow: this.t(),
      hist: publicHistMeta(this.hist, this.roomEnded),
      roomEnded: this.roomEnded ? 1 : 0,
      playerToken: p?.playerToken || '',
      ended: this.roomEnded ? 1 : 0
    };
  }
  snapshots(lite) {
    const hide = this._hide || this.prepareFog();
    const out = new Map();
    for (const p of this.players.values()) {
      if (p.gone || !p.ws) continue;
      out.set(p.id, this.snapshot(p.id, hide, lite));
    }
    return out;
  }
  lobbyInfo() {
    const ids = this.G.seats.filter(Boolean);
    const owner = this.players.get(this.host);
    return { c: String(this.code).replace(/^table-/, ''), n: owner?.name || '牌桌', q: ids.length, p: this.G.ph > 0 ? 1 : 0 };
  }
  empty() { return this.humanCount() === 0 && [...this.players.values()].every(p => p.gone) && this.ghosts.size === 0; }
  archiveExpired(now = Date.now(), ttl = 45 * 60 * 1000) {
    return this.roomEnded && this.hist.endedAt && now - this.hist.endedAt > ttl;
  }
  closeIfDeserted() {
    if (this.roomEnded) {
      const humans = [...this.players.values()].filter(p => !p.gone);
      return humans.length === 0;
    }
    const humans = [...this.players.values()].filter(p => !p.gone);
    const pending = [...this.ghosts.values()];
    if (this.timersFrozen && (pending.length || this.seatAuth.some(Boolean))) return false;
    if (humans.length === 0 && pending.length === 0) return true;
    if (humans.length === 0 && pending.every(g => {
      const p = this.players.get(g.id); return !p || (p.disc && this.t() - p.disc > this.graceT + 5000);
    }) && this.G.ph === 0) return true;
    if (humans.length === 0 && this.lastActiveAt && this.now() - this.lastActiveAt > 24 * 60 * 60 * 1000) return true;
    return false;
  }
  exportState() {
    const players = [...this.players.values()].map(p => ({
      id: p.id, token: p.token, playerToken: p.playerToken || '', name: p.name, seat: p.seat,
      away: !!p.away, gone: !!p.gone, rd: p.rd || 0, disc: p.disc || 0, ord: p.ord || 0,
      voice: p.voice, autoplay: !!p.autoplay, memoryId: p.memoryId || '', memoryEnabled: p.memoryEnabled !== false
    }));
    const ghosts = [...this.ghosts.entries()].map(([tok, g]) => [tok, { ...g }]);
    return {
      v: 1,
      code: this.code,
      savedAt: this.now(),
      lastActiveAt: this.lastActiveAt || this.now(),
      ended: !!this.roomEnded,
      roomEnded: !!this.roomEnded,
      roomEndWhy: this.roomEndWhy || '',
      G: this.G,
      E: this.E,
      P: Array.from(this.P),
      players, ghosts,
      seatAuth: this.seatAuth,
      host: this.host,
      ord: this.ord,
      kicked: [...this.kicked],
      hash: this.hash, salt: this.salt, wallOrder: this.wallOrder, proof: this.proof,
      gathering: !!this.gathering,
      timers: {
        washT: this.washT, rollT: this.rollT, askT: this.askT, gotT: this.gotT, dealT: this.dealT,
        stepT: this.stepT, pickT: this.pickT, openT: this.openT, claimT: this.claimT, claimKey: this.claimKey,
        autoT0: this.autoT0, endT: this.endT || 0, autoStir: !!this.autoStir
      },
      washFace: Array.from(this.washFace || []),
      goal: this.goal, loose: this.loose,
      hist: serializeHistory(this.hist)
    };
  }
  applySnapshot(data) {
    if (!data || typeof data !== 'object') return false;
    this.G = data.G || this.G;
    this.E = data.E || null;
    if (this.E && !Array.isArray(this.E.dw)) this.E.dw = (this.E.d || []).map(() => 0);
    if (Array.isArray(data.P) && data.P.length === this.P.length) this.P.set(data.P);
    this.host = data.host || null;
    this.ord = data.ord || 0;
    this.kicked = new Set(data.kicked || []);
    this.seatAuth = Array.isArray(data.seatAuth) ? data.seatAuth.slice(0, 4) : [null, null, null, null];
    while (this.seatAuth.length < 4) this.seatAuth.push(null);
    this.hash = data.hash || null; this.salt = data.salt || null; this.wallOrder = data.wallOrder || null; this.proof = data.proof || null;
    this.gathering = !!data.gathering;
    this.goal = data.goal || {}; this.loose = data.loose || {};
    const tm = data.timers || {};
    this.washT = tm.washT || 0; this.rollT = tm.rollT || 0; this.askT = tm.askT || 0; this.gotT = tm.gotT || 0;
    this.dealT = tm.dealT || 0; this.stepT = tm.stepT || 0; this.pickT = tm.pickT || 0; this.openT = tm.openT || 0;
    this.claimT = tm.claimT || 0; this.claimKey = tm.claimKey || ''; this.autoT0 = tm.autoT0 || 0; this.endT = tm.endT || 0;
    this.autoStir = !!tm.autoStir;
    if (Array.isArray(data.washFace) && data.washFace.length === 144) this.washFace.set(data.washFace);
    this.hist = restoreHistory(data.hist, makeHistory);
    this.roomEnded = !!data.roomEnded; this.roomEndWhy = data.roomEndWhy || '';
    this.lastActiveAt = data.lastActiveAt || data.savedAt || this.now();
    this.players = new Map();
    this.ghosts = new Map();
    const now = this.t();
    for (const raw of data.players || []) {
      const p = {
        id: raw.id, token: raw.token, playerToken: raw.playerToken || '', name: raw.name, seat: raw.seat,
        away: true, gone: true, rd: raw.rd || 0, hands: [0, 0], fl: [0, 0], sl: [0, 0, 0], pt: [0, 0], ab: [0, -1], act: [0],
        lastH: [null, null], lastHT: now, disc: raw.disc || now, ws: null, ord: raw.ord || 0, voice: raw.voice,
        autoplay: false, memoryId: raw.memoryId || '', memoryEnabled: raw.memoryEnabled !== false
      };
      this.players.set(p.id, p);
    }
    for (const [tok, g] of data.ghosts || []) this.ghosts.set(tok, { ...g });
    for (let s = 0; s < 4; s++) {
      const auth = this.seatAuth[s];
      if (!auth?.playerToken) continue;
      if (this.kicked.has(auth.playerToken)) continue;
      const id = this.G.seats[s];
      let p = [...this.players.values()].find(x => x.playerToken && tokensEqual(x.playerToken, auth.playerToken))
        || (id && !isCpu(id) ? this.players.get(id) : null);
      if (!p) {
        p = {
          id: auth.id || ('ghost' + s), token: auth.token || auth.playerToken, playerToken: auth.playerToken,
          name: auth.name || '牌友', seat: s, away: true, gone: true, rd: 0, hands: [0, 0], fl: [0, 0], sl: [0, 0, 0],
          pt: [0, 0], ab: [0, -1], act: [0], lastH: [null, null], lastHT: now, disc: now, ws: null, ord: auth.ord || ++this.ord,
          voice: auth.voice, autoplay: false, memoryId: '', memoryEnabled: true
        };
        this.players.set(p.id, p);
      }
      p.gone = true; p.away = true; p.ws = null; p.disc = p.disc || now; p.playerToken = auth.playerToken;
      if (p.seat !== s) p.seat = isAuto(this.G.seats[s]) ? -1 : s;
      this.rememberGhost(p);
      if (this.G.ph !== 0 && !isCpu(this.G.seats[s]) && this.G.seats[s]) this.replaceWithAuto(p);
    }
    try { this.sim.load(this.P); } catch {}
    const ph = this.G.ph;
    if (ph === PH.wash) this.beginWash();
    else if (ph === PH.stir) this.beginStir();
    else if (ph === PH.play || ph === PH.deal || ph === PH.end) {
      try { this.sim.table(this.E?.d || []); } catch {}
    } else {
      try { this.sim.release(); } catch {}
    }
    try { this.sim.read(this.P); } catch {}
    this.fog.remapAll();
    this.freezeTimers(data.savedAt || this.now());
    this.dirty = true; this.forcePush = true; this.forceJson = true;
    this.persistKey = false; this.persistSoft = false;
    return true;
  }
}

export function restoreTable(X, data, opts = {}) {
  const tb = new Table(X, data.code, opts);
  tb.applySnapshot(data);
  return tb;
}

export { isBot, isAuto, isCpu, nick, synthId };
