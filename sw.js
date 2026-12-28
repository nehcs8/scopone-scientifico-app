// Service worker for the offline web app / iOS home-screen app. The build copies this to <app root>/sw.js.
// Everything the game needs (UI, JS engine, model weights) is precached, so it runs with no network at all.
const CACHE_NAME = 'scopone-offline-v17';
const ASSETS = [
  './',
  'index.html',
  'static/style.css',
  'static/card_art.js',
  'static/script.js',
  'static/config.js',
  'static/manifest.json',
  'static/offline/engine.js',
  'static/offline/ai.js',
  'static/offline/backend.js',
  'static/offline/sim_worker.js',
  'static/models/pulcino.bin',
  'static/models/volpe.bin',
  'static/models/leone.bin',
  'static/models/drago.bin',
  'static/icons/icon-180.png',
  'static/icons/icon-192.png',
  'static/icons/icon-512.png',
  'static/cards/back.webp',
  ...['denari', 'coppe', 'bastoni', 'spade'].flatMap((s) => [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => `static/cards/${s}-${v}.webp`)),
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.filter((n) => n !== CACHE_NAME).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
  );
});

// Cache first, then network (and remember whatever else the page asks for)
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) => cache.match(event.request)).then((hit) => hit || fetch(event.request).then((resp) => {
      if (resp && resp.status === 200 && resp.type === 'basic') {
        const copy = resp.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
      }
      return resp;
    }))
  );
});
