/* 手洗麻將 service worker。CACHE 由 build.js 寫入建置雜湊。 */
const BUILD = '__BUILD_HASH__';
const PRECACHE = 'mj-precache-' + BUILD;
const PAGES = 'mj-pages-' + BUILD;
const STATIC = 'mj-static-' + BUILD;
const OFFLINE = '/offline.html';
const PRECACHE_URLS = [
  '/offline.html',
  '/manifest.webmanifest',
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
  '/icons/favicon-32.png',
  '/icons/favicon.svg'
];

const skipPath = p => p === '/ws' || p.startsWith('/ws/') || p === '/healthz' || p === '/sw.js' || p === '/api' || p.startsWith('/api/');
const isHtml = req => req.mode === 'navigate' || ((req.headers.get('accept') || '').includes('text/html'));
const isStatic = url => {
  const p = url.pathname;
  if (url.searchParams.has('v')) return true;
  if (/\.(?:js|css|woff2?|ttf|otf|png|jpe?g|webp|svg|gif|ico|mp3|wasm|map)$/i.test(p)) return true;
  if (p.startsWith('/icons/') || p.startsWith('/voices/')) return true;
  const h = url.hostname;
  return h === 'cdn.jsdelivr.net' || h === 'fonts.googleapis.com' || h === 'fonts.gstatic.com';
};

self.addEventListener('install', event => {
  event.waitUntil(caches.open(PRECACHE).then(cache => cache.addAll(PRECACHE_URLS)));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keep = new Set([PRECACHE, PAGES, STATIC]);
    for (const key of await caches.keys()) {
      if (key.startsWith('mj-') && !keep.has(key)) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

async function networkFirstHtml(req) {
  try {
    const fresh = await fetch(req);
    if (fresh && fresh.ok) {
      const cache = await caches.open(PAGES);
      cache.put(req, fresh.clone()).catch(() => {});
    }
    return fresh;
  } catch {
    return (await caches.match(OFFLINE)) || new Response('需要網路才能連線打牌', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}

async function cacheFirst(req) {
  const cached = await caches.match(req);
  if (cached) return cached;
  const fresh = await fetch(req);
  if (fresh && (fresh.ok || fresh.type === 'opaque')) {
    const cache = await caches.open(STATIC);
    cache.put(req, fresh.clone()).catch(() => {});
  }
  return fresh;
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch { return; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (url.origin === self.location.origin && skipPath(url.pathname)) return;
  if (isHtml(req) && url.origin === self.location.origin) {
    event.respondWith(networkFirstHtml(req));
    return;
  }
  if (isStatic(url)) event.respondWith(cacheFirst(req));
});
