/* 統一房間麥克風：開關、按住說話、語音辨識、AI 對話泡泡與說話光圈。 */

function storeGet(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch { return d; } }
function storeSet(k, v) { try { localStorage.setItem(k, v); } catch {} }
const MEM_RE = /^[a-zA-Z0-9_-]{8,48}$/;
function newMemoryId() {
  const buf = new Uint8Array(8);
  if (globalThis.crypto?.getRandomValues) crypto.getRandomValues(buf);
  else for (let i = 0; i < buf.length; i++) buf[i] = Math.floor(Math.random() * 256);
  return 'mem_' + [...buf].map(b => b.toString(16).padStart(2, '0')).join('');
}
export function ensurePlayerMemoryId() {
  let id = storeGet('mj-player-memory-id', '');
  if (!MEM_RE.test(id)) { id = newMemoryId(); storeSet('mj-player-memory-id', id); }
  window.__mjMemoryId = id;
  window.__mjMemoryOn = storeGet('mj-memory-on', '1') !== '0';
  return id;
}
function maskMemoryId(id) {
  const s = String(id || '');
  if (s.length < 8) return '—';
  return s.slice(0, 4) + '****' + s.slice(-4);
}

export function makeMicSystem(hooks = {}) {
  const gate = makeAudioGate();
  const chat = makeVoiceChat({
    send: m => hooks.sendRtc?.(m),
    onRemoteLevel: (seat, lv) => { remoteLv[seat] = lv; paintSpeak(); },
    getAudioContext: () => hooks.getAudioContext?.(),
    onStatus: msg => hooks.note?.(msg)
  });
  let stream = null, rec = null, recOn = false, vadTimer = 0, mediaRec = null, chunks = [];
  let micOn = false, ptt = storeGet('mj-ptt', '0') === '1', holding = false;
  let humanCall = false, captureGen = 0, meterSrc = null, captureWanted = false;
  let lastHumans = [];
  let lastRtcNote = '';
  let sttWarned = false;
  let chatVol = +storeGet('mj-chat-vol', '1') || 1;
  let callVol = +storeGet('mj-call-vol', '1') || 1;
  let aiChat = storeGet('mj-ai-chat', '0') === '1';
  let aiState = aiChat ? 'starting' : 'off';
  let aiPoll = 0;
  let greetedReady = false;
  let memoryId = ensurePlayerMemoryId();
  let memoryOn = window.__mjMemoryOn !== false;
  let wipeArmed = 0;
  let localLv = 0, meterRaf = 0, localAn = null;
  const remoteLv = [0, 0, 0, 0];
  const aiSpeak = [null, null, null, null];
  const bubbles = [null, null, null, null];
  let lastHumanSpeech = 0;
  let lastSentText = '', lastSentAt = 0;
  let interimText = '', interimTimer = 0;
  let bargeHeldSince = 0, aiSpeaking = false, aiLine = '', aiTurnId = 0, aiSpeakStartedAt = 0;
  let pcmState = makePcmScheduler();
  const pcmSources = [];
  let pcmGain = null, pcmComp = null, pcmSeat = -1, pcmEnded = 0, pcmExpected = 0;
  let fallbackSrc = null, fallbackHtml = null;
  let bcSrc = null, bcGain = null, bcLastAt = 0, bcSeat = -1;
  const bcBuf = new Map();

  const $ = id => document.getElementById(id);

  function gated() { return gateBusy(gate, performance.now()) && !gate.aiVoiceBusy; }

  function paintMicBtn() {
    const btn = $('mic'); if (!btn) return;
    const g = micOn && gated();
    btn.textContent = micHudLabel(micOn, g, ptt, holding);
    btn.setAttribute('aria-pressed', micOn ? 'true' : 'false');
    btn.classList.toggle('live', micOn && !g);
    btn.classList.toggle('gated', g);
    btn.classList.toggle('off', !micOn);
    btn.classList.toggle('err', !!lastRtcNote && !micOn);
  }

  function paintSpeak() {
    const now = performance.now();
    for (let s = 0; s < 4; s++) {
      const el = $('seat' + s); if (!el) continue;
      const ai = aiSpeak[s] && now < aiSpeak[s].until;
      const human = (s === hooks.localSeat?.() ? localLv : remoteLv[s]) > 0.045;
      el.classList.toggle('talk', !!(ai || human));
      const bub = el.querySelector('.bub');
      if (bub) {
        const b = bubbles[s];
        if (b && now < b.until) { bub.hidden = false; bub.textContent = b.text; }
        else { bub.hidden = true; }
      }
      const ps = $('ps' + s), pb = ps?.querySelector('.bub');
      if (pb) {
        const b = bubbles[s];
        if (b && now < b.until) { pb.hidden = false; pb.textContent = b.text; }
        else pb.hidden = true;
      }
    }
    const psTalk = s => {
      const el = $('ps' + s); if (!el) return;
      const ai = aiSpeak[s] && now < aiSpeak[s].until;
      const human = (s === hooks.localSeat?.() ? localLv : remoteLv[s]) > 0.045;
      el.classList.toggle('talk', !!(ai || human));
    };
    for (let s = 0; s < 4; s++) psTalk(s);
    const duck = [...aiSpeak].some(x => x && now < x.until) || remoteLv.some(v => v > 0.05) || localLv > 0.06;
    hooks.setDuck?.(duck);
    paintMicBtn();
  }

  function showBubble(seat, text, holdMs) {
    const line = String(text || '').slice(0, 30);
    bubbles[seat] = { text: line, until: performance.now() + (holdMs || 2800) };
    paintSpeak();
  }

  function noteGameVoice(busy, clip) {
    const now = performance.now();
    setGameVoiceBusy(gate, busy, now, clip);
    paintMicBtn();
  }
  function noteAiVoice(busy) {
    setAiVoiceBusy(gate, busy, performance.now());
    aiSpeaking = !!busy;
    if (busy) aiSpeakStartedAt = performance.now();
    if (!busy) {
      bargeHeldSince = 0;
      setTimeout(() => { if (!gateBusy(gate, performance.now())) resumeListen(); paintMicBtn(); }, AI_GATE_TAIL_MS + 20);
    } else if (micOn) resumeListen();
    paintMicBtn();
  }

  function capturingNow() {
    return shouldCaptureNow({ micOn, ptt, holding });
  }

  function recoverPlayback() {
    hooks.unlockAudio?.();
    const ac = hooks.getAudioContext?.();
    if (ac && typeof recoverAudioContext === 'function') recoverAudioContext(ac);
    else if (ac && (ac.state === 'suspended' || ac.state === 'interrupted')) try { ac.resume?.(); } catch {}
    chat.unlockRemoteAudio?.();
    if (stream && liveTrackCount(stream) && !localAn) startLocalMeter(stream);
  }

  function micIssueNow() {
    return micEnvironmentIssue({
      ua: navigator.userAgent,
      mediaDevices: navigator.mediaDevices,
      secureContext: window.isSecureContext
    });
  }

  function paintRtcStat() {
    const el = $('rtcstat'); if (!el) return;
    const issue = micIssueNow();
    if (issue === 'in-app') { el.textContent = '這個 App 內建瀏覽器不能用語音，請改用 Safari 開啟。'; return; }
    if (issue) { el.textContent = micErrorMessage(null, issue); return; }
    el.textContent = chat.hasTurn ? '語音中繼已設定，行動網路也可以通話。' : '目前沒有 TURN 中繼。同一 Wi-Fi 通常可用，行動網路可能聽不到對方。';
  }

  async function ensureStream() {
    if (stream && liveTrackCount(stream)) return stream;
    const issue = micIssueNow();
    if (issue) {
      const msg = micErrorMessage(null, issue);
      lastRtcNote = msg;
      hooks.note?.(msg);
      throw new Error(issue);
    }
    captureWanted = true;
    applyAudioSession(AUDIO_SESSION_CAPTURE);
    recoverPlayback();
    const gen = ++captureGen;
    const next = await navigator.mediaDevices.getUserMedia(micConstraints(humanCall));
    if (gen !== captureGen || !capturingNow()) {
      stopMediaTracks(next);
      applyAudioSession(AUDIO_SESSION_PLAYBACK);
      recoverPlayback();
      return null;
    }
    stream = next;
    lastRtcNote = '';
    recoverPlayback();
    if (pcmGain) try { pcmGain.gain.value = aiSpeakGain(chatVol) * capturePlaybackGain(true); } catch {}
    startLocalMeter(stream);
    await chat.setLocalStream(stream);
    chat.syncHumans(lastHumans);
    if (humanCall && !chat.hasTurn) hooks.note?.('目前沒有 TURN 中繼，行動網路可能聽不到對方。');
    return stream;
  }

  function startLocalMeter(st) {
    try {
      const ac = hooks.getAudioContext?.();
      if (!ac) return;
      if (ac.state !== 'running') {
        recoverAudioContext(ac).then(ok => { if (ok && stream === st) startLocalMeter(st); }).catch(() => {});
        return;
      }
      try { meterSrc?.disconnect(); } catch {}
      meterSrc = ac.createMediaStreamSource(st);
      localAn = ac.createAnalyser(); localAn.fftSize = 512; meterSrc.connect(localAn);
      const data = new Uint8Array(localAn.frequencyBinCount);
      const tick = () => {
        if (!localAn) return;
        localAn.getByteTimeDomainData(data);
        let sum = 0; for (let i = 0; i < data.length; i++) { const v = (data[i] - 128) / 128; sum += v * v; }
        localLv = micOn && (!ptt || holding) ? Math.sqrt(sum / data.length) : 0;
        if (localLv > 0.08) speechHeardAt = performance.now();
        if (!iosVad && !forceVad && rec && speechHeardAt && performance.now() - speechHeardAt < 900 && performance.now() - lastTranscriptAt > 2200 && localLv > 0.07) {
          forceVad = true;
          try { rec.stop(); } catch {}
          startVad();
        }
        watchBargeEnergy();
        paintSpeak();
        meterRaf = requestAnimationFrame(tick);
      };
      cancelAnimationFrame(meterRaf); tick();
    } catch {}
  }

  function stopStream() {
    captureWanted = false;
    captureGen++;
    stopMediaTracks(stream);
    stream = null; localLv = 0; localAn = null;
    try { meterSrc?.disconnect(); } catch {}
    meterSrc = null;
    cancelAnimationFrame(meterRaf);
    chat.setLocalStream(null);
    applyAudioSession(AUDIO_SESSION_PLAYBACK);
    if (pcmGain) try { pcmGain.gain.value = aiSpeakGain(chatVol) * capturePlaybackGain(false); } catch {}
    recoverPlayback();
  }

  function pauseListen() {
    recOn = false;
    try { rec?.stop(); } catch {}
  }
  function resumeListen() {
    if (!capturingNow()) return;
    if (gated()) return;
    startRecogniser();
  }

  function rememberSent(text) {
    lastSentText = String(text || '').trim();
    lastSentAt = performance.now();
  }

  function submitSpeech(text) {
    const line = String(text || '').trim();
    if (!line) return;
    const now = performance.now();
    if (isDuplicateUtterance(line, lastSentText, lastSentAt, now)) return;
    if (aiSpeaking) {
      if (isAiLineEcho(line, aiLine) || isAiSpeechEcho(gate, now, line)) return;
      bargeInNow();
    }
    if (!shouldAcceptSpeech(gate, now, line)) return;
    lastHumanSpeech = now;
    rememberSent(line);
    hooks.note?.('聽到了');
    hooks.sendSpeech?.(line);
  }

  function acceptText(text) { submitSpeech(text); }

  function clearInterimTimer() {
    if (interimTimer) { clearTimeout(interimTimer); interimTimer = 0; }
  }

  function armInterimFlush(text) {
    interimText = String(text || '').trim();
    clearInterimTimer();
    const tileEcho = isBareCalloutSpeech(interimText) || isCalloutEcho(gate, performance.now(), interimText);
    if (!shouldFlushInterim(interimText, {
      micOn, ptt, holding, tileEcho, lastSentText, lastSentAt, now: performance.now()
    })) return;
    interimTimer = setTimeout(() => {
      interimTimer = 0;
      const line = interimText;
      if (!line) return;
      submitSpeech(line);
    }, INTERIM_FLUSH_MS);
  }

  function startRecogniser() {
    if (iosVad || forceVad) { startVad(); return; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { startVad(); return; }
    if (rec) { try { rec.start(); recOn = true; } catch { forceVad = true; startVad(); } return; }
    rec = new SR();
    rec.lang = 'zh-TW'; rec.continuous = true; rec.interimResults = true;
    rec.onresult = e => {
      if (!micOn || (ptt && !holding)) return;
      if (gateBusy(gate, performance.now()) && !gate.aiVoiceBusy) return;
      let interim = '', finalText = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const piece = e.results[i]?.[0]?.transcript || '';
        if (e.results[i].isFinal) finalText += piece;
        else interim += piece;
      }
      if (finalText || interim) lastTranscriptAt = performance.now();
      if (finalText) {
        clearInterimTimer();
        interimText = '';
        submitSpeech(finalText);
        return;
      }
      if (interim) armInterimFlush(interim);
    };
    rec.onend = () => { recOn = false; if (forceVad) { startVad(); return; } if (micOn && (!gated() || gate.aiVoiceBusy) && (!ptt || holding)) try { rec.start(); recOn = true; } catch { forceVad = true; startVad(); } };
    rec.onerror = () => { recOn = false; forceVad = true; startVad(); };
    try { rec.start(); recOn = true; } catch { forceVad = true; startVad(); }
  }

  let silentSince = 0, forceVad = false, speechHeardAt = 0, lastTranscriptAt = 0;
  const iosVad = typeof preferVadStt === 'function' && preferVadStt(navigator.userAgent, navigator.platform, navigator.maxTouchPoints);
  function startVad() {
    if (vadTimer) return;
    vadTimer = setInterval(() => {
      if (!micOn || (ptt && !holding) || !stream) return;
      if (localLv > 0.07) { silentSince = 0; speechHeardAt = Date.now(); beginChunk(); }
      else if (mediaRec && mediaRec.state === 'recording' && localLv < 0.035) {
        if (!silentSince) silentSince = Date.now();
        else if (Date.now() - silentSince >= 520) { silentSince = 0; endChunk(); }
      }
    }, 120);
  }

  function beginChunk() {
    if (mediaRec || !stream) return;
    if (typeof MediaRecorder === 'undefined') {
      if (!sttWarned) { sttWarned = true; hooks.note?.('這個瀏覽器不能錄音辨識，請改用 Safari 開啟。'); }
      return;
    }
    chunks = [];
    try {
      const mime = typeof recorderMime === 'function' ? recorderMime(t => window.MediaRecorder?.isTypeSupported?.(t)) : '';
      mediaRec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      mediaRec.ondataavailable = e => { if (e.data?.size) chunks.push(e.data); };
      mediaRec.onstop = async () => {
        const type = mediaRec?.mimeType || mime || 'audio/mp4';
        const blob = new Blob(chunks, { type });
        mediaRec = null;
        if (blob.size < 800) return;
        try {
          const r = await fetch('/api/stt', { method: 'POST', headers: { 'content-type': blob.type || type }, body: blob });
          const j = await r.json();
          if (j?.why && !sttWarned) { sttWarned = true; hooks.note?.(j.why); }
          if (j?.text) { lastTranscriptAt = performance.now(); acceptText(j.text); }
        } catch {
          if (!sttWarned) { sttWarned = true; hooks.note?.('語音辨識失敗，請再說一次。'); }
        }
      };
      mediaRec.start();
    } catch { mediaRec = null; }
  }
  function endChunk() {
    try { if (mediaRec && mediaRec.state === 'recording') mediaRec.stop(); } catch {}
  }

  async function setMic(on) {
    recoverPlayback();
    micOn = !!on;
    if (micOn && capturingNow()) {
      try { await ensureStream(); }
      catch (err) {
        micOn = false;
        stopStream();
        const msg = lastRtcNote || micErrorMessage(err, micIssueNow());
        lastRtcNote = msg;
        hooks.note?.(msg);
      }
    } else {
      pauseListen(); endChunk(); stopStream(); holding = false;
    }
    hooks.sendRtc?.({ t: 'rtc_mic_state', on: micOn });
    if (capturingNow()) resumeListen();
    paintMicBtn(); paintSpeak();
  }

  function setPtt(on) {
    ptt = !!on; storeSet('mj-ptt', ptt ? '1' : '0');
    holding = false;
    if (ptt) {
      pauseListen(); endChunk();
      if (!capturingNow()) stopStream();
    } else if (micOn) {
      ensureStream().then(() => resumeListen()).catch(() => {});
    }
    paintPanel(); paintMicBtn();
  }

  function paintPanel() {
    const pttBtn = $('micmode'); if (pttBtn) { pttBtn.textContent = ptt ? '按住說話' : '自由開麥'; pttBtn.setAttribute('aria-pressed', ptt ? 'true' : 'false'); }
    paintAiPower();
    if ($('chatvol')) $('chatvol').value = String(Math.round(chatVol * 100));
    if ($('callvol')) $('callvol').value = String(Math.round(callVol * 100));
    if ($('memcode')) $('memcode').textContent = maskMemoryId(memoryId);
    const mt = $('memtoggle');
    if (mt) { mt.textContent = memoryOn ? '記錄角色記憶 開' : '記錄角色記憶 關'; mt.setAttribute('aria-pressed', memoryOn ? 'true' : 'false'); }
    const wipe = $('memwipe');
    if (wipe && Date.now() > wipeArmed) wipe.textContent = '清除我的 AI 記憶';
  }
  function syncMemory() {
    window.__mjMemoryId = memoryId;
    window.__mjMemoryOn = memoryOn;
    hooks.memoryPref?.(memoryId, memoryOn);
  }

  function bind() {
    const mic = $('mic');
    if (mic) {
      const down = e => {
        if (!ptt || !micOn) return;
        e.preventDefault();
        holding = true;
        if (aiSpeaking) bargeInNow();
        ensureStream().then(() => { if (capturingNow()) resumeListen(); paintMicBtn(); }).catch(err => {
          holding = false; stopStream();
          const msg = lastRtcNote || micErrorMessage(err, micIssueNow());
          lastRtcNote = msg;
          hooks.note?.(msg);
          paintMicBtn();
        });
        paintMicBtn();
      };
      const up = () => {
        if (!ptt) return;
        holding = false;
        pauseListen(); endChunk();
        stopStream();
        paintMicBtn();
      };
      mic.addEventListener('pointerdown', down);
      mic.addEventListener('pointerup', up);
      mic.addEventListener('pointerleave', up);
      mic.addEventListener('pointercancel', up);
      mic.onclick = () => { if (ptt) { if (!micOn) setMic(true); return; } setMic(!micOn); };
    }
    $('snd')?.addEventListener('click', e => {
      e.preventDefault();
      const p = $('sndpanel'); if (!p) return;
      const on = p.hidden;
      p.hidden = !on;
      $('snd')?.setAttribute('aria-expanded', on ? 'true' : 'false');
      $('snd')?.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $('setclose')?.addEventListener('click', () => {
      const p = $('sndpanel'); if (!p) return;
      p.hidden = true;
      $('snd')?.setAttribute('aria-expanded', 'false');
      $('snd')?.setAttribute('aria-pressed', 'false');
    });
    $('sndmaster')?.addEventListener('click', () => hooks.toggleSound?.());
    $('micmode')?.addEventListener('click', () => setPtt(!ptt));
    $('aichat')?.addEventListener('click', () => toggleAiChat());
    $('aipower')?.addEventListener('click', () => toggleAiChat());
    $('memcopy')?.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(memoryId); hooks.note?.('記憶碼已複製，可在其他裝置貼上。'); }
      catch { hooks.note?.('記憶碼：' + memoryId); }
    });
    $('mempaste')?.addEventListener('change', e => {
      const next = String(e.target.value || '').trim();
      if (!MEM_RE.test(next)) { hooks.note?.('記憶碼格式不對。'); return; }
      memoryId = next; storeSet('mj-player-memory-id', memoryId); e.target.value = '';
      syncMemory(); paintPanel(); refreshMemoryUi(); hooks.note?.('已換上這組記憶碼。');
    });
    $('memtoggle')?.addEventListener('click', () => {
      memoryOn = !memoryOn; storeSet('mj-memory-on', memoryOn ? '1' : '0');
      syncMemory(); paintPanel();
    });
    $('memwipe')?.addEventListener('click', async () => {
      const btn = $('memwipe');
      if (Date.now() > wipeArmed) {
        wipeArmed = Date.now() + 3000;
        if (btn) btn.textContent = '再按一次確認清除';
        return;
      }
      wipeArmed = 0;
      try {
        await fetch('/api/memory-wipe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ playerMemoryId: memoryId }) });
      } catch {}
      hooks.memoryWipe?.(memoryId);
      if (btn) btn.textContent = '清除我的 AI 記憶';
      refreshMemoryUi();
      hooks.note?.('已清除你的 AI 記憶。');
    });
    $('chatvol')?.addEventListener('input', e => { chatVol = (+e.target.value || 0) / 100; storeSet('mj-chat-vol', String(chatVol)); chat.setVolume(chatVol); hooks.setChatVol?.(chatVol); if (pcmGain) try { pcmGain.gain.value = aiSpeakGain(chatVol) * capturePlaybackGain(!!stream); } catch {} });
    $('callvol')?.addEventListener('input', e => { callVol = (+e.target.value || 0) / 100; storeSet('mj-call-vol', String(callVol)); hooks.setCallVol?.(callVol); });
    document.addEventListener('pointerdown', e => {
      const p = $('sndpanel'); if (!p || p.hidden) return;
      if (p.contains(e.target) || e.target.id === 'snd' || e.target.closest?.('#snd')) return;
      p.hidden = true;
      $('snd')?.setAttribute('aria-expanded', 'false');
      $('snd')?.setAttribute('aria-pressed', 'false');
    });
    $('snd')?.addEventListener('click', () => { if (!$('sndpanel')?.hidden) refreshMemoryUi(); });
    $('roster')?.addEventListener('change', onRosterEdit);
    $('roster')?.addEventListener('input', onRosterEdit);
    $('memview')?.addEventListener('click', onMemoryDelete);
    $('memview')?.addEventListener('toggle', e => { if (e.target?.open) refreshMemoryUi(); }, true);
    paintPanel(); paintMicBtn(); paintAiPower(); paintRtcStat();
    chat.loadIce?.().then(() => paintRtcStat()).catch(() => paintRtcStat());
    chat.setVolume(chatVol);
    hooks.setChatVol?.(chatVol);
    hooks.setCallVol?.(callVol);
    applyAudioSession(AUDIO_SESSION_PLAYBACK);
    recoverPlayback();
    if (aiChat) toggleAiChat(true);
  }

  let templates = [];
  let banterLevels = ['安靜', '適中', '愛嘴'];
  let roster = [
    { actor: 'hardy', name: '阿雄', note: '', banter: '適中' },
    { actor: 'lucy', name: '小柔', note: '', banter: '適中' },
    { actor: 'xiaobao', name: '阿凱', note: '', banter: '適中' }
  ];
  let memoryView = null;
  let rosterSaveTimer = 0;
  let rosterDirty = false;

  function templateOf(actor) { return templates.find(t => t.actor === actor) || { actor, name: actor, title: '' }; }

  async function refreshMemoryUi() {
    try {
      if (!templates.length) {
        const cat = await fetch('/api/ai-templates').then(r => r.json());
        templates = cat.templates || [];
        if (Array.isArray(cat.defaultRoster) && cat.defaultRoster.length === 3) roster = cat.defaultRoster;
        if (Array.isArray(cat.banter)) banterLevels = cat.banter;
      }
      const res = await fetch('/api/ai-memory/' + encodeURIComponent(memoryId));
      if (res.ok) {
        const data = await res.json();
        if (!rosterDirty && Array.isArray(data.roster) && data.roster.length === 3) roster = data.roster;
        memoryView = data;
      }
    } catch {}
    paintRoster();
    paintMemoryViewer();
    if ($('roster')) $('roster').dataset.ready = '1';
  }

  function paintRoster() {
    const box = $('roster'); if (!box) return;
    const used = new Set(roster.map(s => s.actor));
    box.innerHTML = roster.map((slot, i) => {
      const opts = templates.map(t => {
        const taken = used.has(t.actor) && t.actor !== slot.actor;
        return `<option value="${t.actor}" ${t.actor === slot.actor ? 'selected' : ''} ${taken ? 'disabled' : ''}>${t.name}（${t.title}）</option>`;
      }).join('');
      const banter = banterLevels.map(b => `<option value="${b}" ${b === slot.banter ? 'selected' : ''}>${b}</option>`).join('');
      return `<div class="slot" data-slot="${i}"><div class="slothead"><span>座位${i + 1}</span><select data-k="actor" aria-label="座位${i + 1}角色">${opts}</select></div><input data-k="name" maxlength="10" value="${escapeAttr(slot.name)}" placeholder="自訂名字" aria-label="座位${i + 1}名字"><input data-k="note" maxlength="80" value="${escapeAttr(slot.note)}" placeholder="關係備註，最多80字" aria-label="座位${i + 1}備註"><select data-k="banter" aria-label="座位${i + 1}嘴砲頻率">${banter}</select></div>`;
    }).join('');
  }

  function paintMemoryViewer() {
    const box = $('memview'); if (!box) return;
    const personas = memoryView?.personas || {};
    const order = templates.length ? templates : roster.map(s => ({ actor: s.actor, name: s.name }));
    box.innerHTML = order.map(t => {
      const p = personas[t.actor] || { summary: '', facts: [], grudges: [] };
      const slot = roster.find(s => s.actor === t.actor);
      const title = slot?.name || t.name;
      const facts = (p.facts || []).map((f, i) => `<li><span>${escapeHtml(f)}</span><button type="button" data-actor="${t.actor}" data-kind="fact" data-index="${i}" aria-label="忘掉這則">×</button></li>`).join('') || '<li><span>還沒記下事情</span></li>';
      const grudges = (p.grudges || []).map((g, i) => `<li><span>${escapeHtml(g)}</span><button type="button" data-actor="${t.actor}" data-kind="grudge" data-index="${i}" aria-label="忘掉這則恩怨">×</button></li>`).join('') || '<li><span>還沒記下恩怨</span></li>';
      return `<details data-actor="${t.actor}"><summary>${escapeHtml(title)}</summary><p>${escapeHtml(p.summary || '還沒有關係摘要')}</p><ul>${facts}${grudges}</ul></details>`;
    }).join('');
  }

  function escapeHtml(s) { return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function escapeAttr(s) { return escapeHtml(s); }

  function readRosterFromUi() {
    const slots = [...($('roster')?.querySelectorAll('.slot') || [])];
    return slots.map((el, i) => ({
      actor: el.querySelector('[data-k=actor]')?.value || roster[i].actor,
      name: el.querySelector('[data-k=name]')?.value || '',
      note: el.querySelector('[data-k=note]')?.value || '',
      banter: el.querySelector('[data-k=banter]')?.value || '適中'
    }));
  }

  function onRosterEdit(e) {
    const next = readRosterFromUi();
    const actors = next.map(s => s.actor);
    if (new Set(actors).size !== 3) { paintRoster(); hooks.note?.('同一桌不能坐兩個一樣的角色。'); return; }
    roster = next;
    rosterDirty = true;
    if (e?.target?.dataset?.k === 'actor') {
      const t = templateOf(e.target.value);
      const slot = e.target.closest('.slot');
      const name = slot?.querySelector('[data-k=name]');
      if (name && (!name.value || templates.some(x => x.name === name.value))) name.value = t.name;
      roster = readRosterFromUi();
      paintRoster();
    }
    clearTimeout(rosterSaveTimer);
    rosterSaveTimer = setTimeout(saveRosterNow, 280);
  }

  async function saveRosterNow() {
    try {
      const res = await fetch('/api/ai-memory/' + encodeURIComponent(memoryId) + '/roster', {
        method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ roster })
      });
      const data = await res.json();
      if (data?.ok) { memoryView = data; if (data.roster) roster = data.roster; rosterDirty = false; paintRoster(); paintMemoryViewer(); }
    } catch {}
  }

  async function onMemoryDelete(e) {
    const btn = e.target.closest('button[data-kind]');
    if (!btn) return;
    try {
      const res = await fetch('/api/ai-memory/' + encodeURIComponent(memoryId) + '/entry', {
        method: 'DELETE', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ actor: btn.dataset.actor, kind: btn.dataset.kind, index: +btn.dataset.index })
      });
      const data = await res.json();
      if (data?.ok) { memoryView = data; paintMemoryViewer(); }
    } catch {}
  }

  function paintAiPower() {
    const label = aiHudLabel(aiChat ? aiState : 'off');
    for (const id of ['aipower', 'aichat']) {
      const btn = $(id); if (!btn) continue;
      btn.textContent = label;
      btn.title = typeof aiHudHint === 'function' ? aiHudHint(aiChat ? aiState : 'off') : label;
      btn.setAttribute('aria-label', btn.title);
      btn.setAttribute('aria-pressed', aiChat ? 'true' : 'false');
      btn.classList.toggle('starting', aiChat && (aiState === 'starting' || aiState === 'warming'));
      btn.classList.toggle('ready', aiChat && aiState === 'ready');
      btn.classList.toggle('error', aiChat && aiState === 'error');
    }
  }

  function greetReady() {
    if (greetedReady) return;
    greetedReady = true;
    hooks.note?.('AI 互動聊天已就緒');
    const personas = hooks.tablePersonas?.() || [];
    const seats = hooks.tableSeats?.() || [];
    const seat = personas.findIndex((n, s) => n && /^bot\d$/.test(seats[s] || ''));
    if (seat >= 0) showBubble(seat, (personas[seat] || '牌咖') + '在聽', 2600);
  }

  async function pollAiReady() {
    try {
      const st = await fetch('/api/ai-status').then(r => r.json());
      if (!aiChat) return;
      if (st.readyState === 'ready') {
        aiState = 'ready'; paintAiPower(); greetReady();
        if (st.ttsReady === false) hooks.note?.('AI 可以聊天，但語音合成未設定，只會顯示對話泡泡。');
        else if (st.sttReady === false && preferVadStt(navigator.userAgent, navigator.platform, navigator.maxTouchPoints)) {
          hooks.note?.('這支手機要用伺服器語音辨識，但尚未設定，AI 可能聽不到你說話。');
        }
        return;
      }
      if (st.readyState === 'error') {
        aiState = 'error'; paintAiPower();
        hooks.note?.(st.why || 'AI 啟動失敗，請稍後再按一次 AI 互動。');
        return;
      }
      aiState = st.readyState === 'warming' ? 'starting' : 'starting';
      paintAiPower();
    } catch {}
    if (aiChat && aiState !== 'ready' && aiState !== 'error') aiPoll = setTimeout(pollAiReady, 700);
  }

  async function toggleAiChat(force) {
    const next = force == null ? !aiChat : !!force;
    aiChat = next;
    storeSet('mj-ai-chat', aiChat ? '1' : '0');
    clearTimeout(aiPoll);
    if (!aiChat) {
      aiState = 'off'; greetedReady = false; paintAiPower();
      hooks.aiChatPref?.(false);
      return;
    }
    aiState = 'starting'; greetedReady = false; paintAiPower();
    hooks.aiChatPref?.(true);
    hooks.aiWarmup?.();
    fetch('/api/ai-warmup', { method: 'POST' }).catch(() => {});
    pollAiReady();
  }

  function ensureAiChain(ac) {
    if (pcmGain && pcmComp && pcmGain.context === ac) {
      pcmGain.gain.value = aiSpeakGain(chatVol) * capturePlaybackGain(!!stream);
      return { g: pcmGain, comp: pcmComp };
    }
    pcmGain = ac.createGain();
    pcmComp = ac.createDynamicsCompressor();
    pcmGain.gain.value = aiSpeakGain(chatVol) * capturePlaybackGain(!!stream);
    pcmComp.threshold.value = -18; pcmComp.knee.value = 12; pcmComp.ratio.value = 3; pcmComp.attack.value = 0.003; pcmComp.release.value = 0.18;
    pcmGain.connect(pcmComp).connect(ac.destination);
    return { g: pcmGain, comp: pcmComp };
  }

  function stopPcmPlayback() {
    for (const src of pcmSources.splice(0)) {
      try { src.onended = null; src.stop(); } catch {}
      try { src.disconnect(); } catch {}
    }
    pcmState = makePcmScheduler();
    pcmEnded = 0; pcmExpected = 0;
  }

  function stopFallbackPlayback() {
    try { fallbackSrc?.stop(); } catch {}
    fallbackSrc = null;
    try { fallbackHtml?.pause(); } catch {}
    fallbackHtml = null;
  }

  function fadeOutBackchannel() {
    const ac = hooks.getAudioContext?.();
    const src = bcSrc, g = bcGain;
    bcSrc = null; bcGain = null; bcSeat = -1;
    if (!src) return;
    try {
      if (g && ac) {
        const now = ac.currentTime;
        g.gain.cancelScheduledValues(now);
        g.gain.setValueAtTime(g.gain.value, now);
        g.gain.linearRampToValueAtTime(0, now + BC_FADE_SEC);
        setTimeout(() => { try { src.stop(); src.disconnect(); g.disconnect(); } catch {} }, Math.ceil(BC_FADE_SEC * 1000) + 20);
      } else {
        src.stop?.();
      }
    } catch {
      try { src.stop?.(); } catch {}
    }
  }

  function finishAiTurn(seat) {
    aiSpeak[seat] = { until: performance.now() + 200 };
    const b = bubbles[seat]; if (b) b.until = performance.now() + 1500;
    aiSpeaking = false; aiLine = ''; aiTurnId = 0; pcmSeat = -1;
    noteAiVoice(false); paintSpeak();
  }

  function bargeInNow() {
    if (!aiSpeaking && !bcSrc && !pcmSources.length && !fallbackSrc && !fallbackHtml) {
      hooks.sendBargeIn?.();
      return;
    }
    stopPcmPlayback();
    stopFallbackPlayback();
    fadeOutBackchannel();
    const seat = pcmSeat;
    if (seat >= 0) {
      aiSpeak[seat] = null;
      const b = bubbles[seat]; if (b) b.until = performance.now() + 400;
    }
    aiSpeaking = false; bargeHeldSince = 0;
    noteAiVoice(false);
    paintSpeak();
    hooks.sendBargeIn?.();
  }

  function watchBargeEnergy() {
    if (!aiSpeaking || !micOn) { bargeHeldSince = 0; return; }
    if (ptt && !holding) { bargeHeldSince = 0; return; }
    if (localLv > BARGE_LEVEL) {
      if (!bargeHeldSince) bargeHeldSince = performance.now();
      if (shouldEnergyBargeIn({ aiSpeaking, micOn, muted: false, ptt, holding, localLv, heldMs: performance.now() - bargeHeldSince, sinceSpeakMs: performance.now() - aiSpeakStartedAt })) {
        bargeInNow();
      }
    } else bargeHeldSince = 0;
  }

  async function playBackchannel(msg) {
    if (!aiChat) return;
    if (typeof BACKCHANNEL_ENABLED !== 'undefined' && !BACKCHANNEL_ENABLED) return;
    const actor = msg.actor || '';
    const now = performance.now();
    if (!shouldPlayBackchannel({ from: msg.from, actor, lastAt: bcLastAt, now })) return;
    bcLastAt = now;
    bcSeat = msg.seat | 0;
    const clip = pickBackchannel();
    const url = backchannelUrl(actor, clip, (typeof window !== 'undefined' && window.__VOICE_VER__) || '');
    try {
      hooks.unlockAudio?.();
      const ac = hooks.getAudioContext?.();
      if (!ac) return;
      if (ac.state === 'suspended' || ac.state === 'interrupted') try { await recoverAudioContext(ac); } catch {}
      if (ac.state !== 'running') return;
      let buf = bcBuf.get(url);
      if (!buf) {
        const res = await fetch(url);
        if (!res.ok) return;
        const raw = await res.arrayBuffer();
        buf = typeof decodeAudioBytes === 'function' ? await decodeAudioBytes(ac, raw) : await ac.decodeAudioData(raw.slice(0));
        if (!buf) return;
        bcBuf.set(url, buf);
      }
      if (!aiChat || (aiTurnId && pcmSources.length)) return;
      fadeOutBackchannel();
      const src = ac.createBufferSource();
      const g = ac.createGain();
      const chain = ensureAiChain(ac);
      src.buffer = buf;
      g.gain.value = 1;
      src.connect(g).connect(chain.g);
      src.start();
      bcSrc = src; bcGain = g;
      src.onended = () => { if (bcSrc === src) { bcSrc = null; bcGain = null; } };
    } catch {}
  }

  async function enqueuePcmChunk(msg) {
    if (!aiChat) return;
    if (aiTurnId && msg.turnId && msg.turnId !== aiTurnId) return;
    recoverPlayback();
    const ac = hooks.getAudioContext?.();
    if (!ac) return;
    if (ac.state === 'suspended' || ac.state === 'interrupted') {
      try { await recoverAudioContext(ac); } catch { try { ac.resume?.(); } catch {} }
    }
    fadeOutBackchannel();
    const samples = decodePcmB64(msg.audioB64);
    if (!samples.length) return;
    const buf = ac.createBuffer(1, samples.length, PCM_SAMPLE_RATE);
    buf.getChannelData(0).set(samples);
    const src = ac.createBufferSource();
    const chain = ensureAiChain(ac);
    src.buffer = buf;
    src.connect(chain.g);
    const slot = scheduleChunk(pcmState, ac.currentTime, samples.length, PCM_SAMPLE_RATE);
    src.start(slot.start);
    pcmExpected++;
    const seat = msg.seat | 0;
    pcmSeat = seat;
    src.onended = () => {
      pcmEnded++;
      const i = pcmSources.indexOf(src);
      if (i >= 0) pcmSources.splice(i, 1);
      if (pcmState.playing && pcmEnded >= pcmExpected && !pcmSources.length && pcmState.ended) finishAiTurn(seat);
    };
    pcmSources.push(src);
    aiSpeak[seat] = { until: performance.now() + Math.max(800, (pcmState.nextTime - ac.currentTime) * 1000 + 240) };
    paintSpeak();
  }

  async function playAiSpeak(msg) {
    if (!aiChat) { showBubble(msg.seat, msg.text, 2800); return; }
    stopPcmPlayback();
    fadeOutBackchannel();
    recoverPlayback();
    const ac0 = hooks.getAudioContext?.();
    if (ac0 && (ac0.state === 'suspended' || ac0.state === 'interrupted')) {
      try { await recoverAudioContext(ac0); } catch { try { ac0.resume?.(); } catch {} }
    }
    const seat = msg.seat | 0;
    aiTurnId = msg.turnId || aiTurnId;
    aiLine = String(msg.text || '');
    noteAiSpeech(gate, performance.now(), aiLine);
    showBubble(seat, msg.text, 6000);
    noteAiVoice(true);
    aiSpeak[seat] = { until: performance.now() + 5000 };
    paintSpeak();
    const done = () => finishAiTurn(seat);
    if (!msg.audioB64) { setTimeout(done, 1800); return; }
    try {
      recoverPlayback();
      const ac = hooks.getAudioContext?.();
      const raw = Uint8Array.from(atob(msg.audioB64), c => c.charCodeAt(0));
      if (ac) {
        if (ac.state === 'suspended' || ac.state === 'interrupted') {
          try { await recoverAudioContext(ac); } catch { try { await ac.resume?.(); } catch {} }
        }
        if (ac.state !== 'running') { setTimeout(done, 1600); return; }
        const buf = typeof decodeAudioBytes === 'function' ? await decodeAudioBytes(ac, raw.buffer) : await ac.decodeAudioData(raw.buffer.slice(0));
        if (!buf) { setTimeout(done, 1600); return; }
        const src = ac.createBufferSource();
        const chain = ensureAiChain(ac);
        src.buffer = buf; src.connect(chain.g); src.start();
        fallbackSrc = src;
        aiSpeak[seat] = { until: performance.now() + buf.duration * 1000 + 200 };
        src.onended = done;
        return;
      }
      const a = new Audio(URL.createObjectURL(new Blob([raw], { type: 'audio/mpeg' })));
      fallbackHtml = a;
      a.volume = Math.min(1, aiSpeakGain(chatVol) * capturePlaybackGain(!!stream)); a.onended = done; await a.play();
    } catch { setTimeout(done, 1600); }
  }

  function onStreamStart(msg) {
    if (!aiChat) { showBubble(msg.seat, '…', 8000); return; }
    fadeOutBackchannel();
    const seat = msg.seat | 0;
    aiTurnId = msg.turnId || 0;
    pcmSeat = seat;
    pcmState = makePcmScheduler();
    pcmState.turnId = aiTurnId;
    pcmEnded = 0; pcmExpected = 0;
    noteAiVoice(true);
    aiSpeak[seat] = { until: performance.now() + 8000 };
    paintSpeak();
  }

  function onStreamText(msg) {
    const seat = msg.seat | 0;
    const text = String(msg.text || '').slice(0, 30);
    aiLine = text;
    noteAiSpeech(gate, performance.now(), text);
    showBubble(seat, text, 8000);
  }

  function onStreamEnd(msg) {
    const seat = msg.seat | 0;
    const text = String(msg.text || aiLine || '').slice(0, 30);
    aiLine = text;
    noteAiSpeech(gate, performance.now(), text);
    showBubble(seat, text, 4000);
    pcmState.ended = true;
    if (!pcmSources.length) finishAiTurn(seat);
    if (!$('sndpanel')?.hidden) setTimeout(refreshMemoryUi, 400);
  }

  function onStreamCancel(msg) {
    if (msg.turnId && aiTurnId && msg.turnId !== aiTurnId) return;
    stopPcmPlayback();
    stopFallbackPlayback();
    fadeOutBackchannel();
    const seat = msg.seat | 0;
    aiSpeak[seat] = null;
    const b = bubbles[seat]; if (b) b.until = performance.now() + 400;
    aiSpeaking = false; aiLine = ''; aiTurnId = 0; pcmSeat = -1;
    noteAiVoice(false); paintSpeak();
  }

  function onNet(msg) {
    if (!msg) return;
    if (msg.t === 'ai_thinking') {
      showBubble(msg.seat, '…', 8000);
      playBackchannel(msg);
      return;
    }
    if (msg.t === 'ai_ready') {
      if (!aiChat) return;
      if (msg.readyState === 'ready' || msg.ok) { aiState = 'ready'; paintAiPower(); greetReady(); }
      else if (msg.readyState === 'error') {
        aiState = 'error'; paintAiPower();
        hooks.note?.(msg.why || 'AI 啟動失敗，請稍後再按一次 AI 互動。');
      }
      return;
    }
    if (msg.t === 'ai_stream_start') { onStreamStart(msg); return; }
    if (msg.t === 'ai_stream_text') { onStreamText(msg); return; }
    if (msg.t === 'ai_stream_chunk') { enqueuePcmChunk(msg); return; }
    if (msg.t === 'ai_stream_end') { onStreamEnd(msg); return; }
    if (msg.t === 'ai_stream_cancel') { onStreamCancel(msg); return; }
    if (msg.t === 'ai_speak') {
      playAiSpeak(msg);
      if (!$('sndpanel')?.hidden) setTimeout(refreshMemoryUi, 400);
      return;
    }
    if (String(msg.t || '').startsWith('rtc_')) chat.onSignal(msg);
  }

  function onTable(G, seat) {
    chat.setSeat(seat);
    const humans = [];
    (G?.seats || []).forEach((id, s) => { if (id && !/^bot\d$/.test(id) && !/^ap\d$/.test(id)) humans.push(s); });
    humanCall = humans.some(s => s !== seat);
    lastHumans = humans;
    chat.syncHumans(humans);
    paintRtcStat();
  }

  function leave() {
    stopPcmPlayback();
    stopFallbackPlayback();
    fadeOutBackchannel();
    setMic(false);
    chat.closeAll();
    for (let i = 0; i < 4; i++) { aiSpeak[i] = null; bubbles[i] = null; remoteLv[i] = 0; }
  }

  bind();
  setInterval(paintSpeak, 240);

  return {
    gate, noteGameVoice, noteAiVoice, onNet, onTable, leave, showBubble, setMic,
    get micOn() { return micOn; },
    get capturing() { return !!(stream && liveTrackCount(stream)); },
    get wantsCapture() { return !!(captureWanted || (stream && liveTrackCount(stream))); },
    get peerStates() { return chat.peerStates?.() || []; },
    get captureLive() { return liveTrackCount(stream); },
    get audioSessionType() { try { return navigator.audioSession?.type || desiredAudioSessionType(!!stream); } catch { return desiredAudioSessionType(!!stream); } },
    get callVol() { return callVol; },
    get chatVol() { return chatVol; },
    get aiChat() { return aiChat; },
    get aiState() { return aiState; },
    toggleAiChat,
    get memoryId() { return memoryId; },
    get memoryOn() { return memoryOn; },
    gated, paintMicBtn
  };
}
