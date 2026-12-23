import { sendBonusPushes } from './data/bonus-push';
import { runNotifications } from './data/notifications';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import type { AppEnv, Env } from './env';
import { errorResponse, isPageFault, logFault } from './lib/errors';
import { health } from './routes/health';
import { catalog } from './routes/catalog';
import { content } from './routes/content';
import { media } from './routes/media';
import { orders } from './routes/orders';
import { auth } from './routes/auth';
import { me } from './routes/me';
import { staffApi } from './routes/staff';
import { warranty } from './routes/warranty';
import { admin } from './admin';
import { webhooks } from './routes/webhooks';
import { expirePendingOrders } from './data/orders';
import { web } from './web';
import { faultPage, notFoundPage } from './web/error-pages';
import { serviceWorker, staticAssets } from './web/static';

const app = new Hono<AppEnv>();

app.use('*', secureHeaders({ referrerPolicy: 'strict-origin-when-cross-origin' }));
/** Tách giao diện: tên miền quản trị chỉ phục vụ /quan-tri (+ tệp dùng chung), tên miền bán hàng chuyển /quan-tri sang tên miền quản trị. */
app.use('*', async (c, next) => {
  const adminHost = c.env.ADMIN_HOST;
  if (!adminHost) return next();
  const url = new URL(c.req.url);
  const path = url.pathname;
  if (url.hostname === adminHost) {
    if (path === '/') return c.redirect('/quan-tri', 302);
    if (['/quan-tri', '/assets/', '/media/', '/sw.js', '/api/v1/staff/', '/api/v1/health'].some((p) => path === p || path.startsWith(p.endsWith('/') ? p : p + '/'))) return next();
    return c.text('Not found', 404);
  }
  if (path === '/quan-tri' || path.startsWith('/quan-tri/')) return c.redirect(`https://${adminHost}${path}${url.search}`, 302);
  return next();
});
app.use('/api/*', async (c, next) => {
  const allowed = (c.env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  return cors({ origin: (o) => (allowed.includes(o) ? o : null), credentials: true, maxAge: 600 })(c, next);
});

const v1 = new Hono<AppEnv>()
  .route('/health', health)
  .route('/catalog', catalog)
  .route('/content', content)
  .route('/webhooks', webhooks)
  .route('/', orders)
  .route('/', auth)
  .route('/', me)
  .route('/', staffApi)
  .route('/', warranty);

app.route('/api/v1', v1);
app.route('/media', media);
app.route('/quan-tri', admin);
app.route('/assets', staticAssets);
app.get('/sw.js', serviceWorker);
app.route('/', web);

app.notFound((c) => (c.req.path.startsWith('/api/') ? c.json({ error: { code: 'not_found', message: 'Không tìm thấy' } }, 404) : notFoundPage(c)));
app.onError((err, c) => (isPageFault(err, c) ? faultPage(c, logFault(err)) : errorResponse(err, c)));

export type ApiType = typeof v1;
export default {
  fetch: app.fetch,
  /** Cron mỗi phút: huỷ đơn chờ thanh toán quá hạn, gửi thông báo đơn hàng. */
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(expirePendingOrders(env.DB));
    ctx.waitUntil(sendBonusPushes(env).catch((e) => console.error('sale push failed', e)));
    ctx.waitUntil(runNotifications(env.DB, env).catch((e) => console.error('notify failed', e)));
  },
};
