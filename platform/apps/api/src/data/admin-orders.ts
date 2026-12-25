import type { OrderStatus } from '@toyoko/shared';
import { ApiError, notFound } from '../lib/errors';
import { PAID_SUM } from './payments';
import { payFilterSql, type PayFilter } from './pay-state';
import { recordOrderPayment } from './order-payments';
import { transitionOrder } from './orders';
import { dayRange, vnDay } from '../lib/vn-time';
import { EXPORT_MAX, whole } from './list-filter';
import { packedCredit } from './work-credits';

export interface AdminOrderRow { id: string; code: string; status: OrderStatus; payment_method: string; payment_status: string; total: number; customer_name: string; customer_phone: string; customer_type: string; on_credit: number; created_at: number; paid: number; company_name: string | null; packed_at: number | null; test_at: number | null; refunded?: number; refund_pending?: number }
export interface OrderPayment { id: string; provider: string; method: string | null; amount: number; status: string; paid_at: number | null; provider_ref: string | null; reference: string | null; note: string | null; has_receipt: number; voided_at: number | null; void_reason: string | null; staff_id: string | null; staff_name: string | null }
const PAGE = 25;

export interface OrderFilter { status?: string; q?: string; type?: 'retail' | 'dealer'; pay?: PayFilter; since?: number }
function orderWhere(f: OrderFilter) {
  const where: string[] = []; const args: unknown[] = [];
  // Nhận nhiều trạng thái cách nhau bằng dấu phẩy (ô "Cần đóng gói" ở Tổng quan gồm confirmed và packing).
  const statuses = (f.status ?? '').split(',').filter(Boolean).slice(0, 20);
  if (f.since) { where.push('created_at >= ?'); args.push(f.since); }
  if (statuses.length) { where.push(`status IN (${statuses.map(() => '?').join(',')})`); args.push(...statuses); }
  if (f.type) { where.push('customer_type = ?'); args.push(f.type); }
  if (f.pay) where.push(`(${payFilterSql(f.pay, PAID_SUM)})`);
  if (f.q) { const like = `%${f.q.replace(/[%_]/g, '')}%`; where.push('(code LIKE ? OR customer_phone LIKE ? OR customer_name LIKE ? OR customer_email IN (SELECT email FROM customer_accounts WHERE company_name LIKE ?) OR invoice_no LIKE ?)'); args.push(like, like, like, like, like); }
  return { w: where.length ? 'WHERE ' + where.join(' AND ') : '', args };
}

export async function listOrders(db: D1Database, f: OrderFilter & { page: number; oldest?: boolean; refunds?: boolean }) {
  const { w, args } = orderWhere(f);
  // Số trên các tab đếm theo cùng từ khoá và lọc thanh toán với danh sách, để bấm tab nào thì ra đúng số đơn đó
  const tab = f.q || f.pay ? orderWhere({ type: f.type, q: f.q, pay: f.pay }) : null;
  const [rows, total, counts, refunds, waiting, tabs] = await Promise.all([
    db.prepare(`SELECT id, code, status, payment_method, payment_status, total, customer_name, customer_phone, customer_type, on_credit, created_at, packed_at, test_at, ${PAID_SUM} AS paid,${f.refunds ? ` COALESCE((SELECT SUM(amount) FROM refunds WHERE order_id = o.id), 0) AS refunded, COALESCE((SELECT SUM(amount) FROM refund_requests WHERE order_id = o.id AND status = 'pending'), 0) AS refund_pending,` : ''}
      CASE WHEN customer_type = 'dealer' THEN (SELECT company_name FROM customer_accounts a WHERE a.email = o.customer_email) END AS company_name FROM orders o ${w} ORDER BY created_at ${f.oldest ? 'ASC' : 'DESC'} LIMIT ${PAGE} OFFSET ?`).bind(...args, (f.page - 1) * PAGE).all<AdminOrderRow>(),
    db.prepare(`SELECT COUNT(*) AS n FROM orders o ${w}`).bind(...args).first<{ n: number }>(),
    db.prepare(`SELECT status, COUNT(*) AS n, SUM(total) AS v FROM orders ${f.type ? 'WHERE customer_type = ?' : ''} GROUP BY status`).bind(...(f.type ? [f.type] : [])).all<{ status: string; n: number; v: number }>(),
    db.prepare("SELECT COUNT(*) AS n FROM refund_requests WHERE status = 'pending'").first<{ n: number }>(),
    db.prepare(`SELECT code, customer_name FROM orders WHERE status = 'pending_confirm' ${f.type ? 'AND customer_type = ?' : ''} ORDER BY created_at LIMIT 1`).bind(...(f.type ? [f.type] : [])).first<{ code: string; customer_name: string }>(),
    tab && db.prepare(`SELECT status, COUNT(*) AS n FROM orders o ${tab.w} GROUP BY status`).bind(...tab.args).all<{ status: string; n: number }>(),
  ]);
  return { rows: rows.results, total: total?.n ?? 0, pages: Math.max(1, Math.ceil((total?.n ?? 0) / PAGE)), counts: Object.fromEntries(counts.results.map((c) => [c.status, c.n])) as Record<string, number>, tabs: Object.fromEntries((tabs ?? counts).results.map((c) => [c.status, c.n])) as Record<string, number>, values: Object.fromEntries(counts.results.map((c) => [c.status, c.v])) as Record<string, number>, pendingRefunds: refunds?.n ?? 0, waiting };
}

