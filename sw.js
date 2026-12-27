// Hält nur die App-Dateien vor, damit sie auch bei schwachem Netz startet. Live-Daten werden nie aus dem Speicher gezeigt.
const NAME = 'app-1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== NAME).map(n => caches.delete(n)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  const eigen = e.request.url.startsWith(self.registration.scope), bibliothek = e.request.url.startsWith('https://cdn.jsdelivr.net/npm/maplibre-gl@');
  if (e.request.method !== 'GET' || (!eigen && !bibliothek)) return;
  e.respondWith((async () => {
    const speicher = await caches.open(NAME);
    if (bibliothek) { const da = await speicher.match(e.request); if (da) return da; }
    try { const a = await fetch(e.request); if (a.ok) speicher.put(e.request, a.clone()); return a; }
    catch (f) { const da = await speicher.match(e.request, { ignoreSearch: true }); if (da) return da; throw f; }
  })());
});
