import { ORDER_STATUSES, stockEffect, type OrderStatus } from '@toyoko/shared';
import { dayRange } from './groups';
import { defaultWarehouse } from './admin-catalog';

/** Truy vết xuất nhập kho: mỗi lần tồn thực thay đổi là một dòng, kèm tồn sau đó, đơn hàng, người nhận và người thực hiện. */
export const TRACE_KINDS = ['xuat', 'nhap', 'hoan', 'kiem-ke'] as const;
export type TraceKind = (typeof TRACE_KINDS)[number];
export interface TraceFilter { q?: string; kind?: TraceKind; from?: string; to?: string; page: number; variantId?: string; /** Người xem không có quyền đơn hàng thì không tìm theo đơn, theo tên khách. */ orders: boolean }
export interface TraceRow {
  variant_id: string; sku: string; product: string; kind: TraceKind; delta: number; created_at: number;
  /** null: mã chưa nhập tồn lúc đó, chỉ biết đã xuất theo đơn chứ không trừ kho. */
  balance: number | null; first: number; staff_name: string | null;
  order_code: string | null; customer_name: string | null; customer_type: 'retail' | 'dealer' | null; pickup: number | null;
  carrier: string | null; tracking_code: string | null; courier_name: string | null;
}
export const TRACE_PAGE = 30;

const KIND_SQL = `CASE WHEN m.reason IN ('order_deduct', 'issue', 'transfer_out') THEN 'xuat' WHEN m.reason IN ('receipt', 'transfer_in') THEN 'nhap' WHEN m.reason = 'order_restock' THEN 'hoan' ELSE 'kiem-ke' END`;
const REAL = "m.reason NOT IN ('order_reserve', 'order_release')"; // giữ và nhả hàng không làm đổi tồn thực
const steps = (effect: 'deduct' | 'restock') => ORDER_STATUSES.flatMap((a: OrderStatus) => ORDER_STATUSES.filter((b) => stockEffect(a, b) === effect).map((b) => `(e.from_status = '${a}' AND e.to_status = '${b}')`)).join(' OR ');

/** Dòng thật trong sổ kho, cộng các lần xuất / nhận hoàn của mã chưa nhập tồn (sổ kho không ghi, suy ra từ lịch sử đơn). */
const lines = (one: boolean) => {
  const derived = (kind: 'xuat' | 'hoan', sign: string, on: string, reason: string) => `
    SELECT oi.variant_id, ${sign}SUM(oi.quantity) AS delta, '${kind}' AS kind, e.created_at, 0 AS seq, CASE WHEN e.actor_type = 'staff' THEN e.actor_id END AS staff_id, e.order_id, 0 AS tracked
    FROM order_events e JOIN orders eo ON eo.id = e.order_id JOIN order_items oi ON oi.order_id = e.order_id
    WHERE (${on}) AND oi.variant_id ${one ? '= ?2' : 'IS NOT NULL'} AND (eo.warehouse_id = ?1 OR eo.warehouse_id IS NULL)
      AND NOT EXISTS (SELECT 1 FROM stock_movements x WHERE x.ref_type = 'order' AND x.ref_id = e.order_id AND x.variant_id = oi.variant_id AND x.reason = '${reason}')
    GROUP BY e.id, oi.variant_id`;
  return `SELECT m.variant_id, m.delta_on_hand AS delta, ${KIND_SQL} AS kind, m.created_at, m.rowid AS seq, m.staff_id, CASE WHEN m.ref_type = 'order' THEN m.ref_id END AS order_id, 1 AS tracked
    FROM stock_movements m WHERE m.warehouse_id = ?1 AND ${REAL}${one ? ' AND m.variant_id = ?2' : ''}
    UNION ALL ${derived('xuat', '-', steps('deduct'), 'order_deduct')}
    UNION ALL ${derived('hoan', '', steps('restock'), 'order_restock')}`;
};
const JOINS = 'JOIN product_variants v ON v.id = t.variant_id JOIN products p ON p.id = v.product_id LEFT JOIN orders o ON o.id = t.order_id';

/** Khoảng ngày theo giờ Việt Nam; ngày sai bị bỏ qua, chọn ngược thì đổi chỗ. */
export function traceDays(from?: string, to?: string): { from?: string; to?: string } {
  const a = from && dayRange(from) ? from : undefined;
  const b = to && dayRange(to) ? to : undefined;
  return a && b && a > b ? { from: b, to: a } : { from: a, to: b };
}
const bounds = (f: { from?: string; to?: string }) => [f.from ? dayRange(f.from)!.start : 0, f.to ? dayRange(f.to)!.end : Number.MAX_SAFE_INTEGER] as const;

