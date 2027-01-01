/* Only for notifications: nothing is cached here. A push carries no content; the text is fetched from the game's own server. */
addEventListener('install', () => skipWaiting());
addEventListener('activate', e => e.waitUntil(clients.claim()));
addEventListener('push', e => e.waitUntil((async () => {
  let n = null; try { n = await (await fetch('/api/notice', { cache: 'no-store' })).json(); } catch { }
  await registration.showNotification(n?.title || 'Sea Battle', { body: n?.body || 'Something happened in your game.', tag: n?.code || 'game', renotify: true, icon: '/icon.png', data: { code: n?.code || null } });
})()));
addEventListener('notificationclick', e => { e.notification.close(); e.waitUntil((async () => {
  const code = e.notification.data?.code, open = (await clients.matchAll({ type: 'window', includeUncontrolled: true })).find(c => !/\/review/.test(c.url));
  if (!open) return clients.openWindow(code ? '/#' + code : '/');
  if (code) open.postMessage({ open: code }); try { await open.focus(); } catch { }
})()); });
