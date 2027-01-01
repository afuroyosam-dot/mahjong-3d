/* 教學優先首頁：一般分頁先教加到主畫面；已安裝的獨立視窗直接進大廳。 */
(() => {
  const $ = id => document.getElementById(id);
  const ua = navigator.userAgent || '';
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };
  const sess = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch { return null; } };
  const standalone = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
  const inApp = () => typeof isInAppUa === 'function' ? isInAppUa(ua) : /Instagram|Line\/|FBAV|FBAN|FB_IAB|FB4A|Messenger|Barcelona|Threads|Twitter|MicroMessenger|BytedanceWebview|musical_ly/i.test(ua);
  const iOS = () => typeof isIosUa === 'function' ? isIosUa(ua, navigator.platform, navigator.maxTouchPoints) : (/iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1));
  const android = () => typeof isAndroidUa === 'function' ? isAndroidUa(ua) : /Android/i.test(ua);
  const iOSSafari = () => iOS() && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\//i.test(ua) && !inApp();
  const safariVersion = () => { const m = /Version\/(\d+)/i.exec(ua); return m ? Number(m[1]) : 0; };
  function iosInstallFlow() {
    const forced = new URLSearchParams(location.search).get('iosflow');
    if (forced === 'share' || forced === 'dots') return forced;
    if ((iOSSafari() || iOS()) && safariVersion() > 0 && safariVersion() < 26) return 'share';
    return 'dots';
  }
  const INVITE_TTL = 24 * 60 * 60 * 1000;
  let deferred = window.__mjInstallPrompt || null;
  let playWait = [];
  let held = false;
  let tab = 'ios';
  let hopTimer = 0;

  function roomFromUrl() {
    const q = new URLSearchParams(location.search);
    const hash = /^#table-(\d{4})$/.exec(location.hash)?.[1];
    const query = [q.get('room'), q.get('r'), q.get('table'), q.get('code')].find(v => /^\d{4}$/.test(String(v || '')));
    return hash || query || '';
  }
  function readInvite() {
    const live = roomFromUrl();
    if (live) return live;
    try {
      const s = JSON.parse(store('mj-invite') || 'null');
      if (s && /^\d{4}$/.test(String(s.code || '')) && Date.now() - (s.at || 0) < INVITE_TTL) return String(s.code);
    } catch {}
    return '';
  }
  function saveInvite(code) {
    if (!/^\d{4}$/.test(code || '')) return;
    store('mj-invite', JSON.stringify({ code, at: Date.now() }));
  }
  function inviteUrl() {
    const url = typeof withInviteParams === 'function' ? withInviteParams(location.href, readInvite()) : new URL(location.href);
    if (typeof withInviteParams !== 'function') {
      url.searchParams.delete('play');
      const code = readInvite();
      if (code) {
        url.searchParams.set('room', code);
        url.hash = 'table-' + code;
      }
    }
    return url.toString();
  }
  function playHref() {
    const url = new URL(location.href);
    url.searchParams.set('play', '1');
    const code = readInvite();
    if (code) {
      url.searchParams.set('room', code);
      url.hash = 'table-' + code;
    }
    return url.pathname + url.search + url.hash;
  }
  function detectTab() {
    if (inApp()) return 'inapp';
    if (iOS()) return 'ios';
    if (android()) return 'android';
    return 'desktop';
  }
  function isReloadResume() {
    const nav = performance.getEntriesByType?.('navigation')?.[0]?.type;
    if (nav !== 'reload') return false;
    try {
      const s = JSON.parse(localStorage.getItem('mj-session') || 'null');
      if (s && /^\d{4}$/.test(String(s.roomCode || '')) && s.playerToken) return true;
    } catch {}
    return /^#table-\d{4}$/.test(location.hash);
  }
  function shouldShow() {
    if (standalone()) return false;
    if (new URLSearchParams(location.search).get('play') === '1') return false;
    if (sess('mj-tut-skip') === '1') return false;
    if (isReloadResume()) return false;
    return true;
  }
  function shouldHold() { return held; }

  function paintInvite() {
    const code = readInvite();
    const note = $('tutinvite');
    if (note) {
      note.hidden = !code;
      if (code) note.textContent = '朋友邀你入座桌號 ' + code + '。加到主畫面或直接玩，都會帶著這個桌號。';
    }
    const play = $('tutplay');
    if (play) play.setAttribute('href', playHref());
    saveInvite(code);
    keepInviteInUrl(code);
  }
  function keepInviteInUrl(code) {
    if (!code) return;
    try {
      const url = new URL(location.href);
      if (url.searchParams.get('room') !== code || url.hash !== '#table-' + code) {
        url.searchParams.set('room', code);
        url.hash = 'table-' + code;
        history.replaceState(null, '', url.pathname + url.search + url.hash);
      }
    } catch {}
  }
  function restoreStandaloneInvite() {
    if (!standalone()) return;
    const code = readInvite();
    if (!code) return;
    const box = $('code');
    if (box && !box.value) box.value = code;
    if (!location.hash) {
      try { history.replaceState(null, '', location.pathname + location.search + '#table-' + code); } catch {}
    }
  }

  function paintIosFlow() {
    const flow = iosInstallFlow();
    document.querySelectorAll('[data-iosflow]').forEach(el => { el.hidden = el.dataset.iosflow !== flow; });
    const title = $('tutiosh'), hint = $('tutioshint'), txt = $('tutsharetxt');
    if (flow === 'dots') {
      if (title) title.textContent = '先點右下角 ···，再分享加入主畫面';
      if (hint) hint.textContent = '請用 Safari。名稱已填「3D搓麻將」，「打開為網頁 App」請保持開啟，再按加入。';
      if (txt) txt.textContent = '請點右下角 ···';
    } else {
      if (title) title.textContent = '點下方分享，加入主畫面';
      if (hint) hint.textContent = '請用 Safari。名稱已填「3D搓麻將」，「打開為網頁 App」請保持開啟，再按新增。';
      if (txt) txt.textContent = '請點下方分享';
    }
    return flow;
  }
  function paintSharePointer() {
    const ptr = $('tutshareptr');
    if (!ptr) return;
    const flow = paintIosFlow();
    const on = held && tab === 'ios' && iOSSafari();
    ptr.hidden = !on;
    ptr.dataset.flow = flow;
    $('tut')?.classList.toggle('with-ptr', on);
    $('tut')?.classList.toggle('ptr-dots', on && flow === 'dots');
    $('tut')?.classList.toggle('ptr-share', on && flow === 'share');
  }
  function showInAppFallback() {
    const fall = $('tutinappfall');
    if (fall) fall.hidden = false;
  }
  function hopPlan() {
    if (typeof buildOpenBrowserHop === 'function') return buildOpenBrowserHop(inviteUrl(), ua, readInvite());
    return { kind: 'copy', url: inviteUrl(), auto: false };
  }
  function tryOpenExternal(fromTap) {
    const hop = hopPlan();
    saveInvite(readInvite());
    if (hop.kind === 'copy') { showInAppFallback(); copyLink($('tutcopy')); return hop; }
    if (hop.kind === 'ios' && !fromTap) return hop;
    try {
      if (hop.kind === 'line') location.replace(hop.url);
      else location.href = hop.url;
    } catch {}
    clearTimeout(hopTimer);
    hopTimer = setTimeout(() => {
      if (document.visibilityState === 'visible') showInAppFallback();
    }, 1500);
    return hop;
  }
  function maybeAutoHop() {
    if (!inApp() || !held) return;
    const hop = hopPlan();
    if (!hop.auto) return;
    if (sess('mj-open-ext') === '1') { showInAppFallback(); return; }
    if (new URLSearchParams(location.search).get('openExternalBrowser') === '1') {
      sess('mj-open-ext', '1');
      showInAppFallback();
      return;
    }
    sess('mj-open-ext', '1');
    tryOpenExternal(false);
  }

  function setTab(next) {
    tab = next;
    document.querySelectorAll('#tuttabs [data-tab]').forEach(btn => {
      const on = btn.dataset.tab === tab;
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
      btn.classList.toggle('on', on);
    });
    document.querySelectorAll('#tut .tutpane').forEach(p => { p.hidden = p.dataset.pane !== tab; });
    const androidBtn = $('tutinstall');
    if (androidBtn) androidBtn.hidden = tab !== 'android';
    const wait = $('tutinstallwait');
    if (wait) wait.hidden = !(tab === 'android' && !deferred);
    const deskBtn = $('tutdeskinstall');
    if (deskBtn) deskBtn.hidden = !(tab === 'desktop' && deferred);
    const fallback = $('tutandroidfall');
    if (fallback) {
      fallback.hidden = tab !== 'android';
      fallback.open = tab === 'android' && !deferred;
    }
    paintQr();
    paintSharePointer();
  }
  function paintQr() {
    const box = $('tutqr');
    if (!box || typeof qrSvg !== 'function') return;
    box.innerHTML = qrSvg(inviteUrl(), 188);
  }
  async function copyLink(btn) {
    const url = inviteUrl();
    try { await navigator.clipboard.writeText(url); if (btn) btn.textContent = '已複製連結'; }
    catch {
      const t = document.createElement('textarea'); t.value = url; document.body.append(t); t.select();
      try { document.execCommand('copy'); if (btn) btn.textContent = '已複製連結'; } catch {}
      t.remove();
    }
  }
  async function promptInstall() {
    const ev = deferred || window.__mjInstallPrompt;
    if (!ev) {
      const fallback = tab === 'desktop' ? null : $('tutandroidfall');
      if (fallback) { fallback.hidden = false; fallback.open = true; }
      const wait = $('tutinstallwait');
      if (wait) wait.hidden = false;
      return;
    }
    ev.prompt();
    try { await ev.userChoice; } catch {}
    deferred = null; window.__mjInstallPrompt = null;
    setTab(tab);
  }

  function show() {
    held = true;
    document.documentElement.classList.add('tut-boot');
    const tut = $('tut'), lobby = $('lobby'), top = $('top');
    if (tut) tut.hidden = false;
    if (lobby) lobby.hidden = true;
    if (top) top.hidden = true;
    paintInvite();
    setTab(detectTab());
    maybeAutoHop();
  }
  function hide() {
    held = false;
    document.documentElement.classList.remove('tut-boot');
    const tut = $('tut');
    if (tut) tut.hidden = true;
    const ptr = $('tutshareptr');
    if (ptr) ptr.hidden = true;
    $('tut')?.classList.remove('with-ptr', 'ptr-dots', 'ptr-share');
    if (!document.getElementById('room') || $('room').hidden) {
      if ($('lobby')) $('lobby').hidden = false;
      if ($('top')) $('top').hidden = false;
    }
  }
  function goPlay(ev) {
    if (ev) ev.preventDefault();
    sess('mj-tut-skip', '1');
    const href = playHref();
    try { history.replaceState(null, '', href); } catch {}
    hide();
    const q = playWait; playWait = [];
    q.forEach(fn => { try { fn(); } catch (err) { console.error(err); } });
  }
  function whenPlay(fn) {
    if (!held) { fn(); return; }
    playWait.push(fn);
  }

  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    deferred = e; window.__mjInstallPrompt = e;
    if (held) setTab(tab);
  });
  window.addEventListener('appinstalled', () => {
    deferred = null; window.__mjInstallPrompt = null;
    saveInvite(readInvite());
  });

  function bind() {
    $('tuttabs')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-tab]');
      if (btn) setTab(btn.dataset.tab);
    });
    $('tutplay')?.addEventListener('click', goPlay);
    $('tutcopy')?.addEventListener('click', () => copyLink($('tutcopy')));
    $('tutcopy2')?.addEventListener('click', () => copyLink($('tutcopy2')));
    $('tutopen')?.addEventListener('click', () => tryOpenExternal(true));
    $('tutinstall')?.addEventListener('click', promptInstall);
    $('tutdeskinstall')?.addEventListener('click', promptInstall);
    restoreStandaloneInvite();
    if (shouldShow()) show();
    else hide();
  }

  bind();

  window.mjTutorial = {
    shouldShow, shouldHold, whenPlay, goPlay, detectTab, readInvite, inviteUrl, playHref, standalone, inApp, setTab, show, hide,
    hopPlan, tryOpenExternal, detectInAppKind: typeof detectInAppKind === 'function' ? detectInAppKind : null,
    safariVersion, iosInstallFlow
  };
})();
