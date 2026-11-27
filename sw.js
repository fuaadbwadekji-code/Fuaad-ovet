/* OVET — mode hors ligne (gratuit). Service worker : garde le site, les produits et les images
   sur l'appareil. Les commandes passées sans Internet sont envoyées au retour du réseau (voir app.js). */
const V = 'v1';
const SHELL = 'ovet-shell-' + V, DATA = 'ovet-data-' + V, ASSETS = 'ovet-assets-' + V, IMGS = 'ovet-img-' + V;
const KEEP = [SHELL, DATA, ASSETS, IMGS];
const SHELL_URLS = ['./', 'index.html', 'app.js?v=20261127a', 'config.js', 'manifest.json', 'icon-192.png', 'icon-512.png'];
const LIBS = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2',
  'https://cdn.jsdelivr.net/npm/@emailjs/browser@4/dist/email.min.js',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
  'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'
];
const DATA_RE = /\/rest\/v1\/(products|categories|settings)(\?|$)/;

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    await Promise.allSettled(SHELL_URLS.map(u => c.add(u)));
    const a = await caches.open(ASSETS);
    await Promise.allSettled(LIBS.map(u => fetch(u, { mode: 'no-cors' }).then(r => a.put(u, r))));
    self.skipWaiting();
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (!KEEP.includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

const okToCache = (r) => r && (r.ok || r.type === 'opaque');
async function cacheFirst(req, name, limit) {
  const c = await caches.open(name);
  const hit = await c.match(req);
  if (hit) return hit;
  try {
    const r = await fetch(req);
    if (okToCache(r)) { c.put(req, r.clone()); if (limit) trim(c, limit); }
    return r;
  } catch (e) { return hit || Response.error(); }
}
async function trim(cache, max) {
  const keys = await cache.keys();
  if (keys.length > max) for (let i = 0; i < keys.length - max; i++) await cache.delete(keys[i]);
}
async function staleWhileRevalidate(req, name) {
  const c = await caches.open(name);
  const hit = await c.match(req);
  const net = fetch(req).then(r => { if (okToCache(r)) c.put(req, r.clone()); return r; }).catch(() => null);
  return hit || (await net) || Response.error();
}
function networkFirst(req, name, timeout) {
  return new Promise(async (resolve) => {
    const c = await caches.open(name);
    let done = false;
    const t = setTimeout(async () => { const m = await c.match(req); if (m && !done) { done = true; resolve(m); } }, timeout);
    try {
      const r = await fetch(req);
      if (okToCache(r)) c.put(req, r.clone());
      if (!done) { done = true; clearTimeout(t); resolve(r); }
    } catch (e) {
      clearTimeout(t);
      if (!done) { done = true; resolve((await c.match(req)) || Response.error()); }
    }
  });
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const c = await caches.open(SHELL);
      try {
        const r = await Promise.race([fetch(req), new Promise((_, rej) => setTimeout(rej, 4000))]);
        if (r && r.ok) c.put('index.html', r.clone());
        return r;
      } catch (err) {
        return (await c.match('index.html')) || (await c.match('./')) || Response.error();
      }
    })());
    return;
  }
  if (/\.supabase\.co$/.test(url.hostname)) {
    if (DATA_RE.test(url.pathname + url.search)) { e.respondWith(networkFirst(req, DATA, 5000)); return; }
    if (url.pathname.includes('/storage/v1/')) { e.respondWith(cacheFirst(req, IMGS, 500)); return; }
    return; // commandes, clients… : toujours en direct
  }
  if (url.origin === location.origin) {
    if (/\.(png|jpe?g|webp|gif|svg|ico)$/i.test(url.pathname)) { e.respondWith(cacheFirst(req, IMGS, 500)); return; }
    if (url.search.includes('v=')) { e.respondWith(cacheFirst(req, SHELL)); return; }
    e.respondWith(staleWhileRevalidate(req, SHELL));
    return;
  }
  if (req.destination === 'image') { e.respondWith(cacheFirst(req, IMGS, 500)); return; }
  if (/jsdelivr|unpkg|googleapis|gstatic/.test(url.hostname)) { e.respondWith(cacheFirst(req, ASSETS)); return; }
});
