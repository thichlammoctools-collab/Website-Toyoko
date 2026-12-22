import { vnDay, vnDayStart } from './groups';

const VN_OFFSET = 7 * 3600_000;
const DAY = 86_400_000;
const MAX_DAYS = 366;
const DONE = "('delivered','completed')";
/** Đọc ngày YYYY-MM-DD thành 00:00 giờ Việt Nam. Ngày không có thật (31/02) thì bỏ qua. */
const dayStart = (s: string | undefined): number | null => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? '');
  if (!m) return null;
  const t = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!) - VN_OFFSET;
  return vnDay(t) === s ? t : null;
};

export interface ReportTotals {
  orders: number;
  /** Tiền hàng sau giảm giá, không gồm phí giao hàng (cùng cách tính với Tổng quan và Bán lẻ). */
  revenue: number;
  avgOrder: number;
  /** Tiền hàng theo giá bán, trước khi trừ giảm giá. */
  subtotal: number;
  discount: number;
  shipping: number;
  /** Tổng tiền khách trả = doanh thu + phí giao hàng. */
  collected: number;
}
export interface Report {
  from: string; to: string; days: number; prevFrom: string; prevTo: string;
  /** Lời nhắc khi khoảng ngày người dùng chọn phải chỉnh lại. */
  notice: string | null;
  totals: ReportTotals & { cancelled: number; refunded: number };
  prev: ReportTotals;
  byDay: { day: string; orders: number; revenue: number }[];
  top: { sku: string; name: string; quantity: number; revenue: number }[];
  byPayment: { method: string; orders: number; revenue: number }[];
  byType: { type: string; orders: number; revenue: number }[];
  lowStock: { sku: string; name: string; on_hand: number; reserved: number }[];
  lowStockTotal: number;
}

/** Khoảng ngày báo cáo: mặc định 30 ngày gần nhất, tự đổi chỗ khi chọn ngược, không quá hôm nay, tối đa 366 ngày. */
export function reportRange(fromQ: string | undefined, toQ: string | undefined, now: number): { from: number; to: number; notice: string | null } {
  const today = vnDayStart(now);
  const notes: string[] = [];
  let to = dayStart(toQ) ?? today;
  let from = dayStart(fromQ) ?? Math.min(to, today) - 29 * DAY;
  if (from > to) { [from, to] = [to, from]; notes.push('Ngày bắt đầu sau ngày kết thúc nên đã được đổi chỗ.'); }
  if (to > today) { to = today; from = Math.min(from, today); notes.push('Báo cáo chỉ tính đến hôm nay.'); }
  if (to - from >= MAX_DAYS * DAY) { from = to - (MAX_DAYS - 1) * DAY; notes.push(`Mỗi lần xem tối đa ${MAX_DAYS} ngày nên chỉ lấy ${MAX_DAYS} ngày cuối.`); }
  return { from, to, notice: notes.length ? notes.join(' ') : null };
}

