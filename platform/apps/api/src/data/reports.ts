const VN_OFFSET = 7 * 3600_000;
const DAY = 86_400_000;
const vnDay = (ms: number) => new Date(ms + VN_OFFSET).toISOString().slice(0, 10);
const dayStart = (s: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); return m ? Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!) - VN_OFFSET : null; };

export interface Report {
  from: string; to: string;
  totals: { orders: number; revenue: number; cancelled: number; avgOrder: number };
  byDay: { day: string; orders: number; revenue: number }[];
  top: { sku: string; name: string; quantity: number; revenue: number }[];
  byPayment: { method: string; orders: number; revenue: number }[];
  byType: { type: string; orders: number; revenue: number }[];
  lowStock: { sku: string; name: string; on_hand: number; reserved: number }[];
}

/** Doanh thu tính theo đơn đã giao hoặc hoàn tất, theo ngày giao (giờ Việt Nam). Mặc định 30 ngày gần nhất. */
export async function buildReport(db: D1Database, fromQ?: string, toQ?: string, now = Date.now()): Promise<Report> {
  const to = dayStart(toQ ?? '') != null ? toQ! : vnDay(now);
  const from = dayStart(fromQ ?? '') != null ? fromQ! : vnDay(now - 29 * DAY);
  const a = dayStart(from)!;
  const b = Math.min(dayStart(to)! + DAY, a + 366 * DAY);
  const [sum, canc, byDay, top, pay, low, byType] = await Promise.all([
    db.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS rev FROM orders WHERE status IN ('delivered','completed') AND delivered_at >= ? AND delivered_at < ?").bind(a, b).first<{ n: number; rev: number }>(),
    db.prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'cancelled' AND cancelled_at >= ? AND cancelled_at < ?").bind(a, b).first<{ n: number }>(),
    db.prepare("SELECT strftime('%Y-%m-%d', (delivered_at + ?) / 1000, 'unixepoch') AS day, COUNT(*) AS orders, SUM(total) AS revenue FROM orders WHERE status IN ('delivered','completed') AND delivered_at >= ? AND delivered_at < ? GROUP BY day ORDER BY day").bind(VN_OFFSET, a, b).all<{ day: string; orders: number; revenue: number }>(),
    db.prepare("SELECT i.sku, i.name, SUM(i.quantity) AS quantity, SUM(i.quantity * i.unit_price) AS revenue FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.status IN ('delivered','completed') AND o.delivered_at >= ? AND o.delivered_at < ? GROUP BY i.sku, i.name ORDER BY revenue DESC LIMIT 10").bind(a, b).all<{ sku: string; name: string; quantity: number; revenue: number }>(),
    db.prepare("SELECT payment_method AS method, COUNT(*) AS orders, SUM(total) AS revenue FROM orders WHERE status IN ('delivered','completed') AND delivered_at >= ? AND delivered_at < ? GROUP BY payment_method ORDER BY revenue DESC").bind(a, b).all<{ method: string; orders: number; revenue: number }>(),
    db.prepare(`SELECT v.sku, p.name, inv.on_hand, inv.reserved FROM inventory inv JOIN product_variants v ON v.id = inv.variant_id JOIN products p ON p.id = v.product_id
      WHERE inv.on_hand - inv.reserved <= 3 AND p.status = 'active' ORDER BY inv.on_hand - inv.reserved, v.sku LIMIT 20`).all<{ sku: string; name: string; on_hand: number; reserved: number }>(),
    db.prepare("SELECT customer_type AS type, COUNT(*) AS orders, SUM(total) AS revenue FROM orders WHERE status IN ('delivered','completed') AND delivered_at >= ? AND delivered_at < ? GROUP BY customer_type ORDER BY revenue DESC").bind(a, b).all<{ type: string; orders: number; revenue: number }>(),
  ]);
  const n = sum?.n ?? 0; const rev = sum?.rev ?? 0;
  return { from, to, totals: { orders: n, revenue: rev, cancelled: canc?.n ?? 0, avgOrder: n ? Math.round(rev / n) : 0 }, byDay: byDay.results, top: top.results, byPayment: pay.results, byType: byType.results, lowStock: low.results };
}
