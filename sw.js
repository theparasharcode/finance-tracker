const CACHE_NAME = 'pocket-pro-v2';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-192-maskable.png',
  './icons/icon-512-maskable.png'
];

const INDEX_URL = new URL('./index.html', self.location.href).href;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Cache entries individually so one missing asset cannot block installation.
    await Promise.all(APP_SHELL.map(async (path) => {
      try {
        const request = new Request(new URL(path, self.location.href).href, { cache: 'reload' });
        const response = await fetch(request);
        if (response && response.ok) await cache.put(request, response);
      } catch (err) {
        // Ignore individual failures; the rest of the shell is still cached.
      }
    }));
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

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
    return;
  }

  event.respondWith(staleWhileRevalidate(request, event));
});

async function handleNavigation(request) {
  try {
    const response = await fetch(request);
    if (!response || !response.ok) throw new Error('Navigation request failed');
    const cache = await caches.open(CACHE_NAME);
    await cache.put(INDEX_URL, response.clone());
    return response;
  } catch (err) {
    const cache = await caches.open(CACHE_NAME);
    return (await cache.match(INDEX_URL))
      || (await cache.match(new URL('./', self.location.href).href))
      || offlineResponse();
  }
}

async function staleWhileRevalidate(request, event) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  const refresh = fetch(request).then(async (response) => {
    if (response && response.ok && response.type === 'basic') {
      await cache.put(request, response.clone());
    }
    return response;
  }).catch(() => null);

  if (cached) {
    event.waitUntil(refresh);
    return cached;
  }

  return (await refresh) || offlineResponse();
}

function offlineResponse() {
  return new Response('Offline', {
    status: 503,
    statusText: 'Offline',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
}
