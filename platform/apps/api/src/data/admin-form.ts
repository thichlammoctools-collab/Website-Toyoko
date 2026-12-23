import { ApiError } from '../lib/errors';

/** Dùng chung cho dữ liệu quản trị: ghi nhật ký, tìm kiếm, phân trang và đọc số từ biểu mẫu. */
export async function audit(db: D1Database, actor: string, action: string, type: string, id: string, before: unknown, after: unknown, now: number) {
  await db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), actor, action, type, id, before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after), now).run();
}
/** Số dòng mỗi trang của các danh sách quản trị. */
export const PAGE = 30;
export const likeOf = (q?: string) => (q ? `%${q.replace(/[%_]/g, '')}%` : null);

export const intIn = (v: unknown, min: number, max: number, label: string, optional = false): number | null => {
  const s = String(v ?? '').trim().replace(/[.,\s]/g, '');
  if (s === '' && optional) return null;
  const n = Number(s);
  if (!Number.isInteger(n) || n < min || n > max) throw new ApiError(422, 'bad_number', `${label} không hợp lệ`);
  return n;
};