/** Mọi đơn khớp bộ lọc, để xuất tệp. */
export async function exportOrders(db: D1Database, f: OrderFilter) {
  const { w, args } = orderWhere(f);
  const { results } = await db.prepare(`SELECT code, status, payment_method, payment_status, on_credit, customer_type, customer_name, customer_phone, total, shipping_fee, created_at, delivered_at, invoice_no, test_at, ${PAID_SUM} AS paid,
      COALESCE((SELECT SUM(amount) FROM refunds WHERE order_id = o.id), 0) AS refunded, CASE WHEN customer_type = 'dealer' THEN (SELECT company_name FROM customer_accounts a WHERE a.email = o.customer_email) END AS company_name
    FROM orders o ${w} ORDER BY created_at DESC LIMIT ${EXPORT_MAX + 1}`).bind(...args)
    .all<Pick<AdminOrderRow, 'code' | 'status' | 'payment_method' | 'payment_status' | 'on_credit' | 'customer_type' | 'customer_name' | 'customer_phone' | 'total' | 'created_at' | 'test_at' | 'paid' | 'company_name'> & { shipping_fee: number; delivered_at: number | null; invoice_no: string | null; refunded: number }>();
  return whole(results);
}

export async function getOrderDetail(db: D1Database, code: string) {
  const o = await db.prepare('SELECT o.*, s.name AS packed_by_name FROM orders o LEFT JOIN staff s ON s.id = o.packed_by WHERE o.code = ?').bind(code.toUpperCase()).first<Record<string, any>>();
  if (!o) throw notFound('Không tìm thấy đơn hàng');
  const [items, events, notes, payments, refundReqs] = await Promise.all([
    db.prepare('SELECT sku, name, unit_price, quantity, unit_discount, note FROM order_items WHERE order_id = ?').bind(o.id).all<{ sku: string; name: string; unit_price: number; quantity: number; unit_discount: number; note: string | null }>(),
    db.prepare('SELECT e.to_status, e.actor_type, e.reason, e.created_at, s.name AS staff_name FROM order_events e LEFT JOIN staff s ON s.id = e.actor_id WHERE e.order_id = ? ORDER BY e.created_at, e.rowid').bind(o.id).all<{ to_status: OrderStatus; actor_type: string; reason: string | null; created_at: number; staff_name: string | null }>(),
    db.prepare('SELECT n.body, n.created_at, s.name AS staff_name FROM order_notes n LEFT JOIN staff s ON s.id = n.staff_id WHERE n.order_id = ? ORDER BY n.created_at').bind(o.id).all<{ body: string; created_at: number; staff_name: string | null }>(),
    db.prepare('SELECT p.id, p.provider, p.method, p.amount, p.status, p.paid_at, p.provider_ref, p.reference, p.note, p.receipt_key IS NOT NULL AS has_receipt, p.voided_at, p.void_reason, p.staff_id, s.name AS staff_name FROM payments p LEFT JOIN staff s ON s.id = p.staff_id WHERE p.order_id = ? ORDER BY p.created_at, p.rowid').bind(o.id).all<OrderPayment>(),
    db.prepare(`SELECT r.id, r.amount, r.reason, r.status, r.created_at, r.payee_bank, r.payee_account_no, r.payee_account_name, f.created_at AS refunded_at, f.method, f.note, s.name AS refunded_by, c.name AS created_by_name
      FROM refund_requests r LEFT JOIN refunds f ON f.id = r.refund_id LEFT JOIN staff s ON s.id = f.approved_by
      LEFT JOIN audit_logs a ON a.entity_type = 'refund_request' AND a.entity_id = r.id AND a.action = 'refund.request' LEFT JOIN staff c ON c.id = a.staff_id
      WHERE r.order_id = ? AND r.status != 'rejected' ORDER BY r.created_at`).bind(o.id).all<{ refunded_at: number | null; method: string | null; note: string | null; refunded_by: string | null; created_by_name: string | null; id: string; amount: number; reason: string; status: string; created_at: number; payee_bank: string | null; payee_account_no: string | null; payee_account_name: string | null }>(),
  ]);
  return { order: o, items: items.results, events: events.results, notes: notes.results, payments: payments.results, refundRequests: refundReqs.results, address: JSON.parse(o.shipping_address) as Record<string, string> };
}

