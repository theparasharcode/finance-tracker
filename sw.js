const CACHE_NAME = 'pocket-pro-v2';
const NAVIGATION_TIMEOUT = 3500;
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

const scopeUrl = (path) => new URL(path, self.registration.scope).href;

async function openCache() {
  return caches.open(CACHE_NAME);
}

async function cachedAppShell(cache) {
  return (await cache.match(scopeUrl('./index.html')))
    || (await cache.match(scopeUrl('./')))
    || (await cache.match('./index.html'))
    || (await cache.match('./'));
}

function offlinePage() {
  return new Response(
    '<!doctype html><html lang="en"><head><meta charset="utf-8">'
      + '<meta name="viewport" content="width=device-width, initial-scale=1">'
      + '<title>Pocket Pro — Offline</title>'
      + '<style>body{margin:0;min-height:100dvh;display:grid;place-items:center;background:#0b1220;color:#e8eefc;font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}'
      + 'main{max-width:22rem;padding:2rem;text-align:center}h1{font-size:1.4rem;margin:0 0 .6rem}p{margin:0;color:#94a3b8}</style>'
      + '</head><body><main><h1>Pocket Pro</h1><p>You are offline and this app has not been saved for offline use yet. Reconnect once, then reopen it.</p></main></body></html>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}

async function precache() {
  const cache = await openCache();
  let shellCached = false;

  await Promise.all(APP_SHELL.map(async (path) => {
    try {
      const url = scopeUrl(path);
      const response = await fetch(new Request(url, { cache: 'reload' }));
      if (!response || !response.ok) return;
      await cache.put(url, response);
      if (path === './' || path === './index.html') shellCached = true;
    } catch (err) {
      // A single missing optional asset must not abort the whole install.
    }
  }));

  if (!shellCached) throw new Error('App shell could not be cached');
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    await precache();
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith('pocket-pro-') && key !== CACHE_NAME)
        .map((key) => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

async function handleNavigation(event) {
  const { request } = event;
  const cache = await openCache();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), NAVIGATION_TIMEOUT);

  try {
    const response = await fetch(request, { signal: controller.signal });
    if (response && response.ok) {
      event.waitUntil(
        cache.put(scopeUrl('./index.html'), response.clone()).catch(() => {})
      );
      return response;
    }
    return (await cachedAppShell(cache)) || offlinePage();
  } catch (err) {
    return (await cachedAppShell(cache)) || offlinePage();
  } finally {
    clearTimeout(timer);
  }
}

async function handleAsset(event) {
  const { request } = event;
  const cache = await openCache();
  const cached = await cache.match(request);

  if (cached) {
    event.waitUntil((async () => {
      try {
        const response = await fetch(request);
        if (response && response.ok && response.type === 'basic') {
          await cache.put(request, response);
        }
      } catch (err) {
        // Keep serving the cached copy while offline.
      }
    })());
    return cached;
  }

  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === 'basic') {
      event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
    }
    return response;
  } catch (err) {
    return Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(event));
    return;
  }

  event.respondWith(handleAsset(event));
});
