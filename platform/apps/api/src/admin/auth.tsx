import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppEnv } from '../env';
import { ApiError } from '../lib/errors';
import { DUMMY_HASH, hashPassword, verifyPassword } from '../lib/password';
import { safeReturnPath } from '../data/order-link';
import { MessagePage } from './views';
import { rateLimit, rateLimitCheck } from '../lib/ratelimit';
import { checkSecondFactor } from '../data/two-factor';
import { guessBasis, type Basis } from '../data/bonus';
import { vnMonth } from '../lib/vn-time';

export const COOKIE = 'qp_admin';
const SESSION_MS = 12 * 3600 * 1000;

export interface Staff { id: string; email: string; name: string; role: string; avatar: string | null; permissions: string[]; sessionId: string; csrf: string; /** Cách tính thưởng của người này; chủ cửa hàng không có thiết lập thì null. */ bonus?: Basis | null }

async function sha256Hex(s: string): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const newToken = () => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' })[c]!);

/** Có quyền `perm`; truyền mảng thì chỉ cần một trong các quyền đó. */
export const can = (s: Staff, perm: string | string[]) => s.permissions.includes('*') || [perm].flat().some((p) => s.permissions.includes(p));

/** Ném ra khi mật khẩu đúng nhưng tài khoản bật xác thực hai lớp mà chưa có mã. */
export class NeedCode extends ApiError { constructor(readonly staffId: string) { super(401, 'code_required', 'Nhập mã xác thực hai lớp'); } }

/** Sai email, mật khẩu hoặc mã thì null. `second` là mã xác thực hai lớp, dành cho nơi gửi cả hai cùng lúc. */
export async function login(db: D1Database, email: string, password: string, ip: string, ua: string, now = Date.now(), second?: { code?: string; key?: string }): Promise<string | null> {
  const mail = email.trim().toLowerCase();
  // Khoá theo cặp (email, IP) và chỉ đếm lần sai: kẻ gian không khoá được chủ tài khoản từ địa chỉ khác.
  const failKey = `${mail.slice(0, 100)}|${ip}`;
  await rateLimitCheck(db, 'admin-login-fail', failKey, 8, 900, now);
  await rateLimit(db, 'admin-login-ip', ip, 60, 900, now);
  const s = await db.prepare('SELECT id, password_hash, is_active, totp_on_at FROM staff WHERE email = ?').bind(mail).first<{ id: string; password_hash: string; is_active: number; totp_on_at: number | null }>();
  const ok = await verifyPassword(password, s?.password_hash ?? DUMMY_HASH);
  if (!s || !s.is_active || !ok) {
    await rateLimit(db, 'admin-login-fail', failKey, 1000, 900, now);
    return null;
  }
  if (s.totp_on_at) {
    if (!second?.code) throw new NeedCode(s.id);
    if (!(await checkSecondFactor(db, second.key, s.id, second.code, now))) return null;
  }
  return openSession(db, s.id, ip, ua, now);
}

export async function openSession(db: D1Database, staffId: string, ip: string, ua: string, now = Date.now()): Promise<string> {
  const token = newToken();
  await db.batch([
    db.prepare("INSERT INTO sessions (id, subject_type, subject_id, device, ip, expires_at, created_at) VALUES (?, 'staff', ?, ?, ?, ?, ?)").bind(await sha256Hex(token), staffId, ua.slice(0, 200), ip, now + SESSION_MS, now),
    db.prepare('UPDATE staff SET last_login_at = ? WHERE id = ?').bind(now, staffId),
  ]);
  return token;
}

