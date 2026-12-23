import { countDeliveries } from './deliveries';
import { debtSummary } from './groups';
import { dealerBoard } from './dealer-stats';
import { DAY, VN_OFFSET, vnDay, vnDayStart, vnMonthStart } from '../lib/vn-time';

const DONE = "('delivered','completed')";
interface Perms { orders: boolean; reports: boolean; inventory: boolean; warranty: boolean; refunds: boolean; debts: boolean; customers: boolean; /** Mã nhân viên đi giao, để đếm đơn của riêng người đó. */ courier?: string }

export interface Dashboard {
  todo?: { preorders: number; pendingConfirm: number; pendingPayment: number; packing: number; inTransit: number; returning: number; refunds: number; claims: number; activations: number; lowStock: number; deliveries: number };
  orders?: { today: number; month: number; latest: { code: string; status: string; total: number; customer_name: string; customer_type: string; created_at: number }[] };
  sales?: { today: number; yesterday: number; month: number; lastMonth: number; lastMonthSamePeriod: number; days: { day: string; revenue: number; orders: number }[]; top: { sku: string; name: string; quantity: number; revenue: number }[] };
  debts?: { owed: number; overdue: number; overdueCustomers: number; customers: number };
  dealers?: { id: string; label: string; sales: number; group: string | null }[];
}

const one = async (db: D1Database, sql: string, ...args: unknown[]) => (await db.prepare(sql).bind(...args).first<{ n: number }>())?.n ?? 0;

/** Số liệu trang Tổng quan. Mỗi khối chỉ được tính khi nhân viên có quyền xem. Doanh thu = hàng hoá (không gồm ship) của đơn đã giao, theo ngày giao, giờ Việt Nam. */
export async function buildDashboard(db: D1Database, p: Perms, now = Date.now()): Promise<Dashboard> {
  const out: Dashboard = {};
  const today = vnDayStart(now); const month = vnMonthStart(now); const lastMonth = vnMonthStart(now, -1);
  const rev = (from: number, to: number) => one(db, `SELECT COALESCE(SUM(total - shipping_fee), 0) AS n FROM orders WHERE status IN ${DONE} AND delivered_at >= ? AND delivered_at < ?`, from, to);

  const jobs: Promise<void>[] = [];
  if (p.orders) jobs.push((async () => {
    const [pc, pp, pk, it, rt, pre, today_, month_, latest] = await Promise.all([
      one(db, "SELECT COUNT(*) AS n FROM orders WHERE status = 'pending_confirm'"), one(db, "SELECT COUNT(*) AS n FROM orders WHERE status = 'pending_payment'"),
      one(db, "SELECT COUNT(*) AS n FROM orders WHERE status IN ('confirmed','packing')"), one(db, "SELECT COUNT(*) AS n FROM orders WHERE status IN ('handed_over','shipping')"),
      one(db, "SELECT COUNT(*) AS n FROM orders WHERE status = 'returning'"), one(db, "SELECT COUNT(*) AS n FROM preorder_requests WHERE status = 'new'"),
      one(db, 'SELECT COUNT(*) AS n FROM orders WHERE created_at >= ?', today), one(db, 'SELECT COUNT(*) AS n FROM orders WHERE created_at >= ?', month),
      db.prepare('SELECT code, status, total, customer_name, customer_type, created_at FROM orders ORDER BY created_at DESC LIMIT 5').all<NonNullable<Dashboard['orders']>['latest'][number]>(),
    ]);
    out.todo = { preorders: pre, pendingConfirm: pc, pendingPayment: pp, packing: pk, inTransit: it, returning: rt, refunds: 0, claims: 0, activations: 0, lowStock: 0, deliveries: 0 };
    out.orders = { today: today_, month: month_, latest: latest.results };
  })());
  const extra = { refunds: 0, claims: 0, activations: 0, lowStock: 0, deliveries: 0 };
  if (p.courier) jobs.push(countDeliveries(db, p.courier).then((n) => { extra.deliveries = n; }));
  if (p.refunds) jobs.push(one(db, "SELECT COUNT(*) AS n FROM refund_requests WHERE status = 'pending'").then((n) => { extra.refunds = n; }));
  if (p.warranty) jobs.push(one(db, "SELECT COUNT(*) AS n FROM warranty_claims WHERE status IN ('received','repairing')").then((n) => { extra.claims = n; }), one(db, "SELECT COUNT(*) AS n FROM warranty_requests WHERE status = 'pending'").then((n) => { extra.activations = n; }));
  if (p.inventory) jobs.push(one(db, "SELECT COUNT(*) AS n FROM inventory inv JOIN product_variants v ON v.id = inv.variant_id JOIN products pr ON pr.id = v.product_id WHERE inv.on_hand - inv.reserved <= 3 AND pr.status = 'active' AND v.is_active = 1").then((n) => { extra.lowStock = n; }));
  if (p.reports) jobs.push((async () => {
    const dayFrom = today - 13 * DAY;
    const [t, y, m, lm, lmsp, days, top] = await Promise.all([
      rev(today, now + 1), rev(today - DAY, today), rev(month, now + 1), rev(lastMonth, month),
      rev(lastMonth, Math.min(lastMonth + (now - month), month)),
      db.prepare(`SELECT strftime('%Y-%m-%d', (delivered_at + ?) / 1000, 'unixepoch') AS day, COUNT(*) AS orders, SUM(total - shipping_fee) AS revenue FROM orders WHERE status IN ${DONE} AND delivered_at >= ? AND delivered_at <= ? GROUP BY day`).bind(VN_OFFSET, dayFrom, now).all<{ day: string; orders: number; revenue: number }>(),
      db.prepare(`SELECT i.sku, i.name, SUM(i.quantity) AS quantity, SUM(i.quantity * i.unit_price) AS revenue FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.status IN ${DONE} AND o.delivered_at >= ? AND o.delivered_at <= ? GROUP BY i.sku, i.name ORDER BY revenue DESC LIMIT 5`).bind(month, now).all<{ sku: string; name: string; quantity: number; revenue: number }>(),
    ]);
    const by = new Map(days.results.map((d) => [d.day, d]));
    out.sales = { today: t, yesterday: y, month: m, lastMonth: lm, lastMonthSamePeriod: lmsp, top: top.results,
      days: Array.from({ length: 14 }, (_, i) => { const d = vnDay(dayFrom + i * DAY); return { day: d, revenue: by.get(d)?.revenue ?? 0, orders: by.get(d)?.orders ?? 0 }; }) };
  })());
  if (p.debts) jobs.push((async () => {
    const rows = await debtSummary(db, now);
    out.debts = { owed: rows.reduce((s, r) => s + r.owed, 0), overdue: rows.reduce((s, r) => s + r.overdue, 0), overdueCustomers: rows.filter((r) => r.overdue > 0).length, customers: rows.length };
  })());
  if (p.customers) jobs.push((async () => {
    out.dealers = (await dealerBoard(db, now)).filter((d) => d.sales > 0).slice(0, 5).map((d) => ({ id: d.id, label: d.company_name || d.name || d.email, sales: d.sales, group: d.group_name }));
  })());
  await Promise.all(jobs);
  if (p.courier || p.orders || p.refunds || p.warranty || p.inventory) out.todo = { preorders: 0, pendingConfirm: 0, pendingPayment: 0, packing: 0, inTransit: 0, returning: 0, ...out.todo, ...extra };
  return out;
}
