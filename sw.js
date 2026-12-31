const CACHE_PREFIX = 'pocket-pro-';
const CACHE_NAME = `${CACHE_PREFIX}v2`;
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
const NAVIGATION_TIMEOUT = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Cache entries independently: one missing asset must not abort the whole
    // install and leave the app without an offline shell.
    await Promise.allSettled(
      APP_SHELL.map((url) => cache.add(new Request(url, { cache: 'reload' })))
    );

    const shell = (await cache.match('./index.html')) || (await cache.match('./'));
    if (!shell) throw new Error('App shell could not be cached');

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

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

function fetchWithTimeout(request, timeout) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  return fetch(request, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

function offlineResponse() {
  return new Response('Offline and no cached copy is available.', {
    status: 503,
    statusText: 'Service Unavailable',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
}

async function handleNavigation(request) {
  const cache = await caches.open(CACHE_NAME);
  let networkResponse;

  try {
    networkResponse = await fetchWithTimeout(request, NAVIGATION_TIMEOUT);
    // Never replace the cached shell with an error page.
    if (networkResponse.ok && networkResponse.type === 'basic') {
      await cache.put('./index.html', networkResponse.clone());
      return networkResponse;
    }
  } catch (error) {
    /* Offline or timed out: fall through to the cached shell. */
  }

  return (await cache.match(request, { ignoreSearch: true }))
    || (await cache.match('./index.html'))
    || (await cache.match('./'))
    || networkResponse
    || offlineResponse();
}

async function handleAsset(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  if (cached) {
    // Serve immediately, refresh in the background for the next load.
    fetch(request)
      .then((response) => {
        if (response.ok && response.type === 'basic') {
          return cache.put(request, response);
        }
      })
      .catch(() => {});
    return cached;
  }

  try {
    const response = await fetch(request);
    if (response.ok && response.type === 'basic') {
      await cache.put(request, response.clone());
    }
    return response;
  } catch (error) {
    return offlineResponse();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (url.origin !== self.location.origin) return;

  // Range requests cannot be stored by the Cache API.
  if (request.headers.has('range')) return;

  if (request.mode === 'navigate' || request.destination === 'document') {
    event.respondWith(handleNavigation(request));
    return;
  }

  event.respondWith(handleAsset(request));
});
