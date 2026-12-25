import { ApiError, notFound } from '../lib/errors';
import { hashPassword } from '../lib/password';
import { checkOwnPassword } from './two-factor';
import { checkManager, DEFAULT_LEVEL, parseLevel } from './staff-level';
import { ALL_PERMISSIONS, withRequiredReads } from '../admin/permissions';

export interface StaffRow { id: string; email: string; name: string; role_id: string; role_name: string; is_active: number; last_login_at: number | null; is_owner: number; avatar_key: string | null; level: number; manager_id: string | null; totp_on_at: number | null }
export interface RoleRow { id: string; name: string; permissions: string[]; staff_count: number; is_owner: boolean }

const isOwnerPerms = (p: string) => (JSON.parse(p) as string[]).includes('*');

export async function listStaff(db: D1Database): Promise<StaffRow[]> {
  const { results } = await db.prepare(`SELECT s.id, s.email, s.name, s.role_id, r.name AS role_name, s.is_active, s.last_login_at, s.avatar_key, s.level, s.manager_id, s.totp_on_at, r.permissions FROM staff s JOIN roles r ON r.id = s.role_id ORDER BY s.level, s.is_active DESC, s.created_at`).all<StaffRow & { permissions: string }>();
  return results.map(({ permissions, ...s }) => ({ ...s, is_owner: isOwnerPerms(permissions) ? 1 : 0 }));
}

export async function listRoles(db: D1Database): Promise<RoleRow[]> {
  const { results } = await db.prepare('SELECT r.id, r.name, r.permissions, (SELECT COUNT(*) FROM staff s WHERE s.role_id = r.id) AS staff_count FROM roles r ORDER BY (r.permissions LIKE \'%"*"%\') DESC, r.name').all<{ id: string; name: string; permissions: string; staff_count: number }>();
  return results.map((r) => ({ id: r.id, name: r.name, permissions: JSON.parse(r.permissions), staff_count: r.staff_count, is_owner: isOwnerPerms(r.permissions) }));
}

async function audit(db: D1Database, actor: string, action: string, type: string, id: string, before: unknown, after: unknown, now: number) {
  await db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), actor, action, type, id, before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after), now).run();
}
const revokeSessions = (db: D1Database, staffId: string, now: number) =>
  db.prepare("UPDATE sessions SET revoked_at = ? WHERE subject_type = 'staff' AND subject_id = ? AND revoked_at IS NULL").bind(now, staffId).run();

const activeOwners = async (db: D1Database) =>
  (await db.prepare("SELECT COUNT(*) AS n FROM staff s JOIN roles r ON r.id = s.role_id WHERE s.is_active = 1 AND r.permissions LIKE '%\"*\"%'").first<{ n: number }>())?.n ?? 0;

async function getStaff(db: D1Database, id: string) {
  const s = await db.prepare('SELECT s.id, s.email, s.name, s.role_id, s.is_active, r.permissions FROM staff s JOIN roles r ON r.id = s.role_id WHERE s.id = ?').bind(id).first<{ id: string; email: string; name: string; role_id: string; is_active: number; permissions: string }>();
  if (!s) throw notFound('Không tìm thấy nhân viên');
  return s;
}
const checkPassword = (p: string) => { if (p.length < 12) throw new ApiError(422, 'weak_password', 'Mật khẩu tối thiểu 12 ký tự'); };

