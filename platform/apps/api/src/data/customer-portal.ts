import { addressSchema, ORDER_STATUS_LABEL, provinceName, vnPhone, type OrderStatus } from '@toyoko/shared';
import { z } from 'zod';
import { ApiError, notFound } from '../lib/errors';
import type { Account } from './accounts';
import { lookupWarranty, submitClaim } from './admin-extra';
import { cancelOrder } from './orders';
import { findOrder, orderView, type OrderRow } from './order-lookup';
import { PAY_STATE_LABEL, payStateOf } from './pay-state';
import { PAID_SUM } from './payments';

/**
 * Dữ liệu trang tài khoản của khách. Chỉ lấy đơn gắn với tài khoản hoặc đơn dùng đúng email đã xác minh bằng mã.
 * Không tự gắn theo số điện thoại vì số khách nhập chưa được xác minh: muốn thêm đơn cũ, sản phẩm bảo hành
 * thì khách nhập mã đơn hoặc serial kèm số điện thoại, giống lúc tra cứu.
 */
const MINE = '(o.account_id = ?1 OR lower(o.customer_email) = ?2)';
const PAGE = 20;
const offset = (page: number) => (Math.max(1, Math.min(page || 1, 500)) - 1) * PAGE;
const paged = <T>(rows: T[]) => ({ rows: rows.slice(0, PAGE), hasMore: rows.length > PAGE });

// ───────────── Thông tin cá nhân ─────────────
interface Profile { email: string; name: string | null; type: 'retail' | 'dealer'; phone: string | null; address: { provinceCode: string; ward: string; street: string } | null }
export async function getProfile(db: D1Database, a: Account): Promise<Profile> {
  const r = await db.prepare('SELECT COALESCE(phone, contact_phone) AS phone, ship_address FROM customer_accounts WHERE id = ?').bind(a.id).first<{ phone: string | null; ship_address: string | null }>();
  return { email: a.email, name: a.name, type: a.type, phone: r?.phone ?? null, address: r?.ship_address ? JSON.parse(r.ship_address) : null };
}
export const profileSchema = z.object({
  name: z.string().trim().min(2, 'Nhập họ tên').max(100),
  phone: vnPhone,
  address: addressSchema.pick({ provinceCode: true, ward: true, street: true }).nullable(),
});
export async function saveProfile(db: D1Database, a: Account, p: z.infer<typeof profileSchema>): Promise<Profile> {
  const text = p.address ? [p.address.street, p.address.ward, provinceName(p.address.provinceCode)].join(', ') : null;
  // Khách lẻ: chép sang cột nhân viên xem ở trang Khách hàng. Đại lý thì hồ sơ đó do nhân viên quản lý nên không ghi đè.
  await db.prepare(`UPDATE customer_accounts SET name = ?2, phone = ?3, ship_address = ?4,
      contact_phone = CASE WHEN type = 'retail' THEN ?3 ELSE contact_phone END,
      address = CASE WHEN type = 'retail' THEN COALESCE(?5, address) ELSE address END WHERE id = ?1`)
    .bind(a.id, p.name, p.phone, p.address ? JSON.stringify(p.address) : null, text).run();
  return getProfile(db, { ...a, name: p.name });
}

// ───────────── Đơn hàng ─────────────
/** Nhóm trạng thái dùng cho bộ lọc; "delivery" là các đơn đang trên đường tới khách, dùng cho mục Giao hàng. */
const ORDER_GROUPS: Record<string, OrderStatus[]> = {
  open: ['pending_payment', 'pending_confirm', 'confirmed', 'packing'],
  shipping: ['handed_over', 'shipping', 'returning'],
  done: ['delivered', 'completed'],
  cancelled: ['cancelled', 'returned'],
  delivery: ['pending_confirm', 'confirmed', 'packing', 'handed_over', 'shipping', 'returning'],
};
interface ListRow { code: string; status: OrderStatus; total: number; payment_method: string; payment_status: string; on_credit: number; paid: number; created_at: number; item_count: number; first_item: string | null; image_key: string | null; carrier: string | null; tracking_code: string | null }
async function countMyOrders(db: D1Database, a: Account) {
  const { results } = await db.prepare(`SELECT o.status, COUNT(*) AS n FROM orders o WHERE ${MINE} GROUP BY o.status`).bind(a.id, a.email).all<{ status: OrderStatus; n: number }>();
  const sum = (states?: OrderStatus[]) => results.reduce((t, r) => t + (!states || states.includes(r.status) ? r.n : 0), 0);
  return { all: sum(), open: sum(ORDER_GROUPS.open), shipping: sum(ORDER_GROUPS.shipping), done: sum(ORDER_GROUPS.done), cancelled: sum(ORDER_GROUPS.cancelled) };
}
export async function listMyOrders(db: D1Database, a: Account, group?: string, page = 1) {
  const states = group ? ORDER_GROUPS[group] : undefined;
  const ship = (col: string) => `(SELECT s.${col} FROM shipments s WHERE s.order_id = o.id AND s.status != 'cancelled' ORDER BY s.created_at DESC LIMIT 1)`;
  const { results } = await db.prepare(`SELECT o.code, o.status, o.total, o.payment_method, o.payment_status, o.on_credit, o.created_at, ${PAID_SUM} AS paid,
      (SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id) AS item_count,
      (SELECT i.name FROM order_items i WHERE i.order_id = o.id ORDER BY i.rowid LIMIT 1) AS first_item,
      (SELECT im.r2_key FROM order_items i JOIN product_variants v ON v.id = i.variant_id JOIN product_images im ON im.product_id = v.product_id WHERE i.order_id = o.id ORDER BY i.rowid, im.sort_order LIMIT 1) AS image_key,
      ${ship('carrier')} AS carrier, ${ship('tracking_code')} AS tracking_code
    FROM orders o WHERE ${MINE}${states ? ` AND o.status IN (${states.map((s) => `'${s}'`).join(',')})` : ''}
    ORDER BY o.created_at DESC LIMIT ${PAGE + 1} OFFSET ?3`).bind(a.id, a.email, offset(page)).all<ListRow>();
  const { rows, hasMore } = paged(results);
  // Số đơn từng mục lọc chỉ cần một lần, lúc mở trang.
  const counts = !group && page <= 1 ? await countMyOrders(db, a) : undefined;
  return { hasMore, counts, rows: rows.map(({ on_credit, paid, image_key, ...o }) => ({
    ...o, image: image_key ? `/media/${image_key}` : null, status_label: ORDER_STATUS_LABEL[o.status], payment_label: PAY_STATE_LABEL[payStateOf({ on_credit, paid, payment_status: o.payment_status })],
  })) };
}

