import { formatVnd } from '@toyoko/shared';
import { ApiError } from '../lib/errors';
import type { Sheet } from '../lib/xlsx';
import { vnMonth } from '../lib/vn-time';

const VN = 7 * 3_600_000;
export type Level = 'none' | 'min' | 'hit' | 'over';
export const LEVEL_LABEL: Record<Level | 'unset', string> = { none: 'Chưa tới tối thiểu', min: 'Mức tối thiểu', hit: 'Đạt mục tiêu', over: 'Vượt mức', unset: 'Chưa thiết lập' };
const LEVELS = ['min', 'hit', 'over'] as const;

/** Cách tính thưởng. Đơn vị của mốc và của mức thưởng đi theo cách tính, xem migration 0032. */
export const BASES = ['sales', 'delivery', 'packing', 'store'] as const;
export type Basis = (typeof BASES)[number];
export const BASIS_LABEL: Record<Basis, string> = { sales: 'Theo % doanh thu của sale', delivery: 'Theo số đơn giao thành công', packing: 'Theo số đơn đóng gói xong', store: 'Theo doanh thu chung của cửa hàng' };
export const TEAM_LABEL: Record<Basis, string> = { sales: 'Sale', delivery: 'Giao hàng', packing: 'Kho hàng', store: 'Văn phòng' };
export const byOrder = (b: Basis) => b === 'delivery' || b === 'packing';
/** Người chưa thiết lập: đoán theo khách đang phụ trách và tên vai trò, để mở form là đúng sẵn cách tính. */
export const guessBasis = (s: { care: boolean; roleId: string; role: string }): Basis => {
  const role = s.role.toLowerCase();
  return s.care || s.roleId === 'role_sales' || /sale|bán hàng|kinh doanh/.test(role) ? 'sales' : /giao hàng|shipper/.test(role) ? 'delivery' : s.roleId === 'role_warehouse' || /kho|đóng gói/.test(role) ? 'packing' : 'store';
};

export interface Plan { month: string; basis: Basis; base_salary: number; min_from: number; min_rate: number; hit_from: number; hit_rate: number; over_from: number; over_rate: number }
export interface Result { level: Level; /** Đơn vị theo cách tính: phần vạn, đồng mỗi đơn, hoặc đồng cả tháng. */ rate: number; bonus: number; next: { level: Level; from: number; rate: number; missing: number } | null }

/** Tiền thưởng khi kết quả tháng là `value` và đang ở mức `rate`. */
export const bonusOf = (basis: Basis, rate: number, value: number) => (basis === 'sales' ? Math.round((value * rate) / 10_000) : basis === 'store' ? rate : value * rate);
/** Lên mức nào thì mức thưởng đó áp dụng cho kết quả của cả tháng. */
export function resultOf(plan: Plan, value: number): Result {
  const steps = LEVELS.map((level) => ({ level, from: plan[`${level}_from`], rate: plan[`${level}_rate`] }));
  const at = value > 0 ? steps.filter((s) => s.from <= value).at(-1) : undefined;
  const next = steps.find((s) => s.from > value);
  return { level: at?.level ?? 'none', rate: at?.rate ?? 0, bonus: at ? bonusOf(plan.basis, at.rate, value) : 0, next: next ? { ...next, missing: next.from - value } : null };
}
export const pct = (rate: number) => `${(rate / 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%`;
export const orders = (n: number) => `${n.toLocaleString('vi-VN')} đơn`;
/** Phần trăm so với mục tiêu. Kết quả làm tròn xuống, phần còn thiếu làm tròn lên, để không báo đạt khi chưa đạt. */
export const share = (p: Plan, v: number) => Math.floor((v * 100) / p.hit_from);
export const shareLeft = (p: Plan, missing: number) => Math.ceil((missing * 100) / p.hit_from);
export const rateText = (basis: Basis, rate: number) => (basis === 'sales' ? `${pct(rate)} doanh thu` : byOrder(basis) ? `${formatVnd(rate)} mỗi đơn` : `${formatVnd(rate)} cả tháng`);
/** Số tiền hoặc số đơn, đúng đơn vị của cách tính. */
export const amountText = (basis: Basis, n: number) => (byOrder(basis) ? orders(n) : formatVnd(n));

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

