/** Trừ kho khi hàng rời kho và nhập lại khi nhận hàng hoàn. Chỉ tác động các biến thể có theo dõi tồn kho. */
interface Line { variant_id: string; quantity: number }

async function orderLines(db: D1Database, orderId: string) {
  const o = await db.prepare('SELECT warehouse_id FROM orders WHERE id = ?').bind(orderId).first<{ warehouse_id: string | null }>();
  const { results } = await db.prepare('SELECT variant_id, SUM(quantity) AS quantity FROM order_items WHERE order_id = ? AND variant_id IS NOT NULL GROUP BY variant_id').bind(orderId).all<Line>();
  return { warehouseId: o?.warehouse_id ?? null, lines: results };
}
const sumMovements = async (db: D1Database, orderId: string, reasons: string[], col: 'delta_reserved' | 'delta_on_hand') => {
  const { results } = await db.prepare(`SELECT variant_id, SUM(${col}) AS n FROM stock_movements WHERE ref_type = 'order' AND ref_id = ? AND reason IN (${reasons.map(() => '?').join(',')}) GROUP BY variant_id`).bind(orderId, ...reasons).all<{ variant_id: string; n: number }>();
  return new Map(results.map((r) => [r.variant_id, r.n]));
};
const movement = (db: D1Database, variantId: string, wh: string, dOnHand: number, dReserved: number, reason: string, orderId: string, now: number) =>
  db.prepare('INSERT INTO stock_movements (id, variant_id, warehouse_id, delta_on_hand, delta_reserved, reason, ref_type, ref_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), variantId, wh, dOnHand, dReserved, reason, 'order', orderId, now);

/** Hàng rời kho: giảm tồn thực và giảm phần đang giữ. */
export async function deductStatements(db: D1Database, orderId: string, now: number): Promise<D1PreparedStatement[]> {
  const { warehouseId, lines } = await orderLines(db, orderId);
  if (!warehouseId) return [];
  const reserved = await sumMovements(db, orderId, ['order_reserve', 'order_release'], 'delta_reserved');
  const stmts: D1PreparedStatement[] = [];
  for (const l of lines) {
    const inv = await db.prepare('SELECT 1 AS x FROM inventory WHERE variant_id = ? AND warehouse_id = ?').bind(l.variant_id, warehouseId).first();
    if (!inv) continue;
    const res = Math.max(0, Math.min(reserved.get(l.variant_id) ?? 0, l.quantity));
    stmts.push(
      db.prepare('UPDATE inventory SET on_hand = on_hand - ?, reserved = MAX(reserved - ?, 0), updated_at = ? WHERE variant_id = ? AND warehouse_id = ?').bind(l.quantity, res, now, l.variant_id, warehouseId),
      movement(db, l.variant_id, warehouseId, -l.quantity, -res, 'order_deduct', orderId, now),
    );
  }
  return stmts;
}

/** Nhận lại hàng hoàn: cộng lại đúng số đã trừ. */
export async function restockStatements(db: D1Database, orderId: string, now: number): Promise<D1PreparedStatement[]> {
  const { warehouseId } = await orderLines(db, orderId);
  if (!warehouseId) return [];
  const shipped = await sumMovements(db, orderId, ['order_deduct', 'order_restock'], 'delta_on_hand'); // âm = đã xuất
  const stmts: D1PreparedStatement[] = [];
  for (const [variantId, n] of shipped) {
    if (n >= 0) continue;
    stmts.push(
      db.prepare('UPDATE inventory SET on_hand = on_hand + ?, updated_at = ? WHERE variant_id = ? AND warehouse_id = ?').bind(-n, now, variantId, warehouseId),
      movement(db, variantId, warehouseId, -n, 0, 'order_restock', orderId, now),
    );
  }
  return stmts;
}
