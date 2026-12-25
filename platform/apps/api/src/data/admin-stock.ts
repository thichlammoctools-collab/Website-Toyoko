import { STOCK_IN_TRANSIT } from '@toyoko/shared';
import { likeOf, PAGE } from './admin-form';
import { ApiError, notFound } from '../lib/errors';

// ───────────── Tồn kho ─────────────
export interface StockRow { variant_id: string; sku: string; name: string; variant_name: string | null; image_key: string | null; status: string; on_hand: number | null; reserved: number | null; allow_backorder: number; in_transit: number }

/** Có thể bán từ mức này trở xuống thì coi là cần nhập thêm (khớp số "Sắp hết hàng" ở Tổng quan). */
export const LOW_STOCK = 3;
export const STOCK_FILTERS = ['can-nhap', 'du-hang', 'chua-theo-doi', 'an-sap-het'] as const;
export type StockFilter = (typeof STOCK_FILTERS)[number];
const STOCK_COND: Record<StockFilter, string> = {
  'can-nhap': `(i.on_hand - i.reserved <= ${LOW_STOCK} AND p.status = 'active')`,
  'du-hang': `(i.on_hand - i.reserved > ${LOW_STOCK})`,
  'chua-theo-doi': '(i.on_hand IS NULL)',
  // Bốn mục cộng lại đúng bằng "Tất cả": mã sắp hết nhưng đang không bán thì không cần nhập gấp.
  'an-sap-het': `COALESCE(i.on_hand - i.reserved <= ${LOW_STOCK} AND p.status <> 'active', 0)`,
};
const STOCK_COLS = `v.id AS variant_id, v.sku, p.name, p.status, v.name AS variant_name, i.on_hand, i.reserved, v.allow_backorder,
  (SELECT r2_key FROM product_images im WHERE im.product_id = p.id ORDER BY sort_order, id LIMIT 1) AS image_key`;
const STOCK_FROM = 'FROM product_variants v JOIN products p ON p.id = v.product_id LEFT JOIN inventory i ON i.variant_id = v.id AND i.warehouse_id = ?1';

/** Số hàng đang luân chuyển theo mã, tính từ các đơn đang trên đường. Đã trừ khỏi tồn thực nên không cộng vào "có thể bán"; đếm cả mã chưa theo dõi tồn. */
async function inTransit(db: D1Database, warehouseId = '') {
  const { results } = await db.prepare(`SELECT oi.variant_id, SUM(oi.quantity) AS n FROM orders o JOIN order_items oi ON oi.order_id = o.id
    WHERE o.status IN (${STOCK_IN_TRANSIT.map((s) => `'${s}'`).join(',')}) AND oi.variant_id IS NOT NULL AND (o.warehouse_id = ? OR o.warehouse_id IS NULL) GROUP BY oi.variant_id`).bind(warehouseId).all<{ variant_id: string; n: number }>();
  const map = new Map(results.map((r) => [r.variant_id, r.n]));
  return (r: Omit<StockRow, 'in_transit'>): StockRow => ({ ...r, in_transit: map.get(r.variant_id) ?? 0 });
}

export async function listStock(db: D1Database, f: { q?: string; page: number; loc?: StockFilter }) {
  const like = likeOf(f.q);
  const search = like ? '(p.name LIKE ?2 OR v.sku LIKE ?2)' : '1';
  const wh = await defaultWarehouse(db);
  const args = [wh?.id ?? '', ...(like ? [like] : [])];
  const order = f.loc === 'can-nhap' ? 'i.on_hand - i.reserved, p.name, v.sku' : 'p.name, v.sku';
  const [rows, n, withTransit] = await Promise.all([
    db.prepare(`SELECT ${STOCK_COLS} ${STOCK_FROM} WHERE ${search} AND ${f.loc ? STOCK_COND[f.loc] : '1'} ORDER BY ${order} LIMIT ${PAGE} OFFSET ${(f.page - 1) * PAGE}`).bind(...args).all<Omit<StockRow, 'in_transit'>>(),
    db.prepare(`SELECT COUNT(*) AS "all", ${STOCK_FILTERS.map((k) => `COALESCE(SUM(${STOCK_COND[k]}), 0) AS "${k}"`).join(', ')} ${STOCK_FROM} WHERE ${search}`).bind(...args).first<Record<StockFilter | 'all', number>>(),
    inTransit(db, wh?.id),
  ]);
  const counts = n!;
  const total = counts[f.loc ?? 'all'];
  return { rows: rows.results.map(withTransit), warehouse: wh, counts, total, pages: Math.max(1, Math.ceil(total / PAGE)) };
}