const CARE = `(EXISTS (SELECT 1 FROM customer_accounts a WHERE a.sales_staff_id = s.id AND a.type = 'dealer') OR EXISTS (SELECT 1 FROM settings t WHERE t.key = 'retail_sales' AND json_extract(t.value, '$.staffId') = s.id))`;

// ───────────── Từng lần cộng, trừ của một nhân viên ─────────────
export interface BonusEvent {
  id: string; at: number; month: string; basis: Basis; kind: 'payment' | 'debt' | 'refund' | 'void' | 'work'; who: string; code: string | null; is_full: number;
  /** Đồng, hoặc +1/−1 đơn. */
  amount: number;
  /** Kết quả cộng dồn trong tháng, ngay sau lần này. `result` là null khi chưa thiết lập. */
  value: number; result: Result | null; gained: number; levelUp: boolean;
}
type Raw = Pick<BonusEvent, 'id' | 'at' | 'basis' | 'kind' | 'who' | 'code' | 'is_full' | 'amount'>;
interface Profile { plans: Plan[]; guess: Basis }
async function profileOf(db: D1Database, staffId: string): Promise<Profile> {
  const [plans, s] = await Promise.all([plansOf(db, staffId), db.prepare(`SELECT s.role_id, r.name AS role, ${CARE} AS care FROM staff s JOIN roles r ON r.id = s.role_id WHERE s.id = ?`).bind(staffId).first<{ role_id: string; role: string; care: number }>()]);
  return { plans, guess: s ? guessBasis({ care: !!s.care, roleId: s.role_id, role: s.role }) : 'store' };
}
const basisAt = (p: Profile, month: string) => planAt(p.plans, month)?.basis ?? p.guess;

async function eventsOf(db: D1Database, staffId: string, p: Profile, from: number, to: number): Promise<BonusEvent[]> {
  const used = new Set<Basis>([p.guess, ...p.plans.map((x) => x.basis)]);
  const WHO = "COALESCE(NULLIF(a.company_name, ''), NULLIF(a.name, ''), o.customer_name, a.email, '') AS who";
  const jobs: Promise<D1Result<Raw>>[] = [];
  if (used.has('sales')) jobs.push(db.prepare(`SELECT c.id, c.created_at AS at, 'sales' AS basis, c.kind, c.is_full, c.amount, o.code, ${WHO}
    FROM sales_credits c LEFT JOIN orders o ON o.id = c.order_id LEFT JOIN customer_accounts a ON a.id = c.account_id
    WHERE c.staff_id = ? AND c.created_at >= ? AND c.created_at < ? ORDER BY c.created_at, c.rowid`).bind(staffId, from, to).all<Raw>());
  if (used.has('delivery') || used.has('packing')) jobs.push(db.prepare(`SELECT w.id, w.created_at AS at, w.work AS basis, 'work' AS kind, 0 AS is_full, w.amount, o.code, ${WHO}
    FROM work_credits w JOIN orders o ON o.id = w.order_id LEFT JOIN customer_accounts a ON o.customer_type = 'dealer' AND a.email = lower(o.customer_email)
    WHERE w.staff_id = ? AND w.created_at >= ? AND w.created_at < ? ORDER BY w.created_at, w.rowid`).bind(staffId, from, to).all<Raw>());
  // Doanh thu chung: chỉ cần số tiền để biết lúc nào lên mức, không lấy tên khách và mã đơn.
  if (p.plans.some((x) => x.basis === 'store')) jobs.push(db.prepare(`SELECT id, created_at AS at, 'store' AS basis, kind, 0 AS is_full, amount, NULL AS code, '' AS who
    FROM sales_credits WHERE created_at >= ? AND created_at < ? ORDER BY created_at, rowid`).bind(from, to).all<Raw>());
  const rows = (await Promise.all(jobs)).flatMap((r) => r.results).sort((a, b) => a.at - b.at);
  const sums = new Map<string, number>();
  return rows.flatMap((r): BonusEvent[] => {
    const month = vnMonth(r.at); if (basisAt(p, month) !== r.basis) return [];
    const plan = planAt(p.plans, month);
    const before = sums.get(month) ?? 0; const value = before + r.amount;
    sums.set(month, value);
    const was = plan && resultOf(plan, before); const result = plan && resultOf(plan, value);
    return [{ ...r, month, value, result, gained: result ? result.bonus - was!.bonus : 0, levelUp: !!result && r.amount > 0 && result.level !== was!.level }];
  });
}
/** Các lần cộng, trừ của một nhân viên từ `from`, cũ trước. `from` phải là đầu tháng để cộng dồn đúng. */
export const bonusEvents = async (db: D1Database, staffId: string, from: number, to = Number.MAX_SAFE_INTEGER) => eventsOf(db, staffId, await profileOf(db, staffId), from, to);

