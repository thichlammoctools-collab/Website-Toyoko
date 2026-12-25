import { ApiError, notFound } from '../lib/errors';
import { syncCreditOrder } from './groups';
import { orderCredit } from './sales-credits';
import { redoCredit, undoCredit } from './work-credits';

/**
 * Đánh dấu hoặc bỏ đánh dấu đơn thử. Đơn thử vẫn mở và in được nhưng không tính vào doanh thu, báo cáo, công nợ và lương thưởng.
 * Không đổi trạng thái đơn và không đổi tồn kho.
 */
export async function setOrderTest(db: D1Database, code: string, staffId: string, on: boolean, reason: string, now = Date.now()): Promise<void> {
  const o = await db.prepare('SELECT id, test_at FROM orders WHERE code = ?').bind(code).first<{ id: string; test_at: number | null }>();
  if (!o) throw notFound('Không tìm thấy đơn hàng');
  if (on === (o.test_at != null)) throw new ApiError(409, 'order_changed', on ? 'Đơn này đã được đánh dấu là đơn thử' : 'Đơn này không phải đơn thử');
  const why = reason.trim().slice(0, 300);
  if (why.length < 3) throw new ApiError(422, 'reason_required', 'Nhập lý do, ít nhất 3 ký tự');
  // Tiền đại lý đã trả cho đơn này sẽ bị dồn sang đơn khác nếu đơn rời sổ công nợ
  if (on && await db.prepare('SELECT 1 AS x FROM debt_payments WHERE order_id = ? AND voided_at IS NULL').bind(o.id).first()) throw new ApiError(409, 'has_debt_payment', 'Đơn có khoản thu công nợ đang hiệu lực. Huỷ ghi nhận khoản đó ở mục Công nợ trước.');
  const [upd] = await db.batch([
    db.prepare(`UPDATE orders SET test_at = ?1, updated_at = ?2 WHERE id = ?3 AND test_at IS ${on ? '' : 'NOT '}NULL`).bind(on ? now : null, now, o.id),
    db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, after_json, created_at) SELECT ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1')
      .bind(crypto.randomUUID(), staffId, on ? 'order.test_on' : 'order.test_off', 'order', o.id, JSON.stringify({ code, reason: why }), now),
    db.prepare('INSERT INTO order_notes (id, order_id, staff_id, body, created_at) SELECT ?, ?, ?, ?, ? WHERE changes() = 1')
      .bind(crypto.randomUUID(), o.id, staffId, `${on ? 'Đánh dấu đơn thử' : 'Bỏ đánh dấu đơn thử'}: ${why}`, now),
    orderCredit(db, o.id, on ? 'void' : 'payment', now),
    on ? undoCredit(db, o.id, now) : redoCredit(db, o.id, o.test_at!, now),
  ]);
  if (upd!.meta.changes !== 1) throw new ApiError(409, 'order_changed', 'Đơn vừa được cập nhật, vui lòng tải lại trang');
  await syncCreditOrder(db, o.id, now);
}
