import { ApiError } from '../lib/errors';
import { createAccount, setAccountType } from './dealers';

export type ApplicationStatus = 'new' | 'contacted' | 'approved' | 'rejected';
export interface ApplicationRow { id: string; name: string; phone: string; email: string | null; company_name: string | null; province: string | null; note: string | null; status: ApplicationStatus; reject_reason: string | null; handled_at: number | null; created_at: number }

export async function listApplications(db: D1Database): Promise<ApplicationRow[]> {
  return (await db.prepare('SELECT id, name, phone, email, company_name, province, note, status, reject_reason, handled_at, created_at FROM dealer_applications ORDER BY created_at DESC LIMIT 500').all<ApplicationRow>()).results;
}

async function openApplication(db: D1Database, id: string) {
  const a = await db.prepare('SELECT status FROM dealer_applications WHERE id = ?').bind(id).first<{ status: ApplicationStatus }>();
  if (!a) throw new ApiError(404, 'not_found', 'Không tìm thấy đăng ký');
  if (a.status === 'approved' || a.status === 'rejected') throw new ApiError(409, 'handled', 'Đăng ký này đã được xử lý');
}

/** Ghi trạng thái mới, kèm nhật ký. Chỉ đổi được đăng ký còn đang mở. */
async function setStatus(db: D1Database, actor: string, id: string, status: ApplicationStatus, extra: { reason?: string; accountId?: string }, now: number) {
  await db.batch([
    db.prepare("UPDATE dealer_applications SET status = ?, reject_reason = ?, account_id = ?, handled_by = ?, handled_at = ? WHERE id = ? AND status IN ('new','contacted')")
      .bind(status, extra.reason ?? null, extra.accountId ?? null, actor, now, id),
    db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), actor, `dealer_application.${status}`, 'dealer_application', id, null, JSON.stringify(extra), now),
  ]);
}

export async function markContacted(db: D1Database, actor: string, id: string, now = Date.now()) {
  await openApplication(db, id);
  await setStatus(db, actor, id, 'contacted', {}, now);
}

export async function rejectApplication(db: D1Database, actor: string, id: string, reason: unknown, now = Date.now()) {
  const why = String(reason ?? '').trim().slice(0, 300);
  if (why.length < 3) throw new ApiError(422, 'bad_reason', 'Vui lòng ghi lý do từ chối');
  await openApplication(db, id);
  await setStatus(db, actor, id, 'rejected', { reason: why }, now);
}

/** Duyệt: email mới thì tạo tài khoản đại lý, email đang là khách lẻ thì chuyển thành đại lý. */
export async function approveApplication(db: D1Database, actor: string, id: string, f: Record<string, unknown>, now = Date.now()) {
  await openApplication(db, id);
  const email = String(f.email ?? '').trim().toLowerCase();
  const old = await db.prepare('SELECT id, type FROM customer_accounts WHERE email = ?').bind(email).first<{ id: string; type: string }>();
  if (old?.type === 'dealer') throw new ApiError(409, 'duplicate_email', 'Email này đã là đại lý');
  const opt = (k: string) => String(f[k] ?? '').trim() || undefined; // ô để trống thì giữ thông tin đang có
  let accountId: string;
  if (old) {
    await setAccountType(db, actor, old.id, { type: 'dealer', company_name: opt('company_name'), tax_code: opt('tax_code'), contact_name: opt('contact_name'), contact_phone: opt('contact_phone'), address: opt('address'), group_id: opt('group_id') }, now);
    accountId = old.id;
  } else {
    accountId = (await createAccount(db, actor, { ...f, name: f.contact_name, type: 'dealer' }, now)).id;
  }
  await setStatus(db, actor, id, 'approved', { accountId }, now);
}
