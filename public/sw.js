// Shows push notifications, and a friendly page when there is no connection.
// It deliberately caches nothing personal.
self.addEventListener('install', e => { e.waitUntil(caches.open('offline-1').then(c => c.add('/offline.html'))); self.skipWaiting() })
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()))
self.addEventListener('fetch', e => {
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match('/offline.html')))
})
self.addEventListener('push', e => {
  const n = e.data ? e.data.json() : { title: 'The Little Wins Club', body: 'Something sweet is waiting.', url: '/' }
  e.waitUntil(self.registration.showNotification(n.title, { body: n.body, tag: n.tag, icon: '/icon-192.png', data: { url: n.url } }))
})
self.addEventListener('notificationclick', e => {
  e.notification.close()
  const url = new URL(e.notification.data?.url ?? '/', self.location.origin).href
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async open => {
    const tab = open.find(c => 'focus' in c)
    if (tab) { await tab.focus(); return tab.navigate(url).catch(() => {}) }
    return self.clients.openWindow(url)
  }))
})
