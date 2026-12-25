/** Đặt trước: sản phẩm hết hàng nhưng còn nhận đặt, khách để lại số điện thoại. */
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { PreorderDonePage, PreorderPage } from './preorder';
import type { Context } from 'hono';
import { render } from './render';
import { notFoundPage } from './error-pages';
import { checkContact, getPreorderSummary, preorderQty, preorderTarget, submitPreorder } from '../data/preorders';
import { clientIp, rateLimit } from '../lib/ratelimit';
import { getStorefront } from '../data/storefront-config';
import { ApiError } from '../lib/errors';

export const preorderRoutes = new Hono<AppEnv>();

type PreorderView = Omit<Parameters<typeof PreorderPage>[0], 'p' | 'v'>;
const preorderPage = (c: Context<AppEnv>, p: Parameters<typeof PreorderPage>[0]['p'], v: Parameters<typeof PreorderPage>[0]['v'], view: PreorderView, status: 200 | 422 | 429 = 200) =>
  render(c, { title: `Đặt trước ${p.name} | Toyoko Quang Phú`, canonical: `/dat-truoc/${p.slug}`, noindex: true }, <PreorderPage p={p} v={v} {...view} />, { private: true, status });
const productPath = (slug: string, sku?: string) => `/san-pham/${slug}${sku ? `?sku=${encodeURIComponent(sku)}` : ''}`;

preorderRoutes.get('/dat-truoc/da-nhan/:id', async (c) => {
  const r = await getPreorderSummary(c.env.DB, c.req.param('id'));
  return r ? render(c, { title: 'Đã nhận yêu cầu đặt trước | Toyoko Quang Phú', canonical: '/dat-truoc/da-nhan', noindex: true }, <PreorderDonePage r={r} />, { private: true }) : notFoundPage(c);
});
const closed = async (c: Context<AppEnv>) => !(await getStorefront(c.env.DB)).selling.preorder;
preorderRoutes.get('/dat-truoc/:slug', async (c) => {
  const sku = c.req.query('sku');
  const t = await preorderTarget(c.env.DB, c.req.param('slug'), sku);
  if (!t) return notFoundPage(c);
  // Hàng đã về hoặc mã ngừng nhận đặt: về trang sản phẩm để mua bình thường.
  if (!t.variant || await closed(c)) return c.redirect(productPath(t.product.slug, sku), 302);
  return preorderPage(c, t.product, t.variant, { quantity: preorderQty(c.req.query('sl')) });
});
preorderRoutes.post('/dat-truoc/:slug', async (c) => {
  const f = await c.req.parseBody();
  const sku = typeof f.sku === 'string' ? f.sku : undefined;
  const t = await preorderTarget(c.env.DB, c.req.param('slug'), sku);
  if (!t) return notFoundPage(c);
  if (!t.variant || await closed(c)) return c.redirect(productPath(t.product.slug, sku), 303);
  const quantity = preorderQty(f.sl);
  const who = checkContact(f);
  const form = { name: who.name, phone: who.rawPhone };
  if (who.errors.name || who.errors.phone) return preorderPage(c, t.product, t.variant, { quantity, form, errors: who.errors }, 422);
  try {
    await rateLimit(c.env.DB, 'preorder', clientIp(c.req.raw), 10, 3600);
  } catch (e) {
    if (e instanceof ApiError) return preorderPage(c, t.product, t.variant, { quantity, form, error: 'Bạn đã gửi nhiều yêu cầu, vui lòng thử lại sau hoặc gọi hotline để được hỗ trợ ngay.' }, 429);
    throw e;
  }
  return c.redirect(`/dat-truoc/da-nhan/${await submitPreorder(c.env.DB, c.env, t.product, t.variant, quantity, who)}`, 303);
});
