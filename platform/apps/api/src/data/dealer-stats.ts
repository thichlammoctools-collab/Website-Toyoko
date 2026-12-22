import { ACCOUNT_PHONE } from './contact-phone';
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

/** Sale chăm sóc đại lý; `sales_active` = 0 khi tài khoản nhân viên đã khoá. */
export interface DealerSale { sales_staff_id: string | null; sales_name: string | null; sales_avatar: string | null; sales_active: number | null }
const SALE_COLS = 'a.sales_staff_id, sl.name AS sales_name, sl.avatar_key AS sales_avatar, sl.is_active AS sales_active';
export interface DealerRow extends DealerSale { zalo_phone?: string | null; id: string; email: string; name: string | null; company_name: string | null; group_id: string | null; group_name: string | null; group_starts_at: number | null; group_ends_at: number | null; contact_name: string | null; contact_phone: string | null; address: string | null; tax_code: string | null; created_at: number; all_orders: number; sales: number; orders: number; rank: RankResult; suggest: RankGroup | null; /** Hạng đề xuất cao hơn hạng đang có (chưa có nhóm cũng tính). */ promote: boolean }

/** Bảng xếp hạng đại lý theo doanh số 12 tháng gần nhất. */
export async function dealerBoard(db: D1Database, now = Date.now()): Promise<DealerRow[]> {
  const from = now - WINDOW_DAYS * DAY;
  const [accs, sums, groups] = await Promise.all([
    db.prepare(`SELECT a.id, a.email, a.name, a.company_name, a.group_id, a.group_starts_at, a.group_ends_at, a.contact_name, a.contact_phone, a.address, a.tax_code, a.created_at, (SELECT name FROM customer_groups g WHERE g.id = a.group_id) AS group_name, (SELECT COUNT(*) FROM orders o WHERE lower(o.customer_email) = a.email) AS all_orders, ${SALE_COLS}, ${ACCOUNT_PHONE} AS zalo_phone FROM customer_accounts a LEFT JOIN staff sl ON sl.id = a.sales_staff_id WHERE a.type = 'dealer'`).all<Omit<DealerRow, 'sales' | 'orders' | 'rank' | 'suggest' | 'promote'>>(),
    db.prepare(`SELECT lower(customer_email) AS email, SUM(total - shipping_fee) AS sales, COUNT(*) AS orders FROM orders WHERE customer_type = 'dealer' AND status IN ${DONE} AND delivered_at >= ? AND delivered_at <= ? GROUP BY lower(customer_email)`).bind(from, now).all<{ email: string; sales: number; orders: number }>(),
    rankGroupsOf(db),
  ]);
  const by = new Map(sums.results.map((s) => [s.email, s]));
  return accs.results.map((a) => {
    const s = by.get(a.email) ?? { sales: 0, orders: 0 };
    const rank = rankFor(s.sales, groups);
    const suggest = rank.current && rank.current.id !== a.group_id ? rank.current : null;
    // Nhóm không có ngưỡng doanh số là nhóm thoả thuận riêng: vẫn đề xuất nhưng không coi là lên hạng.
    const mine = groups.find((g) => g.id === a.group_id);
    const promote = !!suggest && (!a.group_id || (mine?.rank_min_sales != null && mine.rank_min_sales < suggest.rank_min_sales!));
    return { ...a, sales: s.sales, orders: s.orders, rank, suggest, promote };
  }).sort((a, b) => b.sales - a.sales);
}

// ───────────── Biểu đồ trang chi tiết đại lý ─────────────
export const CHART_MONTHS = [3, 6, 12] as const;
const MAX_MONTHS = 36;
const VN_OFFSET = 7 * 3_600_000;
/** Kỳ xem biểu đồ: số tháng tính đến tháng này, hoặc khoảng tháng tuỳ chọn. `preset` là null khi tuỳ chọn. */
export interface ChartRange { preset: (typeof CHART_MONTHS)[number] | null; months: string[]; from: number; to: number }
export interface ChartQuery { ky?: string; tu?: string; den?: string }

