/* SM CACAO y Oficina: hace la app instalable y la abre rápido.
   - Las páginas se piden primero a internet (así siempre llegan las actualizaciones); sin señal se usa la guardada.
   - Íconos y archivos propios se guardan en el celular.
   - La base de datos (Supabase) y todo lo de otros sitios NUNCA se guarda: siempre va por internet.
   - SM Notas (/notas/) tiene su propio service worker. */
const CACHE = 'smcacao-v2';
const ARCHIVOS = ['./index.html', './oficina.html', './manifest.json', './manifest-oficina.json', './instalar.js',
  './icon-192.png', './icon-512.png', './icon-maskable-192.png', './icon-maskable-512.png', './apple-touch-icon.png', './favicon-32.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARCHIVOS)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('smcacao-') && k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;   // base de datos y CDN: siempre por internet
  if (url.pathname.includes('/notas/')) return;                                      // SM Notas se maneja sola
  if (e.request.mode === 'navigate') {
    const pagina = url.pathname.endsWith('oficina.html') ? './oficina.html' : './index.html';
    e.respondWith(
      fetch(new Request(e.request.url, { cache: 'no-store' }))
        .then(r => { if (r.ok) { const copia = r.clone(); caches.open(CACHE).then(c => c.put(pagina, copia)); } return r; })
        .catch(() => caches.match(pagina))
    );
    return;
  }
  // íconos y archivos: se usa lo guardado al instante y se actualiza por detrás
  e.respondWith(caches.open(CACHE).then(c => c.match(e.request, { ignoreSearch: true }).then(guardado => {
    const red = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => guardado);
    return guardado || red;
  })));
});

// ---- Avisos al celular (los manda la función push-avisos de Supabase) ----
self.addEventListener('push', e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: 'SM CACAO', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'SM CACAO', {
    body: d.body || '', tag: d.tag || undefined, renotify: !!d.tag,
    icon: 'icon-192.png', badge: 'icon-maskable-192.png', data: { url: d.url || './index.html?app=1' }
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const destino = new URL(e.notification.data?.url || './index.html?app=1', self.registration.scope).href;
  e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ws => {
    const w = ws.find(x => x.url.split('#')[0].split('?')[0] === destino.split('#')[0].split('?')[0]);
    if (w) { w.focus(); return w.navigate ? w.navigate(destino) : null; }
    return clients.openWindow(destino);
  }));
});
