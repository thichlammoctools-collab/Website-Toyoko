import { ORDER_STATUS_LABEL, type OrderStatus } from '@toyoko/shared';
import { ApiError } from '../lib/errors';
import { safeEqual } from '../lib/payos';
import { sendOne } from '../lib/notify';
import { PAY_STATE_LABEL, payStateOf } from './pay-state';
import { PAID_SUM } from './payments';
import type { Env } from '../env';
import type { GoogleIdentity } from '../lib/google';

const OTP_TTL = 10 * 60_000;
const SESSION_MS = 30 * 86_400_000;
const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

async function sha256Hex(s: string) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const randomHex = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
export const normEmail = (e: string) => {
  const v = String(e ?? '').trim().toLowerCase();
  if (!EMAIL_RE.test(v)) throw new ApiError(422, 'bad_email', 'Email không hợp lệ');
  return v;
};

export interface Account { id: string; email: string; name: string | null; type: 'retail' | 'dealer' }

/** Gửi mã OTP 6 số qua email. Mã sống 10 phút, mỗi email tối đa 5 mã mỗi giờ (giới hạn do tầng route). */
export async function requestOtp(db: D1Database, env: Env, emailRaw: string, now = Date.now(), send: typeof sendOne = sendOne): Promise<void> {
  const email = normEmail(emailRaw);
  if (!env.EMAIL || !env.MAIL_FROM) throw new ApiError(503, 'email_not_configured', 'Chưa bật gửi email, vui lòng thử đăng nhập bằng Google');
  const recent = await db.prepare('SELECT COUNT(*) AS n FROM email_otps WHERE email = ? AND created_at > ?').bind(email, now - 3600_000).first<{ n: number }>();
  if ((recent?.n ?? 0) >= 5) throw new ApiError(429, 'otp_limit', 'Đã gửi quá nhiều mã, vui lòng thử lại sau 1 giờ');
  const code = String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, '0');
  const id = crypto.randomUUID();
  await db.batch([
    db.prepare('UPDATE email_otps SET used_at = ? WHERE email = ? AND used_at IS NULL').bind(now, email), // mã cũ hết hiệu lực
    db.prepare('INSERT INTO email_otps (id, email, code_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, email, await sha256Hex(`${id}:${email}:${code}`), now + OTP_TTL, now),
  ]);
  await send(env, { channel: 'email', recipient: email, subject: `Mã đăng nhập Toyoko Quang Phú: ${code}`, body: `Mã đăng nhập của quý khách là ${code}.\nMã có hiệu lực trong 10 phút. Không chia sẻ mã này cho bất kỳ ai.\nNếu quý khách không yêu cầu, vui lòng bỏ qua email này.` });
}

async function openSession(db: D1Database, accountId: string, device: string, ip: string, now: number): Promise<string> {
  const token = randomHex(32);
  await db.prepare("INSERT INTO sessions (id, subject_type, subject_id, device, ip, expires_at, created_at) VALUES (?, 'customer', ?, ?, ?, ?, ?)").bind(await sha256Hex(token), accountId, device.slice(0, 200), ip, now + SESSION_MS, now).run();
  return token;
}

async function upsertAccount(db: D1Database, email: string, name: string | null, googleSub: string | null, now: number): Promise<Account> {
  const existing = await db.prepare('SELECT id, email, name, type, google_sub FROM customer_accounts WHERE email = ?').bind(email).first<Account & { google_sub: string | null }>();
  if (existing) {
    if (googleSub && existing.google_sub && existing.google_sub !== googleSub) throw new ApiError(409, 'google_mismatch', 'Email này đã gắn với một tài khoản Google khác');
    await db.prepare('UPDATE customer_accounts SET last_login_at = ?, name = COALESCE(name, ?), google_sub = COALESCE(google_sub, ?) WHERE id = ?').bind(now, name, googleSub, existing.id).run();
    return { id: existing.id, email, name: existing.name ?? name, type: existing.type };
  }
  const id = crypto.randomUUID();
  await db.prepare('INSERT INTO customer_accounts (id, email, name, google_sub, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, email, name, googleSub, now, now).run();
  return { id, email, name, type: 'retail' };
}

/** Kiểm tra mã OTP. Sai quá 5 lần thì mã bị huỷ. Thành công: tạo tài khoản nếu chưa có và mở phiên. */
export async function verifyOtp(db: D1Database, emailRaw: string, codeRaw: string, device: string, ip: string, now = Date.now()): Promise<{ token: string; account: Account }> {
  const email = normEmail(emailRaw);
  const code = String(codeRaw ?? '').trim();
  const fail = () => new ApiError(401, 'bad_otp', 'Mã không đúng hoặc đã hết hạn');
  if (!/^\d{6}$/.test(code)) throw fail();
  const row = await db.prepare('SELECT id, code_hash, attempts FROM email_otps WHERE email = ? AND used_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 1').bind(email, now).first<{ id: string; code_hash: string; attempts: number }>();
  if (!row || row.attempts >= 5) throw fail();
  const claim = await db.prepare('UPDATE email_otps SET attempts = attempts + 1 WHERE id = ? AND attempts = ?').bind(row.id, row.attempts).run();
  if (claim.meta.changes !== 1) throw fail(); // hai lần thử song song: chỉ một lần được tính
  if (!safeEqual(row.code_hash, await sha256Hex(`${row.id}:${email}:${code}`))) throw fail();
  const used = await db.prepare('UPDATE email_otps SET used_at = ? WHERE id = ? AND used_at IS NULL').bind(now, row.id).run();
  if (used.meta.changes !== 1) throw fail(); // mỗi mã chỉ dùng được một lần
  const account = await upsertAccount(db, email, null, null, now);
  return { token: await openSession(db, account.id, device, ip, now), account };
}

export async function loginWithGoogle(db: D1Database, g: GoogleIdentity, device: string, ip: string, now = Date.now()): Promise<{ token: string; account: Account }> {
  const account = await upsertAccount(db, g.email, g.name, g.sub, now);
  return { token: await openSession(db, account.id, device, ip, now), account };
}

export async function accountFromToken(db: D1Database, token: string | undefined, now = Date.now()): Promise<Account | null> {
  if (!token || !/^[0-9a-f]{64}$/.test(token)) return null;
  return db.prepare(`SELECT a.id, a.email, a.name, a.type FROM sessions s JOIN customer_accounts a ON a.id = s.subject_id
    WHERE s.id = ? AND s.subject_type = 'customer' AND s.revoked_at IS NULL AND s.expires_at > ?`).bind(await sha256Hex(token), now).first<Account>();
}
export async function logoutToken(db: D1Database, token: string, now = Date.now()) {
  await db.prepare("UPDATE sessions SET revoked_at = ? WHERE id = ? AND subject_type = 'customer'").bind(now, await sha256Hex(token)).run();
}

export async function myOrders(db: D1Database, email: string) {
  const { results } = await db.prepare(`SELECT o.code, o.status, o.total, o.payment_method, o.payment_status, o.on_credit, o.customer_phone, o.created_at, ${PAID_SUM} AS paid FROM orders o WHERE lower(o.customer_email) = ? ORDER BY o.created_at DESC LIMIT 50`).bind(email).all<{ code: string; status: OrderStatus; total: number; payment_method: string; payment_status: string; on_credit: number; paid: number; customer_phone: string; created_at: number }>();
  return results.map(({ on_credit, paid, ...o }) => ({ ...o, status_label: ORDER_STATUS_LABEL[o.status], payment_label: PAY_STATE_LABEL[payStateOf({ on_credit, paid, payment_status: o.payment_status })] }));
}
