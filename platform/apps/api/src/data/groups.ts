import { ACCOUNT_PHONE } from './contact-phone';
import { formatVnd } from '@toyoko/shared';
import { ApiError } from '../lib/errors';
import { debtCredit, debtVoidCredit } from './sales-credits';
import { DEBT_METHODS, lineId, parsePayForm, withReceipts, type Media } from './receipts';
import { DAY, dayRange, VN_OFFSET, vnDayStart, vnMonth, vnMonthStart } from '../lib/vn-time';

export interface Terms {
  group_id: string; name: string; discount_percent: number; debt_days: number; debt_mode: 'per_order' | 'monthly'; credit_limit: number; free_ship_threshold: number | null;
}

/**
 * Hạn thanh toán của một đơn đã giao.
 * - Theo từng đơn: cuối ngày thứ N kể từ ngày giao thành công (giờ VN).
 * - Theo tháng: chốt sổ cuối tháng của tháng giao hàng, hạn là cuối ngày thứ N sau ngày chốt.
 */
export function dueAt(deliveredAt: number, days: number, mode: 'per_order' | 'monthly'): number {
  if (mode === 'monthly') {
    const d = new Date(deliveredAt + VN_OFFSET);
    const nextMonth = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1) - VN_OFFSET; // 00:00 VN ngày đầu tháng sau
    return nextMonth + days * DAY - 1; // N=0: hết ngày cuối tháng
  }
  return vnDayStart(deliveredAt) + (days + 1) * DAY - 1;
}

interface DebtOrder { code: string; total: number; shipping_fee?: number; delivered_at: number; debt_days: number; debt_mode: 'per_order' | 'monthly'; invoice_no?: string | null; invoice_date?: number | null }
export interface LedgerLine extends DebtOrder { due: number; paid: number; remaining: number; overdue: boolean; statement: string }
/** credit: tiền trả dư so với các đơn đã giao, để dành trừ vào đơn sau. */
export interface Ledger { lines: LedgerLine[]; owed: number; overdue: number; paidTotal: number; nextDue: number | null; credit: number }

/**
 * Khoản trả cho đúng một đơn (`direct`, theo mã đơn) trừ vào đơn đó trước. Tiền trả công nợ tổng (`pool`) và phần dư
 * trừ dần vào đơn có hạn sớm nhất. Sau đó xác định đơn còn nợ và quá hạn.
 */