export interface MyBonus { month: string; first: string; basis: Basis; plan: Plan | null; value: number; result: Result | null; events: BonusEvent[] }
export async function myBonus(db: D1Database, staffId: string, month: string, now = Date.now()): Promise<MyBonus> {
  const p = await profileOf(db, staffId);
  const [events, old] = await Promise.all([
    eventsOf(db, staffId, p, monthStart(month), monthStart(shiftMonth(month, 1))),
    db.prepare('SELECT MIN(at) AS n FROM (SELECT MIN(created_at) AS at FROM sales_credits WHERE staff_id = ?1 UNION ALL SELECT MIN(created_at) FROM work_credits WHERE staff_id = ?1)').bind(staffId).first<{ n: number | null }>(),
  ]);
  const value = events.at(-1)?.value ?? 0; const plan = planAt(p.plans, month); const basis = basisAt(p, month);
  // Nút lùi tháng dừng ở tháng đầu tiên có kết quả hoặc có thiết lập.
  const first = [vnMonth(old?.n ?? now), vnMonth(now), ...p.plans.map((x) => x.month)].sort()[0]!;
  return { month, first, basis, plan, value, result: plan && resultOf(plan, value), events: basis === 'store' ? [] : events.reverse() };
}

// ───────────── Bảng của chủ cửa hàng ─────────────
export interface BonusRow { id: string; name: string; avatar_key: string | null; role_name: string; is_active: number; dealers: number; retail: number; basis: Basis; plan: Plan | null; /** Tháng sau tháng đang xem đã có thiết lập riêng. */ later: string | null; value: number; result: Result | null }
export interface BonusBoard { month: string; first: string; rows: BonusRow[]; unset: number; unassigned: number; /** Doanh thu đã thu của cả cửa hàng trong tháng. */ store: number; total: { base: number; bonus: number } }

