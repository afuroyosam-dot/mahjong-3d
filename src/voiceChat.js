/* 真人語音：同桌最多四家的 WebRTC mesh，低座位號負責發 offer。 */
const DEFAULT_ICE = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' }
];

export function makeVoiceChat(opts = {}) {
  const send = opts.send || (() => {});
  const onRemoteLevel = opts.onRemoteLevel || (() => {});
  const peers = new Map();
  let ice = DEFAULT_ICE.slice();
  let localStream = null;
  let mySeat = -1;
  let chatVol = 1;
  const audioHost = typeof document !== 'undefined' ? document.createElement('div') : null;
  if (audioHost) { audioHost.id = 'rtc-audio'; audioHost.hidden = true; document.body.appendChild(audioHost); }

  async function loadIce() {
    try {
      const r = await fetch('/api/rtc-config');
      if (r.ok) {
        const j = await r.json();
        if (Array.isArray(j?.iceServers) && j.iceServers.length) ice = j.iceServers;
      }
    } catch {}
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

  function attachRemote(seat, stream) {
    const p = peers.get(seat); if (!p) return;
    let audio = p.audio;
    if (!audio) {
      audio = document.createElement('audio');
      audio.autoplay = true;
      audio.playsInline = true;
      audio.setAttribute('playsinline', '');
      audioHost?.appendChild(audio);
      p.audio = audio;
    }
    audio.srcObject = stream;
    const viaCtx = playRemoteThroughContext(p, stream);
    audio.muted = !!viaCtx;
    audio.volume = viaCtx ? 0 : chatVol;
    audio.play?.().catch(() => {});
    meter(seat, stream);
  }

  function ensurePc(seat) {
    if (peers.has(seat)) return peers.get(seat);
    const pc = new RTCPeerConnection({ iceServers: ice });
    const slot = { pc, makingOffer: false, ignoreOffer: false, polite: mySeat > seat, audio: null, pendingIce: [], playSrc: null, playGain: null };
    peers.set(seat, slot);
    if (localStream) for (const tr of localStream.getTracks()) pc.addTrack(tr, localStream);
    pc.onicecandidate = e => { if (e.candidate) send({ t: 'rtc_ice', toSeat: seat, candidate: e.candidate }); };
    pc.ontrack = e => attachRemote(seat, e.streams[0] || new MediaStream([e.track]));
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') closePeer(seat);
    };
    pc.onnegotiationneeded = async () => {
      if (mySeat < 0 || mySeat > seat) return;
      try {
        slot.makingOffer = true;
        await pc.setLocalDescription(await pc.createOffer());
        send({ t: 'rtc_offer', toSeat: seat, sdp: pc.localDescription });
      } catch {}
      finally { slot.makingOffer = false; }
    };
    return slot;
  }

  async function flushIce(slot) {
    const q = slot.pendingIce.splice(0);
    for (const c of q) { try { await slot.pc.addIceCandidate(c); } catch {} }
  }

  async function onSignal(msg) {
    if (!msg) return;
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
        send({ t: 'rtc_answer', toSeat: from, sdp: pc.localDescription });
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

  async function setLocalStream(stream) {
    localStream = stream;
    for (const [seat, slot] of peers) {
      const senders = slot.pc.getSenders();
      const tracks = stream ? stream.getAudioTracks() : [];
      if (!tracks.length) {
        for (const s of senders) { try { s.replaceTrack(null); } catch {} }
        continue;
      }
      if (senders.length) { try { await senders[0].replaceTrack(tracks[0]); } catch {} }
      else slot.pc.addTrack(tracks[0], stream);
      if (mySeat >= 0 && mySeat < seat && slot.pc.signalingState === 'stable') {
        try {
          slot.makingOffer = true;
          await slot.pc.setLocalDescription(await slot.pc.createOffer());
          send({ t: 'rtc_offer', toSeat: seat, sdp: slot.pc.localDescription });
        } catch {}
        finally { slot.makingOffer = false; }
      }
    }
  }

  function setSeat(seat) { mySeat = seat; }

  function syncHumans(seats) {
    const live = (seats || []).filter(s => s !== mySeat && s >= 0);
    for (const seat of [...peers.keys()]) if (!live.includes(seat)) closePeer(seat);
    if (localStream) for (const seat of live) ensurePc(seat);
  }

  loadIce();
  return { setLocalStream, setSeat, onSignal, syncHumans, closeAll, closePeer, setVolume, loadIce };
}