export async function addNote(db: D1Database, code: string, staffId: string, body: string, now = Date.now()) {
  const text = body.trim();
  if (text.length < 1 || text.length > 1000) throw new ApiError(422, 'bad_note', 'Ghi chú từ 1 đến 1000 ký tự');
  const r = await db.prepare('INSERT INTO order_notes (id, order_id, staff_id, body, created_at) SELECT ?, id, ?, ?, ? FROM orders WHERE code = ?').bind(crypto.randomUUID(), staffId, text, now, code).run();
  if (r.meta.changes !== 1) throw notFound('Không tìm thấy đơn hàng');
}

/** Ghi số hóa đơn VAT của đơn; để trống số là xoá. Ngày để trống thì lấy hôm nay (giờ VN). */
export async function setInvoice(db: D1Database, code: string, staffId: string, f: { invoice_no?: unknown; invoice_date?: unknown }, now = Date.now()) {
  const no = String(f.invoice_no ?? '').trim().replace(/\s+/g, ' ');
  if (no.length > 40) throw new ApiError(422, 'bad_invoice', 'Số hóa đơn tối đa 40 ký tự');
  const day = dayRange(String(f.invoice_date ?? '').trim() || vnDay(now));
  if (no && (!day || day.start > now)) throw new ApiError(422, 'bad_date', 'Ngày hóa đơn không hợp lệ');
  const before = await db.prepare('SELECT id, invoice_no, invoice_date FROM orders WHERE code = ?').bind(code).first<{ id: string; invoice_no: string | null; invoice_date: number | null }>();
  if (!before) throw notFound('Không tìm thấy đơn hàng');
  const after = { invoice_no: no || null, invoice_date: no ? day!.start : null };
  await db.batch([
    db.prepare('UPDATE orders SET invoice_no = ?, invoice_date = ?, updated_at = ? WHERE id = ?').bind(after.invoice_no, after.invoice_date, now, before.id),
    db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), staffId, 'order.invoice', 'order', before.id, JSON.stringify({ invoice_no: before.invoice_no, invoice_date: before.invoice_date }), JSON.stringify(after), now),
  ]);
}

async function load(db: D1Database, code: string) {
  const o = await db.prepare(`SELECT o.id, o.status, o.payment_method, o.payment_status, o.total, ${PAID_SUM} AS paid FROM orders o WHERE o.code = ?`).bind(code).first<{ id: string; status: OrderStatus; payment_method: string; payment_status: string; total: number; paid: number }>();
  if (!o) throw notFound('Không tìm thấy đơn hàng');
  return o;
}

export async function staffConfirm(db: D1Database, code: string, staffId: string) {
  const o = await load(db, code);
  if (o.status !== 'pending_confirm') throw new ApiError(409, 'bad_state', 'Đơn không ở trạng thái chờ xác nhận');
  await transitionOrder(db, o, 'confirmed', { type: 'staff', id: staffId }, 'Nhân viên xác nhận đơn');
}

