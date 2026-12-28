// Shell: newest copy when online, saved copy when offline. Data: kept until a new version is published.
const SHELL = 'shell-3', DATA = 'data-1'
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(SHELL).then(c => c.addAll(['./', 'style.css', 'timeline.js', 'climb.js', 'app.js', 'icon.svg']))) })
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin) return
  if (u.pathname.includes('/data/') && u.searchParams.has('v')) return e.respondWith(caches.open(DATA).then(async c => {
    const hit = await c.match(e.request); if (hit) return hit
    const r = await fetch(e.request); if (!r.ok) return r
    if (/family\.(bin|json)$/.test(u.pathname)) for (const old of await c.keys()) if (new URL(old.url).searchParams.get('v') !== u.searchParams.get('v')) await c.delete(old)
    await c.put(e.request, r.clone()); return r
  }))
  e.respondWith(fetch(e.request).then(async r => { if (r.ok) (await caches.open(SHELL)).put(e.request, r.clone()); return r }).catch(() => caches.match(e.request, { ignoreSearch: true })))
})
