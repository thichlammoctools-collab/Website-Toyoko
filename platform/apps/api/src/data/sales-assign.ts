import { ApiError } from '../lib/errors';
import type { DealerRow } from './dealer-stats';
import { vnDayStart } from './groups';

/** Phân công sale: mỗi đại lý một sale chăm sóc, cả kênh bán lẻ một sale phụ trách chung. Chỉ ghi nhận ai phụ trách, không giới hạn quyền xem. */
export interface SaleOption { id: string; name: string; role_name: string; avatar_key: string | null }
export interface RetailSale { id: string; name: string; avatar_key: string | null; is_active: number; since: number }

const RETAIL_KEY = 'retail_sales';
const DAY = 86_400_000;
export const MAX_ASSIGN = 100;

/** Người giao việc được: tài khoản đang hoạt động và vai trò xem được khách hàng. */
export async function listSaleOptions(db: D1Database): Promise<SaleOption[]> {
  return (await db.prepare(`SELECT s.id, s.name, r.name AS role_name, s.avatar_key FROM staff s JOIN roles r ON r.id = s.role_id
    WHERE s.is_active = 1 AND EXISTS (SELECT 1 FROM json_each(r.permissions) WHERE value IN ('*', 'customers.read')) ORDER BY s.name COLLATE NOCASE`).all<SaleOption>()).results;
}

/** Chuỗi rỗng là bỏ phân công. */
async function pick(db: D1Database, staffId: string): Promise<SaleOption | null> {
  if (!staffId) return null;
  const s = (await listSaleOptions(db)).find((x) => x.id === staffId);
  if (!s) throw new ApiError(422, 'bad_sale', 'Nhân viên này không còn hoạt động hoặc chưa được xem khách hàng');
  return s;
}

const audit = (db: D1Database, actor: string, action: string, type: string, id: string, before: string | null, after: string | null, now: number) =>
  db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), actor, action, type, id, JSON.stringify({ sale: before }), JSON.stringify({ sale: after }), now);

/** Giao một hoặc nhiều đại lý cho một sale. Đại lý vốn đã của sale đó thì bỏ qua. Trả về tên sale và số đại lý thực sự đổi. */
export async function assignDealers(db: D1Database, actor: string, ids: string[], staffId: string, now = Date.now()): Promise<{ sale: string | null; changed: number }> {
  const want = [...new Set(ids.filter(Boolean))];
  if (!want.length) throw new ApiError(422, 'no_dealer', 'Hãy chọn ít nhất một đại lý');
  if (want.length > MAX_ASSIGN) throw new ApiError(422, 'too_many', `Mỗi lần chỉ giao được ${MAX_ASSIGN} đại lý`);
  const sale = await pick(db, staffId);
  const { results } = await db.prepare(`SELECT a.id, a.sales_staff_id, s.name AS sale FROM customer_accounts a LEFT JOIN staff s ON s.id = a.sales_staff_id
    WHERE a.type = 'dealer' AND a.id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(want)).all<{ id: string; sales_staff_id: string | null; sale: string | null }>();
  if (results.length !== want.length) throw new ApiError(422, 'not_dealer', 'Có tài khoản không còn là đại lý, vui lòng tải lại trang');
  const changed = results.filter((r) => r.sales_staff_id !== (sale?.id ?? null));
  if (changed.length) await db.batch(changed.flatMap((r) => [
    db.prepare("UPDATE customer_accounts SET sales_staff_id = ?, sales_assigned_at = ? WHERE id = ? AND type = 'dealer'").bind(sale?.id ?? null, sale ? now : null, r.id),
    audit(db, actor, 'account.sale', 'customer_account', r.id, r.sale, sale?.name ?? null, now),
  ]));
  return { sale: sale?.name ?? null, changed: changed.length };
}

export async function getRetailSale(db: D1Database): Promise<RetailSale | null> {
  return db.prepare(`SELECT s.id, s.name, s.avatar_key, s.is_active, json_extract(t.value, '$.since') AS since FROM settings t JOIN staff s ON s.id = json_extract(t.value, '$.staffId') WHERE t.key = ?`).bind(RETAIL_KEY).first<RetailSale>();
}

export async function setRetailSale(db: D1Database, actor: string, staffId: string, now = Date.now()): Promise<string | null> {
  const sale = await pick(db, staffId);
  const old = await getRetailSale(db);
  if ((old?.id ?? null) === (sale?.id ?? null)) return sale?.name ?? null;
  await db.batch([
    sale
      ? db.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').bind(RETAIL_KEY, JSON.stringify({ staffId: sale.id, since: now }), now)
      : db.prepare('DELETE FROM settings WHERE key = ?').bind(RETAIL_KEY),
    audit(db, actor, 'settings.retail_sale', 'settings', RETAIL_KEY, old?.name ?? null, sale?.name ?? null, now),
  ]);
  return sale?.name ?? null;
}

/** Doanh thu bán lẻ 30 ngày, gồm hôm nay: cùng cách tính với trang Bán lẻ. */
export async function retailRevenue30(db: D1Database, now = Date.now()): Promise<number> {
  const to = vnDayStart(now) + DAY;
  return (await db.prepare("SELECT COALESCE(SUM(total - shipping_fee), 0) AS n FROM orders WHERE customer_type = 'retail' AND status IN ('delivered','completed') AND delivered_at >= ? AND delivered_at < ?").bind(to - 30 * DAY, to).first<{ n: number }>())!.n;
}

/** Chưa ai chăm sóc, hoặc người đang giao đã bị khoá tài khoản. */
export const needsSale = (r: Pick<DealerRow, 'sales_staff_id' | 'sales_active'>) => !r.sales_staff_id || !r.sales_active;

export interface SaleLoad { id: string; name: string; avatar_key: string | null; active: boolean; dealers: number; sales: number; overdue: number }
/** Gộp số đại lý, doanh số 12 tháng và nợ quá hạn theo từng sale. */
export function loadBySale(rows: DealerRow[], overdue: Map<string, number>): SaleLoad[] {
  const by = new Map<string, SaleLoad>();
  for (const r of rows) {
    if (!r.sales_staff_id) continue;
    const s = by.get(r.sales_staff_id) ?? { id: r.sales_staff_id, name: r.sales_name ?? '', avatar_key: r.sales_avatar, active: !!r.sales_active, dealers: 0, sales: 0, overdue: 0 };
    s.dealers += 1; s.sales += r.sales; s.overdue += overdue.get(r.id) ?? 0;
    by.set(s.id, s);
  }
  return [...by.values()].sort((a, b) => b.dealers - a.dealers || a.name.localeCompare(b.name, 'vi'));
}
