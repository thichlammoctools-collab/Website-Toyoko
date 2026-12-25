import { ApiError, notFound } from '../lib/errors';
import { audit, intIn } from './admin-form';
import { vnDateStart } from '../lib/vn-time';

// ───────────── Mã giảm giá ─────────────
export interface CouponRow { id: string; code: string; kind: string; value: number; max_discount: number | null; min_subtotal: number; usage_limit: number | null; per_customer_limit: number | null; used_count: number; customer_type: 'retail' | 'dealer' | null; starts_at: number | null; ends_at: number | null; is_active: number }
const COUPON_COLS = 'id, code, kind, value, max_discount, min_subtotal, usage_limit, per_customer_limit, used_count, customer_type, starts_at, ends_at, is_active';

export async function listCoupons(db: D1Database) {
  const { results } = await db.prepare(`SELECT ${COUPON_COLS} FROM coupons ORDER BY created_at DESC LIMIT 200`).all<CouponRow>();
  return results;
}
export async function getCoupon(db: D1Database, id: string) {
  const c = await db.prepare(`SELECT ${COUPON_COLS} FROM coupons WHERE id = ?`).bind(id).first<CouponRow>();
  if (!c) throw notFound('Không tìm thấy mã giảm giá');
  return c;
}

/** Từ đầu ngày bắt đầu đến hết ngày kết thúc, giờ Việt Nam. Bỏ trống là không giới hạn. */
export function dayRange(starts: unknown, ends: unknown): { start: number | null; end: number | null } {
  const start = starts ? vnDateStart(String(starts)) : null;
  const endDay = ends ? vnDateStart(String(ends)) : null;
  if ((starts && start == null) || (ends && endDay == null)) throw new ApiError(422, 'bad_date', 'Ngày không hợp lệ');
  const end = endDay == null ? null : endDay + 86_400_000 - 1;
  if (start != null && end != null && end < start) throw new ApiError(422, 'bad_date', 'Ngày kết thúc phải sau ngày bắt đầu');
  return { start, end };
}

function parseCoupon(f: Record<string, unknown>) {
  const kind = String(f.kind);
  if (!['percent', 'amount', 'free_shipping'].includes(kind)) throw new ApiError(422, 'bad_kind', 'Loại mã không hợp lệ');
  const value = kind === 'free_shipping' ? 0 : intIn(f.value, 1, kind === 'percent' ? 100 : 100_000_000, 'Giá trị giảm')!;
  const max = kind === 'percent' ? intIn(f.max_discount, 1, 100_000_000, 'Giảm tối đa', true) : null;
  const min = intIn(f.min_subtotal, 0, 1_000_000_000, 'Đơn tối thiểu', true) ?? 0;
  const limit = intIn(f.usage_limit, 1, 10_000_000, 'Số lượt dùng', true);
  const per = intIn(f.per_customer_limit, 1, 1000, 'Lượt mỗi khách', true);
  const type = f.customer_type === 'retail' || f.customer_type === 'dealer' ? f.customer_type : null;
  return { kind, value, max, min, limit, per, type, ...dayRange(f.starts, f.ends) };
}

/** Mã mới ở trạng thái tắt cho tới khi được bật; `f.active = '1'` thì bật ngay. */
export async function createCoupon(db: D1Database, actor: string, f: Record<string, unknown>, now = Date.now()) {
  const code = String(f.code ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,30}$/.test(code)) throw new ApiError(422, 'bad_code', 'Mã gồm 3 đến 30 ký tự chữ không dấu, số, gạch');
  const c = parseCoupon(f); const active = f.active === '1' ? 1 : 0;
  const id = crypto.randomUUID();
  try {
    await db.prepare('INSERT INTO coupons (id, code, kind, value, max_discount, min_subtotal, usage_limit, per_customer_limit, customer_type, starts_at, ends_at, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, code, c.kind, c.value, c.max, c.min, c.limit, c.per, c.type, c.start, c.end, active, now).run();
  } catch (e) { if (String(e).includes('coupons.code')) throw new ApiError(409, 'code_taken', 'Mã này đã tồn tại'); throw e; }
  await audit(db, actor, 'coupon.create', 'coupon', id, null, { code, ...c, is_active: active }, now);
}

/** Sửa điều kiện của mã. Không đổi tên mã vì khách có thể đã nhận mã cũ. */
export async function updateCoupon(db: D1Database, actor: string, id: string, f: Record<string, unknown>, now = Date.now()) {
  const before = await getCoupon(db, id);
  const c = parseCoupon(f);
  await db.prepare('UPDATE coupons SET kind = ?, value = ?, max_discount = ?, min_subtotal = ?, usage_limit = ?, per_customer_limit = ?, customer_type = ?, starts_at = ?, ends_at = ? WHERE id = ?').bind(c.kind, c.value, c.max, c.min, c.limit, c.per, c.type, c.start, c.end, id).run();
  await audit(db, actor, 'coupon.update', 'coupon', id, before, c, now);
}

/** Chỉ xoá mã chưa ai dùng; mã đã dùng thì tắt để giữ lịch sử đơn. */
export async function deleteCoupon(db: D1Database, actor: string, id: string, now = Date.now()) {
  const before = await getCoupon(db, id);
  const r = await db.prepare('DELETE FROM coupons WHERE id = ? AND used_count = 0 AND NOT EXISTS (SELECT 1 FROM coupon_redemptions WHERE coupon_id = coupons.id)').bind(id).run();
  if (r.meta.changes !== 1) throw new ApiError(409, 'in_use', 'Mã đã có khách dùng nên không xoá được. Bạn tắt mã để ngừng áp dụng.');
  await audit(db, actor, 'coupon.delete', 'coupon', id, before, null, now);
}

export async function setCouponActive(db: D1Database, actor: string, id: string, active: boolean, now = Date.now()) {
  const r = await db.prepare('UPDATE coupons SET is_active = ? WHERE id = ?').bind(active ? 1 : 0, id).run();
  if (r.meta.changes !== 1) throw notFound('Không tìm thấy mã giảm giá');
  await audit(db, actor, active ? 'coupon.enable' : 'coupon.disable', 'coupon', id, null, { is_active: active ? 1 : 0 }, now);
}
