import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { handlePayosWebhook } from '../data/payments';
import { handleGhnWebhook } from '../data/shipments';
import { sendBonusPushes } from '../data/bonus-push';
import { ApiError } from '../lib/errors';
import { safeEqual } from '../lib/payos';
import { loadGhn, loadPayos } from '../data/integrations';

export const webhooks = new Hono<AppEnv>()
  .post('/ghn', async (c) => {
    const cfg = await loadGhn(c.env);
    if (!cfg) throw new ApiError(503, 'ghn_not_configured', 'Chưa cấu hình GHN');
    if (!safeEqual(c.req.query('key') ?? '', cfg.webhookKey)) throw new ApiError(401, 'bad_key', 'Khoá không hợp lệ');
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== 'object') throw new ApiError(400, 'bad_request', 'Dữ liệu không hợp lệ');
    return c.json({ data: { result: await handleGhnWebhook(c.env.DB, body) } });
  })
  .post('/payos', async (c) => {
  const cfg = await loadPayos(c.env);
  if (!cfg) throw new ApiError(503, 'payos_not_configured', 'Chưa cấu hình PayOS');
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') throw new ApiError(400, 'bad_request', 'Dữ liệu không hợp lệ');
  const result = await handlePayosWebhook(c.env.DB, cfg, body);
  c.executionCtx.waitUntil(sendBonusPushes(c.env).catch((e) => console.error('sale push failed', e)));
  return c.json({ data: { result } }); // luôn 200 khi hợp lệ để PayOS không gửi lại
});
