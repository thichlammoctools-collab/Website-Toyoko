import { ApiError, notFound } from '../lib/errors';

/** Cấp bậc chỉ mô tả vị trí trong cửa hàng; quyền thao tác vẫn do vai trò quyết định. */
export const STAFF_LEVELS = [
  { level: 1, label: 'Giám đốc' },
  { level: 2, label: 'Quản lý' },
  { level: 3, label: 'Trưởng nhóm' },
  { level: 4, label: 'Nhân viên' },
  { level: 5, label: 'Thử việc' },
] as const;
export const DEFAULT_LEVEL = 4;
export const levelLabel = (n: number) => STAFF_LEVELS.find((l) => l.level === n)?.label ?? `Cấp ${n}`;

export function parseLevel(v: unknown): number {
  const n = Number(v);
  if (!STAFF_LEVELS.some((l) => l.level === n)) throw new ApiError(422, 'bad_level', 'Hãy chọn cấp bậc');
  return n;
}

export async function checkManager(db: D1Database, level: number, managerId: string | null): Promise<void> {
  if (!managerId) return;
  const m = await db.prepare('SELECT name, level FROM staff WHERE id = ?').bind(managerId).first<{ name: string; level: number }>();
  if (!m) throw new ApiError(422, 'bad_manager', 'Không tìm thấy người quản lý đã chọn');
  if (m.level >= level) throw new ApiError(422, 'bad_manager', `${m.name} đang ở cấp ${levelLabel(m.level)}, phải cao hơn cấp ${levelLabel(level)} mới làm quản lý trực tiếp được`);
}

export async function setStaffLevel(db: D1Database, actor: string, staffId: string, levelIn: unknown, managerIn: string, now = Date.now()): Promise<void> {
  const level = parseLevel(levelIn); const managerId = managerIn || null;
  const s = await db.prepare('SELECT level, manager_id FROM staff WHERE id = ?').bind(staffId).first<{ level: number; manager_id: string | null }>();
  if (!s) throw notFound('Không tìm thấy nhân viên');
  if (s.level === level && s.manager_id === managerId) return;
  if (managerId === staffId) throw new ApiError(422, 'bad_manager', 'Không thể tự quản lý chính mình');
  await checkManager(db, level, managerId);
  const { results: stuck } = await db.prepare('SELECT name FROM staff WHERE manager_id = ? AND level <= ? ORDER BY name LIMIT 4').bind(staffId, level).all<{ name: string }>();
  if (stuck.length) throw new ApiError(409, 'has_reports', `Cấp mới không còn cao hơn cấp dưới (${stuck.slice(0, 3).map((x) => x.name).join(', ')}${stuck.length > 3 ? '…' : ''}). Hãy chuyển họ sang người quản lý khác trước`);
  // Điều kiện nằm ngay trong câu lệnh để hai người sửa cùng lúc cũng không tạo ra cấp sai.
  const r = await db.prepare(`UPDATE staff SET level = ?1, manager_id = ?2, updated_at = ?3 WHERE id = ?4
      AND (?2 IS NULL OR EXISTS (SELECT 1 FROM staff m WHERE m.id = ?2 AND m.level < ?1))
      AND NOT EXISTS (SELECT 1 FROM staff c WHERE c.manager_id = ?4 AND c.level <= ?1)`).bind(level, managerId, now, staffId).run();
  if (r.meta.changes !== 1) throw new ApiError(409, 'level_conflict', 'Cấp bậc vừa được người khác thay đổi, vui lòng thử lại');
  await db.prepare("INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, 'staff.level', 'staff', ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), actor, staffId, JSON.stringify({ level: s.level, managerId: s.manager_id }), JSON.stringify({ level, managerId }), now).run();
}
