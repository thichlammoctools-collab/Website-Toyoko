import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { handlePayosWebhook } from '../data/payments';
import { ApiError } from '../lib/errors';
import { payosConfig } from '../lib/payos';

export const webhooks = new Hono<AppEnv>().post('/payos', async (c) => {
  const cfg = payosConfig(c.env);
  if (!cfg) throw new ApiError(503, 'payos_not_configured', 'Chưa cấu hình PayOS');
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== 'object') throw new ApiError(400, 'bad_request', 'Dữ liệu không hợp lệ');
  const result = await handlePayosWebhook(c.env.DB, cfg, body);
  return c.json({ data: { result } }); // luôn 200 khi hợp lệ để PayOS không gửi lại
});
