/* Rejoin PWA service worker.
 *
 * Offline model (build-time templated): __PRECACHE_URLS__ is replaced by
 * scripts/build-student.mjs with the exact list of built assets this scope
 * must serve offline: index.html, compiled CSS/JS chunks (incl. the lazy
 * PDF worker chunks), manifest and student template. Dynamic GETs for
 * same-origin .js/.css/.html/.webmanifest are additionally cached at
 * runtime as a safety net. Bump CACHE_VERSION when the SHELL CODE changes;
 * versioned asset filenames make stale-shell serving effectively impossible,
 * and old same-prefix caches are removed on activate.
 * Never caches uploads, pack data or results: those are files the user
 * picks, never network fetches. Standalone pupil files are unaffected. */
const CACHE_VERSION = 'rejoin-v2';
const PRECACHE = __PRECACHE_URLS__;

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

const STATIC_RE = /\.(?:js|css|html|webmanifest)$/;

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request).then((res) => {
      if (res.ok && STATIC_RE.test(url.pathname)) {
        const copy = res.clone();
        caches.open(CACHE_VERSION).then((cache) => cache.put(event.request, copy));
      }
      return res;
    }).catch(() => caches.match('./index.html')))
  );
});
