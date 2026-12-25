/** Ghi doanh thu cho sale mỗi khi tiền vào hoặc ra. Các câu lệnh chạy chung lô với câu ghi tiền nên không bao giờ lệch nhau. */
type CreditKind = 'payment' | 'debt' | 'refund' | 'void';

/** Lý do của khoản hoàn cho tiền chưa từng được ghi vào payments: hoàn khoản này không làm giảm doanh thu. */
export const ORPHAN_REASON = { duplicate: 'Khách thanh toán trùng cho cùng một đơn', wrongAmount: 'Sai số tiền' };

const PAID = "COALESCE((SELECT SUM(amount) FROM payments WHERE order_id = o.id AND status = 'succeeded'), 0)";
const REFUNDED = `COALESCE((SELECT SUM(r.amount) FROM refunds r WHERE r.order_id = o.id AND NOT EXISTS (SELECT 1 FROM refund_requests q WHERE q.refund_id = r.id
  AND (q.reason = '${ORPHAN_REASON.duplicate}' OR q.reason LIKE '${ORPHAN_REASON.wrongAmount}:%'))), 0)`;
/** Tiền hoàn làm giảm doanh thu của đơn: không tính phần hoàn lại do khách trả dư. */
export const REFUND_EFFECT = `MAX(0, ${REFUNDED} - MAX(0, ${PAID} - o.total))`;
/** Doanh thu đơn đang có = tiền hàng đã thu (phí ship thu sau cùng) trừ tiền đã hoàn. Đơn thử thì bằng 0. */
const EARNED = `IIF(o.test_at IS NOT NULL, 0, MAX(0, MIN(${PAID}, o.total - o.shipping_fee) - ${REFUND_EFFECT}))`;
const SALE_NOW = `IIF(o.customer_type = 'dealer', (SELECT sales_staff_id FROM customer_accounts WHERE email = lower(o.customer_email)), (SELECT json_extract(value, '$.staffId') FROM settings WHERE key = 'retail_sales'))`;

/**
 * Đưa doanh thu đã ghi của đơn về đúng số tiền đang thu; không lệch thì không ghi gì.
 * Phần tăng thuộc sale đang phụ trách. Phần giảm trừ vào sale đã được tính khoản ghi lúc `sourceAt`, không rõ thì khoản gần nhất.
 */
export const orderCredit = (db: D1Database, orderId: string, kind: CreditKind, now: number, sourceAt = 0): D1PreparedStatement =>
  db.prepare(`INSERT INTO sales_credits (id, staff_id, order_id, account_id, kind, is_full, amount, created_at)
    SELECT ?2, IIF(d.delta > 0, d.sale, (SELECT staff_id FROM sales_credits c WHERE c.order_id = d.id AND c.amount > 0 ORDER BY c.created_at = ?5 DESC, c.created_at DESC, c.rowid DESC LIMIT 1)), d.id, d.account, ?3, d.is_full, d.delta, ?4
    FROM (SELECT o.id, ${SALE_NOW} AS sale, IIF(o.customer_type = 'dealer', (SELECT id FROM customer_accounts WHERE email = lower(o.customer_email)), NULL) AS account,
      ${PAID} >= o.total AS is_full, ${EARNED} - COALESCE((SELECT SUM(amount) FROM sales_credits WHERE order_id = o.id), 0) AS delta
      FROM orders o WHERE o.id = ?1 AND o.on_credit = 0) d WHERE d.delta <> 0`).bind(orderId, crypto.randomUUID(), kind, now, sourceAt);

/** Đại lý trả nợ: chỉ ghi khi khoản trả `paymentId` thực sự đã lưu. */
export const debtCredit = (db: D1Database, p: { accountId: string; paymentId: string; code: string | null; amount: number; full: boolean }, now: number): D1PreparedStatement =>
  db.prepare(`INSERT INTO sales_credits (id, staff_id, order_id, account_id, kind, is_full, amount, created_at)
    SELECT ?1, a.sales_staff_id, (SELECT id FROM orders WHERE code = ?2), a.id, 'debt', ?3, ?4, ?5 FROM customer_accounts a
    WHERE a.id = ?6 AND ?4 <> 0 AND EXISTS (SELECT 1 FROM debt_payments WHERE id = ?7 AND created_at = ?5)`)
    .bind(crypto.randomUUID(), p.code, p.full ? 1 : 0, p.amount, now, p.accountId, p.paymentId);

/** Huỷ một khoản trả nợ: trừ vào đúng sale đã được tính khoản đó. */
export const debtVoidCredit = (db: D1Database, p: { accountId: string; paymentId: string; amount: number }, now: number): D1PreparedStatement =>
  db.prepare(`INSERT INTO sales_credits (id, staff_id, order_id, account_id, kind, amount, created_at)
    SELECT ?1, c.staff_id, d.order_id, d.account_id, 'void', ?2, ?3 FROM debt_payments d JOIN sales_credits c ON c.account_id = d.account_id AND c.kind = 'debt' AND c.created_at = d.created_at
    WHERE d.id = ?4 AND d.account_id = ?5 AND d.voided_at = ?3 AND ?2 <> 0 LIMIT 1`).bind(crypto.randomUUID(), p.amount, now, p.paymentId, p.accountId);
