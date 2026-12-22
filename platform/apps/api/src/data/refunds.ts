import { ApiError, notFound } from '../lib/errors';
import { bankName } from '../lib/banks';
import { refundableAmount } from './payments';

/** Tạo yêu cầu hoàn tiền: nhân viên xử lý đơn hoặc người duyệt hoàn tiền. */
export const canRequestRefund = (s: { permissions: string[] }) => ['*', 'orders.write', 'refunds.write'].some((p) => s.permissions.includes(p));

/** Tiền đã nhận − đã hoàn − đang chờ hoàn, tính cho đơn `o`. Cùng công thức với refundableAmount. */
const REFUNDABLE = `(COALESCE((SELECT SUM(amount) FROM payments WHERE order_id = o.id AND status = 'succeeded'), 0)
  - COALESCE((SELECT SUM(amount) FROM refunds WHERE order_id = o.id), 0)
  - COALESCE((SELECT SUM(amount) FROM refund_requests WHERE order_id = o.id AND status = 'pending'), 0))`;

export interface RefundableOrder { code: string; customer_name: string; customer_phone: string; total: number; created_at: number; refundable: number }

/** Đơn còn tiền có thể hoàn, mới nhất trước; tìm theo mã đơn, tên hoặc số điện thoại. */
export async function searchRefundable(db: D1Database, q?: string): Promise<RefundableOrder[]> {
  const like = q ? `%${q.replace(/[%_]/g, '')}%` : '%';
  const { results } = await db.prepare(`SELECT * FROM (
      SELECT o.code, o.customer_name, o.customer_phone, o.total, o.created_at, ${REFUNDABLE} AS refundable
      FROM orders o WHERE o.on_credit = 0 AND (o.code LIKE ?1 OR o.customer_phone LIKE ?1 OR o.customer_name LIKE ?1)
    ) WHERE refundable > 0 ORDER BY created_at DESC LIMIT 20`).bind(like).all<RefundableOrder>();
  return results;
}

export async function getRefundable(db: D1Database, code: string) {
  const o = await db.prepare('SELECT id, code, status, customer_name, customer_phone, total, on_credit, created_at FROM orders WHERE code = ?').bind(code.trim().toUpperCase())
    .first<{ id: string; code: string; status: string; customer_name: string; customer_phone: string; total: number; on_credit: number; created_at: number }>();
  if (!o) throw notFound('Không tìm thấy đơn hàng');
  // Đơn công nợ được đánh dấu "đã thanh toán" khi giao xong dù chưa thu tiền, nên không hoàn tiền theo đơn được.
  return { ...o, refundable: o.on_credit ? 0 : await refundableAmount(db, o.id) };
}

