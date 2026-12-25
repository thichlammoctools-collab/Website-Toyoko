import { formatVnd, type OrderStatus } from '@toyoko/shared';
import { ApiError, notFound } from '../lib/errors';
import { transitionOrder } from './orders';
import { ensureRefundRequest, PAID_SUM, refundableAmount, settleStatements } from './payments';
import { orderCredit } from './sales-credits';
import { lineId, withReceipts, type Media, type PayInput } from './receipts';

interface Row { id: string; status: OrderStatus; payment_status: string; total: number; on_credit: number; paid: number }
const load = async (db: D1Database, code: string) => {
  const o = await db.prepare(`SELECT o.id, o.status, o.payment_status, o.total, o.on_credit, ${PAID_SUM} AS paid FROM orders o WHERE o.code = ?`).bind(code).first<Row>();
  if (!o) throw notFound('Không tìm thấy đơn hàng');
  return o;
};
/** Cột provider chỉ nhận các giá trị cũ; hình thức thật nằm ở cột method. */
const providerOf = (method: string) => (method === 'cash' ? 'cod' : 'bank_transfer');

/**
 * Ghi nhận tiền đã nhận của một đơn: nhiều dòng hình thức trong một lần, và ghi được nhiều lần tới khi đủ.
 * Thu một phần thì đơn vẫn đi tiếp, phần còn lại thu khi giao hàng rồi ghi nhận tiếp.
 */
export async function recordOrderPayment(db: D1Database, code: string, staffId: string, p: PayInput, media?: Media, now = Date.now()): Promise<'recorded' | 'refund_requested'> {
  const o = await load(db, code);
  if (o.on_credit) throw new ApiError(409, 'on_credit', 'Đơn ghi công nợ được thu ở mục Công nợ');
  const first = lineId(p.requestId, 0);
  const dup = await db.prepare('SELECT order_id FROM payments WHERE id = ?').bind(first).first<{ order_id: string }>();
  if (dup) { if (dup.order_id === o.id) return 'recorded'; throw new ApiError(422, 'bad_request_id', 'Biểu mẫu không hợp lệ, vui lòng tải lại trang'); }
  if (o.status === 'returning' || o.status === 'returned') throw new ApiError(409, 'bad_state', 'Đơn đã hoàn hàng nên không ghi nhận thêm tiền');
  const due = o.total - o.paid;
  if (o.payment_status !== 'unpaid' || due <= 0) throw new ApiError(409, 'already_paid', 'Đơn này đã thu đủ tiền');
  if (p.total > due) throw new ApiError(422, 'over_paid', `Số tiền ghi nhận ${formatVnd(p.total)} lớn hơn số còn phải thu ${formatVnd(due)}`);
  for (const l of p.lines) {
    if (l.reference && await db.prepare("SELECT 1 AS x FROM payments WHERE order_id = ? AND status = 'succeeded' AND provider = ? AND upper(reference) = upper(?)").bind(o.id, providerOf(l.method), l.reference).first())
      throw new ApiError(409, 'dup_reference', `Mã tham chiếu ${l.reference} đã được ghi nhận cho đơn này`);
  }
  const done = 'EXISTS (SELECT 1 FROM payments WHERE id = ?)';
  const ok = await withReceipts(media, p.lines, async (keys) => {
    const [ins] = await db.batch([
      // Kiểm tra số còn phải thu ngay trong câu ghi đầu tiên để hai người ghi cùng lúc không vượt quá tổng đơn.
      ...p.lines.map((l, i) => db.prepare(`INSERT INTO payments (id, order_id, provider, method, amount, status, reference, note, receipt_key, staff_id, paid_at, created_at)
        SELECT ?, o.id, ?, ?, ?, 'succeeded', ?, ?, ?, ?, ?, ? FROM orders o WHERE o.id = ? AND ${i === 0 ? `o.payment_status = 'unpaid' AND o.total - ${PAID_SUM} >= ?` : done}`)
        .bind(lineId(p.requestId, i), providerOf(l.method), l.method, l.amount, l.reference, p.note, keys[i] ?? null, staffId, p.paidAt, now, o.id, i === 0 ? p.total : first)),
      db.prepare(`UPDATE orders SET payment_expires_at = NULL WHERE id = ? AND ${done}`).bind(o.id, first),
      ...settleStatements(db, o.id, now),
      orderCredit(db, o.id, 'payment', now),
      db.prepare(`INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, after_json, created_at) SELECT ?, ?, 'order.payment', 'order', ?, ?, ? WHERE ${done}`)
        .bind(crypto.randomUUID(), staffId, o.id, JSON.stringify({ code, note: p.note, lines: p.lines.map((l, i) => ({ method: l.method, amount: l.amount, reference: l.reference, receipt: keys[i] ?? null })) }), now, first),
    ]);
    return ins!.meta.changes === 1;
  });
  if (!ok) throw new ApiError(409, 'order_changed', 'Đơn vừa được ghi nhận thanh toán khác, vui lòng tải lại trang');

  const cur = await load(db, code);
  if (cur.status === 'pending_payment') {
    const left = cur.total - cur.paid;
    try {
      await transitionOrder(db, cur, 'pending_confirm', { type: 'staff', id: staffId }, left > 0 ? `Đã nhận ${formatVnd(cur.paid)}, còn phải thu ${formatVnd(left)}` : 'Nhân viên xác nhận đã nhận đủ tiền', now);
      return 'recorded';
    } catch (e) { console.error('record payment transition failed', e); }
  }
  if ((await load(db, code)).status === 'cancelled') {
    await ensureRefundRequest(db, o.id, 'Tiền về sau khi đơn đã huỷ', now);
    return 'refund_requested';
  }
  return 'recorded';
}