/** Mọi mã hàng kèm tồn kho, không chia trang: dùng cho báo cáo. */
export async function allStock(db: D1Database) {
  const wh = await defaultWarehouse(db);
  const [rows, withTransit] = await Promise.all([
    db.prepare(`SELECT ${STOCK_COLS} ${STOCK_FROM} ORDER BY p.name, v.sku`).bind(wh?.id ?? '').all<Omit<StockRow, 'in_transit'>>(),
    inTransit(db, wh?.id),
  ]);
  return { rows: rows.results.map(withTransit), warehouse: wh };
}

export async function defaultWarehouse(db: D1Database) {
  return db.prepare('SELECT id, name FROM warehouses WHERE is_active = 1 ORDER BY is_default DESC, created_at LIMIT 1').first<{ id: string; name: string }>();
}

const mv = (db: D1Database, variantId: string, wh: string, delta: number, reason: string, staffId: string, now: number) =>
  db.prepare('INSERT INTO stock_movements (id, variant_id, warehouse_id, delta_on_hand, delta_reserved, reason, ref_type, staff_id, created_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)').bind(crypto.randomUUID(), variantId, wh, delta, reason, 'manual', staffId, now);

/** Nhập thêm hàng vào kho (cộng dồn). Tạo dòng tồn kho nếu chưa có. */
export async function receiveStock(db: D1Database, staffId: string, variantId: string, qty: number, now = Date.now()) {
  if (!Number.isInteger(qty) || qty < 1 || qty > 100000) throw new ApiError(422, 'bad_qty', 'Số lượng nhập từ 1 đến 100.000');
  const wh = await defaultWarehouse(db);
  if (!wh) throw new ApiError(422, 'no_warehouse', 'Chưa có kho nào đang hoạt động');
  if (!(await db.prepare('SELECT 1 AS x FROM product_variants WHERE id = ?').bind(variantId).first())) throw notFound('Không tìm thấy sản phẩm');
  await db.batch([
    db.prepare('INSERT INTO inventory (variant_id, warehouse_id, on_hand, reserved, updated_at) VALUES (?, ?, ?, 0, ?) ON CONFLICT(variant_id, warehouse_id) DO UPDATE SET on_hand = on_hand + excluded.on_hand, updated_at = excluded.updated_at').bind(variantId, wh.id, qty, now),
    mv(db, variantId, wh.id, qty, 'receipt', staffId, now),
  ]);
}

/** Kiểm kê: đặt tồn thực bằng số đếm được. Chỉ ghi nếu tồn chưa bị ai đổi trong lúc đó. */
export async function setStock(db: D1Database, staffId: string, variantId: string, counted: number, now = Date.now()) {
  if (!Number.isInteger(counted) || counted < 0 || counted > 1_000_000) throw new ApiError(422, 'bad_qty', 'Số lượng kiểm kê không hợp lệ');
  const wh = await defaultWarehouse(db);
  if (!wh) throw new ApiError(422, 'no_warehouse', 'Chưa có kho nào đang hoạt động');
  const cur = await db.prepare('SELECT on_hand FROM inventory WHERE variant_id = ? AND warehouse_id = ?').bind(variantId, wh.id).first<{ on_hand: number }>();
  if (!cur) {
    if (!(await db.prepare('SELECT 1 AS x FROM product_variants WHERE id = ?').bind(variantId).first())) throw notFound('Không tìm thấy sản phẩm');
    await db.batch([
      db.prepare('INSERT INTO inventory (variant_id, warehouse_id, on_hand, reserved, updated_at) VALUES (?, ?, ?, 0, ?)').bind(variantId, wh.id, counted, now),
      mv(db, variantId, wh.id, counted, 'stocktake', staffId, now),
    ]);
    return;
  }
  const delta = counted - cur.on_hand;
  if (delta === 0) return;
  const r = await db.prepare('UPDATE inventory SET on_hand = ?, updated_at = ? WHERE variant_id = ? AND warehouse_id = ? AND on_hand = ?').bind(counted, now, variantId, wh.id, cur.on_hand).run();
  if (r.meta.changes !== 1) throw new ApiError(409, 'stock_changed', 'Tồn kho vừa thay đổi (có đơn mới), vui lòng tải lại và kiểm kê lại');
  await mv(db, variantId, wh.id, delta, 'stocktake', staffId, now).run();
}

