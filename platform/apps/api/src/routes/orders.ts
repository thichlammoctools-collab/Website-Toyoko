import { Hono } from 'hono';
import { z } from 'zod';
import { checkoutSchema, PROVINCES, quoteSchema } from '@toyoko/shared';
import type { AppEnv } from '../env';
import { cancelOrderByCustomer, createOrder } from '../data/orders';
import { checkCartItems, quoteCart, type Buyer } from '../data/cart-quote';
import { getOrderView } from '../data/order-lookup';
import { BUYING_PAUSED, getStorefront } from '../data/storefront-config';
import { ApiError, notFound } from '../lib/errors';
import { clientIp, rateLimit } from '../lib/ratelimit';
import { activePayos, loadPayos } from '../data/integrations';
import { PICKUP_ADDRESS } from '../data/admin-order-new';
import { accountFromToken, bearerToken, type Account } from '../data/accounts';
import { attachOrder } from '../data/customer-portal';
import { activeTerms, outstandingFor } from '../data/groups';

/** Tài khoản đang đăng nhập; token sai hoặc không có thì coi là khách vãng lai. */
const accountOf = (c: { req: { header: (n: string) => string | undefined }; env: { DB: D1Database } }) => accountFromToken(c.env.DB, bearerToken(c.req.header('authorization')));
/** Đại lý đăng nhập thì tính giá đại lý, còn lại là khách lẻ. */
async function dealerOf(c: { env: { DB: D1Database } }, a: Account | null): Promise<Buyer | null> {
  return a?.type === 'dealer' ? { email: a.email, terms: await activeTerms(c.env.DB, a.id) } : null;
}

const NO_STORE = 'no-store';

export const orders = new Hono<AppEnv>()
  .get('/shipping/provinces', (c) => {
    c.header('Cache-Control', 'public, max-age=86400');
    return c.json({ data: PROVINCES });
  })

  .post('/cart/check', async (c) => {
    await rateLimit(c.env.DB, 'cart-check', clientIp(c.req.raw), 240, 600);
    const list = z.array(z.string().min(1).max(80)).max(50).optional();
    const body = z.object({ ids: list, skus: list }).parse(await c.req.json().catch(() => ({})));
    c.header('Cache-Control', NO_STORE);
    return c.json({ data: await checkCartItems(c.env.DB, body) });
  })

  .post('/cart/quote', async (c) => {
    const buyer = await dealerOf(c, await accountOf(c));
    // Đại lý sửa số lượng nhiều dòng liên tục nên có bộ đếm riêng, rộng hơn
    if (buyer) await rateLimit(c.env.DB, 'quote-dealer', buyer.email, 600, 600);
    else await rateLimit(c.env.DB, 'quote', clientIp(c.req.raw), 120, 600);
    const body = quoteSchema.parse(await c.req.json().catch(() => ({})));
    const q = await quoteCart(c.env.DB, { ...body, shippingFee: body.pickup ? 0 : undefined, dealer: !!buyer, terms: buyer?.terms, reportStock: !!buyer });
    const on = q.settings.payment;
    let credit: { days: number; mode: string; limit: number; remaining: number | null; group: string } | null = null;
    if (buyer?.terms && buyer.terms.debt_days > 0) {
      const t = buyer.terms;
      credit = { days: t.debt_days, mode: t.debt_mode, limit: t.credit_limit, group: t.name, remaining: t.credit_limit > 0 ? Math.max(t.credit_limit - (await outstandingFor(c.env.DB, buyer.email)), 0) : null };
    }
    c.header('Cache-Control', NO_STORE);
    return c.json({
      data: {
        lines: q.lines.map(({ image_key, ...l }) => ({ ...l, image: image_key ? `/media/${image_key}` : null })),
        subtotal: q.quote.subtotal, discount: q.quote.discount, shippingFee: q.quote.shippingFee, total: q.quote.total,
        freeShippingThreshold: buyer?.terms?.free_ship_threshold ?? q.settings.shipping.freeThreshold, coupon: q.coupon, group: buyer?.terms ? { name: buyer.terms.name, discount: q.groupDiscount } : null, credit, stock: q.stock,
        paymentMethods: [...(on.cod ? ['cod'] : []), ...(on.bankTransfer && q.settings.bank ? ['bank_transfer'] : []), ...(on.payos && (await loadPayos(c.env)) ? ['payos'] : [])],
      },
    });
  })

  .post('/orders', async (c) => {
    await rateLimit(c.env.DB, 'order', clientIp(c.req.raw), 10, 600);
    const raw = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    // Nhận tại cửa hàng: khách không nhập địa chỉ, máy chủ tự điền như đơn nhân viên tạo
    if (raw?.pickup === true) raw.shippingAddress = { ...(raw.shippingAddress as object | undefined), ...PICKUP_ADDRESS };
    const input = checkoutSchema.parse(raw);
    if (input.pickup) input.shippingAddress.ward = '';
    const account = await accountOf(c);
    const dealer = await dealerOf(c, account);
    if (!dealer && !(await getStorefront(c.env.DB)).selling.cart) throw new ApiError(403, 'buying_paused', BUYING_PAUSED);
    // Khách đăng nhập mà bỏ trống email thì gửi thông báo đơn về email tài khoản.
    if (account) input.customer.email ??= account.email;
    const order = await createOrder(c.env.DB, input, 'web', Date.now(), { payos: input.paymentMethod === 'payos' ? await activePayos(c.env) : null, origin: new URL(c.req.url).origin }, dealer);
    if (account) await attachOrder(c.env.DB, account.id, order.code).catch((e) => console.error('attach order failed', order.code, e)); // đơn đã đặt xong, không báo lỗi cho khách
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
