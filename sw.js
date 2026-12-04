/* Service worker Studio bawaulin: HANYA meng-cache cangkang aplikasi.
   Respons API GitHub, video, poster, dan data demo tidak pernah di-cache. */
const VERSION = 'studio-v17';
const SHELL = [
  './',
  './index.html',
  './css/app.css',
  './js/md.js',
  './js/kantor-office.js',
  './js/app.js',
  './manifest.webmanifest',
  './fonts/barlow-400-latin.woff2',
  './fonts/barlow-500-latin.woff2',
  './fonts/barlow-600-latin.woff2',
  './fonts/barlow-700-latin.woff2',
  './fonts/barlow-semi-condensed-700-latin.woff2',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function isShell(url) {
  if (url.origin !== self.location.origin) return false;
  const scope = new URL(self.registration.scope);
  if (!url.pathname.startsWith(scope.pathname)) return false;
  const rel = './' + url.pathname.slice(scope.pathname.length);
  return SHELL.includes(rel) || rel === './';
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (!isShell(url)) return; // biarkan jaringan menangani (API, media, demo)
  // Jaringan dulu (agar pembaruan cepat terlihat), cache bila offline.
  e.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(url.origin + url.pathname, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('./index.html')))
  );
});
