import { ApiError } from '../lib/errors';

export interface AccountRow { id: string; email: string; name: string | null; type: 'retail' | 'dealer'; company_name: string | null; tax_code: string | null; created_at: number; last_login_at: number | null; orders: number; group_id: string | null; group_name: string | null; group_starts_at: number | null; group_ends_at: number | null }
const PAGE = 30;

/** Danh sách tài khoản khách (đăng ký bằng email/Google) để quản trị viên đánh dấu đại lý. */
export async function listAccounts(db: D1Database, f: { q?: string; type?: string; page: number }) {
  const where: string[] = []; const args: unknown[] = [];
  if (f.type === 'retail' || f.type === 'dealer') { where.push('a.type = ?'); args.push(f.type); }
  if (f.q) { const like = `%${f.q.replace(/[%_]/g, '')}%`; where.push('(a.email LIKE ? OR a.name LIKE ? OR a.company_name LIKE ? OR a.tax_code LIKE ?)'); args.push(like, like, like, like); }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const [rows, total] = await Promise.all([
    db.prepare(`SELECT a.id, a.email, a.name, a.type, a.company_name, a.tax_code, a.created_at, a.last_login_at, a.group_id, a.group_starts_at, a.group_ends_at, (SELECT name FROM customer_groups g WHERE g.id = a.group_id) AS group_name,
        (SELECT COUNT(*) FROM orders o WHERE lower(o.customer_email) = a.email) AS orders
      FROM customer_accounts a ${w} ORDER BY a.type DESC, a.created_at DESC LIMIT ${PAGE} OFFSET ?`).bind(...args, (f.page - 1) * PAGE).all<AccountRow>(),
    db.prepare(`SELECT COUNT(*) AS n FROM customer_accounts a ${w}`).bind(...args).first<{ n: number }>(),
  ]);
  return { rows: rows.results, total: total?.n ?? 0, pages: Math.max(1, Math.ceil((total?.n ?? 0) / PAGE)) };
}

/** Đánh dấu hoặc bỏ đánh dấu đại lý. Thu hồi phiên cũ không cần: loại khách được đọc lại ở mỗi lần đặt hàng. */
export async function setAccountType(db: D1Database, actor: string, id: string, f: { type: string; company_name?: unknown; tax_code?: unknown }, now = Date.now()) {
  if (f.type !== 'dealer' && f.type !== 'retail') throw new ApiError(422, 'bad_type', 'Loại khách không hợp lệ');
  const before = await db.prepare('SELECT id, email, type, company_name, tax_code FROM customer_accounts WHERE id = ?').bind(id).first<Record<string, unknown>>();
  if (!before) throw new ApiError(404, 'not_found', 'Không tìm thấy tài khoản');
  const company = String(f.company_name ?? '').trim().slice(0, 200) || null;
  const tax = String(f.tax_code ?? '').trim().replace(/\s+/g, '').slice(0, 20) || null;
  if (tax && !/^[0-9-]{10,14}$/.test(tax)) throw new ApiError(422, 'bad_tax', 'Mã số thuế gồm 10 hoặc 13 chữ số');
  await db.batch([
    db.prepare('UPDATE customer_accounts SET type = ?, company_name = ?, tax_code = ? WHERE id = ?').bind(f.type, company, tax, id),
    db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), actor, 'account.type', 'customer_account', id, JSON.stringify(before), JSON.stringify({ type: f.type, company_name: company, tax_code: tax }), now),
  ]);
}
