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
const NAV_TIMEOUT_MS = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);

    // Cache entries one by one: a single failed asset (404, flaky network)
    // must not abort installation and leave the app without offline support.
    await Promise.all(APP_SHELL.map(async (path) => {
      try {
        const request = new Request(new URL(path, self.location.href).href, { cache: 'reload' });
        const response = await fetch(request);
        if (response && response.ok) await cache.put(request, response);
      } catch (err) {
        /* Keep installing; the remaining shell assets are still cached. */
      }
    }));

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

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

async function handleNavigate(request) {
  const cache = await caches.open(CACHE_NAME);

  try {
    const response = await withTimeout(fetch(request), NAV_TIMEOUT_MS);
    // Never store an error page as the shell: it would then be served offline.
    if (response && response.ok && response.type === 'basic') {
      await cache.put(INDEX_URL, response.clone());
    }
    return response;
  } catch (err) {
    /* Offline or slow network: fall back to the cached shell below. */
  }

  return (await cache.match(request))
    || (await cache.match(INDEX_URL))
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
    return (await cache.match('./index.html')) || Response.error();
  }
}

function revalidate(cache, request) {
  fetch(request)
    .then((response) => {
      if (response && response.ok && response.type === 'basic') {
        return cache.put(request, response);
      }
    })
    .catch(() => {});
}
