import type { QuoteLineOut, VariantRow } from './cart-quote';
import { ApiError } from '../lib/errors';

// ───────────── Kho: giữ hàng / trả hàng giữ ─────────────
async function defaultWarehouseId(db: D1Database): Promise<string | null> {
  const w = await db.prepare('SELECT id FROM warehouses WHERE is_active = 1 ORDER BY is_default DESC, created_at LIMIT 1').first<{ id: string }>();
  return w?.id ?? null;
}

const movement = (db: D1Database, variantId: string, warehouseId: string, deltaReserved: number, reason: string, orderId: string, now: number) =>
  db.prepare('INSERT INTO stock_movements (id, variant_id, warehouse_id, delta_on_hand, delta_reserved, reason, ref_type, ref_id, created_at) VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), variantId, warehouseId, deltaReserved, reason, 'order', orderId, now);

export async function releaseReservations(db: D1Database, orderId: string, now = Date.now()): Promise<void> {
  const { results } = await db
    .prepare("SELECT variant_id, warehouse_id, SUM(delta_reserved) AS qty FROM stock_movements WHERE ref_type = 'order' AND ref_id = ? AND reason IN ('order_reserve','order_release') GROUP BY variant_id, warehouse_id HAVING qty > 0")
    .bind(orderId).all<{ variant_id: string; warehouse_id: string; qty: number }>();
  if (!results.length) return;
  await db.batch(results.flatMap((r) => [
    db.prepare('UPDATE inventory SET reserved = MAX(reserved - ?, 0), updated_at = ? WHERE variant_id = ? AND warehouse_id = ?').bind(r.qty, now, r.variant_id, r.warehouse_id),
    movement(db, r.variant_id, r.warehouse_id, -r.qty, 'order_release', orderId, now),
  ]));
}

export async function reserveStock(db: D1Database, orderId: string, lines: QuoteLineOut[], variants: Map<string, VariantRow>, now: number): Promise<string | null> {
  const warehouseId = await defaultWarehouseId(db);
  for (const l of lines) {
    const v = variants.get(l.variantId)!;
    if (!v.has_inventory || !warehouseId) {
      if (!v.allow_backorder) throw new ApiError(409, 'out_of_stock', `"${v.name}" tạm hết hàng`);
      continue;
    }
    const guard = v.allow_backorder ? '' : ' AND on_hand - reserved >= ?';
    const params = v.allow_backorder ? [l.quantity, now, l.variantId, warehouseId] : [l.quantity, now, l.variantId, warehouseId, l.quantity];
    const res = await db.prepare(`UPDATE inventory SET reserved = reserved + ?, updated_at = ? WHERE variant_id = ? AND warehouse_id = ?${guard}`).bind(...params).run();
    if (res.meta.changes === 1) await movement(db, l.variantId, warehouseId, l.quantity, 'order_reserve', orderId, now).run();
    else if (!v.allow_backorder) {
      await releaseReservations(db, orderId, now);
      throw new ApiError(409, 'out_of_stock', `"${v.name}" vừa hết hàng, vui lòng kiểm tra lại giỏ`);
    }
  }
  return warehouseId;
}
