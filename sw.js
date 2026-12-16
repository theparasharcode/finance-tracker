const CACHE_NAME = 'pocket-pro-v2';
const NAVIGATION_TIMEOUT = 4000;
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-180.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Precache each entry separately: one missing asset must not abort the
    // whole install and leave the app without an offline shell.
    await Promise.allSettled(
      APP_SHELL.map((url) => cache.add(new Request(url, { cache: 'reload' })))
    );
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(request.mode === 'navigate' ? networkFirst(request) : staleWhileRevalidate(request));
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = (await cache.match('./index.html')) || (await cache.match('./'));

  const network = fetch(request)
    .then((response) => {
      // A 404/500 page or an opaque response must not overwrite the good
      // offline shell, and is not worth showing when a cached copy exists.
      if (!response.ok || response.type !== 'basic') return undefined;
      cache.put('./index.html', response.clone()).catch(() => {});
      return response;
    })
    .catch(() => undefined);

  if (!cached) return (await network) || Response.error();

  // Prefer fresh HTML, but never leave the app waiting on a stalled connection.
  const timeout = new Promise((resolve) => setTimeout(() => resolve(undefined), NAVIGATION_TIMEOUT));
  return (await Promise.race([network, timeout])) || cached;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  const network = fetch(request)
    .then((response) => {
      if (response.ok && response.type === 'basic') {
        cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    })
    .catch(() => undefined);

  return cached || (await network) || Response.error();
}