/** Doanh thu tính theo đơn đã giao hoặc hoàn tất, theo ngày giao (giờ Việt Nam). Kỳ trước dài bằng kỳ này, liền ngay phía trước. */
export async function buildReport(db: D1Database, fromQ?: string, toQ?: string, now = Date.now()): Promise<Report> {
  const { from: a, to: last, notice } = reportRange(fromQ, toQ, now);
  const b = last + DAY;
  const days = Math.round((b - a) / DAY);
  const prevA = a - days * DAY;
  const inRange = `status IN ${DONE} AND delivered_at >= ? AND delivered_at < ?`;
  const sum = async (x: number, y: number): Promise<ReportTotals> => {
    const r = await db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS total, COALESCE(SUM(shipping_fee), 0) AS ship, COALESCE(SUM(subtotal), 0) AS sub FROM orders WHERE ${inRange}`)
      .bind(x, y).first<{ n: number; total: number; ship: number; sub: number }>();
    const { n, total, ship, sub } = r ?? { n: 0, total: 0, ship: 0, sub: 0 };
    const revenue = total - ship;
    return { orders: n, revenue, avgOrder: n ? Math.round(revenue / n) : 0, subtotal: sub, discount: sub - revenue, shipping: ship, collected: total };
  };
  const group = (col: string) => db.prepare(`SELECT ${col} AS k, COUNT(*) AS orders, SUM(total - shipping_fee) AS revenue FROM orders WHERE ${inRange} GROUP BY k ORDER BY revenue DESC`)
    .bind(a, b).all<{ k: string; orders: number; revenue: number }>();
  const low = `FROM inventory inv JOIN product_variants v ON v.id = inv.variant_id JOIN products p ON p.id = v.product_id
      WHERE inv.on_hand - inv.reserved <= 3 AND p.status = 'active' AND v.is_active = 1`;
  const [cur, prev, canc, refunded, byDay, top, pay, byType, lowRows, lowN] = await Promise.all([
    sum(a, b), sum(prevA, a),
    db.prepare("SELECT COUNT(*) AS n FROM orders WHERE status = 'cancelled' AND cancelled_at >= ? AND cancelled_at < ?").bind(a, b).first<{ n: number }>(),
    // Chỉ tiền hoàn của đơn còn nằm trong doanh thu; đơn huỷ hoặc trả hàng vốn đã không được tính.
    db.prepare(`SELECT COALESCE(SUM(r.amount), 0) AS n FROM refunds r JOIN orders o ON o.id = r.order_id WHERE o.status IN ${DONE} AND r.created_at >= ? AND r.created_at < ?`).bind(a, b).first<{ n: number }>(),
    db.prepare(`SELECT strftime('%Y-%m-%d', (delivered_at + ?) / 1000, 'unixepoch') AS day, COUNT(*) AS orders, SUM(total - shipping_fee) AS revenue FROM orders WHERE ${inRange} GROUP BY day`)
      .bind(VN_OFFSET, a, b).all<{ day: string; orders: number; revenue: number }>(),
    // Gộp theo mã hàng; MAX(delivered_at) để lấy tên ở đơn mới nhất khi sản phẩm đã đổi tên.
    db.prepare(`SELECT i.sku, i.name, SUM(i.quantity) AS quantity, SUM(i.quantity * i.unit_price) AS revenue, MAX(o.delivered_at) AS latest FROM order_items i JOIN orders o ON o.id = i.order_id
      WHERE o.status IN ${DONE} AND o.delivered_at >= ? AND o.delivered_at < ? GROUP BY i.sku ORDER BY revenue DESC, i.sku LIMIT 10`).bind(a, b).all<{ sku: string; name: string; quantity: number; revenue: number }>(),
    group('payment_method'), group('customer_type'),
    db.prepare(`SELECT v.sku, p.name, inv.on_hand, inv.reserved ${low} ORDER BY inv.on_hand - inv.reserved, v.sku LIMIT 20`).all<{ sku: string; name: string; on_hand: number; reserved: number }>(),
    db.prepare(`SELECT COUNT(*) AS n ${low}`).first<{ n: number }>(),
  ]);
  const by = new Map(byDay.results.map((d) => [d.day, d]));
  return {
    from: vnDay(a), to: vnDay(last), days, prevFrom: vnDay(prevA), prevTo: vnDay(a - DAY), notice,
    totals: { ...cur, cancelled: canc?.n ?? 0, refunded: refunded?.n ?? 0 }, prev,
    byDay: Array.from({ length: days }, (_, i) => { const day = vnDay(a + i * DAY); const d = by.get(day); return { day, orders: d?.orders ?? 0, revenue: d?.revenue ?? 0 }; }),
    top: top.results.map(({ sku, name, quantity, revenue }) => ({ sku, name, quantity, revenue })),
    byPayment: pay.results.map(({ k, ...x }) => ({ method: k, ...x })),
    byType: byType.results.map(({ k, ...x }) => ({ type: k, ...x })),
    lowStock: lowRows.results, lowStockTotal: lowN?.n ?? 0,
  };
}
