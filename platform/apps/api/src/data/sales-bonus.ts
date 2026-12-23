import { ApiError } from '../lib/errors';
import type { Sheet } from '../lib/xlsx';
import { vnMonth } from './groups';

const VN = 7 * 3_600_000;
export type Level = 'none' | 'min' | 'hit' | 'over';
export const LEVEL_LABEL: Record<Level | 'unset', string> = { none: 'Chưa tới tối thiểu', min: 'Mức tối thiểu', hit: 'Đạt mục tiêu', over: 'Vượt mức', unset: 'Chưa thiết lập' };
const LEVELS = ['min', 'hit', 'over'] as const;

export interface Plan { month: string; base_salary: number; min_from: number; min_rate: number; hit_from: number; hit_rate: number; over_from: number; over_rate: number }
export interface Result { level: Level; /** Phần vạn. */ rate: number; bonus: number; next: { level: Level; from: number; rate: number; missing: number } | null }

/** Đạt mức nào thì tỷ lệ của mức đó áp dụng cho toàn bộ doanh thu tháng. */
export function resultOf(plan: Plan, revenue: number): Result {
  const steps = LEVELS.map((level) => ({ level, from: plan[`${level}_from`], rate: plan[`${level}_rate`] }));
  const at = revenue > 0 ? steps.filter((s) => s.from <= revenue).at(-1) : undefined;
  const next = steps.find((s) => s.from > revenue);
  return { level: at?.level ?? 'none', rate: at?.rate ?? 0, bonus: Math.round((Math.max(revenue, 0) * (at?.rate ?? 0)) / 10_000), next: next ? { ...next, missing: next.from - revenue } : null };
}
export const pct = (rate: number) => `${(rate / 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%`;

