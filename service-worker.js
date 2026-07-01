const CACHE = 'meubalanco-v6';
const ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon-192.png',
  '/icon-512.png',
  '/firebase-config.js',
  '/js/app.js',
  '/js/auth.js',
  '/js/cloud.js'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
  ));
  self.clients.claim();
});

// Estratégia:
//  - mesma origem (HTML/JS/assets do app): network-first → sempre fresco online,
//    cai pro cache quando offline.
//  - origem externa (CDN: Firebase, fontes, ícones, SheetJS): cache-first com
//    cache em runtime → depois do primeiro carregamento online, funciona offline.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;

  if (sameOrigin) {
    e.respondWith(
      fetch(req)
        .then(res => { cachePut(req, res.clone()); return res; })
        .catch(() => caches.match(req))
    );
  } else {
    e.respondWith(
      caches.match(req).then(cached =>
        cached || fetch(req).then(res => { cachePut(req, res.clone()); return res; })
      )
    );
  }
});

function cachePut(req, res) {
  if (res && res.status === 200) {
    caches.open(CACHE).then(c => c.put(req, res)).catch(() => {});
  }
}
