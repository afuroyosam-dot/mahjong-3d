/* 真人語音：同桌最多四家的 WebRTC mesh。任一方加軌道都要能重新協商。 */
const DEFAULT_ICE = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' }
];

export function serializeSdp(desc) {
  if (!desc) return null;
  const type = desc.type || '';
  const sdp = desc.sdp || '';
  if (!type || !sdp) return null;
  return { type, sdp };
}

export function serializeCandidate(c) {
  if (!c) return null;
  if (typeof c.toJSON === 'function') {
    try {
      const j = c.toJSON();
      if (j && (j.candidate || j.candidate === '')) return j;
    } catch {}
  }
  return {
    candidate: c.candidate,
    sdpMid: c.sdpMid ?? null,
    sdpMLineIndex: c.sdpMLineIndex ?? null,
    usernameFragment: c.usernameFragment ?? null
  };
}

export function makeVoiceChat(opts = {}) {
  const send = opts.send || (() => {});
  const onRemoteLevel = opts.onRemoteLevel || (() => {});
  const onStatus = opts.onStatus || (() => {});
  const peers = new Map();
  let ice = DEFAULT_ICE.slice();
  let iceReady = null;
  let hasTurn = false;
  let localStream = null;
  let mySeat = -1;
  let chatVol = 1;
  const audioHost = typeof document !== 'undefined' ? document.createElement('div') : null;
  if (audioHost) {
    audioHost.id = 'rtc-audio';
    audioHost.setAttribute('aria-hidden', 'true');
    document.body.appendChild(audioHost);
  }

  async function loadIce() {
    try {
      const r = await fetch('/api/rtc-config');
      if (r.ok) {
        const j = await r.json();
        if (Array.isArray(j?.iceServers) && j.iceServers.length) ice = j.iceServers;
        hasTurn = !!j?.hasTurn || ice.some(s => {
          const urls = [].concat(s?.urls || s?.url || []);
          return urls.some(u => /^turns?:/i.test(String(u)));
        });
      }
    } catch {}
    return ice;
  }

  function ensureIce() {
    if (!iceReady) iceReady = loadIce();
    return iceReady;
  }

  function setVolume(v) {
    chatVol = Math.max(0, Math.min(1, v));
    for (const p of peers.values()) {
      if (p.audio) p.audio.volume = p.playSrc ? 0 : chatVol;
      if (p.playGain) try { p.playGain.gain.value = chatVol; } catch {}
    }
  }

  function closePeer(seat) {
    const p = peers.get(seat);
    if (!p) return;
    try { p.pc.close(); } catch {}
    try { p.audio?.remove(); } catch {}
    try { p.src?.disconnect(); p.an?.disconnect(); p.playSrc?.disconnect(); p.playGain?.disconnect(); } catch {}
    if (p.raf) cancelAnimationFrame(p.raf);
    peers.delete(seat);
    onRemoteLevel(seat, 0);
  }

  function closeAll() {
    for (const seat of [...peers.keys()]) closePeer(seat);
  }

  function meter(seat, stream) {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ac = opts.getAudioContext?.() || new Ctx();
      const src = ac.createMediaStreamSource(stream);
      const an = ac.createAnalyser();
      an.fftSize = 512;
      src.connect(an);
      const data = new Uint8Array(an.frequencyBinCount);
      const tick = () => {
        const p = peers.get(seat);
        if (!p || p.an !== an) return;
        an.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) { const v = (data[i] - 128) / 128; sum += v * v; }
        onRemoteLevel(seat, Math.sqrt(sum / data.length));
        p.raf = requestAnimationFrame(tick);
      };
      const slot = peers.get(seat);
      if (slot) { slot.src = src; slot.an = an; }
      tick();
    } catch {}
  }

  function playRemoteThroughContext(slot, stream) {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ac = opts.getAudioContext?.() || (Ctx ? new Ctx() : null);
      if (!ac) return false;
      if (ac.state === 'suspended' || ac.state === 'interrupted') try { ac.resume?.(); } catch {}
      if (ac.state !== 'running') return false;
      try { slot.playSrc?.disconnect(); slot.playGain?.disconnect(); } catch {}
      const src = ac.createMediaStreamSource(stream);
      const gain = ac.createGain();
      gain.gain.value = chatVol;
      src.connect(gain).connect(ac.destination);
      slot.playSrc = src;
      slot.playGain = gain;
      return true;
    } catch {
      return false;
    }
  }

  function playHtmlAudio(slot) {
    const audio = slot?.audio;
    if (!audio) return;
    audio.muted = !!slot.playSrc;
    audio.volume = slot.playSrc ? 0 : chatVol;
    const pending = audio.play?.();
    if (pending && typeof pending.catch === 'function') {
      pending.catch(() => { slot.needsPlay = true; });
    }
  }

  function attachRemote(seat, stream) {
    const p = peers.get(seat); if (!p) return;
    p.stream = stream;
    let audio = p.audio;
    if (!audio) {
      audio = document.createElement('audio');
      audio.autoplay = true;
      audio.playsInline = true;
      audio.setAttribute('playsinline', '');
      audio.setAttribute('webkit-playsinline', '');
      audioHost?.appendChild(audio);
      p.audio = audio;
    }
    audio.srcObject = stream;
    const viaCtx = playRemoteThroughContext(p, stream);
    audio.muted = !!viaCtx;
    audio.volume = viaCtx ? 0 : chatVol;
    playHtmlAudio(p);
    meter(seat, stream);
  }

  function unlockRemoteAudio() {
    const ac = opts.getAudioContext?.();
    if (ac && (ac.state === 'suspended' || ac.state === 'interrupted')) try { ac.resume?.(); } catch {}
    for (const slot of peers.values()) {
      if (slot.stream && (!slot.playSrc || ac?.state === 'running')) {
        const viaCtx = playRemoteThroughContext(slot, slot.stream);
        if (slot.audio) {
          slot.audio.muted = !!viaCtx;
          slot.audio.volume = viaCtx ? 0 : chatVol;
        }
      }
      playHtmlAudio(slot);
      slot.needsPlay = false;
    }
  }

  async function offerTo(seat, slot, extra) {
    const pc = slot.pc;
    slot.makingOffer = true;
    try {
      await pc.setLocalDescription(await pc.createOffer(extra || undefined));
      send({ t: 'rtc_offer', toSeat: seat, sdp: serializeSdp(pc.localDescription) });
    } finally {
      slot.makingOffer = false;
    }
  }

  async function restartPeer(seat, slot) {
    if (!slot || slot.restarting) return;
    slot.restarting = true;
    onStatus('語音連線不穩，正在重試…');
    try {
      slot.pc.restartIce?.();
      if (mySeat >= 0 && slot.pc.signalingState === 'stable') await offerTo(seat, slot, { iceRestart: true });
    } catch {
      closePeer(seat);
      onStatus(hasTurn ? '語音連線失敗，請關掉麥克風再開一次。' : '語音連線失敗。行動網路通常需要 TURN 中繼，請稍後再試或改用 Wi-Fi。');
    } finally {
      slot.restarting = false;
    }
  }

  function ensurePc(seat) {
    if (peers.has(seat)) return peers.get(seat);
    const pc = new RTCPeerConnection({ iceServers: ice });
    const slot = {
      pc, makingOffer: false, ignoreOffer: false, polite: mySeat > seat,
      audio: null, pendingIce: [], playSrc: null, playGain: null, stream: null,
      needsPlay: false, restarting: false, raf: 0
    };
    peers.set(seat, slot);
    if (localStream) for (const tr of localStream.getTracks()) pc.addTrack(tr, localStream);
    pc.onicecandidate = e => {
      if (e.candidate) send({ t: 'rtc_ice', toSeat: seat, candidate: serializeCandidate(e.candidate) });
    };
    pc.ontrack = e => attachRemote(seat, e.streams[0] || new MediaStream([e.track]));
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') restartPeer(seat, slot);
      if (pc.connectionState === 'closed') closePeer(seat);
    };
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'failed') restartPeer(seat, slot);
    };
    pc.onnegotiationneeded = async () => {
      if (mySeat < 0) return;
      try { await offerTo(seat, slot); } catch {}
    };
    return slot;
  }

  async function flushIce(slot) {
    const q = slot.pendingIce.splice(0);
    for (const c of q) { try { await slot.pc.addIceCandidate(c); } catch {} }
  }

  async function onSignal(msg) {
    if (!msg) return;
    await ensureIce();
    if (msg.t === 'rtc_drop') { closePeer(msg.seat); return; }
    if (msg.t === 'rtc_peers') {
      const live = new Set((msg.seats || []).filter(s => s.human && s.seat !== mySeat).map(s => s.seat));
      for (const seat of [...peers.keys()]) if (!live.has(seat)) closePeer(seat);
      if (localStream) for (const seat of live) ensurePc(seat);
      return;
    }
    const from = msg.fromSeat;
    if (from == null || from === mySeat) return;
    const slot = ensurePc(from);
    const pc = slot.pc;
    try {
      if (msg.t === 'rtc_offer') {
        const collision = slot.makingOffer || pc.signalingState !== 'stable';
        slot.ignoreOffer = !slot.polite && collision;
        if (slot.ignoreOffer) return;
        if (collision) await pc.setLocalDescription({ type: 'rollback' });
        await pc.setRemoteDescription(msg.sdp);
        await flushIce(slot);
        await pc.setLocalDescription(await pc.createAnswer());
        send({ t: 'rtc_answer', toSeat: from, sdp: serializeSdp(pc.localDescription) });
      } else if (msg.t === 'rtc_answer') {
        if (pc.signalingState === 'have-local-offer') {
          await pc.setRemoteDescription(msg.sdp);
          await flushIce(slot);
        }
      } else if (msg.t === 'rtc_ice' && msg.candidate) {
        if (!pc.remoteDescription) slot.pendingIce.push(msg.candidate);
        else await pc.addIceCandidate(msg.candidate);
      }
    } catch {}
  }

  async function attachLocalTracks(slot, stream) {
    const pc = slot.pc;
    const tracks = stream ? stream.getAudioTracks() : [];
    if (!tracks.length) {
      for (const s of pc.getSenders()) { try { await s.replaceTrack(null); } catch {} }
      return false;
    }
    const sender = pc.getSenders().find(s => !s.track || s.track.kind === 'audio');
    if (sender) {
      try { await sender.replaceTrack(tracks[0]); } catch {}
      const tr = pc.getTransceivers().find(t => t.sender === sender);
      if (tr && (tr.direction === 'recvonly' || tr.direction === 'inactive')) {
        try { tr.direction = 'sendrecv'; } catch {}
      }
    } else {
      pc.addTrack(tracks[0], stream);
    }
    return true;
  }

  async function setLocalStream(stream) {
    await ensureIce();
    localStream = stream;
    for (const [seat, slot] of peers) {
      const sending = await attachLocalTracks(slot, stream);
      if (sending && mySeat >= 0 && slot.pc.signalingState === 'stable' && slot.pc.remoteDescription) {
        try { await offerTo(seat, slot); } catch {}
      }
    }
  }

  function setSeat(seat) {
    mySeat = seat;
    for (const [s, slot] of peers) slot.polite = mySeat > s;
  }

  function syncHumans(seats) {
    const live = (seats || []).filter(s => s !== mySeat && s >= 0);
    for (const seat of [...peers.keys()]) if (!live.includes(seat)) closePeer(seat);
    if (localStream) for (const seat of live) ensurePc(seat);
  }

  function peerStates() {
    return [...peers.entries()].map(([seat, slot]) => ({
      seat,
      connection: slot.pc.connectionState,
      ice: slot.pc.iceConnectionState,
      signaling: slot.pc.signalingState,
      remoteTracks: slot.stream?.getAudioTracks?.().map(t => t.readyState) || []
    }));
  }

  ensureIce();
  return {
    setLocalStream, setSeat, onSignal, syncHumans, closeAll, closePeer, setVolume,
    loadIce: ensureIce, unlockRemoteAudio, peerStates,
    get hasTurn() { return hasTurn; }
  };
}
