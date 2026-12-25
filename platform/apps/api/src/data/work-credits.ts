/** Đếm đơn giao xong, đơn đóng gói xong của từng nhân viên. Các câu lệnh chạy chung lô với câu đổi trạng thái đơn nên không lệch nhau. */

/** Đơn tự giao vừa giao xong: tính cho nhân viên đi giao. Hãng vận chuyển hoặc người ngoài giao thì không tính cho ai. */
export const deliveredCredit = (db: D1Database, orderId: string, now: number): D1PreparedStatement =>
  db.prepare(`INSERT INTO work_credits (id, staff_id, order_id, work, amount, created_at)
    SELECT ?1, s.courier_staff_id, s.order_id, 'delivery', 1, ?3 FROM shipments s
    WHERE s.order_id = ?2 AND s.carrier = 'store' AND s.status <> 'cancelled' AND s.courier_staff_id IS NOT NULL AND EXISTS (SELECT 1 FROM orders o WHERE o.id = s.order_id AND o.test_at IS NULL) ORDER BY s.created_at DESC LIMIT 1`).bind(crypto.randomUUID(), orderId, now);

/** Chỉ ghi khi lần xác nhận đóng gói này thực sự đã lưu. */
export const packedCredit = (db: D1Database, orderId: string, staffId: string, now: number): D1PreparedStatement =>
  db.prepare(`INSERT INTO work_credits (id, staff_id, order_id, work, amount, created_at)
    SELECT ?1, packed_by, id, 'packing', 1, ?4 FROM orders WHERE id = ?2 AND packed_by = ?3 AND packed_at = ?4 AND test_at IS NULL AND NOT EXISTS (SELECT 1 FROM work_credits WHERE order_id = ?2 AND work = 'packing')`)
    .bind(crypto.randomUUID(), orderId, staffId, now);

const undo = (when = '') => `INSERT INTO work_credits (id, staff_id, order_id, work, amount, created_at)
    SELECT lower(hex(randomblob(16))), staff_id, order_id, work, -1, ?2 FROM work_credits WHERE order_id = ?1 ${when} GROUP BY staff_id, work HAVING SUM(amount) > 0`;
/** Đơn huỷ hoặc hàng hoàn về: trừ lại mỗi người đúng một đơn, gọi lại không trừ thêm. */
export const undoCredit = (db: D1Database, orderId: string, now: number): D1PreparedStatement => db.prepare(undo()).bind(orderId, now);
/** Bỏ đánh dấu đơn thử: cộng lại những đơn đã trừ đúng lúc đánh dấu (`at`). */
export const redoCredit = (db: D1Database, orderId: string, at: number, now: number): D1PreparedStatement =>
  db.prepare(`INSERT INTO work_credits (id, staff_id, order_id, work, amount, created_at)
    SELECT lower(hex(randomblob(16))), staff_id, order_id, work, 1, ?3 FROM work_credits WHERE order_id = ?1 AND amount = -1 AND created_at = ?2`).bind(orderId, at, now);
/** Khách trả hàng sau khi nhận: lần hoàn tiền lúc `now` đưa doanh thu của đơn về 0. Chạy sau `orderCredit`. */
export const refundedCredit = (db: D1Database, orderId: string, now: number): D1PreparedStatement =>
  db.prepare(undo(`AND EXISTS (SELECT 1 FROM sales_credits WHERE order_id = ?1 AND kind = 'refund' AND created_at = ?2) AND (SELECT SUM(amount) FROM sales_credits WHERE order_id = ?1) <= 0`)).bind(orderId, now);
