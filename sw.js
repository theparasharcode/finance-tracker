const CACHE_NAME = 'pocket-pro-v2';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

// Navigation is network-first, but a hanging connection must not block startup.
const NAV_TIMEOUT_MS = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Each entry is cached on its own: a single failed request (404, flaky host)
    // must not abort the install and leave the app without offline support.
    await Promise.all(
      APP_SHELL.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => {}))
    );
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
    event.respondWith(handleNavigate(request));
    return;
  }

  event.respondWith(handleAsset(request));
});

async function handleNavigate(request) {
  const cache = await caches.open(CACHE_NAME);

  try {
    const response = await withTimeout(fetch(request), NAV_TIMEOUT_MS);
    // Never store an error page as the app shell, otherwise it is served offline.
    if (response && response.ok) {
      await cache.put('./index.html', response.clone());
      return response;
    }
  } catch (err) {
    /* Offline or slow network: fall back to the cached shell below. */
  }

  return (await cache.match(request))
    || (await cache.match('./index.html'))
    || (await cache.match('./'))
    || Response.error();
}

async function handleAsset(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  if (cached) {
    revalidate(cache, request);
    return cached;
  }

  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === 'basic') {
      await cache.put(request, response.clone());
    }
    return response;
  } catch (err) {
    return Response.error();
  }
}

function revalidate(cache, request) {
  fetch(request)
    .then((response) => {
      if (response && response.ok && response.type === 'basic') {
        return cache.put(request, response.clone());
      }
    })
    .catch(() => {});
}

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}
