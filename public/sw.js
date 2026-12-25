// Vemora Host in the background: notifications and a page for when there is no connection.
// Nothing from the account is stored here; pages and prices always come from the server.
const texts = {
  pt: ['Sem conexão', 'Confira a internet e tente de novo. Suas reservas continuam guardadas na sua conta.', 'Tentar novamente'],
  en: ['No connection', 'Check your internet and try again. Your bookings are safe in your account.', 'Try again'],
  es: ['Sin conexión', 'Revisa tu internet e inténtalo de nuevo. Tus reservas siguen guardadas en tu cuenta.', 'Intentar de nuevo'],
};
const offline = () => {
  const lang = texts[navigator.language.slice(0, 2)] ? navigator.language.slice(0, 2) : 'en',
    [title, text, again] = texts[lang];
  return new Response(
    `<!doctype html><html lang="${lang}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · Vemora Host</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;justify-items:center;gap:14px;padding:24px;text-align:center;font:17px/1.55 system-ui,sans-serif;color:#131a2b;background:#fff}h1{font:600 32px/1.15 Georgia,serif;margin:0;color:#14264f}p{margin:0;max-width:36ch;color:#4a546b}a{margin-top:8px;background:#14264f;color:#fff;border-radius:12px;padding:13px 22px;font-weight:600;text-decoration:none}svg{width:64px}</style>
<svg viewBox="0 0 100 100" aria-hidden="true"><path fill="#f26b3a" d="M16 55.4A34 34 0 1 1 84 55.4Z"/><rect fill="#14264f" x="16.7" y="61.5" width="66.6" height="7.8" rx="3.9"/><rect fill="#14264f" x="29.6" y="75.1" width="40.8" height="7.8" rx="3.9"/></svg>
<h1>${title}</h1><p>${text}</p><a href="">${again}</a></html>`,
    { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } },
  );
};
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(offline));
});
self.addEventListener('push', (e) => {
  let m = {};
  try {
    m = e.data.json();
  } catch {}
  e.waitUntil(
    self.registration.showNotification(m.title || 'Vemora Host', { body: m.body || '', tag: m.tag, renotify: !!m.tag, icon: '/icons/icon-192.png', badge: '/icons/badge-96.png', data: { url: m.url || '/' } }),
  );
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  // Only addresses of this site.
  const url = new URL(e.notification.data?.url || '/', self.location.origin);
  if (url.origin !== self.location.origin) return;
  e.waitUntil(
    (async () => {
      const [page] = await self.clients.matchAll({ type: 'window' });
      if (!page) return self.clients.openWindow(url.href);
      await page.focus();
      return page.navigate(url.href);
    })(),
  );
});
