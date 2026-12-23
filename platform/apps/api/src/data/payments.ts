import { ApiError } from '../lib/errors';
import { hmacHex, safeEqual, signString, type PayosConfig } from '../lib/payos';
import { transitionOrder } from './orders';
import type { OrderStatus } from '@toyoko/shared';
import { orderCredit, ORPHAN_REASON } from './sales-credits';
import { refundedCredit } from './work-credits';

/** Số tiền còn phải hoàn cho đơn = tiền đã nhận − đã hoàn − đang chờ hoàn. */
export async function refundableAmount(db: D1Database, orderId: string): Promise<number> {
  const r = await db.prepare(`SELECT
      COALESCE((SELECT SUM(amount) FROM payments WHERE order_id = ?1 AND status = 'succeeded'), 0)
    - COALESCE((SELECT SUM(amount) FROM refunds WHERE order_id = ?1), 0)
    - COALESCE((SELECT SUM(amount) FROM refund_requests WHERE order_id = ?1 AND status = 'pending'), 0) AS n`).bind(orderId).first<{ n: number }>();
  return r?.n ?? 0;
}

/** Tổng tiền đã nhận của đơn `o`. */
export const PAID_SUM = "COALESCE((SELECT SUM(amount) FROM payments WHERE order_id = o.id AND status = 'succeeded'), 0)";

/**
 * Cập nhật trạng thái thanh toán theo số tiền đã nhận, và khoản chờ thu bằng đúng phần còn thiếu.
 * Phần còn thiếu chờ ở dạng thu khi giao hàng (provider 'cod') cho tới khi nhân viên ghi nhận đã nhận tiền.
 */
export const settleStatements = (db: D1Database, orderId: string, now: number): D1PreparedStatement[] => [
  db.prepare(`UPDATE orders AS o SET updated_at = ?2, payment_status = CASE WHEN ${PAID_SUM} >= o.total THEN 'paid' ELSE 'unpaid' END WHERE o.id = ?1 AND o.payment_status IN ('unpaid','paid')`).bind(orderId, now),
  db.prepare("DELETE FROM payments WHERE order_id = ? AND provider = 'cod' AND status = 'pending'").bind(orderId),
  db.prepare("UPDATE payments SET status = 'cancelled' WHERE order_id = ? AND status = 'pending'").bind(orderId),
  db.prepare(`INSERT INTO payments (id, order_id, provider, amount, status, created_at)
    SELECT ?2, o.id, 'cod', o.total - ${PAID_SUM}, 'pending', ?3 FROM orders o WHERE o.id = ?1 AND o.status != 'cancelled' AND o.total > ${PAID_SUM}`).bind(orderId, crypto.randomUUID(), now),
];

