/* 內建瀏覽器偵測，以及跳到系統瀏覽器的網址。邀請參數要一起帶走。 */
function detectInAppKind(ua) {
  const s = String(ua || '');
  if (/Line\//i.test(s)) return 'line';
  if (/Instagram/i.test(s)) return 'instagram';
  if (/Barcelona|Threads/i.test(s)) return 'threads';
  if (/Messenger|Orca|FBAN\/Messenger/i.test(s)) return 'messenger';
  if (/FBAV|FBAN|FB_IAB|FB4A/i.test(s)) return 'facebook';
  if (/Twitter|MicroMessenger|BytedanceWebview|musical_ly/i.test(s)) return 'other';
  return '';
}
function isInAppUa(ua) { return !!detectInAppKind(ua); }
function isLineUa(ua) { return detectInAppKind(ua) === 'line'; }
function isAndroidUa(ua) { return /Android/i.test(String(ua || '')); }
function isIosUa(ua, platform, touchPoints) {
  const s = String(ua || '');
  if (/iPhone|iPad|iPod/i.test(s)) return true;
  return platform === 'MacIntel' && (touchPoints || 0) > 1;
}
function withInviteParams(href, code) {
  const url = new URL(href, 'https://local.invalid');
  url.searchParams.delete('play');
  url.searchParams.delete('openExternalBrowser');
  if (/^\d{4}$/.test(String(code || ''))) {
    url.searchParams.set('room', code);
    url.hash = 'table-' + code;
  }
  return url;
}
function lineExternalUrl(href, code) {
  const url = withInviteParams(href, code);
  url.searchParams.set('openExternalBrowser', '1');
  return url.toString();
}
function androidIntentUrl(href, code) {
  const url = withInviteParams(href, code);
  const fallback = url.toString();
  const hostPath = url.host + url.pathname + url.search;
  return 'intent://' + hostPath + '#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=' + encodeURIComponent(fallback) + ';end';
}
function iosSafariUrl(href, code) {
  const url = withInviteParams(href, code);
  return 'x-safari-https://' + url.host + url.pathname + url.search + url.hash;
}
function buildOpenBrowserHop(href, ua, code) {
  const kind = detectInAppKind(ua);
  if (kind === 'line') return { kind: 'line', url: lineExternalUrl(href, code), auto: true };
  if (isAndroidUa(ua)) return { kind: 'android', url: androidIntentUrl(href, code), auto: true };
  if (isIosUa(ua)) return { kind: 'ios', url: iosSafariUrl(href, code), auto: false };
  return { kind: 'copy', url: withInviteParams(href, code).toString(), auto: false };
}
