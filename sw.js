const CACHE_VERSION = 'daily-countdown-v3';
const APP_SHELL_CACHE = `${CACHE_VERSION}-shell`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;
const FONT_CACHE = `${CACHE_VERSION}-fonts`;

const PRECACHE_RELATIVE_PATHS = [
  './',
  './index.html',
  './manifest.json',
  './backgrounds/anime-sky.svg',
  './icons/app-icon.svg',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

function toScopedUrl(relativePath) {
  return new URL(relativePath, self.registration.scope).href;
}

self.addEventListener('install', (event) => {
  const precacheUrls = PRECACHE_RELATIVE_PATHS.map(toScopedUrl);

  event.waitUntil(
    caches
      .open(APP_SHELL_CACHE)
      .then((cache) => cache.addAll(precacheUrls))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  const activeCaches = new Set([APP_SHELL_CACHE, RUNTIME_CACHE, FONT_CACHE]);

  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter((name) => !activeCaches.has(name))
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function isViteDevAsset(pathname) {
  return (
    pathname.startsWith('/@') ||
    pathname.startsWith('/src/') ||
    pathname.startsWith('/node_modules/')
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') {
    return;
  }

  const url = new URL(request.url);
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return;
  }

  // 開發伺服器 HMR 與原始模組不介入快取，避免影響開發熱更新
  if (url.origin === self.location.origin && isViteDevAsset(url.pathname)) {
    return;
  }

  // Google Fonts：Cache-First + 背景更新，確保離線仍能呈現襯線與中文無襯線字體
  if (
    url.origin === 'https://fonts.googleapis.com' ||
    url.origin === 'https://fonts.gstatic.com'
  ) {
    event.respondWith(
      caches.open(FONT_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((response) => {
            if (response && (response.ok || response.type === 'opaque')) {
              cache.put(request, response.clone());
            }
            return response;
          })
          .catch(() => cached || Response.error());

        return cached || networkPromise;
      }),
    );
    return;
  }

  // 頁面導覽請求：Network-First，離線或飛航模式秒退回快取之 App Shell
  if (request.mode === 'navigate') {
    const indexUrl = toScopedUrl('./index.html');
    const rootUrl = toScopedUrl('./');

    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(APP_SHELL_CACHE).then((cache) => {
              cache.put(indexUrl, copy);
            });
          }
          return response;
        })
        .catch(async () => {
          const cachedIndex = await caches.match(indexUrl);
          if (cachedIndex) return cachedIndex;
          const cachedRoot = await caches.match(rootUrl);
          return cachedRoot || Response.error();
        }),
    );
    return;
  }

  // 同源靜態資源（JS / CSS / 圖示 / manifest）：Cache-First 搭配背景更新
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.open(RUNTIME_CACHE).then(async (cache) => {
        const cached =
          (await cache.match(request)) || (await caches.match(request));

        const fetchAndCache = fetch(request)
          .then((response) => {
            if (response && response.ok) {
              cache.put(request, response.clone());
            }
            return response;
          })
          .catch(() => cached || Response.error());

        return cached || fetchAndCache;
      }),
    );
  }
});
