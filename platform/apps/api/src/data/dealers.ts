import { ApiError } from '../lib/errors';
import { normEmail } from './accounts';
import { contactPhone } from './dealer-applications';
import { dayRange } from './groups';

export interface AccountRow { id: string; email: string; name: string | null; type: 'retail' | 'dealer'; company_name: string | null; tax_code: string | null; contact_name: string | null; contact_phone: string | null; address: string | null; created_at: number; last_login_at: number | null; orders: number; group_id: string | null; group_name: string | null; group_starts_at: number | null; group_ends_at: number | null }
const PAGE = 30;
const DAY = 86_400_000;

/** Bộ lọc danh sách khách; group và term (hạn nhóm) chỉ áp dụng khi đang xem đại lý. */
export interface AccountFilter { orders?: 'co' | 'chua'; joined?: '30' | '90' | '365'; group?: string; term?: 'con' | 'sap' | 'het' }
const oneOf = <T extends string>(v: string | undefined, allowed: readonly T[]) => allowed.find((x) => x === v);
export const parseAccountFilter = (get: (k: string) => string | undefined, type?: string): AccountFilter => ({
  orders: oneOf(get('don'), ['co', 'chua'] as const),
  joined: oneOf(get('tham-gia'), ['30', '90', '365'] as const),
  ...(type === 'dealer' ? { group: get('nhom')?.slice(0, 64) || undefined, term: oneOf(get('han'), ['con', 'sap', 'het'] as const) } : {}),
});

/** Danh sách tài khoản khách (đăng ký bằng email/Google) để quản trị viên đánh dấu đại lý. */
export async function listAccounts(db: D1Database, f: { q?: string; type?: string; page: number } & AccountFilter, now = Date.now()) {
  const where: string[] = []; const args: unknown[] = [];
  if (f.type === 'retail' || f.type === 'dealer') { where.push('a.type = ?'); args.push(f.type); }
  if (f.orders) where.push(`${f.orders === 'chua' ? 'NOT ' : ''}EXISTS (SELECT 1 FROM orders o WHERE lower(o.customer_email) = a.email)`);
  if (f.joined) { where.push('a.created_at >= ?'); args.push(now - Number(f.joined) * DAY); }
  if (f.type === 'dealer') {
    if (f.group === 'none') where.push('a.group_id IS NULL');
    else if (f.group) { where.push('a.group_id = ?'); args.push(f.group); }
    if (f.term === 'con') { where.push('a.group_id IS NOT NULL AND (a.group_starts_at IS NULL OR a.group_starts_at <= ?) AND (a.group_ends_at IS NULL OR a.group_ends_at >= ?)'); args.push(now, now); }
    if (f.term === 'sap') { where.push('a.group_id IS NOT NULL AND a.group_ends_at BETWEEN ? AND ?'); args.push(now, now + 30 * DAY); }
    if (f.term === 'het') { where.push('a.group_id IS NOT NULL AND a.group_ends_at < ?'); args.push(now); }
  }
  if (f.q) { const like = `%${f.q.replace(/[%_]/g, '')}%`; where.push('(a.email LIKE ? OR a.name LIKE ? OR a.company_name LIKE ? OR a.tax_code LIKE ? OR a.contact_name LIKE ? OR a.contact_phone LIKE ? OR a.address LIKE ?)'); args.push(like, like, like, like, like, like, like); }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const [rows, total] = await Promise.all([
    db.prepare(`SELECT a.id, a.email, a.name, a.type, a.company_name, a.tax_code, a.contact_name, a.contact_phone, a.address, a.created_at, a.last_login_at, a.group_id, a.group_starts_at, a.group_ends_at, (SELECT name FROM customer_groups g WHERE g.id = a.group_id) AS group_name,
        (SELECT COUNT(*) FROM orders o WHERE lower(o.customer_email) = a.email) AS orders
      FROM customer_accounts a ${w} ORDER BY a.type DESC, a.created_at DESC LIMIT ${PAGE} OFFSET ?`).bind(...args, (f.page - 1) * PAGE).all<AccountRow>(),
    db.prepare(`SELECT COUNT(*) AS n FROM customer_accounts a ${w}`).bind(...args).first<{ n: number }>(),
  ]);
  return { rows: rows.results, total: total?.n ?? 0, pages: Math.max(1, Math.ceil((total?.n ?? 0) / PAGE)) };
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
export async function setAccountType(db: D1Database, actor: string, id: string, f: { type: string; company_name?: unknown; tax_code?: unknown; group_id?: unknown; starts_on?: unknown; ends_on?: unknown } & ContactInput, now = Date.now()) {
  if (f.type !== 'dealer' && f.type !== 'retail') throw new ApiError(422, 'bad_type', 'Loại khách không hợp lệ');
  const before = await db.prepare('SELECT id, email, type, company_name, tax_code, group_id, group_starts_at, group_ends_at, contact_name, contact_phone, address FROM customer_accounts WHERE id = ?').bind(id).first<Record<string, unknown>>();
  if (!before) throw new ApiError(404, 'not_found', 'Không tìm thấy tài khoản');
  const company = String(f.company_name ?? '').trim().slice(0, 200) || null;
  const tax = String(f.tax_code ?? '').trim().replace(/\s+/g, '').slice(0, 20) || null;
  if (tax && !/^[0-9-]{10,14}$/.test(tax)) throw new ApiError(422, 'bad_tax', 'Mã số thuế gồm 10 hoặc 13 chữ số');
  // Ô nào không gửi thì giữ nguyên giá trị đã lưu.
  const contact = parseContact({ contact_name: f.contact_name ?? before.contact_name, contact_phone: f.contact_phone ?? before.contact_phone, address: f.address ?? before.address });
  // Không gửi group_id thì giữ nguyên nhóm; chuyển về khách lẻ thì bỏ nhóm.
  const group = f.group_id === undefined ? null : await parseGroup(db, f.type === 'dealer' ? f : {});
  await db.batch([
    db.prepare('UPDATE customer_accounts SET type = ?, company_name = ?, tax_code = ?, contact_name = ?, contact_phone = ?, address = ? WHERE id = ?').bind(f.type, company, tax, contact.contact_name, contact.contact_phone, contact.address, id),
    ...(group ? [db.prepare('UPDATE customer_accounts SET group_id = ?, group_starts_at = ?, group_ends_at = ? WHERE id = ?').bind(group.gid, group.starts, group.ends, id)] : []),
    db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), actor, 'account.type', 'customer_account', id, JSON.stringify(before), JSON.stringify({ type: f.type, company_name: company, tax_code: tax, ...contact, ...(group ? { group_id: group.gid, starts: group.starts, ends: group.ends } : {}) }), now),
  ]);
}
