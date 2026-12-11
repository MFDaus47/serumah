// Keeps the map tiles you have already seen on this device, so the map paints instantly next time.
// It never downloads tiles ahead of time: OpenStreetMap's usage policy forbids bulk fetching.
const CACHE = 'tiles-' + new Date().toISOString().slice(0, 7), MAX = 3000 // new cache each month, so old tiles refresh
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('tiles-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())))
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url)
  if (u.origin !== location.origin || !u.pathname.startsWith('/tiles/')) return
  e.respondWith(caches.open(CACHE).then(async (c) => {
    const hit = await c.match(e.request)
    if (hit) return hit
    const r = await fetch(e.request)
    if (r.ok) { c.put(e.request, r.clone()); if (Math.random() < 0.02) c.keys().then((k) => k.slice(0, Math.max(0, k.length - MAX)).forEach((x) => c.delete(x))) }
    return r
  }))
})
