// Receives free Web Push alerts for the patient token page.
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data.json(); } catch (x) {}
  e.waitUntil(self.registration.showNotification(d.title || 'Clinic token', { body: d.body || '', icon: '/favicon.svg', badge: '/favicon.svg', data: { url: d.url || '/' }, vibrate: [120, 60, 120], tag: 'token' }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((cs) => { for (const c of cs) { if ('focus' in c) return c.focus(); } return self.clients.openWindow(e.notification.data.url); }));
});