export function setSessionCookie(c: Context<AppEnv>, token: string) {
  setCookie(c, COOKIE, token, { httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Strict', path: '/quan-tri', maxAge: SESSION_MS / 1000 });
}

export async function logout(c: Context<AppEnv>) {
  const token = getCookie(c, COOKIE);
  if (token) await c.env.DB.prepare('UPDATE sessions SET revoked_at = ? WHERE id = ?').bind(Date.now(), await sha256Hex(token)).run();
  if (token) await c.env.DB.prepare('DELETE FROM push_subscriptions WHERE session_id = ?').bind(await sha256Hex(token)).run();
  deleteCookie(c, COOKIE, { path: '/quan-tri' });
}

export async function staffFromToken(db: D1Database, token: string | undefined, now = Date.now()): Promise<Staff | null> {
  if (!token) return null;
  const sid = await sha256Hex(token);
  const r = await db.prepare(`SELECT st.id, st.email, st.name, st.avatar_key, ro.name AS role, ro.permissions, st.role_id,
      (SELECT basis FROM bonus_plans p WHERE p.staff_id = st.id AND p.month <= ?3 ORDER BY p.month DESC LIMIT 1) AS basis,
      (EXISTS (SELECT 1 FROM customer_accounts a WHERE a.sales_staff_id = st.id)
        OR EXISTS (SELECT 1 FROM settings t WHERE t.key = 'retail_sales' AND json_extract(t.value, '$.staffId') = st.id)) AS care
    FROM sessions se JOIN staff st ON st.id = se.subject_id JOIN roles ro ON ro.id = st.role_id
    WHERE se.id = ?1 AND se.subject_type = 'staff' AND se.revoked_at IS NULL AND se.expires_at > ?2 AND st.is_active = 1`).bind(sid, now, vnMonth(now)).first<{ id: string; email: string; name: string; avatar_key: string | null; role: string; permissions: string; role_id: string; basis: Basis | null; care: number }>();
  if (!r) return null;
  return { id: r.id, email: r.email, name: r.name, role: r.role, avatar: r.avatar_key, permissions: JSON.parse(r.permissions), sessionId: sid, csrf: await sha256Hex(token + ':csrf'), bonus: r.basis ?? (r.role_id === 'role_owner' && !r.care ? null : guessBasis({ care: !!r.care, roleId: r.role_id, role: r.role })) };
}

export async function revokeStaffToken(db: D1Database, token: string, now = Date.now()) {
  await db.prepare("UPDATE sessions SET revoked_at = ? WHERE id = ? AND subject_type = 'staff'").bind(now, await sha256Hex(token)).run();
}

export const loadStaff = (c: Context<AppEnv>, now = Date.now()) => staffFromToken(c.env.DB, getCookie(c, COOKIE), now);

declare module 'hono' { interface ContextVariableMap { staff: Staff } }

/** POST chỉ nhận từ cùng nguồn gốc. Trình duyệt gửi Origin "null" cho form cùng nguồn khi Referrer-Policy là no-referrer: chấp nhận nếu Sec-Fetch-Site xác nhận same-origin. */
export function sameOrigin(c: Context<AppEnv>): boolean {
  const origin = c.req.header('origin');
  if (!origin) return true;
  if (origin === new URL(c.req.url).origin) return true;
  return origin === 'null' && c.req.header('sec-fetch-site') === 'same-origin';
}

/** Bắt buộc đăng nhập (và đúng quyền nếu có). POST phải đúng nguồn gốc và có mã CSRF. */
export const requireStaff = (perm?: string | string[]): MiddlewareHandler<AppEnv> => async (c, next) => {
  const staff = await loadStaff(c);
  // Quét mã QR trên phiếu in khi chưa đăng nhập: đăng nhập xong thì về đúng đơn đó
  if (!staff) { const back = c.req.method === 'GET' ? safeReturnPath(c.req.path) : null; return c.redirect('/quan-tri/dang-nhap' + (back ? `?ve=${encodeURIComponent(back)}` : ''), 302); }
  if (perm && !can(staff, perm)) return c.html(<MessagePage staff={staff} title="Không có quyền truy cập" message={`Vai trò ${staff.role} chưa được mở phần này. Cần dùng thì nhờ chủ cửa hàng cấp thêm quyền.`} />, 403);
  if (c.req.method === 'POST') {
    if (!sameOrigin(c)) throw new ApiError(403, 'bad_origin', 'Yêu cầu không hợp lệ');
    const form = await c.req.parseBody({ all: true });
    if (form._csrf !== staff.csrf) throw new ApiError(403, 'bad_csrf', 'Phiên làm việc đã hết hạn, vui lòng tải lại trang');
  }
  c.set('staff', staff);
  c.header('Cache-Control', 'no-store');
  c.header('X-Robots-Tag', 'noindex, nofollow');
  await next();
};

/** Tạo tài khoản chủ cửa hàng đầu tiên. Chỉ khi chưa có nhân viên nào và có mã thiết lập trong secret. */
export async function createFirstOwner(db: D1Database, p: { email: string; name: string; password: string }, now = Date.now()): Promise<void> {
  if (p.password.length < 12) throw new ApiError(422, 'weak_password', 'Mật khẩu tối thiểu 12 ký tự');
  const hash = await hashPassword(p.password);
  const r = await db.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, level, created_at, updated_at) SELECT ?, ?, ?, ?, 'role_owner', 1, ?, ? WHERE NOT EXISTS (SELECT 1 FROM staff)")
    .bind(crypto.randomUUID(), p.email.trim().toLowerCase(), p.name.trim(), hash, now, now).run();
  if (r.meta.changes !== 1) throw new ApiError(409, 'already_setup', 'Hệ thống đã có tài khoản quản trị');
}
