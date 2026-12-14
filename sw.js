const CACHE_NAME = 'pocket-pro-v2';
const NAVIGATION_TIMEOUT = 4000;
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

const scopeUrl = (path) => new URL(path, self.registration.scope).href;

async function cachedAppShell(cache) {
  return (await cache.match(scopeUrl('./index.html')))
    || (await cache.match(scopeUrl('./')))
    || Response.error();
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const results = await Promise.all(APP_SHELL.map(async (path) => {
      try {
        const response = await fetch(new Request(scopeUrl(path), { cache: 'reload' }));
        if (!response.ok) return false;
        await cache.put(scopeUrl(path), response);
        return true;
      } catch (err) {
        return false;
      }
    }));

    // Keep the worker from activating without the app shell cached.
    if (!results[0] && !results[1]) throw new Error('App shell unavailable');

    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), NAVIGATION_TIMEOUT);

      try {
        const response = await fetch(request, { signal: controller.signal });
        if (response.ok) {
          await cache.put(scopeUrl('./index.html'), response.clone()).catch(() => {});
          return response;
        }
        // Never replace the cached app with an error page (e.g. a 404 route).
        return await cachedAppShell(cache);
      } catch (err) {
        return await cachedAppShell(cache);
      } finally {
        clearTimeout(timer);
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);

    if (cached) {
      fetch(request)
        .then((response) => {
          if (response.ok && response.type === 'basic') {
            return cache.put(request, response.clone());
          }
          return null;
        })
        .catch(() => {});
      return cached;
    }

    try {
      const response = await fetch(request);
      if (response.ok && response.type === 'basic') {
        await cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    } catch (err) {
      return Response.error();
    }
  })());
});