/** "1.200.000đ" → 1200000. Trả về null nếu không phải số tiền dương. */
export function parseVnd(s: string): number | null {
  const t = s.trim().replace(/\s*(đ|₫|vnd)$/i, '');
  if (!/^(\d+|\d{1,3}([.,\s]\d{3})+)$/.test(t)) return null;
  const n = Number(t.replace(/\D/g, ''));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export interface PayeeInput { bank: string; accountNo: string; accountName: string }

/** Tài khoản nhận tiền hoàn: bỏ trống cả ba ô, hoặc phải có đủ ngân hàng và số tài khoản. */
export function parsePayee(p: PayeeInput): PayeeInput | null {
  const bank = bankName(p.bank).slice(0, 60);
  const accountNo = p.accountNo.replace(/[\s.-]/g, '');
  const accountName = p.accountName.trim().slice(0, 100);
  if (!bank && !accountNo && !accountName) return null;
  if (!bank) throw new ApiError(422, 'payee_bank', 'Chọn ngân hàng nhận tiền của khách');
  if (!accountNo) throw new ApiError(422, 'payee_account', 'Nhập số tài khoản nhận tiền của khách');
  if (!/^[A-Za-z0-9]{4,30}$/.test(accountNo)) throw new ApiError(422, 'payee_account', 'Số tài khoản chỉ gồm chữ số hoặc chữ cái không dấu, từ 4 đến 30 ký tự');
  return { bank, accountNo, accountName };
}

/**
 * Nhân viên tạo yêu cầu hoàn tiền (toàn bộ hoặc một phần). `requestId` do form sinh ra nên bấm hai lần chỉ tạo một yêu cầu.
 * Số tiền được kiểm tra ngay trong câu INSERT để hai người tạo cùng lúc không vượt quá tiền đã nhận.
 */
export async function createRefundRequest(db: D1Database, staffId: string, p: { requestId: string; code: string; amount: string; reason: string; payee?: PayeeInput }, now = Date.now()): Promise<void> {
  const o = await getRefundable(db, p.code);
  if (!UUID.test(p.requestId)) throw new ApiError(422, 'bad_request_id', 'Biểu mẫu không hợp lệ, vui lòng tải lại trang');
  if (o.on_credit) throw new ApiError(409, 'on_credit', 'Đơn công nợ không hoàn tiền theo đơn, vui lòng điều chỉnh ở mục Công nợ');
  const dup = await db.prepare('SELECT order_id FROM refund_requests WHERE id = ?').bind(p.requestId).first<{ order_id: string }>();
  if (dup?.order_id === o.id) return;
  const amount = parseVnd(p.amount);
  if (!amount) throw new ApiError(422, 'bad_amount', 'Nhập số tiền cần hoàn, ví dụ 250.000');
  const why = p.reason.trim();
  if (why.length < 3) throw new ApiError(422, 'reason_required', 'Nhập lý do hoàn tiền');
  const reason = why.slice(0, 300);
  const payee = p.payee ? parsePayee(p.payee) : null;
  const [ins] = await db.batch([
    db.prepare(`INSERT OR IGNORE INTO refund_requests (id, order_id, payment_id, amount, reason, created_at, payee_bank, payee_account_no, payee_account_name)
      SELECT ?1, o.id, (SELECT id FROM payments WHERE order_id = o.id AND status = 'succeeded' ORDER BY paid_at DESC LIMIT 1), ?2, ?3, ?4, ?6, ?7, ?8
      FROM orders o WHERE o.id = ?5 AND ${REFUNDABLE} >= ?2`).bind(p.requestId, amount, reason, now, o.id, payee?.bank ?? null, payee?.accountNo ?? null, payee?.accountName || null),
    // Chỉ ghi nhật ký khi yêu cầu vừa được tạo ở câu trên.
    db.prepare(`INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, after_json, created_at)
      SELECT ?1, ?2, 'refund.request', 'refund_request', ?3, ?4, ?5 WHERE changes() = 1`)
      .bind(crypto.randomUUID(), staffId, p.requestId, JSON.stringify({ code: o.code, amount, reason, ...(payee && { bank: payee.bank, account_no: payee.accountNo, account_name: payee.accountName || undefined }) }), now),
  ]);
  if (ins!.meta.changes === 1) return;
  const left = await refundableAmount(db, o.id);
  throw new ApiError(409, 'over_refund', left > 0 ? `Chỉ còn hoàn được tối đa ${left.toLocaleString('vi-VN')}đ cho đơn này` : 'Đơn này không còn khoản tiền nào để hoàn');
}

/** Huỷ yêu cầu tạo nhầm. Chỉ áp dụng cho yêu cầu do nhân viên tạo; yêu cầu hệ thống tự tạo là tiền thật sự nợ khách. */
export async function cancelRefundRequest(db: D1Database, requestId: string, staff: { id: string; canApprove: boolean }, now = Date.now()): Promise<void> {
  const by = await db.prepare("SELECT staff_id FROM audit_logs WHERE entity_type = 'refund_request' AND entity_id = ? AND action = 'refund.request'").bind(requestId).first<{ staff_id: string }>();
  if (!by) throw new ApiError(409, 'system_request', 'Yêu cầu do hệ thống tạo thì không huỷ được');
  if (!staff.canApprove && by.staff_id !== staff.id) throw new ApiError(403, 'forbidden', 'Bạn chỉ huỷ được yêu cầu do mình tạo');
  const [upd] = await db.batch([
    db.prepare("UPDATE refund_requests SET status = 'rejected', resolved_at = ? WHERE id = ? AND status = 'pending'").bind(now, requestId),
    db.prepare("INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, created_at) SELECT ?, ?, 'refund.cancel', 'refund_request', ?, ? WHERE changes() = 1").bind(crypto.randomUUID(), staff.id, requestId, now),
  ]);
  if (upd!.meta.changes !== 1) throw new ApiError(409, 'refund_not_pending', 'Yêu cầu hoàn tiền không còn ở trạng thái chờ xử lý');
}
