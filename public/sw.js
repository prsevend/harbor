const CACHE = 'harbor-shell-v75';
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/styles.css', '/mobile.css', '/tree.css', '/fonts.css', '/upgrade.css', '/custom-select.css', '/redesign.css', '/mobile-fix.css', '/vanta-bg.css', '/audio-bg.css', '/lock.css', '/ui-refresh.css', '/overview-analytics.css', '/themes.css', '/polish.css', '/chat.css', '/icons.js', '/tree.js', '/vanta-bg.js', '/audio-bg.js', '/custom-select.js', '/lock.js', '/typing-guard.js', '/usage-chart-line.js', '/overview-analytics.js', '/chat-markdown.js', '/chat-defaults.js', '/chat-slash.js', '/harbor-demo.js', '/app.js', '/harbor-mark.svg'];
const CORE = new Set(SHELL.filter((url) => url !== '/manifest.webmanifest'));
const STATIC = (p) => CORE.has(p) || p.startsWith('/icons/') || p.startsWith('/fonts/') || p.startsWith('/vendor/') || p === '/harbor-mark.svg' || p === '/manifest.webmanifest';

function updateCache(cache, request, response) {
  if (!response || !response.ok) return;
  cache.put(request, response.clone()).catch(() => {});
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(SHELL.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname === '/sw.js' || url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match('/index.html');
      const network = fetch(request, { cache: 'no-store' })
        .then((response) => {
          if (response && response.ok) cache.put('/index.html', response.clone()).catch(() => {});
          return response;
        })
        .catch(() => null);
      if (cached) {
        event.waitUntil(network.then(() => {}).catch(() => {}));
        return cached;
      }
      const response = await network;
      if (response) return response;
      return new Response('Harbor is offline and its app shell is not cached yet. Open Harbor while the server is running once.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
    })());
    return;
  }

  if (!STATIC(url.pathname)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request);
    if (cached) {
      event.waitUntil(fetch(request).then((response) => updateCache(cache, request, response)).catch(() => {}));
      return cached;
    }
    try {
      const response = await fetch(request);
      updateCache(cache, request, response);
      return response;
    } catch (error) {
      return Response.error();
    }
  })());
});