const myOrder = async (db: D1Database, a: Account, code: string) => {
  const o = await db.prepare(`SELECT o.*, ${PAID_SUM} AS paid FROM orders o WHERE ${MINE} AND o.code = ?3`).bind(a.id, a.email, code.trim().toUpperCase()).first<OrderRow>();
  if (!o) throw notFound('Không tìm thấy đơn hàng');
  return o;
};
export async function getMyOrder(db: D1Database, a: Account, code: string) {
  const o = await myOrder(db, a, code);
  const [view, payments, warranty] = await Promise.all([
    orderView(db, o),
    listMyPayments(db, a, { code: o.code }),
    db.prepare('SELECT DISTINCT i.sku FROM order_items i JOIN product_variants v ON v.id = i.variant_id JOIN products p ON p.id = v.product_id WHERE i.order_id = ? AND p.warranty_months > 0').bind(o.id).all<{ sku: string }>(),
  ]);
  const settled = !!o.on_credit || o.payment_status !== 'unpaid' || ['cancelled', 'returning', 'returned'].includes(o.status);
  return {
    ...view, on_credit: !!o.on_credit, can_cancel: view.can_cancel && o.payment_status === 'unpaid' && o.paid === 0,
    payments: payments.rows, remaining: settled ? 0 : Math.max(0, o.total - o.paid),
    /** Hàng đã tới tay khách: các SKU có bảo hành để gợi ý kích hoạt. */
    warranty_skus: o.status === 'delivered' || o.status === 'completed' ? warranty.results.map((r) => r.sku) : [],
  };
}
export const cancelMyOrder = async (db: D1Database, a: Account, code: string) => cancelOrder(db, await myOrder(db, a, code));

/** Gắn đơn vừa đặt khi đã đăng nhập, hoặc đơn cũ (sau khi đã đối chiếu mã đơn và số điện thoại). */
export const attachOrder = (db: D1Database, accountId: string, code: string) => db.prepare('UPDATE orders SET account_id = ? WHERE code = ? AND account_id IS NULL').bind(accountId, code).run();
export async function linkOrder(db: D1Database, a: Account, code: string, phone: string) {
  const o = await findOrder(db, code, phone);
  if (!o) throw notFound('Không tìm thấy đơn hàng. Kiểm tra lại mã đơn và số điện thoại.');
  if (o.account_id !== a.id && (await attachOrder(db, a.id, o.code)).meta.changes !== 1) throw new ApiError(409, 'order_linked', 'Đơn này đã nằm trong một tài khoản khác');
  return { code: o.code };
}

