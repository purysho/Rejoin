/* Rejoin PWA service worker: precaches the app shell only. Never caches
 * uploads, pack data or results. Bump CACHE_VERSION when the shell changes;
 * old same-prefix caches are removed on activate. Standalone pupil files
 * are separate downloads and are unaffected by this worker. */
const CACHE_VERSION = 'rejoin-v1';
const PRECACHE = ['./', './index.html', './manifest.webmanifest', './student-template.html'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.filter((k) => k.startsWith('rejoin-') && k !== CACHE_VERSION).map((k) => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request).then((res) => {
      if (res.ok && url.pathname.endsWith('.js')) {
        const copy = res.clone();
        caches.open(CACHE_VERSION).then((cache) => cache.put(event.request, copy));
      }
      return res;
    }).catch(() => caches.match('./index.html')))
  );
});
