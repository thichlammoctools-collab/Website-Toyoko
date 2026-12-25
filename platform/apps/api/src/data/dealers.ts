import { limitSql, whole } from './list-filter';
import { ACCOUNT_PHONE } from './contact-phone';
import { ApiError } from '../lib/errors';
import { normEmail } from './accounts';
import { contactPhone } from './dealer-applications';
import { DAY, dayRange } from '../lib/vn-time';

export interface AccountRow { zalo_phone?: string | null; id: string; email: string; name: string | null; type: 'retail' | 'dealer'; company_name: string | null; tax_code: string | null; contact_name: string | null; contact_phone: string | null; address: string | null; created_at: number; last_login_at: number | null; orders: number; group_id: string | null; group_name: string | null; group_starts_at: number | null; group_ends_at: number | null }
const PAGE = 30;

/** Bộ lọc danh sách khách lẻ. Bộ lọc của đại lý nằm ở dealer-stats.ts. */
export interface AccountFilter { orders?: 'co' | 'chua'; joined?: '30' | '90' | '365' }
export const oneOf = <T extends string>(v: string | undefined, allowed: readonly T[]) => allowed.find((x) => x === v);
export const parseAccountFilter = (get: (k: string) => string | undefined): AccountFilter => ({
  orders: oneOf(get('don'), ['co', 'chua'] as const),
  joined: oneOf(get('tham-gia'), ['30', '90', '365'] as const),
});

/** Danh sách tài khoản khách (đăng ký bằng email/Google) để quản trị viên đánh dấu đại lý. */
export async function listAccounts(db: D1Database, f: { q?: string; type?: string; page: number; all?: boolean } & AccountFilter, now = Date.now()) {
  const where: string[] = []; const args: unknown[] = [];
  if (f.type === 'retail' || f.type === 'dealer') { where.push('a.type = ?'); args.push(f.type); }
  if (f.orders) where.push(`${f.orders === 'chua' ? 'NOT ' : ''}EXISTS (SELECT 1 FROM orders o WHERE lower(o.customer_email) = a.email)`);
  if (f.joined) { where.push('a.created_at >= ?'); args.push(now - Number(f.joined) * DAY); }
  if (f.q) { const like = `%${f.q.replace(/[%_]/g, '')}%`; where.push('(a.email LIKE ? OR a.name LIKE ? OR a.company_name LIKE ? OR a.tax_code LIKE ? OR a.contact_name LIKE ? OR a.contact_phone LIKE ? OR a.address LIKE ?)'); args.push(like, like, like, like, like, like, like); }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const [rows, total] = await Promise.all([
    db.prepare(`SELECT a.id, a.email, a.name, a.type, a.company_name, a.tax_code, a.contact_name, a.contact_phone, a.address, a.created_at, a.last_login_at, a.group_id, a.group_starts_at, a.group_ends_at, (SELECT name FROM customer_groups g WHERE g.id = a.group_id) AS group_name,
        (SELECT COUNT(*) FROM orders o WHERE lower(o.customer_email) = a.email) AS orders, ${ACCOUNT_PHONE} AS zalo_phone
      FROM customer_accounts a ${w} ORDER BY a.type DESC, a.created_at DESC ${limitSql(f, PAGE)}`).bind(...args).all<AccountRow>(),
    db.prepare(`SELECT COUNT(*) AS n FROM customer_accounts a ${w}`).bind(...args).first<{ n: number }>(),
  ]);
  return { rows: f.all ? whole(rows.results) : rows.results, total: total?.n ?? 0, pages: Math.max(1, Math.ceil((total?.n ?? 0) / PAGE)) };
}

/** Tạo tài khoản khách lẻ hoặc đại lý từ trang quản trị. Khi khách đăng nhập bằng email/Google trùng email này sẽ giữ nguyên loại và nhóm. */
interface ContactInput { contact_name?: unknown; contact_phone?: unknown; address?: unknown }
/** Người liên hệ và địa chỉ. Số điện thoại nhận cả di động và máy bàn. */
function parseContact(f: ContactInput) {
  const rawPhone = String(f.contact_phone ?? '').trim();
  const phone = rawPhone ? contactPhone(rawPhone) : null;
  if (rawPhone && !phone) throw new ApiError(422, 'bad_phone', 'Số điện thoại người liên hệ không hợp lệ');
  return {
    contact_name: String(f.contact_name ?? '').trim().slice(0, 120) || null,
    contact_phone: phone,
    address: String(f.address ?? '').trim().slice(0, 300) || null,
  };
}

