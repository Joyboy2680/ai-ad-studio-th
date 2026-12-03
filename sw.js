const CACHE_NAME = 'ai-ad-studio-th-v3-flow';
const CORE_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './minimal-theme.css',
  './manifest.webmanifest',
  './js/app.js',
  './js/addons.js',
  './js/desktop-bridge.js',
  './js/gemini.js',
  './js/presets.js',
  './js/drive.js',
  './js/ugc-canvas.js',
  './js/studio-pro.js',
  './js/trends.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(event.request)
      .then((res) => {
        const clone = res.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone)).catch(() => {});
        return res;
      })
      .catch(() => caches.match(event.request))
  );
});
