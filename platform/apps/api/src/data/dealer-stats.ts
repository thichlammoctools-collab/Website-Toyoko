import { oneOf, parseAccountFilter, type AccountFilter } from './dealers';
import { accountLedger, vnMonth } from './groups';

const DAY = 86_400_000;
export const WINDOW_DAYS = 365;
const DONE = "('delivered','completed')";

export interface RankGroup { id: string; name: string; rank_min_sales: number | null; is_active: number; discount_percent: number }
export interface RankResult { current: RankGroup | null; next: RankGroup | null; missing: number }

/** Hạng theo doanh số: nhóm đang hoạt động có ngưỡng cao nhất mà doanh số đạt được; kèm hạng kế tiếp và số tiền còn thiếu. */
export function rankFor(sales: number, groups: RankGroup[]): RankResult {
  const tiers = groups.filter((g) => g.is_active && g.rank_min_sales != null).sort((a, b) => a.rank_min_sales! - b.rank_min_sales!);
  const reached = tiers.filter((g) => g.rank_min_sales! <= sales);
  const next = tiers.find((g) => g.rank_min_sales! > sales) ?? null;
  return { current: reached[reached.length - 1] ?? null, next, missing: next ? next.rank_min_sales! - sales : 0 };
}

export async function rankGroupsOf(db: D1Database) {
  return (await db.prepare('SELECT id, name, rank_min_sales, is_active, discount_percent FROM customer_groups WHERE rank_min_sales IS NOT NULL').all<RankGroup>()).results;
}

/** Doanh số hàng hoá (không tính phí ship) của các đơn đã giao trong 365 ngày gần nhất, theo ngày giao. */
export async function salesOf(db: D1Database, email: string, now = Date.now()) {
  const from = now - WINDOW_DAYS * DAY;
  const [sum, months] = await Promise.all([
    db.prepare(`SELECT COALESCE(SUM(total - shipping_fee), 0) AS sales, COUNT(*) AS orders FROM orders WHERE lower(customer_email) = ? AND status IN ${DONE} AND delivered_at >= ? AND delivered_at <= ?`).bind(email, from, now).first<{ sales: number; orders: number }>(),
    db.prepare(`SELECT delivered_at, total - shipping_fee AS amount FROM orders WHERE lower(customer_email) = ? AND status IN ${DONE} AND delivered_at >= ? AND delivered_at <= ?`).bind(email, from, now).all<{ delivered_at: number; amount: number }>(),
  ]);
  const byMonth = new Map<string, { sales: number; orders: number }>();
  for (const r of months.results) { const k = vnMonth(r.delivered_at); const m = byMonth.get(k) ?? { sales: 0, orders: 0 }; m.sales += r.amount; m.orders += 1; byMonth.set(k, m); }
  return { sales: sum?.sales ?? 0, orders: sum?.orders ?? 0, byMonth: [...byMonth].sort((a, b) => b[0].localeCompare(a[0])).map(([month, v]) => ({ month, ...v })) };
}

export interface DealerRow { id: string; email: string; name: string | null; company_name: string | null; group_id: string | null; group_name: string | null; group_starts_at: number | null; group_ends_at: number | null; contact_name: string | null; contact_phone: string | null; address: string | null; tax_code: string | null; created_at: number; all_orders: number; sales: number; orders: number; rank: RankResult; suggest: RankGroup | null }

