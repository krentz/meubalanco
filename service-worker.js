const CACHE = 'meubalanco-v30';

// Casca do app, pré-cacheada na instalação.
const ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon-192.png',
  '/icon-512.png',
  '/firebase-config.js',
  '/css/tokens.css',
  // módulos de interface
  '/js/app.js',
  '/js/auth.js',
  '/js/cloud.js',
  '/js/config.js',
  '/js/navegacao.js',
  '/js/importar-ui.js',
  '/js/metodo-ui.js',
  '/js/diagnostico-ui.js',
  '/js/pixel.js',
  // lógica pura (compartilhada com os testes)
  '/js/lib/migracao.js',
  '/js/lib/html.js',
  '/js/lib/valores.js',
  '/js/lib/parse-csv.js',
  '/js/lib/parse-ofx.js',
  '/js/lib/bancos.js',
  '/js/lib/extrato.js',
  '/js/lib/categorias.js',
  '/js/lib/assinaturas.js',
  '/js/lib/parcelas.js',
  '/js/lib/encargos.js',
  '/js/lib/raiox.js',
  '/js/lib/importar.js',
  '/js/lib/metodo.js',
  '/js/lib/conteudo-metodo.js',
  '/js/lib/diagnostico.js',
  '/js/lib/pdf-diagnostico.js',
  '/js/lib/entitlements.js',
  '/js/lib/sync-doc.js',
  // página pública do Raio-X: funciona offline, que é a promessa de venda
  '/raio-x/',
  '/raio-x/index.html',
  '/js/raiox-ui.js',
  '/js/pdf-leitor.js',
  '/js/lib/pdf-linhas.js',
  '/js/lib/fatura-pdf.js'
];

self.addEventListener('install', e => {
  // addAll falha inteiro se um único recurso falhar; cacheia um a um para que
  // um asset novo com erro não impeça a instalação do service worker.
  e.waitUntil(
    caches.open(CACHE).then(c =>
      Promise.all(ASSETS.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {})))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys =>
    Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))
  ));
  self.clients.claim();
});

// Estratégia:
//  - navegação (abrir/recarregar a página): network-first; offline, tenta a URL
//    exata e depois cai na casca do app (/index.html). Sem esse último degrau,
//    abrir offline uma URL com query string (?emu=1, ?fbclid=... de anúncio)
//    dava erro de rede, porque só '/' e '/index.html' estão pré-cacheados.
//  - mesma origem (JS/assets do app): network-first → sempre fresco online,
//    cai pro cache quando offline.
//  - origem externa (CDN: Firebase, fontes, ícones, SheetJS): cache-first com
//    cache em runtime → depois do primeiro carregamento online, funciona offline.
// CDNs que o app usa e que valem cache para funcionar offline. Qualquer outra
// origem (Cakto, Facebook, APIs do Firestore/Auth) passa direto pelo navegador:
// o service worker não intercepta. Antes ele interceptava tudo, e as buscas
// feitas pelo service worker obedecem à CSP do próprio service-worker.js; por
// isso o script de upsell da Cakto e o Pixel falhavam para quem já tinha o app
// instalado. A CSP do service-worker.js está no firebase.json e libera só estes.
const CDN_CACHEAVEIS = new Set([
  'www.gstatic.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'cdn.jsdelivr.net',
]);

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  if (!sameOrigin && !CDN_CACHEAVEIS.has(url.hostname)) return;
  // Vídeos ficam com o navegador (pedidos em partes, sem cache do SW).
  if (sameOrigin && url.pathname.startsWith('/midia/')) return;
  const isNavigation = req.mode === 'navigate' ||
    (req.headers.get('accept') || '').includes('text/html');

  if (sameOrigin && isNavigation) {
    e.respondWith(
      fetch(req)
        .then(res => { cachePut(req, res.clone()); return res; })
        .catch(async () => {
          return (await caches.match(req)) ||
                 (await caches.match('/index.html')) ||
                 (await caches.match('/')) ||
                 Response.error();
        })
    );
    return;
  }

  if (sameOrigin) {
    e.respondWith(
      fetch(req)
        .then(res => { cachePut(req, res.clone()); return res; })
        .catch(async () => (await caches.match(req)) || Response.error())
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
  // Respostas opacas/parciais não servem de fallback offline.
  if (res && res.status === 200 && res.type !== 'opaque') {
    caches.open(CACHE).then(c => c.put(req, res)).catch(() => {});
  }
}