export async function staffStartPacking(db: D1Database, code: string, staffId: string) {
  const o = await load(db, code);
  if (o.status !== 'confirmed') throw new ApiError(409, 'bad_state', 'Đơn chưa được xác nhận');
  await transitionOrder(db, o, 'packing', { type: 'staff', id: staffId }, 'Bắt đầu đóng gói');
}

/** Kho đã đối chiếu hàng và nhãn, kiện đã niêm phong. Đơn mới xác nhận thì chuyển luôn sang đang đóng gói; chưa trừ kho vì chưa giao cho bên vận chuyển. */
export async function staffPacked(db: D1Database, code: string, staffId: string, checks: unknown[], now = Date.now()) {
  if (checks.length !== 3 || checks.some((x) => x !== '1')) throw new ApiError(422, 'checks_required', 'Đánh dấu đủ 3 mục kiểm tra trước khi xác nhận');
  const o = await load(db, code);
  if (o.status !== 'confirmed' && o.status !== 'packing') throw new ApiError(409, 'bad_state', 'Đơn không ở bước đóng gói');
  if (o.status === 'confirmed') await transitionOrder(db, o, 'packing', { type: 'staff', id: staffId }, 'Bắt đầu đóng gói', now);
  const [r] = await db.batch([
    db.prepare("UPDATE orders SET packed_at = ?1, packed_by = ?2, updated_at = ?1 WHERE id = ?3 AND status = 'packing' AND packed_at IS NULL").bind(now, staffId, o.id),
    packedCredit(db, o.id, staffId, now),
  ]);
  if (r!.meta.changes !== 1) throw new ApiError(409, 'already_packed', 'Đơn này đã được xác nhận đóng gói');
}

export async function staffCancel(db: D1Database, code: string, staffId: string, reason: string) {
  const why = reason.trim();
  if (why.length < 3) throw new ApiError(422, 'reason_required', 'Nhập lý do huỷ đơn');
  const o = await load(db, code);
  await transitionOrder(db, o, 'cancelled', { type: 'staff', id: staffId }, why.slice(0, 300));
}

/** Ghi nhận nhanh đơn chuyển khoản đã về đủ phần còn thiếu, không kèm mã tham chiếu hay chứng từ. */
export async function staffMarkPaid(db: D1Database, code: string, staffId: string, now = Date.now()) {
  const o = await load(db, code);
  if (o.payment_method !== 'bank_transfer' || o.payment_status !== 'unpaid') throw new ApiError(409, 'bad_state', 'Chỉ áp dụng cho đơn chuyển khoản chưa ghi nhận tiền');
  const amount = o.total - o.paid;
  const r = await recordOrderPayment(db, code, staffId, { requestId: crypto.randomUUID(), lines: [{ method: 'bank_transfer', amount, reference: null, file: null }], total: amount, paidAt: now, note: null }, undefined, now);
  if (r === 'refund_requested') throw new ApiError(409, 'order_cancelled', 'Đơn đã bị huỷ trước đó, hệ thống đã tạo yêu cầu hoàn tiền');
}

export async function listRefundRequests(db: D1Database, status: 'pending' | 'done') {
  const { results } = await db.prepare(`SELECT r.id, r.amount, r.reason, r.status, r.created_at, r.resolved_at, r.payee_bank, r.payee_account_no, r.payee_account_name, o.code, o.customer_name, o.customer_phone, a.staff_id AS created_by, s.name AS created_by_name
    FROM refund_requests r JOIN orders o ON o.id = r.order_id
    LEFT JOIN audit_logs a ON a.entity_type = 'refund_request' AND a.entity_id = r.id AND a.action = 'refund.request' LEFT JOIN staff s ON s.id = a.staff_id WHERE r.status = ? ORDER BY r.created_at DESC LIMIT 100`).bind(status).all<{ id: string; amount: number; reason: string; status: string; created_at: number; resolved_at: number | null; payee_bank: string | null; payee_account_no: string | null; payee_account_name: string | null; code: string; customer_name: string; customer_phone: string; created_by: string | null; created_by_name: string | null }>();
  return results;
}
