/* 教學優先首頁：一般分頁先教加到主畫面；已安裝的獨立視窗直接進大廳。 */
(() => {
  const $ = id => document.getElementById(id);
  const ua = navigator.userAgent || '';
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };
  const sess = (k, v) => { try { if (v === undefined) return sessionStorage.getItem(k); sessionStorage.setItem(k, v); } catch { return null; } };
  const standalone = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
  const inApp = () => /Instagram|Line\/|FBAV|FBAN|FB_IAB|FB4A|Messenger|Twitter|MicroMessenger|BytedanceWebview|musical_ly/i.test(ua);
  const iOS = () => /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);
  const android = () => /Android/i.test(ua);
  const INVITE_TTL = 24 * 60 * 60 * 1000;
  let deferred = window.__mjInstallPrompt || null;
  let playWait = [];
  let held = false;
  let tab = 'ios';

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
    const url = new URL(location.href);
    url.searchParams.delete('play');
    const code = readInvite();
    if (code) {
      url.searchParams.set('room', code);
      url.hash = 'table-' + code;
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

  function setTab(next) {
    tab = next;
    document.querySelectorAll('#tuttabs [data-tab]').forEach(btn => {
      const on = btn.dataset.tab === tab;
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
      btn.classList.toggle('on', on);
    });
    document.querySelectorAll('#tut .tutpane').forEach(p => { p.hidden = p.dataset.pane !== tab; });
    const androidBtn = $('tutinstall');
    if (androidBtn) androidBtn.hidden = !(tab === 'android' && deferred);
    const deskBtn = $('tutdeskinstall');
    if (deskBtn) deskBtn.hidden = !(tab === 'desktop' && deferred);
    const fallback = $('tutandroidfall');
    if (fallback) fallback.hidden = tab !== 'android';
    paintQr();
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
    if (!ev) return;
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
  }
  function hide() {
    held = false;
    document.documentElement.classList.remove('tut-boot');
    const tut = $('tut');
    if (tut) tut.hidden = true;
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
    $('tutinstall')?.addEventListener('click', promptInstall);
    $('tutdeskinstall')?.addEventListener('click', promptInstall);
    restoreStandaloneInvite();
    if (shouldShow()) show();
    else hide();
  }

  bind();

  window.mjTutorial = {
    shouldShow, shouldHold, whenPlay, goPlay, detectTab, readInvite, inviteUrl, playHref, standalone, inApp, setTab, show, hide
  };
})();
