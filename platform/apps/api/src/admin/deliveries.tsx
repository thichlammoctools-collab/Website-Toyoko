/** Trang Đơn tôi giao: người giao hàng chỉ thấy và cập nhật đơn được phân cho mình. */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../env';
import { myDelivered, myDeliveries, requireMyDelivery } from '../data/deliveries';
import { markDelivered, markReturning, markShipping } from '../data/shipments';
import { ApiError } from '../lib/errors';
import { requireStaff } from './auth';
import { DeliveriesPage, DELIVERIES_PATH } from './delivery-views';
import { flashOf } from './request';
import type { Flash } from './views';

export const deliveries = new Hono<AppEnv>();
const PERM = 'deliveries.own';

const page = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 403 | 409 | 422 = 200) => {
  const id = c.get('staff').id; const code = c.req.query('don')?.toUpperCase();
  const [todo, done] = await Promise.all([myDeliveries(c.env.DB, id), myDelivered(c.env.DB, id)]);
  const missing = code && ![...todo, ...done].some((d) => d.code === code);
  return c.html(<DeliveriesPage staff={c.get('staff')} todo={todo} done={done} focus={code} flash={flash ?? (missing ? { err: `Đơn ${code} không được giao cho bạn, hoặc đã chuyển cho người khác.` } : undefined)} />, status);
};
deliveries.get('/don-toi-giao', requireStaff(PERM), (c) => page(c, flashOf(c)));

const act = (name: string, ok: string, fn: (db: D1Database, code: string, staffId: string, f: Record<string, unknown>) => Promise<unknown>) =>
  deliveries.post(`/don-toi-giao/:code/${name}`, requireStaff(PERM), async (c) => {
    const code = c.req.param('code')!; const id = c.get('staff').id;
    try {
      await requireMyDelivery(c.env.DB, id, code);
      await fn(c.env.DB, code, id, await c.req.parseBody());
      return c.redirect(`${DELIVERIES_PATH}?ok=${encodeURIComponent(`Đơn ${code}: ${ok}`)}`, 303);
    } catch (e) {
      if (e instanceof ApiError) return page(c, { err: e.message }, e.status === 403 ? 403 : e.status === 409 ? 409 : 422);
      throw e;
    }
  });
act('dang-giao', 'đã chuyển sang đang giao', (db, code, id) => markShipping(db, code, { type: 'staff', id }));
act('da-giao', 'đã ghi nhận giao thành công', (db, code, id) => markDelivered(db, code, { type: 'staff', id }));
act('hoan-hang', 'đã báo giao thất bại, mang hàng về kho', (db, code, id, f) => {
  const why = String(f.reason ?? '').trim();
  if (why.length < 3) throw new ApiError(422, 'reason_required', 'Nhập lý do giao thất bại');
  return markReturning(db, code, { type: 'staff', id }, `Giao thất bại: ${why.slice(0, 200)}`);
});