// ───────────── Lịch sử thanh toán ─────────────
interface MyPayment { kind: 'payment' | 'refund' | 'debt'; method: string; amount: number; reference: string | null; at: number; code: string | null }
/** Tiền đã trả, tiền được hoàn và các lần trả công nợ. Khoản ghi nhầm đã huỷ thì không hiện; ghi chú nội bộ và chứng từ không trả về. */
export async function listMyPayments(db: D1Database, a: Account, f: { code?: string; page?: number } = {}) {
  const { results } = await db.prepare(`SELECT kind, method, amount, reference, at, code FROM (
      SELECT 'payment' AS kind, COALESCE(p.method, p.provider) AS method, p.amount, p.reference, COALESCE(p.paid_at, p.created_at) AS at, o.code
        FROM payments p JOIN orders o ON o.id = p.order_id WHERE p.status = 'succeeded' AND ${MINE}
      UNION ALL SELECT 'refund', r.method, r.amount, NULL, r.created_at, o.code FROM refunds r JOIN orders o ON o.id = r.order_id WHERE ${MINE}
      UNION ALL SELECT 'debt', d.method, d.amount, d.reference, d.paid_at, o.code FROM debt_payments d LEFT JOIN orders o ON o.id = d.order_id WHERE d.account_id = ?1 AND d.voided_at IS NULL
    ) WHERE ?3 IS NULL OR code = ?3 ORDER BY at DESC LIMIT ${PAGE + 1} OFFSET ?4`).bind(a.id, a.email, f.code ?? null, offset(f.page ?? 1)).all<MyPayment>();
  return paged(results);
}
/** Các đơn còn tiền phải trả (không gồm đơn ghi công nợ, đơn đã huỷ hoặc hoàn hàng). */
export async function listMyDue(db: D1Database, a: Account) {
  const { results } = await db.prepare(`SELECT o.code, o.status, o.payment_method, o.payment_expires_at, o.total - ${PAID_SUM} AS remaining FROM orders o
    WHERE ${MINE} AND o.on_credit = 0 AND o.payment_status = 'unpaid' AND o.status NOT IN ('cancelled','returning','returned') AND o.total > ${PAID_SUM}
    ORDER BY o.created_at DESC LIMIT 50`).bind(a.id, a.email).all<{ code: string; status: OrderStatus; payment_method: string; payment_expires_at: number | null; remaining: number }>();
  return results;
}

// ───────────── Bảo hành ─────────────
interface WarrantyRow { id: string; code: string; serial: string; product: string; sku: string; activated_at: number; expires_at: number }
export async function listMyWarranties(db: D1Database, a: Account, now = Date.now()) {
  const [w, claims, requests] = await Promise.all([
    db.prepare(`SELECT w.id, w.code, w.serial, w.activated_at, w.expires_at, p.name AS product, v.sku FROM account_warranties l JOIN warranties w ON w.id = l.warranty_id
      JOIN product_variants v ON v.id = w.variant_id JOIN products p ON p.id = v.product_id WHERE l.account_id = ? ORDER BY w.activated_at DESC LIMIT 200`).bind(a.id).all<WarrantyRow>(),
    db.prepare(`SELECT c.warranty_id, c.description, c.status, c.resolution, c.created_at FROM warranty_claims c JOIN account_warranties l ON l.warranty_id = c.warranty_id
      WHERE l.account_id = ? ORDER BY c.created_at DESC`).bind(a.id).all<{ warranty_id: string; description: string; status: string; resolution: string | null; created_at: number }>(),
    // Mỗi serial chỉ hiện lần gửi mới nhất; đã duyệt thì sản phẩm nằm ở danh sách trên.
    db.prepare(`SELECT r.serial, r.status, r.reject_reason, r.created_at, p.name AS product FROM warranty_requests r JOIN product_variants v ON v.id = r.variant_id JOIN products p ON p.id = v.product_id
      WHERE r.account_id = ?1 AND r.status != 'approved'
        AND NOT EXISTS (SELECT 1 FROM warranty_requests n WHERE n.account_id = ?1 AND n.serial = r.serial AND n.created_at > r.created_at)
        AND NOT EXISTS (SELECT 1 FROM account_warranties l JOIN warranties w ON w.id = l.warranty_id WHERE l.account_id = ?1 AND w.serial = r.serial)
      ORDER BY r.created_at DESC LIMIT 50`).bind(a.id).all<{ serial: string; status: 'pending' | 'rejected'; reject_reason: string | null; created_at: number; product: string }>(),
  ]);
  return {
    requests: requests.results,
    warranties: w.results.map(({ id, ...x }) => ({ ...x, active: x.expires_at > now, claims: claims.results.filter((c) => c.warranty_id === id).map(({ warranty_id, ...c }) => c) })),
  };
}
export async function linkWarranty(db: D1Database, a: Account, serial: string, phone: string, now = Date.now()) {
  const { code } = await lookupWarranty(db, serial, phone, now);
  await db.prepare('INSERT OR IGNORE INTO account_warranties (account_id, warranty_id, created_at) SELECT ?, id, ? FROM warranties WHERE code = ?').bind(a.id, now, code).run();
  return { code };
}
export async function claimMyWarranty(db: D1Database, a: Account, code: string, description: string) {
  const w = await db.prepare('SELECT w.serial, w.phone FROM account_warranties l JOIN warranties w ON w.id = l.warranty_id WHERE l.account_id = ? AND w.code = ?').bind(a.id, code).first<{ serial: string; phone: string }>();
  if (!w) throw notFound('Không tìm thấy bảo hành');
  return submitClaim(db, w.serial, w.phone, description);
}
