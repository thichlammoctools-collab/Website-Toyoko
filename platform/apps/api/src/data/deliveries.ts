import type { OrderStatus } from '@toyoko/shared';
import { ApiError } from '../lib/errors';
import { PAID_SUM } from './payments';
import { codDue } from './shipments';

/** Một đơn tự giao được phân cho nhân viên đi giao. Chỉ gồm thông tin cần để giao, không có giá từng món hay thanh toán. */
export interface Delivery { code: string; status: OrderStatus; name: string; phone: string; address: string; note: string | null; collect: number; items: { name: string; sku: string; quantity: number }[]; assigned_at: number; updated_at: number }

// Vận đơn mới nhất còn hiệu lực của đơn phải là vận đơn tự giao của người này; đổi người giao thì đơn rời danh sách ngay.
const MINE = `s.id = (SELECT id FROM shipments WHERE order_id = o.id AND status <> 'cancelled' ORDER BY created_at DESC LIMIT 1) AND s.carrier = 'store' AND s.courier_staff_id = ?1`;
const TO_DELIVER = "('handed_over','shipping')";
const HISTORY = 30 * 86_400_000;

interface Raw { id: string; code: string; status: OrderStatus; customer_name: string; customer_phone: string; shipping_address: string; customer_note: string | null; on_credit: number; payment_status: string; total: number; paid: number; assigned_at: number; updated_at: number }

async function find(db: D1Database, staffId: string, where: string, limit: number, ...args: unknown[]): Promise<Delivery[]> {
  // Đổi người giao thì tính là vừa được giao, để chuông của người mới báo đơn chưa đọc.
  const { results } = await db.prepare(`SELECT o.id, o.code, o.status, o.customer_name, o.customer_phone, o.shipping_address, o.customer_note, o.on_credit, o.payment_status, o.total, ${PAID_SUM} AS paid, COALESCE((SELECT MAX(created_at) FROM audit_logs WHERE entity_type = 'order' AND entity_id = o.id AND action = 'shipment.courier'), s.created_at) AS assigned_at, s.updated_at
    FROM shipments s JOIN orders o ON o.id = s.order_id WHERE ${MINE} AND ${where} LIMIT ${limit}`).bind(staffId, ...args).all<Raw>();
  if (!results.length) return [];
  const { results: items } = await db.prepare('SELECT order_id, name, sku, quantity FROM order_items WHERE order_id IN (SELECT value FROM json_each(?)) ORDER BY rowid')
    .bind(JSON.stringify(results.map((r) => r.id))).all<{ order_id: string; name: string; sku: string; quantity: number }>();
  return results.map((r) => {
    const a = JSON.parse(r.shipping_address) as Record<string, string | undefined>;
    return {
      code: r.code, status: r.status, name: a.recipientName || r.customer_name, phone: a.phone || r.customer_phone, address: [a.street, a.ward, a.provinceName].filter(Boolean).join(', '), note: r.customer_note,
      collect: codDue(r), items: items.filter((i) => i.order_id === r.id), assigned_at: r.assigned_at, updated_at: r.updated_at,
    };
  });
}

/** Đơn còn phải giao, đơn nhận trước đứng trước. */
export const myDeliveries = (db: D1Database, staffId: string, limit = 100) => find(db, staffId, `o.status IN ${TO_DELIVER} ORDER BY s.created_at`, limit);
/** Đơn đã giao xong hoặc giao thất bại trong 30 ngày, mới nhất trước. */
export const myDelivered = (db: D1Database, staffId: string, now = Date.now()) => find(db, staffId, `o.status IN ('delivered','completed','returning','returned') AND s.updated_at >= ?2 ORDER BY s.updated_at DESC`, 50, now - HISTORY);

export const countDeliveries = async (db: D1Database, staffId: string) =>
  (await db.prepare(`SELECT COUNT(*) AS n FROM shipments s JOIN orders o ON o.id = s.order_id WHERE ${MINE} AND o.status IN ${TO_DELIVER}`).bind(staffId).first<{ n: number }>())?.n ?? 0;

/** Chặn thao tác lên đơn của người khác. Báo giống nhau cho đơn không có và đơn không thuộc mình để không lộ mã đơn. */
export async function requireMyDelivery(db: D1Database, staffId: string, code: string): Promise<void> {
  if (!await db.prepare(`SELECT 1 AS x FROM shipments s JOIN orders o ON o.id = s.order_id WHERE ${MINE} AND o.code = ?2`).bind(staffId, code).first())
    throw new ApiError(403, 'not_yours', 'Đơn này không được giao cho bạn, hoặc đã chuyển cho người khác');
}
