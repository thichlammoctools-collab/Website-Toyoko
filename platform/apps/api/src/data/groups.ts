import { ApiError } from '../lib/errors';

const DAY = 86_400_000;
const VN = 7 * 3_600_000;

export interface Terms {
  group_id: string; name: string; discount_percent: number; debt_days: number; debt_mode: 'per_order' | 'monthly'; credit_limit: number; free_ship_threshold: number | null;
}

/** 00:00 giờ Việt Nam của ngày chứa mốc thời gian ts. */
export const vnDayStart = (ts: number) => Math.floor((ts + VN) / DAY) * DAY - VN;
export const vnDay = (ts: number) => new Date(ts + VN).toISOString().slice(0, 10);
export const vnMonth = (ts: number) => new Date(ts + VN).toISOString().slice(0, 7);
/** Cuối ngày (23:59:59.999 giờ VN) của ngày yyyy-mm-dd; null nếu sai định dạng. */
export function dayRange(d: string): { start: number; end: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const t = Date.parse(d + 'T00:00:00Z');
  if (!Number.isFinite(t)) return null;
  return { start: t - VN, end: t - VN + DAY - 1 };
}

/**
 * Hạn thanh toán của một đơn đã giao.
 * - Theo từng đơn: cuối ngày thứ N kể từ ngày giao thành công (giờ VN).
 * - Theo tháng: chốt sổ cuối tháng của tháng giao hàng, hạn là cuối ngày thứ N sau ngày chốt.
 */
export function dueAt(deliveredAt: number, days: number, mode: 'per_order' | 'monthly'): number {
  if (mode === 'monthly') {
    const d = new Date(deliveredAt + VN);
    const nextMonth = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) - VN; // 00:00 VN ngày đầu tháng sau
    return nextMonth + days * DAY - 1; // N=0: hết ngày cuối tháng
  }
  return vnDayStart(deliveredAt) + (days + 1) * DAY - 1;
}

export interface DebtOrder { code: string; total: number; delivered_at: number; debt_days: number; debt_mode: 'per_order' | 'monthly'; invoice_no?: string | null; invoice_date?: number | null }
export interface LedgerLine extends DebtOrder { due: number; paid: number; remaining: number; overdue: boolean; statement: string }
export interface Ledger { lines: LedgerLine[]; owed: number; overdue: number; paidTotal: number; nextDue: number | null }

/** Trừ các khoản đã thanh toán vào đơn có hạn sớm nhất trước (FIFO), rồi xác định đơn còn nợ và quá hạn. */
export function computeLedger(orders: DebtOrder[], paidTotal: number, now: number): Ledger {
  const lines = orders.map((o) => ({ ...o, due: dueAt(o.delivered_at, o.debt_days, o.debt_mode), paid: 0, remaining: o.total, overdue: false, statement: o.debt_mode === 'monthly' ? vnMonth(o.delivered_at) : '' }))
    .sort((a, b) => a.due - b.due || a.delivered_at - b.delivered_at || a.code.localeCompare(b.code));
  let left = paidTotal;
  for (const l of lines) { const take = Math.min(left, l.total); l.paid = take; l.remaining = l.total - take; left -= take; l.overdue = l.remaining > 0 && l.due < now; }
  const open = lines.filter((l) => l.remaining > 0);
  return { lines, owed: open.reduce((s, l) => s + l.remaining, 0), overdue: open.filter((l) => l.overdue).reduce((s, l) => s + l.remaining, 0), paidTotal, nextDue: open.filter((l) => !l.overdue)[0]?.due ?? null };
}

// ───────────── Điều khoản của khách ─────────────
/** Điều khoản nhóm đang hiệu lực của tài khoản tại thời điểm now, hoặc null. */
export async function activeTerms(db: D1Database, accountId: string, now = Date.now()): Promise<Terms | null> {
  return db.prepare(`SELECT g.id AS group_id, g.name, g.discount_percent, g.debt_days, g.debt_mode, g.credit_limit, g.free_ship_threshold
    FROM customer_accounts a JOIN customer_groups g ON g.id = a.group_id
    WHERE a.id = ? AND g.is_active = 1 AND (a.group_starts_at IS NULL OR a.group_starts_at <= ?) AND (a.group_ends_at IS NULL OR a.group_ends_at >= ?)`)
    .bind(accountId, now, now).first<Terms>();
}

/** Tổng tiền các đơn ghi nợ chưa bị huỷ hoặc hoàn, trừ các khoản đã trả: dùng kiểm tra hạn mức. */
export async function outstandingFor(db: D1Database, email: string): Promise<number> {
  const r = await db.prepare(`SELECT
      COALESCE((SELECT SUM(total) FROM orders WHERE on_credit = 1 AND lower(customer_email) = ?1 AND status NOT IN ('cancelled','returned')), 0)
      - COALESCE((SELECT SUM(p.amount) FROM debt_payments p JOIN customer_accounts a ON a.id = p.account_id WHERE a.email = ?1), 0) AS n`).bind(email).first<{ n: number }>();
  return Math.max(r?.n ?? 0, 0);
}