async function parseGroup(db: D1Database, f: { group_id?: unknown; starts_on?: unknown; ends_on?: unknown }) {
  const gid = String(f.group_id ?? '').trim() || null;
  let starts: number | null = null;
  let ends: number | null = null;
  if (gid) {
    if (!(await db.prepare('SELECT 1 AS x FROM customer_groups WHERE id = ?').bind(gid).first())) throw new ApiError(422, 'bad_group', 'Nhóm không tồn tại');
    const s = String(f.starts_on ?? '').trim();
    const e = String(f.ends_on ?? '').trim();
    if (s) { const r = dayRange(s); if (!r) throw new ApiError(422, 'bad_date', 'Ngày bắt đầu không hợp lệ'); starts = r.start; }
    if (e) { const r = dayRange(e); if (!r) throw new ApiError(422, 'bad_date', 'Ngày kết thúc không hợp lệ'); ends = r.end; }
    if (starts != null && ends != null && ends < starts) throw new ApiError(422, 'bad_range', 'Ngày kết thúc phải sau hoặc cùng ngày bắt đầu');
  }
  return { gid, starts, ends };
}

export async function createAccount(
  db: D1Database,
  actor: string,
  f: { email?: unknown; name?: unknown; type?: unknown; company_name?: unknown; tax_code?: unknown; group_id?: unknown; starts_on?: unknown; ends_on?: unknown } & ContactInput,
  now = Date.now(),
): Promise<{ id: string; email: string; type: 'retail' | 'dealer' }> {
  const email = normEmail(String(f.email ?? ''));
  const rawType = String(f.type ?? 'retail').trim() || 'retail';
  if (rawType !== 'retail' && rawType !== 'dealer') throw new ApiError(422, 'bad_type', 'Loại khách không hợp lệ');
  const name = String(f.name ?? '').trim().slice(0, 120) || null;
  const company = String(f.company_name ?? '').trim().slice(0, 200) || null;
  const tax = String(f.tax_code ?? '').trim().replace(/\s+/g, '').slice(0, 20) || null;
  if (tax && !/^[0-9-]{10,14}$/.test(tax)) throw new ApiError(422, 'bad_tax', 'Mã số thuế gồm 10 hoặc 13 chữ số');

  const contact = parseContact(f);

  // Nhóm giá chỉ dành cho đại lý: chọn rõ "Khách lẻ" thì bỏ qua nhóm, không chọn loại mà có nhóm thì là đại lý.
  const { gid, starts, ends } = await parseGroup(db, f.type === 'retail' ? {} : f);
  const type = gid ? 'dealer' : rawType;

  const id = crypto.randomUUID();
  try {
    await db.batch([
      db.prepare('INSERT INTO customer_accounts (id, email, name, type, company_name, tax_code, group_id, group_starts_at, group_ends_at, contact_name, contact_phone, address, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, email, name, type, company, tax, gid, starts, ends, contact.contact_name, contact.contact_phone, contact.address, now),
      db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), actor, 'account.create', 'customer_account', id, null, JSON.stringify({ email, name, type, company_name: company, tax_code: tax, group_id: gid, starts, ends, ...contact }), now),
    ]);
  } catch (e) {
    if (String(e).includes('UNIQUE')) throw new ApiError(409, 'duplicate_email', 'Email này đã tồn tại');
    throw e;
  }
  return { id, email, type };
}

/** Đánh dấu hoặc bỏ đánh dấu đại lý. Thu hồi phiên cũ không cần: loại khách được đọc lại ở mỗi lần đặt hàng. */
export async function setAccountType(db: D1Database, actor: string, id: string, f: { type: string; email?: unknown; name?: unknown; company_name?: unknown; tax_code?: unknown; group_id?: unknown; starts_on?: unknown; ends_on?: unknown } & ContactInput, now = Date.now()) {
  if (f.type !== 'dealer' && f.type !== 'retail') throw new ApiError(422, 'bad_type', 'Loại khách không hợp lệ');
  const before = await db.prepare('SELECT id, email, name, last_login_at, type, company_name, tax_code, group_id, group_starts_at, group_ends_at, contact_name, contact_phone, address, (SELECT name FROM staff WHERE staff.id = sales_staff_id) AS sale FROM customer_accounts WHERE id = ?').bind(id).first<Record<string, unknown>>();
  if (!before) throw new ApiError(404, 'not_found', 'Không tìm thấy tài khoản');
  const company = String(f.company_name ?? before.company_name ?? '').trim().slice(0, 200) || null;
  const tax = String(f.tax_code ?? before.tax_code ?? '').trim().replace(/\s+/g, '').slice(0, 20) || null;
  if (tax && !/^[0-9-]{10,14}$/.test(tax)) throw new ApiError(422, 'bad_tax', 'Mã số thuế gồm 10 hoặc 13 chữ số');
  const name = f.name === undefined ? (before.name as string | null) : String(f.name).trim().slice(0, 120) || null;
  const email = await changedEmail(db, before as { id: string; email: string; last_login_at: number | null }, f.email);
  // Ô nào không gửi thì giữ nguyên giá trị đã lưu.
  const contact = parseContact({ contact_name: f.contact_name ?? before.contact_name, contact_phone: f.contact_phone ?? before.contact_phone, address: f.address ?? before.address });
  // Không gửi group_id thì giữ nguyên nhóm; chuyển về khách lẻ thì bỏ nhóm.
  const group = f.group_id === undefined ? null : await parseGroup(db, f.type === 'dealer' ? f : {});
  const { last_login_at: _seen, ...old } = before;
  const stmts = [
    db.prepare('UPDATE customer_accounts SET type = ?, email = ?, name = ?, company_name = ?, tax_code = ?, contact_name = ?, contact_phone = ?, address = ? WHERE id = ?').bind(f.type, email, name, company, tax, contact.contact_name, contact.contact_phone, contact.address, id),
    // Khách lẻ không có sale riêng: cả kênh do một người phụ trách.
    ...(f.type === 'retail' ? [db.prepare('UPDATE customer_accounts SET sales_staff_id = NULL, sales_assigned_at = NULL WHERE id = ?').bind(id)] : []),
    ...(group ? [db.prepare('UPDATE customer_accounts SET group_id = ?, group_starts_at = ?, group_ends_at = ? WHERE id = ?').bind(group.gid, group.starts, group.ends, id)] : []),
    db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), actor, 'account.type', 'customer_account', id, JSON.stringify(old), JSON.stringify({ type: f.type, email, name, company_name: company, tax_code: tax, ...contact, ...(f.type === 'retail' && before.sale ? { sale: null } : {}), ...(group ? { group_id: group.gid, starts: group.starts, ends: group.ends } : {}) }), now),
  ];
  try { await db.batch(stmts); }
  catch (e) { if (String(e).includes('UNIQUE')) throw new ApiError(409, 'duplicate_email', 'Email này đã tồn tại'); throw e; }
}

