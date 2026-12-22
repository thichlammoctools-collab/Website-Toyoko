import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { cancelMyOrder, claimMyWarranty, getMyOrder, getProfile, linkOrder, linkWarranty, listMyDue, listMyOrders, listMyPayments, listMyWarranties, profileSchema, saveProfile } from '../data/customer-portal';
import { clientIp, rateLimit } from '../lib/ratelimit';
import { requireAccount } from './auth';

const page = (v: string | undefined) => Math.max(1, Math.floor(Number(v)) || 1);

/** Trang tài khoản của khách. Mọi địa chỉ đều cần đăng nhập và chỉ trả dữ liệu của chính tài khoản đó. */
export const me = new Hono<AppEnv>()
  .use('/me/*', async (c, next) => { c.header('Cache-Control', 'no-store'); await next(); })
  .get('/me', async (c) => { c.header('Cache-Control', 'no-store'); return c.json({ data: await getProfile(c.env.DB, await requireAccount(c)) }); })
  .put('/me', async (c) => {
    const a = await requireAccount(c);
    c.header('Cache-Control', 'no-store');
    return c.json({ data: await saveProfile(c.env.DB, a, profileSchema.parse(await c.req.json().catch(() => ({})))) });
  })

  .get('/me/orders', async (c) => c.json({ data: await listMyOrders(c.env.DB, await requireAccount(c), c.req.query('group'), page(c.req.query('page'))) }))
  // Chung bộ đếm với tra cứu đơn để không có thêm lượt dò mã đơn.
  .post('/me/orders/link', async (c) => {
    const a = await requireAccount(c);
    await rateLimit(c.env.DB, 'track', clientIp(c.req.raw), 30, 600);
    const b = z.object({ code: z.string().max(30), phone: z.string().max(20) }).parse(await c.req.json().catch(() => ({})));
    return c.json({ data: await linkOrder(c.env.DB, a, b.code, b.phone) });
  })
  .get('/me/orders/:code', async (c) => c.json({ data: await getMyOrder(c.env.DB, await requireAccount(c), c.req.param('code')) }))
  .post('/me/orders/:code/cancel', async (c) => { await cancelMyOrder(c.env.DB, await requireAccount(c), c.req.param('code')); return c.json({ data: { ok: true } }); })

  .get('/me/payments', async (c) => {
    const a = await requireAccount(c);
    const [history, due] = await Promise.all([listMyPayments(c.env.DB, a, { page: page(c.req.query('page')) }), listMyDue(c.env.DB, a)]);
    return c.json({ data: { ...history, due } });
  })

  .get('/me/warranties', async (c) => c.json({ data: await listMyWarranties(c.env.DB, await requireAccount(c)) }))
  .post('/me/warranties/link', async (c) => {
    const a = await requireAccount(c);
    await rateLimit(c.env.DB, 'wlookup', clientIp(c.req.raw), 20, 600);
    const b = z.object({ serial: z.string().max(60), phone: z.string().max(20) }).parse(await c.req.json().catch(() => ({})));
    return c.json({ data: await linkWarranty(c.env.DB, a, b.serial, b.phone) });
  })
  .post('/me/warranties/:code/claims', async (c) => {
    const a = await requireAccount(c);
    await rateLimit(c.env.DB, 'wclaim', clientIp(c.req.raw), 5, 3600);
    const { description } = z.object({ description: z.string().max(2000) }).parse(await c.req.json().catch(() => ({})));
    return c.json({ data: await claimMyWarranty(c.env.DB, a, c.req.param('code'), description) }, 201);
  });
