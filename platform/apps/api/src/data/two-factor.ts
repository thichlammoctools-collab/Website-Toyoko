import { ApiError } from '../lib/errors';
import { verifyPassword } from '../lib/password';
import { safeEqual } from '../lib/payos';
import { rateLimit, rateLimitCheck } from '../lib/ratelimit';
import { seal, unseal } from '../lib/secret-box';
import { matchStep, newSecret } from '../lib/totp';
import { audit } from './admin-form';

/** Xác thực hai lớp của nhân viên: mật khẩu, rồi mã 6 số trên điện thoại hoặc một mã dự phòng. */
interface Row { password_hash: string; totp_secret: string | null; totp_on_at: number | null; totp_step: number | null; totp_recovery: string | null; is_active: number }
const rowOf = async (db: D1Database, id: string) => {
  const r = await db.prepare('SELECT password_hash, totp_secret, totp_on_at, totp_step, totp_recovery, is_active FROM staff WHERE id = ?').bind(id).first<Row>();
  if (!r) throw new ApiError(404, 'not_found', 'Không tìm thấy nhân viên');
  return r;
};
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const sha256 = async (s: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const label = (id: string) => `staff.totp:${id}`;
const WINDOW = 900;

/** Mật khẩu của chính người đang thao tác. Chỉ đếm lần sai, để người mượn máy đang đăng nhập không dò được. */
export async function checkOwnPassword(db: D1Database, staffId: string, password: string, now = Date.now()) {
  await rateLimitCheck(db, 'staff-password-fail', staffId, 8, WINDOW, now);
  if (await verifyPassword(password, (await rowOf(db, staffId)).password_hash)) return;
  await rateLimit(db, 'staff-password-fail', staffId, 1000, WINDOW, now);
  throw new ApiError(422, 'wrong_password', 'Mật khẩu của bạn không đúng');
}

export const twoFactorOn = async (db: D1Database, staffId: string) => (await rowOf(db, staffId)).totp_on_at;

/** Bắt đầu cài: tạo khoá mới, chưa có hiệu lực tới khi nhập đúng mã đầu tiên. */
export async function startTwoFactor(db: D1Database, master: string | undefined, staffId: string, password: string, now = Date.now()): Promise<string> {
  await checkOwnPassword(db, staffId, password, now);
  const secret = newSecret();
  const r = await db.prepare('UPDATE staff SET totp_secret = ?, totp_step = NULL WHERE id = ? AND totp_on_at IS NULL').bind(JSON.stringify(await seal(master, label(staffId), secret)), staffId).run();
  if (r.meta.changes !== 1) throw new ApiError(409, 'already_on', 'Xác thực hai lớp đang bật');
  return secret;
}

/** Khoá đang cài dở, để hiện lại mã QR khi nhập sai mã. */
export async function pendingSecret(db: D1Database, master: string | undefined, staffId: string): Promise<string | null> {
  const s = await rowOf(db, staffId);
  return s.totp_secret && !s.totp_on_at ? unseal(master, label(staffId), JSON.parse(s.totp_secret)) : null;
}

const newRecovery = () => Array.from({ length: 8 }, () => [...crypto.getRandomValues(new Uint8Array(10))].map((b) => 'abcdefghjkmnpqrstuvwxyz23456789ab'[b % 32]).join('').replace(/^(.{5})/, '$1-'));

/** Nhập đúng mã đầu tiên thì bật. Trả về các mã dự phòng, chỉ hiện một lần. Các thiết bị khác phải đăng nhập lại. */
export async function enableTwoFactor(db: D1Database, master: string | undefined, me: { id: string; sessionId: string }, code: string, now = Date.now()): Promise<string[]> {
  const secret = await pendingSecret(db, master, me.id);
  if (!secret) throw new ApiError(409, 'not_started', 'Hãy bấm Bật xác thực hai lớp để bắt đầu lại');
  await rateLimitCheck(db, 'staff-otp-fail', me.id, 20, WINDOW, now);
  const step = await matchStep(secret, code.replace(/\s/g, ''), now);
  if (step == null) { await rateLimit(db, 'staff-otp-fail', me.id, 1000, WINDOW, now); throw new ApiError(422, 'bad_code', 'Mã không đúng. Xem lại mã đang hiện trên điện thoại và giờ của điện thoại'); }
  const codes = newRecovery();
  const r = await db.prepare('UPDATE staff SET totp_on_at = ?, totp_step = ?, totp_recovery = ? WHERE id = ? AND totp_on_at IS NULL').bind(now, step, JSON.stringify(await Promise.all(codes.map(sha256))), me.id).run();
  if (r.meta.changes !== 1) throw new ApiError(409, 'already_on', 'Xác thực hai lớp đang bật');
  await db.prepare("UPDATE sessions SET revoked_at = ? WHERE subject_type = 'staff' AND subject_id = ? AND id != ? AND revoked_at IS NULL").bind(now, me.id, me.sessionId).run();
  await audit(db, me.id, 'staff.2fa_on', 'staff', me.id, null, null, now);
  return codes;
}

/** Tắt: người dùng tự tắt, hoặc chủ cửa hàng tắt giúp khi nhân viên mất điện thoại. Người gọi đã kiểm tra mật khẩu. */
export async function disableTwoFactor(db: D1Database, actor: string, staffId: string, now = Date.now()) {
  const r = await db.prepare('UPDATE staff SET totp_secret = NULL, totp_on_at = NULL, totp_step = NULL, totp_recovery = NULL WHERE id = ? AND totp_on_at IS NOT NULL').bind(staffId).run();
  if (r.meta.changes === 1) await audit(db, actor, 'staff.2fa_off', 'staff', staffId, null, null, now);
}

/** Kiểm tra mã lúc đăng nhập. Mỗi mã 6 số và mỗi mã dự phòng chỉ dùng được một lần. */
export async function checkSecondFactor(db: D1Database, master: string | undefined, staffId: string, input: string, now = Date.now()): Promise<boolean> {
  await rateLimitCheck(db, 'staff-otp-fail', staffId, 20, WINDOW, now);
  const s = await rowOf(db, staffId); const code = input.trim().toLowerCase().replace(/\s/g, '');
  if (/^\d{6}$/.test(code) && s.totp_secret) {
    const step = await matchStep(await unseal(master, label(staffId), JSON.parse(s.totp_secret)), code, now);
    if (step != null && (await db.prepare('UPDATE staff SET totp_step = ?1 WHERE id = ?2 AND (totp_step IS NULL OR totp_step < ?1)').bind(step, staffId).run()).meta.changes === 1) return true;
  } else if (code.length >= 10 && s.totp_recovery) {
    const h = await sha256(code.includes('-') ? code : `${code.slice(0, 5)}-${code.slice(5)}`); const left = JSON.parse(s.totp_recovery) as string[];
    if (left.includes(h) && (await db.prepare('UPDATE staff SET totp_recovery = ? WHERE id = ? AND totp_recovery = ?').bind(JSON.stringify(left.filter((x) => x !== h)), staffId, s.totp_recovery).run()).meta.changes === 1) return true;
  }
  await rateLimit(db, 'staff-otp-fail', staffId, 1000, WINDOW, now);
  return false;
}

// Vé giữa hai bước đăng nhập: chứng minh vừa nhập đúng mật khẩu, sống 5 phút. Đổi mật khẩu hoặc tắt hai lớp thì vé hết giá trị.
const TICKET_MS = 300_000;
async function sign(s: Row, body: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(`${s.password_hash}|${s.totp_secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`2fa|${body}`)));
}
export async function makeTicket(db: D1Database, staffId: string, now = Date.now()) {
  const body = `${staffId}.${now + TICKET_MS}`;
  return `${body}.${await sign(await rowOf(db, staffId), body)}`;
}
export async function readTicket(db: D1Database, ticket: string | undefined, now = Date.now()): Promise<string | null> {
  const [id, exp, mac] = (ticket ?? '').split('.');
  if (!id || !exp || !mac || !(Number(exp) > now)) return null;
  const s = await rowOf(db, id).catch(() => null);
  return s?.is_active && s.totp_on_at && safeEqual(mac, await sign(s, `${id}.${exp}`)) ? id : null;
}