/** Mọi nhân viên đang làm; chủ cửa hàng và tài khoản đã khoá chỉ có mặt khi có thiết lập hoặc kết quả trong tháng. */
export async function bonusBoard(db: D1Database, month: string): Promise<BonusBoard> {
  const from = monthStart(month); const to = monthStart(shiftMonth(month, 1));
  const [staff, plans, sums, work, old] = await Promise.all([
    db.prepare(`SELECT s.id, s.name, s.avatar_key, s.is_active, s.role_id, r.name AS role_name,
      (SELECT COUNT(*) FROM customer_accounts a WHERE a.sales_staff_id = s.id AND a.type = 'dealer') AS dealers,
      EXISTS (SELECT 1 FROM settings t WHERE t.key = 'retail_sales' AND json_extract(t.value, '$.staffId') = s.id) AS retail
      FROM staff s JOIN roles r ON r.id = s.role_id ORDER BY s.name COLLATE NOCASE`).all<Omit<BonusRow, 'basis' | 'plan' | 'later' | 'value' | 'result'> & { role_id: string }>(),
    db.prepare('SELECT * FROM bonus_plans ORDER BY month').all<Plan & { staff_id: string }>(),
    db.prepare('SELECT staff_id, SUM(amount) AS n FROM sales_credits WHERE created_at >= ? AND created_at < ? GROUP BY staff_id').bind(from, to).all<{ staff_id: string | null; n: number }>(),
    db.prepare('SELECT staff_id, work, SUM(amount) AS n FROM work_credits WHERE created_at >= ? AND created_at < ? GROUP BY staff_id, work').bind(from, to).all<{ staff_id: string; work: Basis; n: number }>(),
    db.prepare('SELECT MIN(at) AS n FROM (SELECT MIN(created_at) AS at FROM sales_credits UNION ALL SELECT MIN(created_at) FROM work_credits)').first<{ n: number | null }>(),
  ]);
  const store = sums.results.reduce((n, s) => n + s.n, 0);
  const by = new Map([...sums.results.map((s) => [`sales:${s.staff_id}`, s.n] as const), ...work.results.map((w) => [`${w.work}:${w.staff_id}`, w.n] as const)]);
  const rows = staff.results.flatMap(({ role_id, ...s }): BonusRow[] => {
    const mine = plans.results.filter((p) => p.staff_id === s.id);
    const plan = planAt(mine, month); const basis = plan?.basis ?? guessBasis({ care: !!(s.dealers || s.retail), roleId: role_id, role: s.role_name });
    const own = by.get(`${basis}:${s.id}`); const value = basis === 'store' ? store : own ?? 0;
    if (own === undefined && !(s.is_active && (role_id !== 'role_owner' || s.dealers || s.retail || mine.length))) return [];
    return [{ ...s, basis, plan, later: mine.find((p) => p.month > month)?.month ?? null, value, result: plan && resultOf(plan, value) }];
  }).sort((a, b) => Number(!!b.plan) - Number(!!a.plan) || BASES.indexOf(a.basis) - BASES.indexOf(b.basis) || b.value - a.value);
  const sum = (f: (r: BonusRow) => number) => rows.reduce((n, r) => n + f(r), 0);
  return { month, first: vnMonth(old?.n ?? Date.now()), rows, unset: rows.filter((r) => !r.plan).length, unassigned: by.get('sales:null') ?? 0, store, total: { base: sum((r) => r.plan?.base_salary ?? 0), bonus: sum((r) => r.result?.bonus ?? 0) } };
}