/** Tạo yêu cầu hoàn tiền cho phần tiền đã nhận mà chưa hoàn/chưa có yêu cầu, chừa lại `keep`. Trả về số tiền yêu cầu (0 nếu không cần). */
export async function ensureRefundRequest(db: D1Database, orderId: string, reason: string, now = Date.now(), keep = 0): Promise<number> {
  const amount = (await refundableAmount(db, orderId)) - keep;
  if (amount <= 0) return 0;
  const pay = await db.prepare("SELECT id FROM payments WHERE order_id = ? AND status = 'succeeded' ORDER BY paid_at DESC LIMIT 1").bind(orderId).first<{ id: string }>();
  await db.prepare('INSERT INTO refund_requests (id, order_id, payment_id, amount, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), orderId, pay?.id ?? null, amount, reason, now).run();
  return amount;
}

/** Nhân viên đã chuyển trả tiền cho khách → ghi nhận hoàn tiền. Chỉ xử lý một lần cho mỗi yêu cầu. */
export async function completeRefund(db: D1Database, requestId: string, by: { staffId?: string; method: string; note?: string }, now = Date.now()): Promise<void> {
  const req = await db.prepare("SELECT id, order_id, payment_id, amount FROM refund_requests WHERE id = ? AND status = 'pending'").bind(requestId).first<{ id: string; order_id: string; payment_id: string | null; amount: number }>();
  if (!req) throw new ApiError(409, 'refund_not_pending', 'Yêu cầu hoàn tiền không còn ở trạng thái chờ xử lý');
  const refundId = crypto.randomUUID();
  const claim = await db.prepare("UPDATE refund_requests SET status = 'done', resolved_at = ? WHERE id = ? AND status = 'pending'").bind(now, requestId).run();
  if (claim.meta.changes !== 1) throw new ApiError(409, 'refund_not_pending', 'Yêu cầu hoàn tiền vừa được xử lý');
  await db.batch([
    db.prepare('INSERT INTO refunds (id, order_id, payment_id, amount, method, note, approved_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(refundId, req.order_id, req.payment_id, req.amount, by.method, by.note ?? null, by.staffId ?? null, now),
    db.prepare('UPDATE refund_requests SET refund_id = ? WHERE id = ?').bind(refundId, requestId),
    db.prepare(`UPDATE orders SET updated_at = ?2, payment_status = CASE
        WHEN COALESCE((SELECT SUM(amount) FROM refunds WHERE order_id = ?1), 0) >= COALESCE((SELECT SUM(amount) FROM payments WHERE order_id = ?1 AND status = 'succeeded'), 0) THEN 'refunded'
        ELSE 'partially_refunded' END WHERE id = ?1`).bind(req.order_id, now),
    orderCredit(db, req.order_id, 'refund', now),
    refundedCredit(db, req.order_id, now),
  ]);
}

interface PayosWebhookBody {
  code?: string; success?: boolean;
  data?: { orderCode?: number; amount?: number; reference?: string; paymentLinkId?: string; code?: string } & Record<string, unknown>;
  signature?: string;
}

export type WebhookResult = 'paid' | 'refund_requested' | 'duplicate' | 'ignored';

/** Xử lý thông báo tiền về từ PayOS: kiểm tra chữ ký, chống xử lý trùng, kiểm tra số tiền, xử lý đơn đã huỷ. */
export async function handlePayosWebhook(db: D1Database, cfg: PayosConfig, body: PayosWebhookBody, now = Date.now()): Promise<WebhookResult> {
  if (!body.data || typeof body.signature !== 'string' || !safeEqual(await hmacHex(cfg.checksumKey, signString(body.data)), body.signature.toLowerCase())) {
    throw new ApiError(401, 'bad_signature', 'Chữ ký không hợp lệ');
  }
  const d = body.data;
  if (!(body.success === true || body.code === '00') || d.code !== '00' || typeof d.orderCode !== 'number' || typeof d.amount !== 'number') return 'ignored';

  const eventKey = `payos:${d.reference ?? d.paymentLinkId ?? ''}:${d.orderCode}`;
  const ins = await db.prepare('INSERT OR IGNORE INTO payment_events (event_key, provider, payload, created_at) VALUES (?, ?, ?, ?)').bind(eventKey, 'payos', JSON.stringify(body), now).run();
  if (ins.meta.changes !== 1) return 'duplicate';

  const pay = await db.prepare("SELECT id, order_id, amount, status FROM payments WHERE provider = 'payos' AND provider_ref = ?").bind(String(d.orderCode)).first<{ id: string; order_id: string; amount: number; status: string }>();
  if (!pay) return 'ignored'; // giao dịch thử của PayOS hoặc không thuộc hệ thống này

  const order = await db.prepare('SELECT id, status FROM orders WHERE id = ?').bind(pay.order_id).first<{ id: string; status: OrderStatus }>();
  if (!order) return 'ignored';

  const orphanRefund = (reason: string) => db.prepare('INSERT INTO refund_requests (id, order_id, payment_id, amount, reason, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), order.id, pay.id, d.amount as number, reason, now).run();

  if (pay.status === 'succeeded') { await orphanRefund(ORPHAN_REASON.duplicate); return 'refund_requested'; }
  if (d.amount !== pay.amount) {
    await db.prepare("UPDATE payments SET status = 'failed', raw = ? WHERE id = ?").bind(JSON.stringify(body), pay.id).run();
    await orphanRefund(`${ORPHAN_REASON.wrongAmount}: nhận ${d.amount}, cần ${pay.amount}`);
    return 'refund_requested';
  }

  await db.batch([
    db.prepare("UPDATE payments SET status = 'succeeded', paid_at = ?, raw = ? WHERE id = ?").bind(now, JSON.stringify(body), pay.id),
    db.prepare("UPDATE orders SET payment_status = 'paid', updated_at = ? WHERE id = ?").bind(now, order.id),
    orderCredit(db, order.id, 'payment', now),
  ]);
  await db.batch(settleStatements(db, order.id, now)); // khách trả đủ qua PayOS thì không còn khoản chờ thu khi giao
  if (order.status === 'pending_payment') {
    try { await transitionOrder(db, order, 'pending_confirm', { type: 'webhook' }, 'Đã nhận thanh toán PayOS', now); return 'paid'; } catch (e) { console.error('payos transition failed', order.id, e); }
  }
  const cur = await db.prepare('SELECT status, total FROM orders WHERE id = ?').bind(order.id).first<{ status: OrderStatus; total: number }>();
  if (cur && !['cancelled', 'returned', 'returning', 'pending_payment'].includes(cur.status)) {
    // Nhân viên đã ghi nhận tiền trước đó rồi khách vẫn trả qua PayOS → chỉ hoàn phần trả dư
    return (await ensureRefundRequest(db, order.id, 'Khách trả dư: đã ghi nhận tiền trước khi PayOS báo về', now, cur.total)) > 0 ? 'refund_requested' : 'paid';
  }
  // Đơn đã huỷ/quá hạn (hoặc vừa bị huỷ cùng lúc) mà tiền vẫn về → phải hoàn
  await ensureRefundRequest(db, order.id, 'Tiền về sau khi đơn đã huỷ hoặc quá hạn thanh toán', now);
  return 'refund_requested';
}
