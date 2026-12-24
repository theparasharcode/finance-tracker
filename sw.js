const CACHE_NAME = 'pocket-pro-v2';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-180.png'
];
const NAV_TIMEOUT = 3500;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // Add entries one by one: a single missing asset must not abort the install.
    await Promise.all(APP_SHELL.map((url) =>
      cache.add(new Request(url, { cache: 'reload' })).catch(() => {})
    ));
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
    event.respondWith(handleNavigation(event));
    return;
  }

  event.respondWith(handleAsset(event));
});

// Network first so a fresh deploy wins, but a timeout, a network error or an
// error response (captive portal, 5xx) falls back to the precached shell.
async function handleNavigation(event) {
  const { request } = event;
  const cache = await caches.open(CACHE_NAME);
  const cachedShell = () => cache.match('./index.html').then((hit) => hit || cache.match('./'));

  try {
    const response = await fetchWithTimeout(request, NAV_TIMEOUT);
    if (response && response.ok && response.type === 'basic') {
      event.waitUntil(cache.put('./index.html', response.clone()).catch(() => {}));
      return response;
    }
    return (await cachedShell()) || response;
  } catch (err) {
    return (await cachedShell()) || Response.error();
  }
}

// Stale-while-revalidate keeps icons/manifest instant offline and fresh online.
async function handleAsset(event) {
  const { request } = event;
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);

  const network = fetch(request).then((response) => {
    if (response && response.ok && response.type === 'basic') {
      return cache.put(request, response.clone()).catch(() => {}).then(() => response);
    }
    return response;
  }).catch(() => null);

  if (cached) {
    event.waitUntil(network);
    return cached;
  }

  return (await network) || Response.error();
}

function fetchWithTimeout(request, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('network timeout')), ms);
    fetch(request).then(
      (response) => { clearTimeout(timer); resolve(response); },
      (error) => { clearTimeout(timer); reject(error); }
    );
  });
}