// ───────────── Tháng (giờ Việt Nam) ─────────────
export const isMonth = (s: unknown): s is string => typeof s === 'string' && /^20\d\d-(0[1-9]|1[0-2])$/.test(s);
export const shiftMonth = (m: string, by: number) => { const i = Number(m.slice(0, 4)) * 12 + Number(m.slice(5)) - 1 + by; return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`; };
export const monthStart = (m: string) => Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5)) - 1, 1) - VN;
export const monthLabel = (m: string) => `${m.slice(5)}/${m.slice(0, 4)}`;
/** Tháng hỏi trên địa chỉ trang; sai định dạng hoặc ở tương lai thì là tháng này. */
export const monthOf = (q: string | undefined, now = Date.now()) => { const cur = vnMonth(now); return isMonth(q) && q <= cur ? q : cur; };
/** Các tháng chọn được khi thiết lập: tháng trước (để sửa trước khi trả lương) tới ba tháng sau. */
export const planMonths = (now = Date.now()) => [-1, 0, 1, 2, 3].map((i) => shiftMonth(vnMonth(now), i));

const planAt = (plans: Plan[], month: string) => plans.filter((p) => p.month <= month).sort((a, b) => b.month.localeCompare(a.month))[0] ?? null;
const plansOf = async (db: D1Database, staffId: string) => (await db.prepare('SELECT * FROM bonus_plans WHERE staff_id = ?').bind(staffId).all<Plan>()).results;

// ───────────── Từng khoản thu của một sale ─────────────
export interface SaleEvent {
  id: string; at: number; month: string; kind: 'payment' | 'debt' | 'refund' | 'void'; who: string; code: string | null; is_full: number; amount: number;
  /** Doanh thu và kết quả cộng dồn trong tháng, ngay sau khoản này. `result` là null khi chưa thiết lập. */
  revenue: number; result: Result | null; gained: number; levelUp: boolean;
}
/** Khoản thu của một sale trong [from, to), cũ trước. `from` phải là đầu tháng để cộng dồn đúng. */
export async function saleEvents(db: D1Database, staffId: string, from: number, to = Number.MAX_SAFE_INTEGER): Promise<SaleEvent[]> {
  const [rows, plans] = await Promise.all([
    db.prepare(`SELECT c.id, c.created_at AS at, c.kind, c.is_full, c.amount, o.code, COALESCE(NULLIF(a.company_name, ''), NULLIF(a.name, ''), o.customer_name, a.email, '') AS who
      FROM sales_credits c LEFT JOIN orders o ON o.id = c.order_id LEFT JOIN customer_accounts a ON a.id = c.account_id
      WHERE c.staff_id = ? AND c.created_at >= ? AND c.created_at < ? ORDER BY c.created_at, c.rowid`).bind(staffId, from, to).all<Pick<SaleEvent, 'id' | 'at' | 'kind' | 'who' | 'code' | 'is_full' | 'amount'>>(),
    plansOf(db, staffId),
  ]);
  const sums = new Map<string, number>();
  return rows.results.map((r) => {
    const month = vnMonth(r.at); const plan = planAt(plans, month);
    const before = sums.get(month) ?? 0; const revenue = before + r.amount;
    sums.set(month, revenue);
    const was = plan && resultOf(plan, before); const result = plan && resultOf(plan, revenue);
    return { ...r, month, revenue, result, gained: result ? result.bonus - was!.bonus : 0, levelUp: !!result && r.amount > 0 && result.level !== was!.level };
  });
}

/** Tháng đầu tiên có doanh thu, để nút lùi tháng dừng ở đó. */
const firstMonth = async (db: D1Database, staffId?: string) => {
  const r = await (staffId ? db.prepare('SELECT MIN(created_at) AS n FROM sales_credits WHERE staff_id = ?').bind(staffId) : db.prepare('SELECT MIN(created_at) AS n FROM sales_credits')).first<{ n: number | null }>();
  return vnMonth(r?.n ?? Date.now());
};
export interface MySales { month: string; first: string; plan: Plan | null; revenue: number; result: Result | null; events: SaleEvent[] }
export async function mySales(db: D1Database, staffId: string, month: string): Promise<MySales> {
  const [events, plans, first] = await Promise.all([saleEvents(db, staffId, monthStart(month), monthStart(shiftMonth(month, 1))), plansOf(db, staffId), firstMonth(db, staffId)]);
  const revenue = events.at(-1)?.revenue ?? 0; const plan = planAt(plans, month);
  return { month, first, plan, revenue, result: plan && resultOf(plan, revenue), events: events.reverse() };
}

// ───────────── Bảng của chủ cửa hàng ─────────────
export interface BonusRow { id: string; name: string; avatar_key: string | null; role_name: string; is_active: number; dealers: number; retail: number; plan: Plan | null; /** Tháng sau tháng đang xem đã có thiết lập riêng. */ later: string | null; revenue: number; result: Result | null }
export interface BonusBoard { month: string; first: string; rows: BonusRow[]; unset: number; unassigned: number; total: { revenue: number; base: number; bonus: number } }

/** Người có mặt trong bảng: đang phụ trách khách, đã có thiết lập, giữ vai trò bán hàng, hoặc có doanh thu trong tháng. */
export async function bonusBoard(db: D1Database, month: string): Promise<BonusBoard> {
  const from = monthStart(month); const to = monthStart(shiftMonth(month, 1));
  const [staff, plans, sums, first] = await Promise.all([
    db.prepare(`SELECT s.id, s.name, s.avatar_key, s.is_active, s.role_id, r.name AS role_name,
      (SELECT COUNT(*) FROM customer_accounts a WHERE a.sales_staff_id = s.id AND a.type = 'dealer') AS dealers,
      EXISTS (SELECT 1 FROM settings t WHERE t.key = 'retail_sales' AND json_extract(t.value, '$.staffId') = s.id) AS retail
      FROM staff s JOIN roles r ON r.id = s.role_id ORDER BY s.name COLLATE NOCASE`).all<Omit<BonusRow, 'plan' | 'later' | 'revenue' | 'result'> & { role_id: string }>(),
    db.prepare('SELECT * FROM bonus_plans ORDER BY month').all<Plan & { staff_id: string }>(),
    db.prepare('SELECT staff_id, SUM(amount) AS n FROM sales_credits WHERE created_at >= ? AND created_at < ? GROUP BY staff_id').bind(from, to).all<{ staff_id: string | null; n: number }>(),
    firstMonth(db),
  ]);
  const by = new Map(sums.results.map((s) => [s.staff_id, s.n]));
  const rows = staff.results.flatMap(({ role_id, ...s }): BonusRow[] => {
    const mine = plans.results.filter((p) => p.staff_id === s.id);
    const plan = planAt(mine, month); const revenue = by.get(s.id) ?? 0;
    // Tài khoản đã khoá chỉ còn trong bảng ở tháng có doanh thu.
    if (!by.has(s.id) && !(s.is_active && (s.dealers || s.retail || mine.length || role_id === 'role_sales'))) return [];
    return [{ ...s, plan, later: mine.find((p) => p.month > month)?.month ?? null, revenue, result: plan && resultOf(plan, revenue) }];
  }).sort((a, b) => Number(!!b.plan) - Number(!!a.plan) || b.revenue - a.revenue);
  const sum = (f: (r: BonusRow) => number) => rows.reduce((n, r) => n + f(r), 0);
  return { month, first, rows, unset: rows.filter((r) => !r.plan).length, unassigned: by.get(null) ?? 0, total: { revenue: sum((r) => r.revenue), base: sum((r) => r.plan?.base_salary ?? 0), bonus: sum((r) => r.result?.bonus ?? 0) } };
}

export function bonusSheet(b: BonusBoard): Sheet {
  return { name: `Lương thưởng ${b.month}`, tables: [{
    cols: [{ label: 'Sale', kind: 'text' }, { label: 'Phụ trách', kind: 'text' }, { label: 'Lương cứng', kind: 'num', sum: true }, { label: 'Doanh thu đã thu', kind: 'num', sum: true }, { label: 'Mục tiêu', kind: 'num' }, { label: 'Mức đang đạt', kind: 'text' }, { label: 'Tỷ lệ thưởng', kind: 'text', width: 14 }, { label: 'Thưởng', kind: 'num', sum: true }, { label: 'Tổng nhận', kind: 'num', sum: true }],
    rows: b.rows.map((r) => [r.name, careOf(r), r.plan?.base_salary ?? 0, r.revenue, r.plan?.hit_from ?? null, LEVEL_LABEL[r.result?.level ?? 'unset'], r.result ? pct(r.result.rate) : '', r.result?.bonus ?? 0, (r.plan?.base_salary ?? 0) + (r.result?.bonus ?? 0)]),
  }] };
}
export const careOf = (r: Pick<BonusRow, 'dealers' | 'retail'>) => [r.retail && 'Kênh bán lẻ', r.dealers && `${r.dealers} đại lý`].filter(Boolean).join(' · ') || 'Chưa phụ trách ai';

// ───────────── Thiết lập ─────────────
function money(v: unknown, label: string): number {
  const s = String(v ?? '').trim();
  const n = /^(\d+|\d{1,3}(\.\d{3})+)$/.test(s) ? Number(s.replace(/\./g, '')) : NaN;
  if (!(n <= 100_000_000_000)) throw new ApiError(422, 'bad_number', `${label}: nhập số tiền, ví dụ 8.000.000`);
  return n;
}
function percent(v: unknown, label: string): number {
  const s = String(v ?? '').trim().replace(',', '.');
  const n = /^\d{1,3}(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : NaN;
  if (!(n <= 10_000)) throw new ApiError(422, 'bad_percent', `${label}: nhập tỷ lệ từ 0 đến 100, tối đa hai số lẻ, ví dụ 1,5`);
  return n;
}
export async function savePlan(db: D1Database, actor: string, staffId: string, f: Record<string, unknown>, now = Date.now()): Promise<{ name: string; month: string }> {
  const s = await db.prepare('SELECT name FROM staff WHERE id = ?').bind(staffId).first<{ name: string }>();
  if (!s) throw new ApiError(404, 'not_found', 'Không tìm thấy nhân viên');
  const month = String(f.month ?? '');
  if (!planMonths(now).includes(month)) throw new ApiError(422, 'bad_month', 'Chọn tháng áp dụng trong danh sách');
  const p: Plan = {
    month, base_salary: money(f.base_salary, 'Lương cứng'),
    min_from: money(f.min_from, 'Doanh thu mức Tối thiểu'), min_rate: percent(f.min_rate, 'Thưởng mức Tối thiểu'),
    hit_from: money(f.hit_from, 'Doanh thu mức Đạt'), hit_rate: percent(f.hit_rate, 'Thưởng mức Đạt'),
    over_from: money(f.over_from, 'Doanh thu mức Vượt'), over_rate: percent(f.over_rate, 'Thưởng mức Vượt'),
  };
  if (!(p.min_from < p.hit_from && p.hit_from < p.over_from)) throw new ApiError(422, 'bad_steps', 'Doanh thu ba mức phải tăng dần: Tối thiểu, Đạt, Vượt mức');
  if (p.min_rate > p.hit_rate || p.hit_rate > p.over_rate) throw new ApiError(422, 'bad_rates', 'Tỷ lệ thưởng của mức cao không được thấp hơn mức dưới');
  const before = planAt(await plansOf(db, staffId), month);
  const log = (x: Plan) => ({ plan_month: x.month, base_salary: x.base_salary, min_from: x.min_from, min_percent: pct(x.min_rate), hit_from: x.hit_from, hit_percent: pct(x.hit_rate), over_from: x.over_from, over_percent: pct(x.over_rate) });
  await db.batch([
    db.prepare(`INSERT INTO bonus_plans (staff_id, month, base_salary, min_from, min_rate, hit_from, hit_rate, over_from, over_rate, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(staff_id, month) DO UPDATE SET base_salary = excluded.base_salary, min_from = excluded.min_from, min_rate = excluded.min_rate, hit_from = excluded.hit_from, hit_rate = excluded.hit_rate,
        over_from = excluded.over_from, over_rate = excluded.over_rate, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
      .bind(staffId, month, p.base_salary, p.min_from, p.min_rate, p.hit_from, p.hit_rate, p.over_from, p.over_rate, actor, now),
    db.prepare("INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, 'staff.bonus_plan', 'staff', ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), actor, staffId, before ? JSON.stringify(log(before)) : null, JSON.stringify(log(p)), now),
  ]);
  return { name: s.name, month };
}
