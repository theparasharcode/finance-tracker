const CACHE_PREFIX = 'pocket-pro-';
const CACHE_NAME = CACHE_PREFIX + 'v2';
const NAVIGATION_TIMEOUT = 4000;

const scopeUrl = (path) => new URL(path, self.registration.scope).href;
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png'
].map(scopeUrl);
const SHELL_URL = scopeUrl('./index.html');
const ROOT_URL = scopeUrl('./');

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    let shellCached = false;

    // Cache entries individually so one missing optional asset cannot fail the install.
    await Promise.all(APP_SHELL.map(async (url) => {
      try {
        const response = await fetch(url, { cache: 'reload' });
        if (!response.ok) return;
        await cache.put(url, response);
        if (url === SHELL_URL || url === ROOT_URL) shellCached = true;
      } catch (err) {
        /* Keep whatever version is already cached for this URL. */
      }
    }));

    // Abort the update when the new cache has no app shell; the previous worker stays active.
    if (!shellCached) throw new Error('App shell could not be cached');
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
  if (request.headers.has('range')) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  event.respondWith(staleWhileRevalidate(request, event));
});

function isCacheable(response) {
  return Boolean(response && response.ok && response.type === 'basic');
}

function fetchWithTimeout(request, timeout) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  return fetch(request, { signal: controller.signal }).finally(() => clearTimeout(timer));
}

function offlinePage() {
  return new Response(
    '<!doctype html><html lang="en"><head><meta charset="utf-8">'
      + '<meta name="viewport" content="width=device-width,initial-scale=1">'
      + '<title>Pocket Pro — Offline</title></head>'
      + '<body style="margin:0;min-height:100vh;display:grid;place-items:center;'
      + 'background:#0b1220;color:#e8eefc;font-family:system-ui,sans-serif">'
      + '<p>Pocket Pro is offline. Reconnect and reload to continue.</p></body></html>',
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}

function networkFirstNavigation(request) {
  const cachePromise = caches.open(CACHE_NAME);

  const network = fetchWithTimeout(request, NAVIGATION_TIMEOUT).then(async (response) => {
    if (isCacheable(response)) {
      const cache = await cachePromise;
      try {
        await cache.put(SHELL_URL, response.clone());
      } catch (err) {
        /* A full or unavailable cache must not break the response. */
      }
    }
    return response;
  });

  return network.catch(async () => {
    const cache = await cachePromise;
    return (await cache.match(request))
      || (await cache.match(SHELL_URL))
      || (await cache.match(ROOT_URL))
      || offlinePage();
  });
}

function staleWhileRevalidate(request, event) {
  const cachePromise = caches.open(CACHE_NAME);
  let networkResponse = null;

  const network = cachePromise.then((cache) =>
    fetch(request)
      .then((response) => {
        networkResponse = response;
        if (isCacheable(response)) {
          return cache.put(request, response.clone()).catch(() => {});
        }
        return undefined;
      })
      .catch(() => undefined)
  );

  event.waitUntil(network);

  return cachePromise.then(async (cache) => {
    const cached = await cache.match(request);
    if (cached) return cached;
    await network;
    return networkResponse || Response.error();
  });
}