/** Một mã hàng ở kho mặc định, cho trang chi tiết tồn kho. */
export async function stockItem(db: D1Database, variantId: string): Promise<StockRow> {
  const wh = await defaultWarehouse(db);
  const stock = await db.prepare(`SELECT ${STOCK_COLS} ${STOCK_FROM} WHERE v.id = ?2`).bind(wh?.id ?? '', variantId).first<Omit<StockRow, 'in_transit'>>();
  if (!stock) throw notFound('Không tìm thấy sản phẩm');
  return (await inTransit(db, wh?.id))(stock);
}

/** Các mã chưa theo dõi tồn, để nhập tồn đầu một lần. Mã đang bán lên trước. */
export async function untrackedStock(db: D1Database): Promise<Omit<StockRow, 'in_transit'>[]> {
  const wh = await defaultWarehouse(db);
  return (await db.prepare(`SELECT ${STOCK_COLS} ${STOCK_FROM} WHERE i.on_hand IS NULL ORDER BY p.status <> 'active', p.name, v.sku LIMIT 500`).bind(wh?.id ?? '').all<Omit<StockRow, 'in_transit'>>()).results;
}

/** Nhập tồn đầu cho nhiều mã: ô `qty_<mã>` để trống thì bỏ qua. Sai một ô thì không ghi mã nào; mã vừa có người nhập trước thì giữ số của họ. */
export async function openStock(db: D1Database, staffId: string, f: Record<string, unknown>, now = Date.now()): Promise<{ saved: number; skipped: number }> {
  const wh = await defaultWarehouse(db);
  if (!wh) throw new ApiError(422, 'no_warehouse', 'Chưa có kho nào đang hoạt động');
  const open = new Map((await untrackedStock(db)).map((r) => [r.variant_id, r.sku]));
  const lines: [string, number][] = []; let skipped = 0;
  for (const [k, raw] of Object.entries(f)) {
    const text = k.startsWith('qty_') ? String(raw ?? '').trim() : '';
    if (!text) continue;
    const id = k.slice(4); const sku = open.get(id);
    if (!sku) { skipped++; continue; }
    if (!/^\d{1,7}$/.test(text) || Number(text) > 1_000_000) throw new ApiError(422, 'bad_qty', `Số lượng của ${sku} phải là số nguyên từ 0 đến 1.000.000`);
    lines.push([id, Number(text)]);
  }
  if (!lines.length) throw new ApiError(422, 'nothing', skipped ? 'Các mã này vừa được người khác nhập tồn, vui lòng xem lại danh sách' : 'Nhập số lượng cho ít nhất một mã');
  const res = await db.batch(lines.flatMap(([id, n]) => [
    db.prepare('INSERT INTO inventory (variant_id, warehouse_id, on_hand, reserved, updated_at) VALUES (?, ?, ?, 0, ?) ON CONFLICT(variant_id, warehouse_id) DO NOTHING').bind(id, wh.id, n, now),
    db.prepare("INSERT INTO stock_movements (id, variant_id, warehouse_id, delta_on_hand, delta_reserved, reason, ref_type, staff_id, created_at) SELECT ?, ?, ?, ?, 0, 'stocktake', 'manual', ?, ? WHERE changes() = 1").bind(crypto.randomUUID(), id, wh.id, n, staffId, now),
  ]));
  const saved = res.filter((r, i) => i % 2 === 0 && r.meta.changes === 1).length;
  return { saved, skipped: skipped + lines.length - saved };
}