/** Đơn của tài khoản được nối bằng email, và khách đăng nhập bằng email: chỉ sửa được khi chưa có đơn và chưa đăng nhập lần nào. */
async function changedEmail(db: D1Database, a: { id: string; email: string; last_login_at: number | null }, raw: unknown): Promise<string> {
  if (raw === undefined) return a.email;
  const email = normEmail(String(raw));
  if (email === a.email) return email;
  if (a.last_login_at || (await accountInUse(db, a))) throw new ApiError(422, 'email_locked', 'Không đổi được email vì khách đã đăng nhập hoặc đã có đơn hàng, bảo hành theo email này');
  return email;
}

/** Tài khoản đã gắn với đơn hàng, công nợ hoặc bảo hành thì phải giữ lại để đối chiếu. */
async function accountInUse(db: D1Database, a: { id: string; email: string }): Promise<boolean> {
  const r = await db.prepare(`SELECT EXISTS (SELECT 1 FROM orders WHERE account_id = ?1 OR lower(customer_email) = ?2)
      OR EXISTS (SELECT 1 FROM debt_payments WHERE account_id = ?1) OR EXISTS (SELECT 1 FROM sales_credits WHERE account_id = ?1)
      OR EXISTS (SELECT 1 FROM warranties WHERE dealer_id = ?1) OR EXISTS (SELECT 1 FROM warranty_requests WHERE account_id = ?1)
      OR EXISTS (SELECT 1 FROM account_warranties WHERE account_id = ?1) AS used`).bind(a.id, a.email).first<{ used: number }>();
  return !!r!.used;
}

/** Xoá hẳn tài khoản tạo nhầm hoặc tạo thử, kèm phiên đăng nhập. `type` là trang đang đứng, để trang Khách hàng không xoá nhầm đại lý. */
export async function deleteAccount(db: D1Database, actor: string, id: string, type: 'retail' | 'dealer', now = Date.now()) {
  const before = await db.prepare('SELECT id, email, name, type, company_name, tax_code, contact_name, contact_phone, address, group_id FROM customer_accounts WHERE id = ? AND type = ?').bind(id, type).first<{ id: string; email: string }>();
  if (!before) throw new ApiError(404, 'not_found', 'Không tìm thấy tài khoản');
  const inUse = () => new ApiError(409, 'in_use', 'Không xoá được vì tài khoản đã có đơn hàng, công nợ hoặc bảo hành');
  if (await accountInUse(db, before)) throw inUse();
  try {
    await db.batch([
      db.prepare("DELETE FROM sessions WHERE subject_type = 'customer' AND subject_id = ?").bind(id),
      db.prepare('DELETE FROM email_otps WHERE email = ?').bind(before.email),
      db.prepare('UPDATE dealer_applications SET account_id = NULL WHERE account_id = ?').bind(id),
      db.prepare('DELETE FROM customer_accounts WHERE id = ?').bind(id),
      db.prepare("INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, created_at) VALUES (?, ?, 'account.delete', 'customer_account', ?, ?, ?)").bind(crypto.randomUUID(), actor, id, JSON.stringify(before), now),
    ]);
  } catch (e) { if (String(e).includes('FOREIGN KEY')) throw inUse(); throw e; }
}