/** Đơn đã hoàn tất và thu đủ là đơn đã khoá: không sửa tiền ngay trên đơn, khách trả hàng thì đi qua mục Hoàn tiền. */
export const isLocked = (o: { status: string; payment_status: string }) => o.status === 'completed' && o.payment_status !== 'unpaid';

/** Huỷ một khoản ghi nhầm, bắt buộc có lý do: tiền trả về "còn phải thu". Không áp dụng cho tiền PayOS tự báo về hoặc khoản đã đem hoàn cho khách. */
export async function voidOrderPayment(db: D1Database, code: string, paymentId: string, staff: { id: string; canApprove: boolean }, reason: string, now = Date.now()): Promise<void> {
  const o = await load(db, code);
  const p = await db.prepare("SELECT id, provider, amount, staff_id, created_at FROM payments WHERE id = ? AND order_id = ? AND status = 'succeeded'").bind(paymentId, o.id).first<{ id: string; provider: string; amount: number; staff_id: string | null; created_at: number }>();
  if (!p) throw new ApiError(409, 'not_found', 'Khoản này không còn hiệu lực, vui lòng tải lại trang');
  if (o.on_credit || p.provider === 'payos') throw new ApiError(409, 'bad_state', 'Khoản này do hệ thống ghi nhận nên không huỷ được');
  if (isLocked(o)) throw new ApiError(409, 'locked', 'Đơn đã hoàn tất và đã khoá nên không huỷ được khoản đã ghi nhận. Khách trả hàng thì tạo yêu cầu ở mục Hoàn tiền.');
  if (!staff.canApprove && p.staff_id !== staff.id) throw new ApiError(403, 'forbidden', 'Bạn chỉ huỷ được khoản do mình ghi nhận');
  if (o.payment_status === 'refunded' || o.payment_status === 'partially_refunded' || (await refundableAmount(db, o.id)) < p.amount) throw new ApiError(409, 'refunded', 'Đơn đã có hoàn tiền hoặc yêu cầu hoàn tiền nên không huỷ được khoản này');
  const why = reason.trim().slice(0, 300);
  if (why.length < 3) throw new ApiError(422, 'reason_required', 'Nhập lý do huỷ ghi nhận, ít nhất 3 ký tự');
  const [upd] = await db.batch([
    db.prepare("UPDATE payments SET status = 'cancelled', voided_at = ?1, void_reason = ?4 WHERE id = ?2 AND status = 'succeeded' AND NOT EXISTS (SELECT 1 FROM orders WHERE id = ?3 AND status = 'completed' AND payment_status <> 'unpaid') AND NOT EXISTS (SELECT 1 FROM refunds WHERE order_id = ?3) AND NOT EXISTS (SELECT 1 FROM refund_requests WHERE order_id = ?3 AND status = 'pending')").bind(now, p.id, o.id, why),
    db.prepare("INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, created_at) SELECT ?, ?, 'order.payment_void', 'order', ?, ?, ? WHERE changes() = 1").bind(crypto.randomUUID(), staff.id, o.id, JSON.stringify({ code, payment: p.id, amount: p.amount, reason: why }), now),
    ...settleStatements(db, o.id, now),
    orderCredit(db, o.id, 'void', now, p.created_at),
  ]);
  if (upd!.meta.changes !== 1) throw new ApiError(409, 'order_changed', 'Đơn vừa được cập nhật, vui lòng tải lại trang');
}
