import { Hono } from 'hono';
import type { Context } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { can, login, revokeStaffToken, staffFromToken, type Staff } from '../admin/auth';
import { PAY_RECORD, REFUND_VIEW } from '../admin/permissions';
import { addNote, getOrderDetail, listOrders, listRefundRequests, staffCancel, staffConfirm, staffMarkPaid, staffStartPacking } from '../data/admin-orders';
import { listStock, receiveStock, setStock } from '../data/admin-stock';
import { createShipment, getShipments, markCompleted, markDelivered, markReturned, markReturning, markShipping } from '../data/shipments';
import { activeGhn } from '../data/integrations';
import { completeRefund } from '../data/payments';
import { ApiError } from '../lib/errors';
import { clientIp } from '../lib/ratelimit';

/** API cho app nhân viên: đăng nhập bằng Bearer token (cùng bảng phiên với trang quản trị), không dùng cookie nên không cần CSRF. */
const bearer = (c: Context<AppEnv>) => /^Bearer ([A-Za-z0-9_-]{20,80})$/.exec(c.req.header('authorization') ?? '')?.[1];
async function need(c: Context<AppEnv>, perm?: string | string[]): Promise<Staff> {
  const s = await staffFromToken(c.env.DB, bearer(c));
  if (!s) throw new ApiError(401, 'unauthorized', 'Vui lòng đăng nhập');
  if (perm && !can(s, perm)) throw new ApiError(403, 'forbidden', 'Bạn không có quyền thực hiện thao tác này');
  c.header('Cache-Control', 'no-store');
  return s;
}
const page = (c: Context<AppEnv>) => Math.max(1, Math.min(1000, Number(c.req.query('page')) || 1));
const q = (c: Context<AppEnv>) => (c.req.query('q') ?? '').trim().slice(0, 60) || undefined;
const qty = z.object({ qty: z.number().int() });