const monthIndex = (s?: string) => { const m = /^(20\d\d)-(0[1-9]|1[0-2])$/.exec(s ?? ''); return m ? Number(m[1]) * 12 + Number(m[2]) - 1 : null; };
export function chartRange(q: ChartQuery, now = Date.now()): ChartRange {
  const current = monthIndex(vnMonth(now))!;
  let a = monthIndex(q.tu); let b = monthIndex(q.den);
  let preset: ChartRange['preset'] = null;
  if (a === null && b === null) { preset = CHART_MONTHS.find((n) => String(n) === q.ky) ?? 12; a = current - preset + 1; b = current; }
  else {
    b = Math.min(b ?? current, current); a = a ?? b - 11;
    if (a > b) [a, b] = [b, Math.min(a, current)];
    a = Math.max(a, b - MAX_MONTHS + 1);
  }
  const start = (i: number) => Date.UTC(Math.floor(i / 12), i % 12, 1) - VN_OFFSET;
  const months = Array.from({ length: b - a + 1 }, (_, k) => `${Math.floor((a + k) / 12)}-${String(((a + k) % 12) + 1).padStart(2, '0')}`);
  return { preset, months, from: start(a), to: start(b + 1) };
}

export interface DealerProduct { sku: string; name: string; quantity: number; amount: number; image_key: string | null }
export type ProductSort = 'tien' | 'so-luong';
/** Doanh số từng tháng (đơn đã giao, không gồm ship) và 5 sản phẩm đại lý mua nhiều nhất trong cùng kỳ. */
export async function dealerCharts(db: D1Database, email: string, range: ChartRange, sort: ProductSort = 'tien') {
  const where = `lower(o.customer_email) = ? AND o.status IN ${DONE} AND o.delivered_at >= ? AND o.delivered_at < ?`;
  const [orders, top] = await Promise.all([
    db.prepare(`SELECT o.delivered_at, o.total - o.shipping_fee AS amount FROM orders o WHERE ${where}`).bind(email, range.from, range.to).all<{ delivered_at: number; amount: number }>(),
    // Tiền tính theo giá từng dòng hàng (đã trừ giảm giá trên dòng), chưa trừ giảm giá chung của đơn.
    db.prepare(`SELECT t.sku, t.name, t.quantity, t.amount,
        (SELECT im.r2_key FROM product_variants v JOIN product_images im ON im.product_id = v.product_id WHERE v.id = t.variant_id ORDER BY im.sort_order LIMIT 1) AS image_key
      FROM (SELECT i.sku, MAX(i.name) AS name, MAX(i.variant_id) AS variant_id, SUM(i.quantity) AS quantity, SUM(i.quantity * i.unit_price) AS amount
        FROM order_items i JOIN orders o ON o.id = i.order_id WHERE ${where} GROUP BY i.sku) t
      ORDER BY ${sort === 'so-luong' ? 't.quantity DESC, t.amount' : 't.amount DESC, t.quantity'} DESC, t.sku LIMIT 5`).bind(email, range.from, range.to).all<DealerProduct>(),
  ]);
  const by = new Map(range.months.map((month) => [month, { month, sales: 0, orders: 0 }]));
  for (const r of orders.results) { const m = by.get(vnMonth(r.delivered_at)); if (m) { m.sales += r.amount; m.orders += 1; } }
  const months = [...by.values()];
  return { range, sort, months, sales: months.reduce((s, m) => s + m.sales, 0), orders: orders.results.length, top: top.results };
}

