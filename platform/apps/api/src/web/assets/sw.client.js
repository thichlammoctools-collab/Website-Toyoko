// Service worker: chỉ lưu tệp tĩnh (/assets/) để tải nhanh và trang báo mất mạng.
// Không lưu trang đơn hàng, tài khoản, giỏ hàng hay quản trị để không lộ dữ liệu riêng tư.
const VERSION = 'v1';
const STATIC = 'static-' + VERSION;
const OFFLINE = `<!doctype html><html lang="vi"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Mất kết nối</title><body style="font-family:sans-serif;text-align:center;padding:48px 16px"><h1>Mất kết nối mạng</h1><p>Vui lòng kiểm tra mạng rồi thử lại.</p><button onclick="location.reload()" style="padding:12px 24px;font-size:16px;background:#d70000;color:#fff;border:0;border-radius:8px">Thử lại</button></body></html>`;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== STATIC) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith('/assets/')) {
    e.respondWith((async () => {
      const cache = await caches.open(STATIC);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    })());
    return;
  }
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => new Response(OFFLINE, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
  }
});

// Thông báo cho nhân viên bán hàng khi có tiền về (trang quản trị).
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data.json(); } catch { /* nội dung hỏng: vẫn phải hiện một thông báo */ }
  e.waitUntil(self.registration.showNotification(d.title || 'Toyoko Quản lý', { body: d.body || '', tag: d.tag, icon: '/assets/logo.png?v=2', badge: '/assets/logo.png?v=2', data: { url: d.url || '/quan-tri/thong-bao' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data.url, location.origin).href;
  e.waitUntil((async () => {
    for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) {
      if (new URL(c.url).pathname.startsWith('/quan-tri')) { await c.focus(); if ('navigate' in c) await c.navigate(url).catch(() => {}); return; }
    }
    await self.clients.openWindow(url);
  })());
});
