// Notifications only. Pages always come from the server, so nobody sees old data.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
// Something shared from another app is kept here until the user has chosen a project.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'POST' || new URL(e.request.url).pathname !== '/share') return;
  e.respondWith((async () => {
    try {
      const f = await e.request.formData(), file = f.getAll('files').find(x => x.size), c = await caches.open('shared');
      await c.delete('/shared/file');
      if (file) await c.put('/shared/file', new Response(file));
      await c.put('/shared/info', new Response(JSON.stringify({ title: f.get('title'), text: f.get('text'), url: f.get('url'), name: file?.name, type: file?.type })));
    } catch {}
    return Response.redirect('/#/share', 303);
  })());
});
self.addEventListener('push', e => {
  const d = e.data ? e.data.json() : { title: 'Ctrl', body: '', url: '/' };
  e.waitUntil((async () => {
    // No buzz for a chat message while Ctrl is open in front. iPhones need every push to be shown.
    const open = /^c\d/.test(d.tag || '') && !/iPhone|iPad/.test(navigator.userAgent) && (await self.clients.matchAll({ type: 'window' })).some(w => w.focused);
    if (!open) await self.registration.showNotification(d.title, { body: d.body, icon: '/icon-192.png', badge: '/icon-192.png', tag: d.tag, renotify: !!d.tag, data: { url: d.url } });
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data.url, self.location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window' });
    if (wins[0]) { await wins[0].focus(); return wins[0].navigate(url); }
    return self.clients.openWindow(url);
  })());
});
