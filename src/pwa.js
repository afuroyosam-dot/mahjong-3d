/* PWA：安裝提示、更新提示、獨立視窗橫向鎖定。大廳才顯示安裝，打牌中不打斷。 */
(() => {
  const $ = id => document.getElementById(id);
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };
  const ua = navigator.userAgent || '';
  const standalone = () => matchMedia('(display-mode: standalone)').matches || matchMedia('(display-mode: fullscreen)').matches || navigator.standalone === true;
  const inApp = () => /Instagram|Line\/|FBAV|FBAN|FB_IAB|FB4A|Messenger|Barcelona|Threads|Twitter|MicroMessenger|BytedanceWebview|musical_ly/i.test(ua);
  const iOS = () => /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1);
  const iOSSafari = () => iOS() && /Safari/i.test(ua) && !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\//i.test(ua);
  const inLobby = () => { const lobby = $('lobby'); return lobby && !lobby.hidden; };
  let deferred = null, refreshing = false;

  function hideInstall() { const box = $('pwa'); if (box) box.hidden = true; }
  function showInstall(kind) {
    const box = $('pwa'); if (!box || standalone() || store('mj-pwa-hide') === '1' || !inLobby()) { hideInstall(); return; }
    box.hidden = false;
    box.dataset.kind = kind;
    $('pwainstall').hidden = kind !== 'android';
    $('pwaios').hidden = kind !== 'ios';
    $('pwainapp').hidden = kind !== 'inapp';
    $('pwacopy').hidden = kind !== 'inapp';
  }
  function refreshInstall() {
    if (standalone() || store('mj-pwa-hide') === '1' || !inLobby() || document.documentElement.classList.contains('tut-boot')) { hideInstall(); return; }
    if (inApp()) { showInstall('inapp'); return; }
    if (deferred) { showInstall('android'); return; }
    if (iOSSafari() || iOS()) { showInstall('ios'); return; }
    hideInstall();
  }

  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; window.__mjInstallPrompt = e; refreshInstall(); });
  window.addEventListener('appinstalled', () => { deferred = null; store('mj-pwa-hide', '1'); hideInstall(); });

  function bindUi() {
    $('pwahide')?.addEventListener('click', () => { store('mj-pwa-hide', '1'); hideInstall(); });
    $('pwainstall')?.addEventListener('click', async () => {
      if (!deferred) return;
      deferred.prompt();
      try { await deferred.userChoice; } catch {}
      deferred = null; hideInstall();
    });
    $('pwacopy')?.addEventListener('click', async () => {
      const url = location.href;
      try { await navigator.clipboard.writeText(url); $('pwacopy').textContent = '已複製連結'; }
      catch {
        const t = document.createElement('textarea'); t.value = url; document.body.append(t); t.select();
        try { document.execCommand('copy'); $('pwacopy').textContent = '已複製連結'; } catch {}
        t.remove();
      }
    });
    $('pwaupdate')?.addEventListener('click', () => {
      const w = window.__mjSW;
      if (w) w.postMessage('SKIP_WAITING');
      else location.reload();
    });
    const lobby = $('lobby');
    if (lobby) new MutationObserver(refreshInstall).observe(lobby, { attributes: true, attributeFilter: ['hidden'] });
    refreshInstall();
  }

  function showUpdate(worker) {
    window.__mjSW = worker;
    const toast = $('pwaupdate');
    if (toast) toast.hidden = false;
  }

  function lockLandscape() {
    if (!standalone()) return;
    const o = screen.orientation;
    if (o && typeof o.lock === 'function') o.lock('landscape').catch(() => {});
  }

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').then(reg => {
      if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing; if (!nw) return;
        nw.addEventListener('statechange', () => {
          if (nw.state === 'installed' && navigator.serviceWorker.controller) showUpdate(nw);
        });
      });
    }).catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!window.__mjSW || refreshing) return;
      refreshing = true; location.reload();
    });
  }

  lockLandscape();
  addEventListener('orientationchange', lockLandscape);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) lockLandscape(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindUi);
  else bindUi();
  window.mjPwa = { refreshInstall, standalone, inApp, iOS, showInstall };
})();
