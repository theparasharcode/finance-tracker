const CACHE_PREFIX = 'pocket-pro-';
const CACHE_NAME = CACHE_PREFIX + 'v2';
const NAVIGATION_TIMEOUT = 4000;

const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-180.png',
  './icons/icon-maskable-192.png',
  './icons/icon-maskable-512.png'
];

function withTimeout(promise, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      (error) => { clearTimeout(timer); reject(error); }
    );
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);

    // Cache entries independently so one missing asset cannot abort the install.
    await Promise.allSettled(APP_SHELL.map(async (url) => {
      const response = await fetch(new Request(url, { cache: 'reload' }));
      if (response.ok) await cache.put(url, response);
    }));

    // Keep the previous version's copies for anything the network did not return.
    const previous = (await caches.keys()).filter((key) => key !== CACHE_NAME);
    for (const url of APP_SHELL) {
      if (await cache.match(url)) continue;
      for (const key of previous) {
        const cached = await (await caches.open(key)).match(url);
        if (cached) { await cache.put(url, cached); break; }
      }
    }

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

async function handleNavigation(request) {
  const cache = await caches.open(CACHE_NAME);

  try {
    const response = await withTimeout(fetch(request, { cache: 'no-store' }), NAVIGATION_TIMEOUT);
    if (!response || !response.ok) throw new Error('bad response');
    cache.put('./index.html', response.clone()).catch(() => {});
    return response;
  } catch {
    return (await cache.match('./index.html'))
      || (await cache.match('./'))
      || Response.error();
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  const network = fetch(request).then((response) => {
    if (response && response.ok && response.type === 'basic') {
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  }).catch(() => null);

  if (cached) return cached;
  return (await network) || Response.error();
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    request.mode === 'navigate' ? handleNavigation(request) : staleWhileRevalidate(request)
  );
});
