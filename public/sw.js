/* CLEOPAD service worker: shell offline, caché de assets y Web Push. Nunca cachea /api salvo lecturas públicas de mercado (con respaldo offline). */
const VERSION = 'cleopad-v5';
const SHELL = 'shell-' + VERSION;
const ASSETS = 'assets-' + VERSION;
const DATA = 'data-' + VERSION;
const LOGOS = 'logos-' + VERSION;
const PRECACHE = ['/', '/offline.html', '/logo.svg', '/icon-192.png', '/manifest.webmanifest'];
const DATA_PATHS = ['/api/market/explore', '/api/market/live', '/api/fees', '/api/verified/tokens', '/api/verified/users', '/api/swap/config'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => !k.endsWith(VERSION)).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (req.mode === 'navigate') {
    // Red primero; sin conexión, el shell guardado (la app carga y muestra los datos guardados) o la página sin conexión.
    event.respondWith(fetch(req).then((res) => { const copy = res.clone(); caches.open(SHELL).then((c) => c.put('/', copy)); return res; }).catch(async () => (await caches.match('/')) || (await caches.match('/offline.html'))));
    return;
  }
  if (url.pathname.startsWith('/api/logo/')) {
    // Logos de tokens: se muestra lo guardado al instante, pero SIEMPRE se refresca en segundo plano (así un cambio de imagen
    // o una imagen oculta por moderación llega a todos en la siguiente visita). Solo se guardan las que cargaron bien.
    let finish = () => {};
    event.waitUntil(new Promise((resolve) => { finish = resolve; }));
    event.respondWith(caches.open(LOGOS).then(async (cache) => {
      const hit = await cache.match(req);
      const net = fetch(req).then(async (res) => {
        if (res.ok || res.type === 'opaque') { await cache.put(req, res.clone()); const keys = await cache.keys(); if (keys.length > 400) await cache.delete(keys[0]); }
        else if (res.status === 404) await cache.delete(req);
        return res;
      }).catch(() => hit || Response.error());
      net.then(() => finish(), () => finish());
      return hit || net;
    }));
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    if (!DATA_PATHS.includes(url.pathname)) return; // el resto de la API va siempre a la red
    event.respondWith(fetch(req).then((res) => { if (res.ok) { const copy = res.clone(); caches.open(DATA).then((c) => c.put(req, copy)); } return res; }).catch(async () => (await caches.match(req)) || new Response(JSON.stringify({ error: 'Sin conexión' }), { status: 503, headers: { 'content-type': 'application/json' } })));
    return;
  }
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/avatars/') || /\.(png|svg|webmanifest|woff2?)$/.test(url.pathname)) {
    // Archivos con hash o estáticos: caché primero, y se refresca en segundo plano.
    event.respondWith(caches.open(ASSETS).then(async (cache) => {
      const hit = await cache.match(req);
      const net = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    }));
  }
});

// ───────── Web Push ─────────
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { title: 'CLEOPAD', body: event.data ? event.data.text() : '' }; }
  event.waitUntil(self.registration.showNotification(data.title || 'CLEOPAD', {
    body: data.body || '', icon: '/icon-192.png', badge: '/icon-192.png', tag: data.tag || 'cleopad', renotify: false,
    data: { url: data.url || '/', mint: data.mint || null }, vibrate: [60, 40, 60],
  }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/', self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) if ('focus' in c) return c.focus();
    return self.clients.openWindow(target);
  }));
});
