/* FlexRiders admin: shows alerts pushed by the server (new website enquiries and chat messages), even when
   the dashboard is closed. Served at /admin/sw.js so it covers the whole dashboard. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : '' };
  }
  const scope = self.registration.scope;
  event.waitUntil(
    self.registration.showNotification(data.title || 'FlexRiders', {
      body: data.body || 'Something new in the admin dashboard.',
      icon: new URL('app-icon-192.png', scope).href,
      badge: new URL('app-icon-192.png', scope).href,
      tag: data.tag || undefined,
      renotify: Boolean(data.tag),
      requireInteraction: true,
      data: { url: new URL(data.url || '', scope).href },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || self.registration.scope;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      const open = wins.find((w) => w.url.startsWith(self.registration.scope));
      if (open) {
        open.postMessage({ type: 'open-url', url });
        return open.focus();
      }
      return self.clients.openWindow(url);
    })
  );
});