export async function accountLedger(db: D1Database, accountId: string, now = Date.now()) {
  const acc = await db.prepare('SELECT id, email, name, company_name FROM customer_accounts WHERE id = ?').bind(accountId).first<{ id: string; email: string; name: string | null; company_name: string | null }>();
  if (!acc) throw new ApiError(404, 'not_found', 'Không tìm thấy tài khoản');
  const [orders, pays] = await Promise.all([
    db.prepare("SELECT code, total, delivered_at, debt_days, debt_mode, invoice_no, invoice_date FROM orders WHERE on_credit = 1 AND lower(customer_email) = ? AND status IN ('delivered','completed') AND delivered_at IS NOT NULL").bind(acc.email).all<DebtOrder>(),
    db.prepare('SELECT id, amount, method, note, paid_at FROM debt_payments WHERE account_id = ? ORDER BY paid_at DESC, created_at DESC').bind(accountId).all<{ id: string; amount: number; method: string; note: string | null; paid_at: number }>(),
  ]);
  const paidTotal = pays.results.reduce((s, p) => s + p.amount, 0);
  return { account: acc, ledger: computeLedger(orders.results, paidTotal, now), payments: pays.results, committed: await outstandingFor(db, acc.email) };
}

/** Danh sách khách đang có công nợ (đã giao, chưa trả đủ), sắp theo số tiền quá hạn. */
export async function debtSummary(db: D1Database, now = Date.now()) {
  const { results } = await db.prepare(`SELECT DISTINCT a.id FROM customer_accounts a JOIN orders o ON lower(o.customer_email) = a.email WHERE o.on_credit = 1`).all<{ id: string }>();
  const rows = [];
  for (const { id } of results) { const l = await accountLedger(db, id, now); if (l.ledger.owed > 0) rows.push({ ...l.account, owed: l.ledger.owed, overdue: l.ledger.overdue, nextDue: l.ledger.nextDue, overdueSince: l.ledger.lines.find((x) => x.overdue)?.due ?? null }); }
  return rows.sort((a, b) => b.overdue - a.overdue || b.owed - a.owed);
}

/** Đơn ghi nợ đã đặt nhưng chưa giao: chưa tính vào công nợ phải thu. */
export async function undeliveredCredit(db: D1Database) {
  return (await db.prepare("SELECT COUNT(*) AS orders, COALESCE(SUM(total), 0) AS total FROM orders WHERE on_credit = 1 AND status NOT IN ('delivered','completed','cancelled','returned')").first<{ orders: number; total: number }>())!;
}

export async function recordDebtPayment(db: D1Database, actor: string, accountId: string, f: { amount: unknown; method: unknown; note?: unknown; paid_on?: unknown }, now = Date.now()) {
  const amount = Number(f.amount);
  if (!Number.isSafeInteger(amount) || amount <= 0) throw new ApiError(422, 'bad_amount', 'Số tiền thanh toán phải là số nguyên dương');
  const method = f.method === 'cash' ? 'cash' : f.method === 'bank_transfer' ? 'bank_transfer' : null;
  if (!method) throw new ApiError(422, 'bad_method', 'Chọn hình thức thanh toán');
  const { ledger } = await accountLedger(db, accountId, now);
  if (amount > ledger.owed) throw new ApiError(422, 'over_paid', 'Số tiền lớn hơn công nợ hiện tại');
  const day = f.paid_on ? dayRange(String(f.paid_on)) : null;
  if (f.paid_on && (!day || day.start > now)) throw new ApiError(422, 'bad_date', 'Ngày thanh toán không hợp lệ');
  const paidAt = day ? Math.min(day.end, now) : now;
  const id = crypto.randomUUID();
  await db.batch([
    db.prepare('INSERT INTO debt_payments (id, account_id, amount, method, note, staff_id, paid_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, accountId, amount, method, String(f.note ?? '').slice(0, 300) || null, actor, paidAt, now),
    db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), actor, 'debt.payment', 'customer_account', accountId, JSON.stringify({ owed: ledger.owed }), JSON.stringify({ amount, method }), now),
  ]);
}

// ───────────── Quản lý nhóm ─────────────
export interface GroupRow extends Omit<Terms, 'group_id'> { id: string; note: string | null; is_active: number; members: number; rank_min_sales: number | null }

export async function listGroups(db: D1Database): Promise<GroupRow[]> {
  const { results } = await db.prepare('SELECT g.*, (SELECT COUNT(*) FROM customer_accounts a WHERE a.group_id = g.id) AS members FROM customer_groups g ORDER BY g.is_active DESC, g.name').all<GroupRow>();
  return results;
}

