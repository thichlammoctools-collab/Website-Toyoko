import { ApiError, notFound } from '../lib/errors';
import { audit } from './admin-form';

/** Khách trả hàng sau khi đã nhận (đơn đã giao hoặc hoàn tất): nhập lại kho, không đổi trạng thái đơn. Đơn giao thất bại đi theo đường "đang hoàn hàng" ở stock.ts. */
export interface ReturnLine { variant_id: string; sku: string; name: string; /** Số đã trừ kho theo đơn mà chưa nhập lại. */ left: number }

/** Số còn nhập lại được của đơn `ref` (biểu thức SQL chỉ mã đơn). Mã chưa theo dõi tồn lúc giao thì không có trong sổ kho nên không tính. */
const OUT = "m.ref_type = 'order' AND m.reason IN ('order_deduct', 'order_restock')";
export const RETURNABLE_SQL = (order: string) => `CASE WHEN ${order}.status IN ('delivered', 'completed') THEN COALESCE((SELECT -SUM(m.delta_on_hand) FROM stock_movements m WHERE ${OUT} AND m.ref_id = ${order}.id), 0) ELSE 0 END`;

export async function returnableLines(db: D1Database, orderId: string): Promise<ReturnLine[]> {
  return (await db.prepare(`SELECT m.variant_id, v.sku, p.name, -SUM(m.delta_on_hand) AS left
    FROM stock_movements m JOIN orders o ON o.id = m.ref_id JOIN product_variants v ON v.id = m.variant_id JOIN products p ON p.id = v.product_id
    WHERE ${OUT} AND m.ref_id = ? AND o.status IN ('delivered', 'completed') GROUP BY m.variant_id HAVING left > 0 ORDER BY v.sku`).bind(orderId).all<ReturnLine>()).results;
}

/** Nhập lại kho. `qty` theo mã hàng; bỏ trống `qty` là nhập lại toàn bộ. Trả về tổng số đã nhập. */
export async function returnGoods(db: D1Database, staffId: string, orderId: string, qty?: Record<string, unknown>, now = Date.now()): Promise<number> {
  const order = await db.prepare('SELECT code FROM orders WHERE id = ?').bind(orderId).first<{ code: string }>();
  if (!order) throw notFound('Không tìm thấy đơn hàng');
  const lines = await returnableLines(db, orderId);
  if (!lines.length) throw new ApiError(409, 'nothing_to_return', 'Đơn này không còn hàng nào cần nhập lại kho');
  const picked = lines.map((l) => {
    const raw = qty ? String(qty[l.variant_id] ?? '').trim() || '0' : String(l.left);
    if (!/^\d{1,7}$/.test(raw) || Number(raw) > l.left) throw new ApiError(422, 'bad_qty', `Số lượng nhập lại của ${l.sku} phải từ 0 đến ${l.left}`);
    return { ...l, n: Number(raw) };
  }).filter((l) => l.n > 0);
  if (!picked.length) throw new ApiError(422, 'nothing', 'Nhập số lượng cho ít nhất một mã');
  // Điều kiện "còn đủ để nhập lại" nằm ngay trong câu ghi sổ, nên hai người bấm cùng lúc không cộng kho hai lần.
  const res = await db.batch(picked.flatMap((l) => [
    db.prepare(`INSERT INTO stock_movements (id, variant_id, warehouse_id, delta_on_hand, delta_reserved, reason, ref_type, ref_id, staff_id, created_at)
      SELECT ?1, ?2, m.warehouse_id, ?3, 0, 'order_restock', 'order', ?4, ?5, ?6 FROM stock_movements m WHERE ${OUT} AND m.ref_id = ?4 AND m.variant_id = ?2 GROUP BY m.variant_id HAVING -SUM(m.delta_on_hand) >= ?3`)
      .bind(crypto.randomUUID(), l.variant_id, l.n, orderId, staffId, now),
    db.prepare(`UPDATE inventory SET on_hand = on_hand + ?1, updated_at = ?2 WHERE changes() = 1 AND variant_id = ?3
      AND warehouse_id = (SELECT warehouse_id FROM stock_movements WHERE ref_type = 'order' AND ref_id = ?4 AND variant_id = ?3 AND reason = 'order_restock' ORDER BY rowid DESC LIMIT 1)`).bind(l.n, now, l.variant_id, orderId),
  ]));
  const saved = picked.filter((_, i) => res[i * 2]!.meta.changes === 1);
  if (!saved.length) throw new ApiError(409, 'nothing_to_return', 'Hàng của đơn này vừa được người khác nhập lại kho');
  await audit(db, staffId, 'order.restock', 'order', orderId, null, { items: saved.map((l) => `${l.sku}: ${l.n}`).join(', ') }, now);
  return saved.reduce((n, l) => n + l.n, 0);
}