export async function dealerDetail(db: D1Database, accountId: string, now = Date.now()) {
  const acc = await db.prepare(`SELECT a.id, a.email, a.name, a.company_name, a.tax_code, a.contact_name, a.contact_phone, a.address, a.group_id, a.group_starts_at, a.group_ends_at, (SELECT name FROM customer_groups g WHERE g.id = a.group_id) AS group_name, ${SALE_COLS}, ${ACCOUNT_PHONE} AS zalo_phone FROM customer_accounts a LEFT JOIN staff sl ON sl.id = a.sales_staff_id WHERE a.id = ?`).bind(accountId)
    .first<DealerSale & { id: string; email: string; name: string | null; company_name: string | null; tax_code: string | null; contact_name: string | null; contact_phone: string | null; address: string | null; group_id: string | null; group_starts_at: number | null; group_ends_at: number | null; group_name: string | null; zalo_phone: string | null }>();
  if (!acc) return null;
  const [stats, groups, orders, debt] = await Promise.all([
    salesOf(db, acc.email, now), rankGroupsOf(db),
    db.prepare('SELECT code, status, total, on_credit, created_at, invoice_no, invoice_date FROM orders WHERE lower(customer_email) = ? ORDER BY created_at DESC LIMIT 50').bind(acc.email).all<{ code: string; status: string; total: number; on_credit: number; created_at: number; invoice_no: string | null; invoice_date: number | null }>(),
    accountLedger(db, accountId, now),
  ]);
  return { acc, ...stats, rank: rankFor(stats.sales, groups), orders_list: orders.results, debt: debt.ledger };
}

/** Bộ lọc trang Đại lý: từ khoá, đơn hàng, ngày tham gia, nhóm và hạn nhóm. */
export const DEALER_TABS = ['len-hang', 'sap-het-han', 'het-han', 'chua-nhom', 'chua-don'] as const;
export type DealerTab = (typeof DEALER_TABS)[number];
export interface DealerFilter extends AccountFilter { group?: string; /** Mã sale, hoặc `none`: chưa có sale hay sale đã khoá. */ sale?: string; term?: 'con' | 'sap' | 'het'; tab?: DealerTab }
export const parseDealerFilter = (get: (k: string) => string | undefined): DealerFilter => ({
  ...parseAccountFilter(get),
  group: get('nhom')?.slice(0, 64) || undefined,
  sale: get('sale')?.slice(0, 64) || undefined,
  term: oneOf(get('han'), ['con', 'sap', 'het'] as const),
  tab: oneOf(get('loc'), DEALER_TABS),
});
export const termSoon = (r: DealerRow, now = Date.now()) => !!r.group_id && r.group_ends_at !== null && r.group_ends_at >= now && r.group_ends_at <= now + 30 * DAY;
export const termOver = (r: DealerRow, now = Date.now()) => !!r.group_id && r.group_ends_at !== null && r.group_ends_at < now;
/** Đại lý có thuộc mục lọc nhanh này không. */
export const inTab = (r: DealerRow, tab: DealerTab, now = Date.now()) => ({ 'len-hang': r.promote, 'sap-het-han': termSoon(r, now), 'het-han': termOver(r, now), 'chua-nhom': !r.group_id, 'chua-don': r.all_orders === 0 })[tab];
export function filterDealers(rows: DealerRow[], f: DealerFilter & { q?: string }, now = Date.now()): DealerRow[] {
  const needle = f.q?.toLocaleLowerCase('vi');
  return rows.filter((r) => {
    if (f.tab && !inTab(r, f.tab, now)) return false;
    if (needle && ![r.company_name, r.name, r.email, r.contact_name, r.contact_phone, r.address, r.tax_code].some((x) => x?.toLocaleLowerCase('vi').includes(needle))) return false;
    if (f.orders && (f.orders === 'co') !== r.all_orders > 0) return false;
    if (f.joined && r.created_at < now - Number(f.joined) * DAY) return false;
    if (f.group && (f.group === 'none' ? r.group_id : r.group_id !== f.group)) return false;
    if (f.sale && (f.sale === 'none' ? r.sales_staff_id && r.sales_active : r.sales_staff_id !== f.sale)) return false;
    if (!f.term) return true;
    if (!r.group_id) return false;
    const ends = r.group_ends_at;
    if (f.term === 'con') return (r.group_starts_at === null || r.group_starts_at <= now) && (ends === null || ends >= now);
    return f.term === 'sap' ? termSoon(r, now) : termOver(r, now);
  });
}