export async function createStaff(db: D1Database, actor: string, p: { email: string; name: string; password: string; roleId: string; level?: unknown; managerId?: string }, now = Date.now()): Promise<string> {
  const email = p.email.trim().toLowerCase(); const name = p.name.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError(422, 'bad_email', 'Email không hợp lệ');
  if (name.length < 2 || name.length > 100) throw new ApiError(422, 'bad_name', 'Nhập họ tên nhân viên');
  checkPassword(p.password);
  if (!p.roleId) throw new ApiError(422, 'bad_role', 'Hãy chọn vai trò cho nhân viên');
  if (!(await db.prepare('SELECT 1 AS x FROM roles WHERE id = ?').bind(p.roleId).first())) throw new ApiError(422, 'bad_role', 'Vai trò không tồn tại');
  const level = p.level === undefined ? DEFAULT_LEVEL : parseLevel(p.level); const managerId = p.managerId || null;
  await checkManager(db, level, managerId);
  const id = crypto.randomUUID();
  try {
    await db.prepare('INSERT INTO staff (id, email, name, password_hash, role_id, level, manager_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, email, name, await hashPassword(p.password), p.roleId, level, managerId, now, now).run();
  } catch (e) {
    if (String(e).includes('staff.email')) throw new ApiError(409, 'email_taken', 'Email này đã có tài khoản');
    throw e;
  }
  await audit(db, actor, 'staff.create', 'staff', id, null, { email, name, roleId: p.roleId, level, managerId }, now);
  return id;
}

export async function setStaffRole(db: D1Database, actor: string, staffId: string, roleId: string, now = Date.now()) {
  const s = await getStaff(db, staffId);
  const role = await db.prepare('SELECT id, permissions FROM roles WHERE id = ?').bind(roleId).first<{ id: string; permissions: string }>();
  if (!role) throw new ApiError(422, 'bad_role', 'Vai trò không tồn tại');
  if (s.role_id === roleId) return;
  if (isOwnerPerms(s.permissions) && s.is_active && !isOwnerPerms(role.permissions) && (await activeOwners(db)) <= 1) throw new ApiError(409, 'last_owner', 'Phải còn ít nhất một chủ cửa hàng đang hoạt động');
  await db.prepare('UPDATE staff SET role_id = ?, updated_at = ? WHERE id = ?').bind(roleId, now, staffId).run();
  await revokeSessions(db, staffId, now); // buộc đăng nhập lại để nhận quyền mới
  await audit(db, actor, 'staff.role', 'staff', staffId, { roleId: s.role_id }, { roleId }, now);
}

export async function setStaffActive(db: D1Database, actor: string, staffId: string, active: boolean, now = Date.now()) {
  const s = await getStaff(db, staffId);
  if (!active) {
    if (staffId === actor) throw new ApiError(409, 'self', 'Không thể tự khoá tài khoản của mình');
    if (isOwnerPerms(s.permissions) && s.is_active && (await activeOwners(db)) <= 1) throw new ApiError(409, 'last_owner', 'Phải còn ít nhất một chủ cửa hàng đang hoạt động');
  }
  await db.prepare('UPDATE staff SET is_active = ?, updated_at = ? WHERE id = ?').bind(active ? 1 : 0, now, staffId).run();
  if (!active) await revokeSessions(db, staffId, now);
  await audit(db, actor, active ? 'staff.enable' : 'staff.disable', 'staff', staffId, { is_active: s.is_active }, { is_active: active ? 1 : 0 }, now);
}

export async function resetStaffPassword(db: D1Database, actor: string, staffId: string, password: string, now = Date.now()) {
  await getStaff(db, staffId);
  checkPassword(password);
  await db.prepare('UPDATE staff SET password_hash = ?, updated_at = ? WHERE id = ?').bind(await hashPassword(password), now, staffId).run();
  await revokeSessions(db, staffId, now);
  await audit(db, actor, 'staff.password', 'staff', staffId, null, null, now);
}

/** Nhân viên tự đổi mật khẩu: phải nhập đúng mật khẩu đang dùng. Các thiết bị khác bị đăng xuất, phiên đang mở (`sessionId`) giữ nguyên. */
export async function changeOwnPassword(db: D1Database, me: { id: string; sessionId: string }, f: { current: string; password: string; again: string }, now = Date.now()) {
  await checkOwnPassword(db, me.id, f.current, now);
  checkPassword(f.password);
  if (f.password !== f.again) throw new ApiError(422, 'password_mismatch', 'Hai lần nhập mật khẩu mới không giống nhau');
  if (f.password === f.current) throw new ApiError(422, 'same_password', 'Mật khẩu mới phải khác mật khẩu đang dùng');
  await db.batch([
    db.prepare('UPDATE staff SET password_hash = ?, updated_at = ? WHERE id = ?').bind(await hashPassword(f.password), now, me.id),
    db.prepare("UPDATE sessions SET revoked_at = ? WHERE subject_type = 'staff' AND subject_id = ? AND id != ? AND revoked_at IS NULL").bind(now, me.id, me.sessionId),
  ]);
  await audit(db, me.id, 'staff.password_own', 'staff', me.id, null, null, now);
}

/**
 * Quyền Chủ cửa hàng mở được mọi thứ, nên việc trao quyền đó hoặc đụng tới tài khoản của một chủ khác phải nhập lại mật khẩu của người đang làm.
 * `roleId` là vai trò sắp trao, `staffId` là tài khoản sắp bị sửa.
 */
export async function confirmOwnerChange(db: D1Database, actor: string, target: { roleId?: string; staffId?: string }, password: string, now = Date.now()) {
  const r = await db.prepare("SELECT (SELECT permissions FROM roles WHERE id = ?1) AS next, (SELECT r.permissions FROM staff s JOIN roles r ON r.id = s.role_id WHERE s.id = ?2) AS now").bind(target.roleId ?? null, target.staffId ?? null).first<{ next: string | null; now: string | null }>();
  const next = !!r?.next && isOwnerPerms(r.next); const was = !!r?.now && isOwnerPerms(r.now);
  // Đổi vai trò: chỉ hỏi khi quyền chủ được thêm vào hoặc bị lấy đi. Việc khác: hỏi khi tài khoản đó là chủ.
  if (target.roleId && target.staffId ? next === was : !(next || was)) return;
  if (!password) throw new ApiError(422, 'confirm_password', 'Việc này liên quan tới quyền Chủ cửa hàng. Nhập mật khẩu của bạn để xác nhận');
  await checkOwnPassword(db, actor, password, now);
}

function cleanPerms(input: string[]): string[] {
  const set = new Set(withRequiredReads(input.filter((k) => ALL_PERMISSIONS.includes(k))));
  return ALL_PERMISSIONS.filter((k) => set.has(k));
}
const checkRoleName = (n: string) => { const v = n.trim(); if (v.length < 2 || v.length > 60) throw new ApiError(422, 'bad_name', 'Tên vai trò từ 2 đến 60 ký tự'); return v; };

export async function createRole(db: D1Database, actor: string, name: string, perms: string[], now = Date.now()) {
  const n = checkRoleName(name); const p = cleanPerms(perms); const id = 'role_' + crypto.randomUUID().slice(0, 8);
  try { await db.prepare('INSERT INTO roles (id, name, permissions) VALUES (?, ?, ?)').bind(id, n, JSON.stringify(p)).run(); }
  catch (e) { if (String(e).includes('roles.name')) throw new ApiError(409, 'name_taken', 'Tên vai trò đã tồn tại'); throw e; }
  await audit(db, actor, 'role.create', 'role', id, null, { name: n, permissions: p }, now);
}

export async function updateRole(db: D1Database, actor: string, roleId: string, name: string, perms: string[], now = Date.now()) {
  const r = await db.prepare('SELECT id, name, permissions FROM roles WHERE id = ?').bind(roleId).first<{ id: string; name: string; permissions: string }>();
  if (!r) throw notFound('Không tìm thấy vai trò');
  if (isOwnerPerms(r.permissions)) throw new ApiError(409, 'owner_locked', 'Vai trò chủ cửa hàng luôn có mọi quyền và không sửa được');
  const n = checkRoleName(name); const p = cleanPerms(perms);
  try { await db.prepare('UPDATE roles SET name = ?, permissions = ? WHERE id = ?').bind(n, JSON.stringify(p), roleId).run(); }
  catch (e) { if (String(e).includes('roles.name')) throw new ApiError(409, 'name_taken', 'Tên vai trò đã tồn tại'); throw e; }
  await audit(db, actor, 'role.update', 'role', roleId, { name: r.name, permissions: JSON.parse(r.permissions) }, { name: n, permissions: p }, now);
}

export async function deleteRole(db: D1Database, actor: string, roleId: string, now = Date.now()) {
  const r = await db.prepare('SELECT id, name, permissions, (SELECT COUNT(*) FROM staff WHERE role_id = roles.id) AS n FROM roles WHERE id = ?').bind(roleId).first<{ id: string; name: string; permissions: string; n: number }>();
  if (!r) throw notFound('Không tìm thấy vai trò');
  if (isOwnerPerms(r.permissions)) throw new ApiError(409, 'owner_locked', 'Không xoá được vai trò chủ cửa hàng');
  if (r.n > 0) throw new ApiError(409, 'role_in_use', `Còn ${r.n} nhân viên đang dùng vai trò này, hãy chuyển họ sang vai trò khác trước`);
  await db.prepare('DELETE FROM roles WHERE id = ?').bind(roleId).run();
  await audit(db, actor, 'role.delete', 'role', roleId, { name: r.name }, null, now);
}
