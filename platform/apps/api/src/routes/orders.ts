import { Hono } from 'hono';
import { z } from 'zod';
import { checkoutSchema, PROVINCES, quoteSchema } from '@toyoko/shared';
import type { AppEnv } from '../env';
import { cancelOrderByCustomer, createOrder, getOrderView, quoteCart } from '../data/orders';
import { notFound } from '../lib/errors';
import { clientIp, rateLimit } from '../lib/ratelimit';
import { payosConfig } from '../lib/payos';
import { accountFromToken } from '../data/accounts';

/** Đại lý đăng nhập (Bearer token khách) thì tính giá đại lý; token sai hoặc không có thì coi là khách lẻ. */
async function dealerOf(c: { req: { header: (n: string) => string | undefined }; env: { DB: D1Database } }) {
  const t = /^Bearer ([0-9a-f]{64})$/.exec(c.req.header('authorization') ?? '')?.[1];
  const a = await accountFromToken(c.env.DB, t);
  return a?.type === 'dealer' ? a : null;
}

const NO_STORE = 'no-store';

export const orders = new Hono<AppEnv>()
  .get('/shipping/provinces', (c) => {
    c.header('Cache-Control', 'public, max-age=86400');
    return c.json({ data: PROVINCES });
  })

  .post('/cart/quote', async (c) => {
    await rateLimit(c.env.DB, 'quote', clientIp(c.req.raw), 120, 600);
    const body = quoteSchema.parse(await c.req.json().catch(() => ({})));
    const q = await quoteCart(c.env.DB, { ...body, dealer: !!(await dealerOf(c)) });
    c.header('Cache-Control', NO_STORE);
    return c.json({
      data: {
        lines: q.lines.map(({ image_key, ...l }) => ({ ...l, image: image_key ? `/media/${image_key}` : null })),
        subtotal: q.quote.subtotal, discount: q.quote.discount, shippingFee: q.quote.shippingFee, total: q.quote.total,
        freeShippingThreshold: q.settings.shipping.freeThreshold, coupon: q.coupon,
        paymentMethods: ['cod', ...(q.settings.bank ? ['bank_transfer'] : []), ...(payosConfig(c.env) ? ['payos'] : [])],
      },
    });
  })

  .post('/orders', async (c) => {
    await rateLimit(c.env.DB, 'order', clientIp(c.req.raw), 10, 600);
    const input = checkoutSchema.parse(await c.req.json().catch(() => ({})));
    const order = await createOrder(c.env.DB, input, 'web', Date.now(), { payos: payosConfig(c.env), origin: new URL(c.req.url).origin }, await dealerOf(c));
    c.header('Cache-Control', NO_STORE);
    return c.json({ data: order }, 201);
  })

  .get('/orders/track', async (c) => {
    await rateLimit(c.env.DB, 'track', clientIp(c.req.raw), 30, 600);
    const view = await getOrderView(c.env.DB, c.req.query('code') ?? '', c.req.query('phone') ?? '');
    if (!view) throw notFound('Không tìm thấy đơn hàng. Kiểm tra lại mã đơn và số điện thoại.');
    c.header('Cache-Control', NO_STORE);
    return c.json({ data: view });
  })

  .post('/orders/:code/cancel', async (c) => {
    await rateLimit(c.env.DB, 'cancel', clientIp(c.req.raw), 10, 600);
    const { phone } = z.object({ phone: z.string() }).parse(await c.req.json().catch(() => ({})));
    await cancelOrderByCustomer(c.env.DB, c.req.param('code'), phone);
    c.header('Cache-Control', NO_STORE);
    return c.json({ data: { ok: true } });
  });
