const CACHE_NAME = 'pocket-pro-v2';
const SHELL_URL = './index.html';
const APP_SHELL = [
  './',
  SHELL_URL,
  './manifest.json',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Precache individually so one unavailable asset cannot abort installation
    // and leave the app with no offline support at all.
    await Promise.all(APP_SHELL.map((url) => cache.add(url).catch(() => {})));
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
    event.respondWith(handleNavigate(request, url));
    return;
  }

  event.respondWith(handleAsset(request));
});

function isShellUrl(url) {
  return url.pathname.endsWith('/') || url.pathname.endsWith('/index.html');
}

function isCacheable(response) {
  // Never store error pages or redirected responses: a single cached 404 would
  // otherwise replace the app shell and break the app offline.
  return !!response && response.ok && response.type === 'basic' && !response.redirected;
}

async function handleNavigate(request, url) {
  try {
    const response = await fetch(request);
    if (isShellUrl(url) && isCacheable(response)) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(SHELL_URL, response.clone());
    }
    return response;
  } catch {
    const cache = await caches.open(CACHE_NAME);
    const cached = (await cache.match(SHELL_URL)) || (await cache.match('./'));
    return cached || new Response('You are offline and the app is not cached yet.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    });
  }
}

async function handleAsset(request) {
  const cached = await caches.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (isCacheable(response)) {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(request, response.clone());
    }
    return response;
  } catch {
    return Response.error();
  }
}
