/* 音訊工作階段：沒開麥時走媒體播放，開麥才進通話／錄音，並在中斷後喚醒 AudioContext。 */
export const AUDIO_SESSION_PLAYBACK = 'playback';
export const AUDIO_SESSION_CAPTURE = 'play-and-record';
export const CAPTURE_PLAYBACK_BOOST = 1.28;

export function audioSessionSupported(nav = globalThis.navigator) {
  return !!(nav && nav.audioSession && 'type' in nav.audioSession);
}

export function desiredAudioSessionType(capturing) {
  return capturing ? AUDIO_SESSION_CAPTURE : AUDIO_SESSION_PLAYBACK;
}

export function applyAudioSession(type, nav = globalThis.navigator) {
  const next = type === AUDIO_SESSION_CAPTURE ? AUDIO_SESSION_CAPTURE : AUDIO_SESSION_PLAYBACK;
  try {
    if (audioSessionSupported(nav)) nav.audioSession.type = next;
  } catch {}
  try { return nav?.audioSession?.type || next; } catch { return next; }
}

export function shouldCaptureNow(opts = {}) {
  if (!opts.micOn) return false;
  if (opts.ptt && !opts.holding) return false;
  return true;
}

export function micConstraints(humanCall) {
  return {
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: !!humanCall,
      channelCount: 1
    }
  };
}

export function capturePlaybackGain(capturing) {
  return capturing ? CAPTURE_PLAYBACK_BOOST : 1;
}

export function stopMediaTracks(stream) {
  const tracks = [];
  try { tracks.push(...(stream?.getTracks?.() || [])); } catch {}
  let stopped = 0;
  for (const track of tracks) {
    try { track.stop(); stopped++; } catch {}
  }
  return stopped;
}

export function liveTrackCount(stream) {
  try {
    return (stream?.getTracks?.() || []).filter(t => t && t.readyState === 'live').length;
  } catch { return 0; }
}

export function recoverAudioContext(ac) {
  if (!ac || ac.state === 'closed') return Promise.resolve(false);
  if (ac.state === 'running') return Promise.resolve(true);
  try {
    const pending = ac.resume?.();
    return Promise.resolve(pending).then(() => ac.state === 'running').catch(() => false);
  } catch {
    return Promise.resolve(false);
  }
}

export function unlockAudioContext(ac, gesture = false, playSilent) {
  if (!ac || ac.state === 'closed') return Promise.resolve(false);
  if (gesture && typeof playSilent === 'function') {
    try { playSilent(ac); } catch {}
  }
  return recoverAudioContext(ac).then(ok => {
    if (gesture && typeof playSilent === 'function' && ac.state === 'running') {
      try { playSilent(ac); } catch {}
    }
    return ac.state === 'running' || ok;
  });
}

export function bindAudioContextRecovery(ac, recover = recoverAudioContext) {
  if (!ac || ac.__mjRecoverBound) return ac;
  ac.__mjRecoverBound = true;
  const kick = () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    if (ac.state === 'interrupted' || ac.state === 'suspended') {
      Promise.resolve(recover(ac)).then(ok => {
        if (ok || ac.state === 'running') {
          try { ac.__mjOnRecovered?.(); } catch {}
        }
      }).catch(() => {});
    } else if (ac.state === 'running') {
      try { ac.__mjOnRecovered?.(); } catch {}
    }
  };
  try { ac.addEventListener?.('statechange', kick); } catch {}
  try { ac.onstatechange = kick; } catch {}
  return ac;
}

export function bindRouteRecovery(onRecover, nav = globalThis.navigator) {
  const kick = () => { try { onRecover?.(); } catch {} };
  try { nav?.mediaDevices?.addEventListener?.('devicechange', kick); } catch {}
  try { nav?.audioSession?.addEventListener?.('statechange', kick); } catch {}
  return kick;
}

export function isInAppBrowser(ua = '') {
  const s = String(ua || '');
  if (/Instagram|FBAN|FBAV|FB_IAB|Line\/|MicroMessenger|Twitter|WhatsApp|GSA\/|musical_ly|Bytedance|TikTok|Snapchat|Pinterest|LinkedInApp|Barcelona/i.test(s)) return true;
  const ios = /iPhone|iPad|iPod/i.test(s);
  if (!ios) return false;
  if (/CriOS|FxiOS|EdgiOS|OPiOS/i.test(s)) return false;
  return !/Safari/i.test(s);
}

export function micEnvironmentIssue(opts = {}) {
  const ua = opts.ua ?? '';
  const mediaDevices = opts.mediaDevices;
  const secure = opts.secureContext;
  if (isInAppBrowser(ua)) return 'in-app';
  if (secure === false) return 'insecure';
  if (!mediaDevices || typeof mediaDevices.getUserMedia !== 'function') return 'unsupported';
  return '';
}

export function micErrorMessage(err, issue) {
  if (issue === 'in-app') return '這個 App 內建瀏覽器不能開麥克風。請點右上角選單，改用 Safari 開啟這個頁面。';
  if (issue === 'insecure') return '麥克風需要 HTTPS 才能使用。';
  if (issue === 'unsupported') return '這個瀏覽器不支援麥克風。請改用 Safari 或 Chrome。';
  const name = String(err?.name || '');
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') return '麥克風權限被拒絕。請到系統設定允許麥克風後再試。';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return '找不到麥克風。';
  if (name === 'NotReadableError' || name === 'TrackStartError') return '麥克風正被其他 App 使用，請關閉後再試。';
  if (name === 'SecurityError') return '這個頁面不能使用麥克風，請改用 Safari 開啟。';
  return '無法開啟麥克風，請允許權限後再試。';
}