export const staffApi = new Hono<AppEnv>()
  .post('/staff/login', async (c) => {
    const { email, password, code } = z.object({ email: z.string().max(320), password: z.string().max(200), code: z.string().max(20).optional() }).parse(await c.req.json().catch(() => ({})));
    const token = await login(c.env.DB, email, password, clientIp(c.req.raw), c.req.header('user-agent') ?? 'app', Date.now(), { code, key: c.env.SETTINGS_KEY });
    if (!token) throw new ApiError(401, 'bad_login', code ? 'Email, mật khẩu hoặc mã xác thực không đúng' : 'Email hoặc mật khẩu không đúng');
    const s = (await staffFromToken(c.env.DB, token))!;
    c.header('Cache-Control', 'no-store');
    return c.json({ data: { token, staff: { name: s.name, email: s.email, permissions: s.permissions } } });
  })
  .post('/staff/logout', async (c) => { const t = bearer(c); if (t) await revokeStaffToken(c.env.DB, t); return c.json({ data: { ok: true } }); })
  .get('/staff/me', async (c) => { const s = await need(c); return c.json({ data: { name: s.name, email: s.email, permissions: s.permissions } }); })

  .get('/staff/orders', async (c) => {
    const s = await need(c, 'orders.read');
    const type = c.req.query('type');
    const r = await listOrders(c.env.DB, { status: c.req.query('status') || undefined, q: q(c), type: type === 'dealer' || type === 'retail' ? type : undefined, page: page(c) });
    return c.json({ data: r.rows, meta: { total: r.total, pages: r.pages, counts: r.counts, ...(can(s, REFUND_VIEW) ? { pendingRefunds: r.pendingRefunds } : {}) } });
  })
  .get('/staff/orders/:code', async (c) => {
    const s = await need(c, 'orders.read');
    const d = await getOrderDetail(c.env.DB, c.req.param('code'));
    const money = can(s, REFUND_VIEW);
    return c.json({ data: { ...d, payments: money ? d.payments : [], refundRequests: money ? d.refundRequests : [], shipments: await getShipments(c.env.DB, d.order.id) } });
  })
  .post('/staff/orders/:code/:action', async (c) => {
    const code = c.req.param('code'); const action = c.req.param('action');
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const actor = (s: Staff) => ({ type: 'staff' as const, id: s.id });
    const run = async () => {
      switch (action) {
        case 'confirm': { const s = await need(c, 'orders.write'); return staffConfirm(c.env.DB, code, s.id); }
        case 'paid': { const s = await need(c, PAY_RECORD); return staffMarkPaid(c.env.DB, code, s.id); }
        case 'cancel': { const s = await need(c, 'orders.write'); return staffCancel(c.env.DB, code, s.id, String(body.reason ?? '')); }
        case 'note': { const s = await need(c, 'orders.write'); return addNote(c.env.DB, code, s.id, String(body.body ?? '')); }
        case 'pack': { const s = await need(c, 'shipments.write'); return staffStartPacking(c.env.DB, code, s.id); }
        case 'handover': {
          const s = await need(c, 'shipments.write');
          const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? Math.floor(x) : undefined; };
          const carrier = body.carrier === 'ghn' ? 'ghn' : 'store';
          return createShipment(c.env.DB, carrier === 'ghn' ? await activeGhn(c.env) : null, code, { carrier, trackingCode: String(body.trackingCode ?? ''), weightG: n(body.weightG), ghnDistrictId: n(body.ghnDistrictId), ghnWardCode: String(body.ghnWardCode ?? '').trim() || undefined }, actor(s));
        }
        case 'returning': { const s = await need(c, 'shipments.write'); return markReturning(c.env.DB, code, actor(s)); }
        case 'returned': { const s = await need(c, 'shipments.write'); return markReturned(c.env.DB, code, actor(s)); }
        case 'shipping': { const s = await need(c, 'shipments.write'); return markShipping(c.env.DB, code, actor(s)); }
        case 'delivered': { const s = await need(c, 'shipments.write'); return markDelivered(c.env.DB, code, actor(s)); }
        case 'completed': { const s = await need(c, 'shipments.write'); return markCompleted(c.env.DB, code, actor(s)); }
        default: throw new ApiError(404, 'not_found', 'Không có thao tác này');
      }
    };
    await run();
    return c.json({ data: { ok: true } });
  })

  .get('/staff/refunds', async (c) => {
    await need(c, REFUND_VIEW);
    return c.json({ data: { pending: await listRefundRequests(c.env.DB, 'pending'), done: await listRefundRequests(c.env.DB, 'done') } });
  })
  .post('/staff/refunds/:id/done', async (c) => {
    const s = await need(c, 'refunds.write');
    const b = z.object({ method: z.enum(['bank_transfer', 'cash', 'payos']).default('bank_transfer'), note: z.string().max(300).optional() }).parse(await c.req.json().catch(() => ({})));
    await completeRefund(c.env.DB, c.req.param('id'), { staffId: s.id, method: b.method, note: b.note });
    return c.json({ data: { ok: true } });
  })

  .get('/staff/stock', async (c) => {
    await need(c, 'inventory.read');
    const r = await listStock(c.env.DB, { q: q(c), page: page(c) });
    return c.json({ data: r.rows, meta: { total: r.total, pages: r.pages, warehouse: r.warehouse } });
  })
  .post('/staff/stock/:variantId/receive', async (c) => {
    const s = await need(c, 'inventory.write');
    await receiveStock(c.env.DB, s.id, c.req.param('variantId'), qty.parse(await c.req.json().catch(() => ({}))).qty);
    return c.json({ data: { ok: true } });
  })
  .post('/staff/stock/:variantId/count', async (c) => {
    const s = await need(c, 'inventory.write');
    await setStock(c.env.DB, s.id, c.req.param('variantId'), qty.parse(await c.req.json().catch(() => ({}))).qty);
    return c.json({ data: { ok: true } });
  });
