const CACHE_NAME = 'pocket-pro-v2';
const NAV_TIMEOUT = 4000;
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(APP_SHELL.map(async (url) => {
      try {
        const response = await fetch(new Request(url, { cache: 'reload' }));
        if (response && response.ok) await cache.put(url, response);
      } catch (err) {
        /* A single missing asset must not abort the offline cache. */
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

async function cachedShell() {
  const cache = await caches.open(CACHE_NAME);
  return (await cache.match('./index.html')) || (await cache.match('./')) || Response.error();
}

async function networkFirstPage(request) {
  const cache = await caches.open(CACHE_NAME);
  let timer;

  try {
    const network = fetch(request).then(async (response) => {
      if (!response || !response.ok) throw new Error('Unavailable');
      try {
        await cache.put('./index.html', response.clone());
      } catch (err) {
        /* Serving the fresh response matters more than caching it. */
      }
      return response;
    });
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Network timeout')), NAV_TIMEOUT);
    });

    return await Promise.race([network, timeout]);
  } catch (err) {
    return cachedShell();
  } finally {
    clearTimeout(timer);
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === 'basic') {
      try {
        await cache.put(request, response.clone());
      } catch (err) {
        /* A response that cannot be cached is still valid to return. */
      }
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

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstPage(request));
    return;
  }

  event.respondWith(cacheFirst(request));
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});
