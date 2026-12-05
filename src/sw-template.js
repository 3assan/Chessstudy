// Offline support for the website version: keep the app, the engine and the diagram model on the device.
const VERSION = '__VERSION__';
const CORE = __FILES__;
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  // the page and the app's own code: network first, so an update shows on the next reload (not the one
  // after); the big files that rarely change (engine, decoders, fonts, model): cache first
  const big = /\.(wasm|mjs)$|\/(engine|wasm|cmaps|standard_fonts|models|icons|pieces)\//.test(new URL(req.url).pathname);
  if (req.mode === 'navigate' || !big) {
    e.respondWith(fetch(req).then((r) => { if (r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); } return r; })
      .catch(() => caches.match(req).then((r) => r || (req.mode === 'navigate' ? caches.match('./') : Response.error()))));
    return;
  }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(VERSION).then((c) => c.put(req, copy)); }
    return r;
  })));
});