const intIn = (v: unknown, min: number, max: number, label: string) => {
  const n = Number(String(v ?? '').trim() === '' ? 0 : v);
  if (!Number.isInteger(n) || n < min || n > max) throw new ApiError(422, 'bad_number', `${label} phải là số nguyên từ ${min} đến ${max}`);
  return n;
};

export async function saveGroup(db: D1Database, actor: string, id: string | null, f: Record<string, unknown>, now = Date.now()) {
  const name = String(f.name ?? '').trim();
  if (name.length < 2 || name.length > 60) throw new ApiError(422, 'bad_name', 'Tên nhóm từ 2 đến 60 ký tự');
  const discount = intIn(f.discount_percent, 0, 50, 'Chiết khấu (%)');
  const days = intIn(f.debt_days, 0, 365, 'Số ngày công nợ');
  const mode = f.debt_mode === 'monthly' ? 'monthly' : 'per_order';
  const limit = intIn(f.credit_limit, 0, 100_000_000_000, 'Hạn mức công nợ');
  const ship = String(f.free_ship_threshold ?? '').trim() === '' ? null : intIn(f.free_ship_threshold, 0, 1_000_000_000, 'Ngưỡng miễn phí ship');
  const rank = String(f.rank_min_sales ?? '').trim() === '' ? null : intIn(f.rank_min_sales, 0, 100_000_000_000, 'Ngưỡng doanh số xét hạng');
  const note = String(f.note ?? '').trim().slice(0, 300) || null;
  const active = f.is_active ? 1 : 0;
  const gid = id ?? crypto.randomUUID();
  const before = id ? await db.prepare('SELECT * FROM customer_groups WHERE id = ?').bind(id).first() : null;
  if (id && !before) throw new ApiError(404, 'not_found', 'Không tìm thấy nhóm');
  try {
    await db.batch([
      id
        ? db.prepare('UPDATE customer_groups SET name = ?, discount_percent = ?, debt_days = ?, debt_mode = ?, credit_limit = ?, free_ship_threshold = ?, note = ?, is_active = ?, rank_min_sales = ? WHERE id = ?').bind(name, discount, days, mode, limit, ship, note, active, rank, id)
        : db.prepare('INSERT INTO customer_groups (name, discount_percent, debt_days, debt_mode, credit_limit, free_ship_threshold, note, is_active, created_at, id, rank_min_sales) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(name, discount, days, mode, limit, ship, note, active, now, gid, rank),
      db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), actor, id ? 'group.update' : 'group.create', 'customer_group', gid, before ? JSON.stringify(before) : null, JSON.stringify({ name, discount, days, mode, limit, ship, active }), now),
    ]);
  } catch (e) {
    if (String(e).includes('UNIQUE')) throw new ApiError(409, 'duplicate_name', 'Đã có nhóm trùng tên');
    throw e;
  }
}

/** Gán khách vào nhóm với thời hạn; gán nhóm thì tài khoản trở thành đại lý (thấy giá đại lý). groupId rỗng = rời nhóm. */
export async function assignGroup(db: D1Database, actor: string, accountId: string, f: { group_id?: unknown; starts_on?: unknown; ends_on?: unknown }, now = Date.now()) {
  const acc = await db.prepare('SELECT id, group_id, group_starts_at, group_ends_at FROM customer_accounts WHERE id = ?').bind(accountId).first<Record<string, unknown>>();
  if (!acc) throw new ApiError(404, 'not_found', 'Không tìm thấy tài khoản');
  const gid = String(f.group_id ?? '').trim();
  let starts: number | null = null; let ends: number | null = null;
  if (gid) {
    if (!(await db.prepare('SELECT 1 AS x FROM customer_groups WHERE id = ?').bind(gid).first())) throw new ApiError(422, 'bad_group', 'Nhóm không tồn tại');
    const s = String(f.starts_on ?? '').trim(); const e = String(f.ends_on ?? '').trim();
    if (s) { const r = dayRange(s); if (!r) throw new ApiError(422, 'bad_date', 'Ngày bắt đầu không hợp lệ'); starts = r.start; }
    if (e) { const r = dayRange(e); if (!r) throw new ApiError(422, 'bad_date', 'Ngày kết thúc không hợp lệ'); ends = r.end; }
    if (starts != null && ends != null && ends < starts) throw new ApiError(422, 'bad_range', 'Ngày kết thúc phải sau hoặc cùng ngày bắt đầu');
  }
  await db.batch([
    gid
      ? db.prepare("UPDATE customer_accounts SET group_id = ?, group_starts_at = ?, group_ends_at = ?, type = 'dealer' WHERE id = ?").bind(gid, starts, ends, accountId)
      : db.prepare('UPDATE customer_accounts SET group_id = NULL, group_starts_at = NULL, group_ends_at = NULL WHERE id = ?').bind(accountId),
    db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), actor, 'account.group', 'customer_account', accountId, JSON.stringify(acc), JSON.stringify({ group_id: gid || null, starts, ends }), now),
  ]);
}