export async function traceStock(db: D1Database, f: TraceFilter) {
  const wh = await defaultWarehouse(db);
  const like = f.q ? `%${f.q.replace(/[%_]/g, '')}%` : null;
  const fields = [...(f.variantId ? [] : ['v.sku', 'p.name']), ...(f.orders ? ['o.code', 'o.customer_name'] : [])];
  // ?1 kho, ?2 mã hàng (null khi xem tất cả), ?3 và ?4 khoảng ngày, ?5 từ tìm
  const where = `t.created_at BETWEEN ?3 AND ?4 AND (?5 IS NULL${fields.map((x) => ` OR ${x} LIKE ?5`).join('')})`;
  const args = [wh?.id ?? '', f.variantId ?? null, ...bounds(f), like];
  const count = await db.prepare(`SELECT t.kind, COUNT(*) AS n FROM (${lines(!!f.variantId)}) t ${JOINS} WHERE ${where} GROUP BY t.kind`).bind(...args).all<{ kind: TraceKind; n: number }>();
  const counts: Record<TraceKind | 'all', number> = { all: 0, xuat: 0, nhap: 0, hoan: 0, 'kiem-ke': 0 };
  for (const r of count.results) { counts[r.kind] = r.n; counts.all += r.n; }
  const total = counts[f.kind ?? 'all'];
  const pages = Math.max(1, Math.ceil(total / TRACE_PAGE));
  const page = Math.min(f.page, pages);
  // Tồn sau = tồn hiện tại trừ mọi thay đổi xảy ra sau dòng này, nên luôn khớp số đang có; chỉ tính cho các dòng của trang đang xem.
  const { results } = await db.prepare(`
    SELECT t.variant_id, v.sku, p.name AS product, t.kind, t.delta, t.created_at, o.code AS order_code, o.customer_name, o.customer_type,
      json_extract(o.shipping_address, '$.ward') = '' AS pickup, sh.carrier, sh.tracking_code, sh.courier_name,
      CASE WHEN t.tracked THEN (SELECT i.on_hand FROM inventory i WHERE i.variant_id = t.variant_id AND i.warehouse_id = ?1)
        - COALESCE((SELECT SUM(l.delta_on_hand) FROM stock_movements l WHERE l.variant_id = t.variant_id AND l.warehouse_id = ?1 AND (l.created_at > t.created_at OR l.created_at = t.created_at AND l.rowid > t.seq)), 0) END AS balance,
      t.tracked AND NOT EXISTS (SELECT 1 FROM stock_movements b WHERE b.variant_id = t.variant_id AND b.warehouse_id = ?1 AND (b.created_at < t.created_at OR b.created_at = t.created_at AND b.rowid < t.seq)) AS first,
      (SELECT s.name FROM staff s WHERE s.id = COALESCE(t.staff_id, (SELECT e.actor_id FROM order_events e WHERE e.order_id = t.order_id AND e.created_at = t.created_at AND e.actor_type = 'staff' LIMIT 1))) AS staff_name
    FROM (SELECT t.* FROM (${lines(!!f.variantId)}) t ${JOINS} WHERE ${where} AND (?6 IS NULL OR t.kind = ?6)
      ORDER BY t.created_at DESC, t.seq DESC, t.variant_id, t.order_id LIMIT ${TRACE_PAGE} OFFSET ${(page - 1) * TRACE_PAGE}) t ${JOINS}
    LEFT JOIN shipments sh ON sh.id = (SELECT id FROM shipments WHERE order_id = t.order_id ORDER BY created_at DESC, rowid DESC LIMIT 1)
    ORDER BY t.created_at DESC, t.seq DESC, t.variant_id, t.order_id`).bind(...args, f.kind ?? null).all<TraceRow>();
  return { rows: results, counts, total, page, pages, warehouse: wh };
}

export interface TraceBalance { opening: number; closing: number; sums: Record<TraceKind, number> }
/** Cân đối một mã trong kỳ: tồn đầu + nhập − xuất + hàng hoàn ± kiểm kê = tồn cuối. null khi mã chưa nhập tồn. */
export async function traceBalance(db: D1Database, variantId: string, f: { from?: string; to?: string }): Promise<TraceBalance | null> {
  const wh = await defaultWarehouse(db);
  const [from, to] = bounds(f);
  const [inv, moves] = await Promise.all([
    db.prepare('SELECT on_hand FROM inventory WHERE variant_id = ? AND warehouse_id = ?').bind(variantId, wh?.id ?? '').first<{ on_hand: number }>(),
    db.prepare(`SELECT ${KIND_SQL} AS kind, m.created_at > ?3 AS later, SUM(m.delta_on_hand) AS n FROM stock_movements m WHERE m.variant_id = ?1 AND m.warehouse_id = ?2 AND m.created_at >= ?4 GROUP BY 1, 2`)
      .bind(variantId, wh?.id ?? '', to, from).all<{ kind: TraceKind; later: number; n: number }>(),
  ]);
  if (!inv) return null;
  const sums: Record<TraceKind, number> = { xuat: 0, nhap: 0, hoan: 0, 'kiem-ke': 0 };
  let closing = inv.on_hand;
  for (const r of moves.results) { if (r.later) closing -= r.n; else sums[r.kind] += r.n; }
  return { opening: closing - TRACE_KINDS.reduce((s, k) => s + sums[k], 0), closing, sums };
}