export function computeLedger(orders: DebtOrder[], pool: number, now: number, direct = new Map<string, number>()): Ledger {
  const lines = orders.map((o) => ({ ...o, due: dueAt(o.delivered_at, o.debt_days, o.debt_mode), paid: 0, remaining: o.total, overdue: false, statement: o.debt_mode === 'monthly' ? vnMonth(o.delivered_at) : '' }))
    .sort((a, b) => a.due - b.due || a.delivered_at - b.delivered_at || a.code.localeCompare(b.code));
  let left = pool; let paidTotal = pool;
  for (const l of lines) { const d = direct.get(l.code) ?? 0; l.paid = Math.min(d, l.total); left += d - l.paid; paidTotal += d; }
  for (const l of lines) { const take = Math.min(left, l.total - l.paid); l.paid += take; l.remaining = l.total - l.paid; left -= take; l.overdue = l.remaining > 0 && l.due < now; }
  const open = lines.filter((l) => l.remaining > 0);
  return { lines, owed: open.reduce((s, l) => s + l.remaining, 0), overdue: open.filter((l) => l.overdue).reduce((s, l) => s + l.remaining, 0), paidTotal, nextDue: open.filter((l) => !l.overdue)[0]?.due ?? null, credit: left };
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
      COALESCE((SELECT SUM(total) FROM orders WHERE on_credit = 1 AND test_at IS NULL AND lower(customer_email) = ?1 AND status NOT IN ('cancelled','returned')), 0)
      - COALESCE((SELECT SUM(p.amount) FROM debt_payments p JOIN customer_accounts a ON a.id = p.account_id WHERE a.email = ?1 AND p.voided_at IS NULL), 0) AS n`).bind(email).first<{ n: number }>();
  return Math.max(r?.n ?? 0, 0);
}

export async function accountLedger(db: D1Database, accountId: string, now = Date.now()) {
  const acc = await db.prepare(`SELECT a.id, a.email, a.name, a.company_name, ${ACCOUNT_PHONE} AS zalo_phone FROM customer_accounts a WHERE a.id = ?`).bind(accountId).first<{ id: string; email: string; name: string | null; company_name: string | null; zalo_phone: string | null }>();
  if (!acc) throw new ApiError(404, 'not_found', 'Không tìm thấy tài khoản');
  const [orders, pays] = await Promise.all([
    db.prepare("SELECT code, status, total, shipping_fee, delivered_at, debt_days, debt_mode, invoice_no, invoice_date FROM orders WHERE on_credit = 1 AND test_at IS NULL AND lower(customer_email) = ? AND status NOT IN ('cancelled','returned') ORDER BY created_at").bind(acc.email).all<DebtOrder & { status: string }>(),
    db.prepare(`SELECT p.id, p.amount, p.method, p.reference, p.note, p.receipt_key IS NOT NULL AS has_receipt, p.paid_at, p.voided_at, o.code AS order_code, s.name AS staff_name
      FROM debt_payments p LEFT JOIN orders o ON o.id = p.order_id LEFT JOIN staff s ON s.id = p.staff_id WHERE p.account_id = ? ORDER BY p.paid_at DESC, p.created_at DESC, p.rowid`).bind(accountId).all<DebtPayment>(),
  ]);
  const delivered = orders.results.filter((o) => ['delivered', 'completed'].includes(o.status) && o.delivered_at != null);
  const live = new Set(orders.results.map((o) => o.code));
  // Trả theo đơn mà đơn đã huỷ hoặc hoàn hàng thì tiền chuyển về công nợ tổng
  const split = (list: PaidPart[]) => {
    const direct = new Map<string, number>(); let pool = 0;
    for (const p of list) {
      if (p.voided_at) continue;
      if (p.order_code && live.has(p.order_code)) direct.set(p.order_code, (direct.get(p.order_code) ?? 0) + p.amount); else pool += p.amount;
    }
    return { direct, pool };
  };
  const { direct, pool } = split(pays.results);
  /** Đơn ghi nợ chưa giao: chưa tính vào công nợ, nhưng đại lý có thể trả trước theo đơn. */
  const waiting = orders.results.filter((o) => !delivered.includes(o)).map((o) => { const paid = direct.get(o.code) ?? 0; return { code: o.code, total: o.total, paid, remaining: Math.max(0, o.total - paid) }; });
  /** Phần tiền hàng (không gồm phí ship, coi là thu sau cùng) trong các khoản trả `list`: doanh thu tính cho sale. */
  const goodsIn = (list: PaidPart[]) => {
    const s = split(list); const l = computeLedger(delivered, s.pool, now, s.direct);
    return l.credit + l.lines.reduce((n, x) => n + Math.min(x.paid, x.total - (x.shipping_fee ?? 0)), 0)
      + orders.results.filter((o) => !delivered.includes(o)).reduce((n, o) => n + Math.min(s.direct.get(o.code) ?? 0, o.total - (o.shipping_fee ?? 0)), 0);
  };
  return { account: acc, goodsIn, ledger: computeLedger(delivered, pool, now, direct), waiting, payments: pays.results, committed: await outstandingFor(db, acc.email) };
}

type PaidPart = Pick<DebtPayment, 'amount' | 'order_code' | 'voided_at'>;
interface DebtPayment { id: string; amount: number; method: string; reference: string | null; note: string | null; has_receipt: number; paid_at: number; voided_at: number | null; order_code: string | null; staff_name: string | null }

/**
 * Đơn ghi công nợ tự thành "đã thanh toán" khi tiền trả theo đơn cộng phần trừ từ công nợ tổng đủ giá trị đơn, và trở lại
 * "chưa thanh toán" nếu khoản thu bị huỷ. Gọi sau mỗi thay đổi về tiền hoặc trạng thái giao của đơn công nợ.
 */
async function syncCreditStatus(db: D1Database, accountId: string, now = Date.now()): Promise<void> {
  const { ledger, waiting } = await accountLedger(db, accountId, now);
  const lines = [...ledger.lines, ...waiting];
  if (!lines.length) return;
  const set = (want: 'paid' | 'unpaid', from: 'paid' | 'unpaid') => db.prepare(`UPDATE orders SET payment_status = '${want}', updated_at = ? WHERE on_credit = 1 AND payment_status = '${from}' AND code IN (SELECT value FROM json_each(?))`)
    .bind(now, JSON.stringify(lines.filter((l) => (l.remaining <= 0) === (want === 'paid')).map((l) => l.code)));
  await db.batch([set('paid', 'unpaid'), set('unpaid', 'paid')]);
}
/** Như syncCreditStatus, tìm đại lý từ đơn; đơn thường thì bỏ qua. */
export async function syncCreditOrder(db: D1Database, orderId: string, now = Date.now()): Promise<void> {
  const a = await db.prepare('SELECT a.id FROM orders o JOIN customer_accounts a ON a.email = lower(o.customer_email) WHERE o.id = ? AND o.on_credit = 1').bind(orderId).first<{ id: string }>();
  if (a) await syncCreditStatus(db, a.id, now);
}

/** Tình hình thu tiền của một đơn ghi công nợ; null nếu không còn tài khoản đại lý. */
export async function creditOrderState(db: D1Database, o: { code: string; customer_email: string | null }) {
  const acc = await db.prepare('SELECT id FROM customer_accounts WHERE email = lower(?)').bind(o.customer_email ?? '').first<{ id: string }>();
  if (!acc) return null;
  const { ledger, waiting, payments } = await accountLedger(db, acc.id);
  const line = ledger.lines.find((l) => l.code === o.code) ?? waiting.find((w) => w.code === o.code);
  return { accountId: acc.id, paid: line?.paid ?? 0, remaining: line?.remaining ?? 0, payments: payments.filter((p) => p.order_code === o.code) };
}

const DUE_SOON_DAYS = 7;
/** Danh sách khách đang có công nợ (đã giao, chưa trả đủ), sắp theo số tiền quá hạn. */
export async function debtSummary(db: D1Database, now = Date.now()) {
  const { results } = await db.prepare(`SELECT DISTINCT a.id FROM customer_accounts a JOIN orders o ON lower(o.customer_email) = a.email WHERE o.on_credit = 1`).all<{ id: string }>();
  const rows = [];
  for (const { id } of results) { const l = await accountLedger(db, id, now); if (l.ledger.owed <= 0) continue;
    const dueSoon = l.ledger.lines.filter((x) => !x.overdue && x.remaining > 0 && x.due < now + DUE_SOON_DAYS * 86_400_000).reduce((s, x) => s + x.remaining, 0);
    rows.push({ ...l.account, owed: l.ledger.owed, overdue: l.ledger.overdue, nextDue: l.ledger.nextDue, overdueSince: l.ledger.lines.find((x) => x.overdue)?.due ?? null, dueSoon,
      committed: l.committed, limit: (await activeTerms(db, id, now))?.credit_limit ?? 0 }); }
  return rows.sort((a, b) => b.overdue - a.overdue || b.owed - a.owed);
}

/** Tiền đã thu nợ từ đầu tháng (giờ Việt Nam) và vài khoản thu mới nhất, không tính khoản đã huỷ. */
export async function debtCollections(db: D1Database, now = Date.now()) {
  const [month, recent] = await Promise.all([
    db.prepare('SELECT COUNT(*) AS count, COALESCE(SUM(amount), 0) AS total FROM debt_payments WHERE voided_at IS NULL AND paid_at >= ?').bind(vnMonthStart(now)).first<{ count: number; total: number }>(),
    db.prepare(`SELECT p.id, p.amount, p.method, p.reference, p.paid_at, a.id AS account_id, a.email, a.name, a.company_name, s.name AS staff_name
      FROM debt_payments p JOIN customer_accounts a ON a.id = p.account_id LEFT JOIN staff s ON s.id = p.staff_id
      WHERE p.voided_at IS NULL ORDER BY p.paid_at DESC, p.created_at DESC LIMIT 5`).all<{ id: string; amount: number; method: string; reference: string | null; paid_at: number; account_id: string; email: string; name: string | null; company_name: string | null; staff_name: string | null }>(),
  ]);
  return { month: month!, recent: recent.results };
}

/** Đơn ghi nợ đã đặt nhưng chưa giao: chưa tính vào công nợ phải thu. Trừ phần đại lý đã trả trước cho đúng đơn đó. */
export async function undeliveredCredit(db: D1Database) {
  return (await db.prepare(`SELECT COUNT(*) AS orders, COALESCE(SUM(due), 0) AS total FROM (
      SELECT o.total - COALESCE((SELECT SUM(amount) FROM debt_payments p WHERE p.order_id = o.id AND p.voided_at IS NULL), 0) AS due
      FROM orders o WHERE o.on_credit = 1 AND o.test_at IS NULL AND o.status NOT IN ('delivered','completed','cancelled','returned')) WHERE due > 0`).first<{ orders: number; total: number }>())!;
}

/** Ghi nhận đại lý trả nợ: trả cho một đơn (`order_code`) hoặc trả vào công nợ tổng, cộng dồn qua nhiều lần. */
export async function recordDebtPayment(db: D1Database, actor: string, accountId: string, f: Record<string, unknown>, media?: Media, now = Date.now()) {
  const p = await parsePayForm(f, DEBT_METHODS, now);
  const { ledger, waiting, payments, goodsIn } = await accountLedger(db, accountId, now);
  const first = lineId(p.requestId, 0);
  if (payments.some((x) => x.id === first)) return; // bấm hai lần
  const code = String(f.order_code ?? '').trim().toUpperCase() || null;
  const target = code ? ledger.lines.find((l) => l.code === code) ?? waiting.find((w) => w.code === code) : null;
  if (code && !target) throw new ApiError(422, 'bad_order', 'Không tìm thấy đơn ghi nợ này của khách');
  const max = target ? target.remaining : ledger.owed;
  if (p.total > max) throw new ApiError(422, 'over_paid', target ? `Đơn ${code} chỉ còn nợ ${formatVnd(max)}` : `Số tiền lớn hơn công nợ hiện tại ${formatVnd(max)}`);
  const dup = p.lines.find((l) => l.reference && payments.some((x) => !x.voided_at && x.order_code === code && x.method === l.method && x.reference?.toUpperCase() === l.reference!.toUpperCase()));
  if (dup) throw new ApiError(409, 'dup_reference', `Mã tham chiếu ${dup.reference} đã được ghi nhận`);
  const seen = payments.reduce((s, x) => s + (x.voided_at ? 0 : x.amount), 0);
  const ok = await withReceipts(media, p.lines, async (keys) => {
    const [ins] = await db.batch([
      // Tổng đã trả phải còn đúng như lúc kiểm tra: hai người ghi cùng lúc thì người sau phải tải lại
      ...p.lines.map((l, i) => db.prepare(`INSERT INTO debt_payments (id, account_id, order_id, amount, method, reference, note, receipt_key, staff_id, paid_at, created_at)
        SELECT ?1, ?2, (SELECT id FROM orders WHERE code = ?3), ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11
        WHERE ${i === 0 ? 'COALESCE((SELECT SUM(amount) FROM debt_payments WHERE account_id = ?2 AND voided_at IS NULL), 0) = ?12' : 'EXISTS (SELECT 1 FROM debt_payments WHERE id = ?12)'}`)
        .bind(lineId(p.requestId, i), accountId, code, l.amount, l.method, l.reference, p.note, keys[i] ?? null, actor, p.paidAt, now, i === 0 ? seen : first)),
      db.prepare("INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) SELECT ?, ?, 'debt.payment', 'customer_account', ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM debt_payments WHERE id = ?)")
        .bind(crypto.randomUUID(), actor, accountId, JSON.stringify({ owed: ledger.owed }), JSON.stringify({ amount: p.total, order: code, note: p.note, lines: p.lines.map((l, i) => ({ method: l.method, amount: l.amount, reference: l.reference, receipt: keys[i] ?? null })) }), now, first),
      debtCredit(db, { accountId, paymentId: first, code, amount: goodsIn([...payments, { amount: p.total, order_code: code, voided_at: null }]) - goodsIn(payments), full: p.total === max }, now),
    ]);
    return ins!.meta.changes === 1;
  });
  if (!ok) throw new ApiError(409, 'debt_changed', 'Công nợ vừa có ghi nhận khác, vui lòng tải lại trang');
  await syncCreditStatus(db, accountId, now);
}

/** Huỷ một khoản trả nợ ghi nhầm: vẫn giữ trong lịch sử nhưng không trừ công nợ nữa. */
export async function voidDebtPayment(db: D1Database, actor: string, accountId: string, paymentId: string, now = Date.now()) {
  const { payments, goodsIn } = await accountLedger(db, accountId, now);
  const [upd] = await db.batch([
    db.prepare('UPDATE debt_payments SET voided_at = ? WHERE id = ? AND account_id = ? AND voided_at IS NULL').bind(now, paymentId, accountId),
    db.prepare("INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, created_at) SELECT ?, ?, 'debt.payment_void', 'customer_account', ?, ?, ? WHERE changes() = 1").bind(crypto.randomUUID(), actor, accountId, JSON.stringify({ payment: paymentId }), now),
    debtVoidCredit(db, { accountId, paymentId, amount: goodsIn(payments.filter((p) => p.id !== paymentId)) - goodsIn(payments) }, now),
  ]);
  if (upd!.meta.changes !== 1) throw new ApiError(409, 'not_found', 'Khoản này đã được huỷ trước đó');
  await syncCreditStatus(db, accountId, now);
}

// ───────────── Quản lý nhóm ─────────────
export interface GroupRow extends Omit<Terms, 'group_id'> { id: string; note: string | null; is_active: number; members: number; rank_min_sales: number | null }

export async function listGroups(db: D1Database): Promise<GroupRow[]> {
  const { results } = await db.prepare('SELECT g.*, (SELECT COUNT(*) FROM customer_accounts a WHERE a.group_id = g.id) AS members FROM customer_groups g ORDER BY g.is_active DESC, g.name').all<GroupRow>();
  return results;
}

const intIn = (v: unknown, min: number, max: number, label: string) => {
  // Ô tiền gửi lên dạng "50.000.000"; chỉ bỏ dấu chấm khi đúng nhóm ba số để "7.5" không thành 75
  const s = String(v ?? '').trim();
  const n = Number(/^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s);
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

/** Xoá nhóm tạo nhầm. Đơn cũ đã chốt tên và điều khoản nhóm vào đơn nên không bị ảnh hưởng. */
export async function deleteGroup(db: D1Database, actor: string, id: string, now = Date.now()) {
  const before = await db.prepare('SELECT * FROM customer_groups WHERE id = ?').bind(id).first();
  if (!before) throw new ApiError(404, 'not_found', 'Không tìm thấy nhóm');
  const inUse = () => new ApiError(409, 'in_use', 'Nhóm đang có đại lý. Hãy chuyển các đại lý sang nhóm khác trước khi xoá');
  if (await db.prepare('SELECT 1 AS x FROM customer_accounts WHERE group_id = ? LIMIT 1').bind(id).first()) throw inUse();
  try {
    await db.batch([
      db.prepare('DELETE FROM customer_groups WHERE id = ?').bind(id),
      db.prepare("INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, created_at) VALUES (?, ?, 'group.delete', 'customer_group', ?, ?, ?)").bind(crypto.randomUUID(), actor, id, JSON.stringify(before), now),
    ]);
  } catch (e) { if (String(e).includes('FOREIGN KEY')) throw inUse(); throw e; }
}