export function bonusSheet(b: BonusBoard): Sheet {
  return { name: `Lương thưởng ${b.month}`, tables: [{
    cols: [{ label: 'Nhân viên', kind: 'text' }, { label: 'Bộ phận', kind: 'text' }, { label: 'Cách tính thưởng', kind: 'text' }, { label: 'Lương cứng', kind: 'num', sum: true }, { label: 'Kết quả tháng', kind: 'num' }, { label: 'Mục tiêu', kind: 'num' }, { label: 'Đơn vị', kind: 'text', width: 10 }, { label: 'Mức đang đạt', kind: 'text' }, { label: 'Mức thưởng', kind: 'text' }, { label: 'Thưởng', kind: 'num', sum: true }, { label: 'Tổng nhận', kind: 'num', sum: true }],
    rows: b.rows.map((r) => [r.name, teamOf(r), BASIS_LABEL[r.basis], r.plan?.base_salary ?? 0, r.value, r.plan?.hit_from ?? null, byOrder(r.basis) ? 'đơn' : 'đồng', LEVEL_LABEL[r.result?.level ?? 'unset'], r.result && r.result.level !== 'none' ? rateText(r.basis, r.result.rate) : '', r.result?.bonus ?? 0, (r.plan?.base_salary ?? 0) + (r.result?.bonus ?? 0)]),
  }] };
}
export const teamOf = (r: Pick<BonusRow, 'basis' | 'role_name' | 'dealers' | 'retail'>) => (r.basis === 'sales' ? ['Sale', r.retail && 'kênh bán lẻ', r.dealers && `${r.dealers} đại lý`].filter(Boolean).join(' · ') : r.role_name);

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
function count(v: unknown, label: string): number {
  const s = String(v ?? '').trim().replace(/\./g, '');
  const n = /^\d{1,6}$/.test(s) ? Number(s) : NaN;
  if (!(n <= 100_000)) throw new ApiError(422, 'bad_number', `${label}: nhập số đơn, ví dụ 90`);
  return n;
}
export async function savePlan(db: D1Database, actor: string, staffId: string, f: Record<string, unknown>, now = Date.now()): Promise<{ name: string; month: string }> {
  const s = await db.prepare('SELECT name FROM staff WHERE id = ?').bind(staffId).first<{ name: string }>();
  if (!s) throw new ApiError(404, 'not_found', 'Không tìm thấy nhân viên');
  const month = String(f.month ?? '');
  if (!planMonths(now).includes(month)) throw new ApiError(422, 'bad_month', 'Chọn tháng áp dụng trong danh sách');
  const basis = BASES.find((b) => b === f.basis);
  if (!basis) throw new ApiError(422, 'bad_basis', 'Chọn cách tính thưởng trong danh sách');
  const what = byOrder(basis) ? 'Số đơn' : basis === 'store' ? 'Doanh thu cửa hàng' : 'Doanh thu';
  const from = byOrder(basis) ? count : money; const rate = basis === 'sales' ? percent : money;
  const p: Plan = {
    month, basis, base_salary: money(f.base_salary, 'Lương cứng'),
    min_from: from(f.min_from, `${what} mức Tối thiểu`), min_rate: rate(f.min_rate, 'Thưởng mức Tối thiểu'),
    hit_from: from(f.hit_from, `${what} mức Đạt`), hit_rate: rate(f.hit_rate, 'Thưởng mức Đạt'),
    over_from: from(f.over_from, `${what} mức Vượt`), over_rate: rate(f.over_rate, 'Thưởng mức Vượt'),
  };
  if (!(p.min_from < p.hit_from && p.hit_from < p.over_from)) throw new ApiError(422, 'bad_steps', `${what} ba mức phải tăng dần: Tối thiểu, Đạt, Vượt mức`);
  if (p.min_rate > p.hit_rate || p.hit_rate > p.over_rate) throw new ApiError(422, 'bad_rates', 'Thưởng của mức cao không được thấp hơn mức dưới');
  const before = planAt(await plansOf(db, staffId), month);
  const log = (x: Plan) => ({ plan_month: x.month, bonus_basis: BASIS_LABEL[x.basis], base_salary: x.base_salary, min_from: amountText(x.basis, x.min_from), min_percent: rateText(x.basis, x.min_rate), hit_from: amountText(x.basis, x.hit_from), hit_percent: rateText(x.basis, x.hit_rate), over_from: amountText(x.basis, x.over_from), over_percent: rateText(x.basis, x.over_rate) });
  await db.batch([
    db.prepare(`INSERT INTO bonus_plans (staff_id, month, basis, base_salary, min_from, min_rate, hit_from, hit_rate, over_from, over_rate, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(staff_id, month) DO UPDATE SET basis = excluded.basis, base_salary = excluded.base_salary, min_from = excluded.min_from, min_rate = excluded.min_rate, hit_from = excluded.hit_from, hit_rate = excluded.hit_rate,
        over_from = excluded.over_from, over_rate = excluded.over_rate, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
      .bind(staffId, month, p.basis, p.base_salary, p.min_from, p.min_rate, p.hit_from, p.hit_rate, p.over_from, p.over_rate, actor, now),
    db.prepare("INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, 'staff.bonus_plan', 'staff', ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), actor, staffId, before ? JSON.stringify(log(before)) : null, JSON.stringify(log(p)), now),
  ]);
  return { name: s.name, month };
}
