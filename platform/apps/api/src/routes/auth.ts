import { Hono } from 'hono';
import type { Context } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { rankFor, rankGroupsOf, salesOf } from '../data/dealer-stats';
import { accountLedger, activeTerms } from '../data/groups';
import { accountFromToken, loginWithGoogle, logoutToken, myOrders, requestOtp, verifyOtp } from '../data/accounts';
import { getOrderView } from '../data/orders';
import { ApiError, notFound } from '../lib/errors';
import { verifyGoogleToken } from '../lib/google';
import { clientIp, rateLimit } from '../lib/ratelimit';

const bearer = (c: Context<AppEnv>) => /^Bearer ([0-9a-f]{64})$/.exec(c.req.header('authorization') ?? '')?.[1];
const clientIds = (c: Context<AppEnv>) => (c.env.GOOGLE_CLIENT_IDS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
async function requireAccount(c: Context<AppEnv>) {
  const a = await accountFromToken(c.env.DB, bearer(c));
  if (!a) throw new ApiError(401, 'unauthorized', 'Vui lòng đăng nhập');
  return a;
}

export const auth = new Hono<AppEnv>()
  .get('/auth/options', (c) => { c.header('Cache-Control', 'public, max-age=300'); return c.json({ data: { otp: !!(c.env.EMAIL && c.env.MAIL_FROM), google: clientIds(c).length > 0, googleClientIds: clientIds(c) } }); })

  .post('/auth/otp/request', async (c) => {
    const { email } = z.object({ email: z.string().max(320) }).parse(await c.req.json().catch(() => ({})));
    await rateLimit(c.env.DB, 'otp-req', clientIp(c.req.raw), 20, 3600);
    await requestOtp(c.env.DB, c.env, email);
    c.header('Cache-Control', 'no-store');
    return c.json({ data: { ok: true } });
  })

  .post('/auth/otp/verify', async (c) => {
    const { email, code } = z.object({ email: z.string().max(320), code: z.string().max(10) }).parse(await c.req.json().catch(() => ({})));
    await rateLimit(c.env.DB, 'otp-verify', clientIp(c.req.raw), 30, 3600);
    const r = await verifyOtp(c.env.DB, email, code, c.req.header('user-agent') ?? '', clientIp(c.req.raw));
    c.header('Cache-Control', 'no-store');
    return c.json({ data: r });
  })

  .post('/auth/google', async (c) => {
    const { idToken } = z.object({ idToken: z.string().max(4096) }).parse(await c.req.json().catch(() => ({})));
    await rateLimit(c.env.DB, 'google', clientIp(c.req.raw), 30, 3600);
    const g = await verifyGoogleToken(idToken, clientIds(c));
    const r = await loginWithGoogle(c.env.DB, g, c.req.header('user-agent') ?? '', clientIp(c.req.raw));
    c.header('Cache-Control', 'no-store');
    return c.json({ data: r });
  })

  .post('/auth/logout', async (c) => { const t = bearer(c); if (t) await logoutToken(c.env.DB, t); return c.json({ data: { ok: true } }); })
  .get('/me', async (c) => { c.header('Cache-Control', 'no-store'); return c.json({ data: await requireAccount(c) }); })
  .get('/me/dealer', async (c) => {
    const a = await requireAccount(c);
    if (a.type !== 'dealer') throw notFound('Tài khoản này không phải đại lý');
    const [stats, groups, terms, debt] = await Promise.all([salesOf(c.env.DB, a.email), rankGroupsOf(c.env.DB), activeTerms(c.env.DB, a.id), accountLedger(c.env.DB, a.id)]);
    const rank = rankFor(stats.sales, groups);
    c.header('Cache-Control', 'no-store');
    return c.json({ data: {
      sales: stats.sales, orders: stats.orders, byMonth: stats.byMonth,
      rank: { current: rank.current?.name ?? null, next: rank.next ? { name: rank.next.name, discount: rank.next.discount_percent } : null, missing: rank.missing },
      group: terms ? { name: terms.name, discount: terms.discount_percent, debtDays: terms.debt_days, debtMode: terms.debt_mode, creditLimit: terms.credit_limit } : null,
      debt: { owed: debt.ledger.owed, overdue: debt.ledger.overdue, nextDue: debt.ledger.nextDue },
    } });
  })
  .get('/me/orders', async (c) => { const a = await requireAccount(c); c.header('Cache-Control', 'no-store'); return c.json({ data: (await myOrders(c.env.DB, a.email)).map(({ customer_phone, ...o }) => o) }); })
  .get('/me/orders/:code', async (c) => {
    const a = await requireAccount(c);
    const o = (await myOrders(c.env.DB, a.email)).find((x) => x.code === c.req.param('code'));
    const view = o ? await getOrderView(c.env.DB, o.code, o.customer_phone) : null;
    if (!view) throw notFound('Không tìm thấy đơn hàng');
    c.header('Cache-Control', 'no-store');
    return c.json({ data: view });
  });
