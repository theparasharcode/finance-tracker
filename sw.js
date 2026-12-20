const CACHE_PREFIX = 'pocket-pro-';
const CACHE_NAME = CACHE_PREFIX + 'v2';

const CORE_SHELL = [
  './',
  './index.html',
  './manifest.json'
];

const OPTIONAL_SHELL = [
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-180.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    await cache.addAll(CORE_SHELL);
    // A missing optional icon must not prevent the app from installing.
    await Promise.allSettled(OPTIONAL_SHELL.map((url) => cache.add(url)));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
        .map((key) => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response && response.ok) {
          try {
            const cache = await caches.open(CACHE_NAME);
            await cache.put('./index.html', response.clone());
          } catch (err) {
            // Serving the network response matters more than refreshing the cache.
          }
        }
        return response;
      } catch (err) {
        const cache = await caches.open(CACHE_NAME);
        return (await cache.match(request))
          || (await cache.match('./index.html'))
          || (await cache.match('./'))
          || Response.error();
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(request);
    if (cached) return cached;

    try {
      const response = await fetch(request);
      if (response && response.ok && response.type === 'basic') {
        try {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(request, response.clone());
        } catch (err) {
          // Serving the network response matters more than refreshing the cache.
        }
      }
      return response;
    } catch (err) {
      return Response.error();
    }
  })());
});
