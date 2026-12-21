import { Hono } from 'hono';
import appCss from './assets/app.css';
import adminCss from './assets/admin.css';
import promoCss from './assets/admin-promo.css';
import reportCss from './assets/admin-report.css';
import staffCss from './assets/admin-staff.css';
import settingsCss from './assets/admin-settings.css';
import promoJs from './assets/admin-promo.client.js';
import appJs from './assets/app.client.js';
import adminJs from './assets/admin.client.js';
import productJs from './assets/product-form.client.js';
import pwaJs from './assets/pwa.client.js';
import swJs from './assets/sw.client.js';
import favicon from './assets/favicon.svg';
import placeholder from './assets/placeholder.svg';
import logo from './assets/logo.png';
import logo512 from './assets/logo-512.png';

const FILES: Record<string, { body: string | ArrayBuffer; type: string }> = {
  'app.css': { body: appCss, type: 'text/css; charset=utf-8' },
  'admin.css': { body: adminCss, type: 'text/css; charset=utf-8' },
  'admin-promo.css': { body: promoCss, type: 'text/css; charset=utf-8' },
  'admin-report.css': { body: reportCss, type: 'text/css; charset=utf-8' },
  'admin-staff.css': { body: staffCss, type: 'text/css; charset=utf-8' },
  'admin-settings.css': { body: settingsCss, type: 'text/css; charset=utf-8' },
  'admin-promo.js': { body: promoJs, type: 'text/javascript; charset=utf-8' },
  'app.js': { body: appJs, type: 'text/javascript; charset=utf-8' },
  'admin.js': { body: adminJs, type: 'text/javascript; charset=utf-8' },
  'product-form.js': { body: productJs, type: 'text/javascript; charset=utf-8' },
  'pwa.js': { body: pwaJs, type: 'text/javascript; charset=utf-8' },
  'favicon.svg': { body: favicon, type: 'image/svg+xml' },
  'placeholder.svg': { body: placeholder, type: 'image/svg+xml' },
  'logo.png': { body: logo, type: 'image/png' },
  'logo-512.png': { body: logo512, type: 'image/png' },
};

/** /assets/*: tệp tĩnh đóng gói trong Worker. Đổi nội dung thì tăng ?v= trong layout. */
export const staticAssets = new Hono().get('/:name', (c) => {
  const f = FILES[c.req.param('name')];
  if (!f) return c.notFound();
  return c.body(f.body, 200, { 'Content-Type': f.type, 'Cache-Control': 'public, max-age=604800, s-maxage=2592000' });
});

/** /sw.js phải ở thư mục gốc để có phạm vi toàn site. Không cache lâu để cập nhật nhanh. */
export const serviceWorker = (c: import('hono').Context) => c.body(swJs, 200, { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', 'Service-Worker-Allowed': '/' });