/** Bảng xếp hạng đại lý theo doanh số 12 tháng gần nhất. */
export async function dealerBoard(db: D1Database, now = Date.now()): Promise<DealerRow[]> {
  const from = now - WINDOW_DAYS * DAY;
  const [accs, sums, groups] = await Promise.all([
    db.prepare("SELECT a.id, a.email, a.name, a.company_name, a.group_id, a.group_starts_at, a.group_ends_at, a.contact_name, a.contact_phone, a.address, a.tax_code, a.created_at, (SELECT name FROM customer_groups g WHERE g.id = a.group_id) AS group_name, (SELECT COUNT(*) FROM orders o WHERE lower(o.customer_email) = a.email) AS all_orders FROM customer_accounts a WHERE a.type = 'dealer'").all<Omit<DealerRow, 'sales' | 'orders' | 'rank' | 'suggest'>>(),
    db.prepare(`SELECT lower(customer_email) AS email, SUM(total - shipping_fee) AS sales, COUNT(*) AS orders FROM orders WHERE customer_type = 'dealer' AND status IN ${DONE} AND delivered_at >= ? AND delivered_at <= ? GROUP BY lower(customer_email)`).bind(from, now).all<{ email: string; sales: number; orders: number }>(),
    rankGroupsOf(db),
  ]);
  const by = new Map(sums.results.map((s) => [s.email, s]));
  return accs.results.map((a) => {
    const s = by.get(a.email) ?? { sales: 0, orders: 0 };
    const rank = rankFor(s.sales, groups);
    return { ...a, sales: s.sales, orders: s.orders, rank, suggest: rank.current && rank.current.id !== a.group_id ? rank.current : null };
  }).sort((a, b) => b.sales - a.sales);
}

export async function dealerDetail(db: D1Database, accountId: string, now = Date.now()) {
  const acc = await db.prepare("SELECT a.id, a.email, a.name, a.company_name, a.tax_code, a.contact_name, a.contact_phone, a.address, a.group_id, a.group_starts_at, a.group_ends_at, (SELECT name FROM customer_groups g WHERE g.id = a.group_id) AS group_name FROM customer_accounts a WHERE a.id = ?").bind(accountId)
    .first<{ id: string; email: string; name: string | null; company_name: string | null; tax_code: string | null; contact_name: string | null; contact_phone: string | null; address: string | null; group_id: string | null; group_starts_at: number | null; group_ends_at: number | null; group_name: string | null }>();
  if (!acc) return null;
  const [stats, groups, orders, debt] = await Promise.all([
    salesOf(db, acc.email, now), rankGroupsOf(db),
    db.prepare('SELECT code, status, total, on_credit, created_at, invoice_no, invoice_date FROM orders WHERE lower(customer_email) = ? ORDER BY created_at DESC LIMIT 50').bind(acc.email).all<{ code: string; status: string; total: number; on_credit: number; created_at: number; invoice_no: string | null; invoice_date: number | null }>(),
    accountLedger(db, accountId, now),
  ]);
  return { acc, ...stats, rank: rankFor(stats.sales, groups), orders_list: orders.results, debt: debt.ledger };
}

/** Bộ lọc trang Đại lý: từ khoá, đơn hàng, ngày tham gia, nhóm và hạn nhóm. */
export interface DealerFilter extends AccountFilter { group?: string; term?: 'con' | 'sap' | 'het' }
export const parseDealerFilter = (get: (k: string) => string | undefined): DealerFilter => ({
  ...parseAccountFilter(get),
  group: get('nhom')?.slice(0, 64) || undefined,
  term: oneOf(get('han'), ['con', 'sap', 'het'] as const),
});
export function filterDealers(rows: DealerRow[], f: DealerFilter & { q?: string }, now = Date.now()): DealerRow[] {
  const needle = f.q?.toLocaleLowerCase('vi');
  return rows.filter((r) => {
    if (needle && ![r.company_name, r.name, r.email, r.contact_name, r.contact_phone, r.address, r.tax_code].some((x) => x?.toLocaleLowerCase('vi').includes(needle))) return false;
    if (f.orders && (f.orders === 'co') !== r.all_orders > 0) return false;
    if (f.joined && r.created_at < now - Number(f.joined) * DAY) return false;
    if (f.group && (f.group === 'none' ? r.group_id : r.group_id !== f.group)) return false;
    if (!f.term) return true;
    if (!r.group_id) return false;
    const ends = r.group_ends_at;
    if (f.term === 'con') return (r.group_starts_at === null || r.group_starts_at <= now) && (ends === null || ends >= now);
    if (ends === null) return false;
    return f.term === 'sap' ? ends >= now && ends <= now + 30 * DAY : ends < now;
  });
}
