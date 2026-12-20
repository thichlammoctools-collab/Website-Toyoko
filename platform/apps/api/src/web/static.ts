import { Hono } from 'hono';
import appCss from './assets/app.css';
import adminCss from './assets/admin.css';
import appJs from './assets/app.client.js';
import favicon from './assets/favicon.svg';
import placeholder from './assets/placeholder.svg';
import logo from './assets/logo.png';
import logo512 from './assets/logo-512.png';

const FILES: Record<string, { body: string | ArrayBuffer; type: string }> = {
  'app.css': { body: appCss, type: 'text/css; charset=utf-8' },
  'admin.css': { body: adminCss, type: 'text/css; charset=utf-8' },
  'app.js': { body: appJs, type: 'text/javascript; charset=utf-8' },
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
