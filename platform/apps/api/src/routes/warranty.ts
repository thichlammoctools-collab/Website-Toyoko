import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { lookupWarranty, submitClaim } from '../data/admin-extra';
import { resolveScan } from '../data/warranty-requests';
import { clientIp, rateLimit } from '../lib/ratelimit';

export const warranty = new Hono<AppEnv>()
  /** Đọc mã QR, mã vạch trên sản phẩm: là serial, là dòng sản phẩm hay không dùng được. */
  .get('/warranty/scan', async (c) => {
    await rateLimit(c.env.DB, 'wscan', clientIp(c.req.raw), 60, 600);
    c.header('Cache-Control', 'no-store');
    return c.json({ data: await resolveScan(c.env.DB, c.req.query('code')) });
  })
  .post('/warranty/lookup', async (c) => {
    await rateLimit(c.env.DB, 'wlookup', clientIp(c.req.raw), 20, 600);
    const b = z.object({ serial: z.string().max(60), phone: z.string().max(20) }).parse(await c.req.json().catch(() => ({})));
    c.header('Cache-Control', 'no-store');
    return c.json({ data: await lookupWarranty(c.env.DB, b.serial, b.phone) });
  })
  .post('/warranty/claims', async (c) => {
    await rateLimit(c.env.DB, 'wclaim', clientIp(c.req.raw), 5, 3600);
    const b = z.object({ serial: z.string().max(60), phone: z.string().max(20), description: z.string().max(2000) }).parse(await c.req.json().catch(() => ({})));
    c.header('Cache-Control', 'no-store');
    return c.json({ data: await submitClaim(c.env.DB, b.serial, b.phone, b.description) }, 201);
  });
