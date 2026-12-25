import { formatVnd, ORDER_STATUS_LABEL, type OrderStatus } from '@toyoko/shared';
import type { Env } from '../env';
import { getShopSettings } from './shop-config';
import { ApiError } from '../lib/errors';
import { adminEmails, DEFAULT_ADMIN_EMAIL, emailEnabled, sendOne, telegramEnabled } from '../lib/notify';
import { errorDetail, isBlockedRecipient, isPermanent } from '../lib/mail-error';
import { DAY } from '../lib/vn-time';

const SHOP = 'Quang Phú Toyoko';
const CUSTOMER_STATUSES: Partial<Record<OrderStatus, string>> = {
  pending_payment: 'Chúng tôi đã nhận đơn của quý khách. Vui lòng thanh toán trong thời hạn để giữ hàng.',
  pending_confirm: 'Chúng tôi đã nhận đơn của quý khách và sẽ liên hệ xác nhận sớm.',
  confirmed: 'Đơn hàng đã được xác nhận và đang được chuẩn bị.',
  handed_over: 'Đơn hàng đã được bàn giao cho đơn vị vận chuyển.',
  delivered: 'Đơn hàng đã giao thành công. Cảm ơn quý khách đã mua hàng!',
  cancelled: 'Đơn hàng đã được huỷ. Nếu quý khách đã thanh toán, chúng tôi sẽ hoàn tiền theo hướng dẫn.',
};

interface EventRow {
  id: string; order_id: string; from_status: OrderStatus | null; to_status: OrderStatus; actor_type: string; reason: string | null; created_at: number;
  code: string; total: number; payment_method: string; payment_status: string; customer_name: string; customer_phone: string; customer_email: string | null; shipping_address: string;
}
const PAY: Record<string, string> = { cod: 'Thanh toán khi nhận hàng', bank_transfer: 'Chuyển khoản', payos: 'PayOS', vnpay: 'VNPay', momo: 'MoMo' };
const ACTOR: Record<string, string> = { customer: 'Khách', staff: 'Nhân viên', system: 'Hệ thống', carrier: 'Hãng vận chuyển', gateway: 'Cổng thanh toán' };

async function itemsText(db: D1Database, orderId: string) {
  const { results } = await db.prepare('SELECT name, quantity, unit_price FROM order_items WHERE order_id = ?').bind(orderId).all<{ name: string; quantity: number; unit_price: number }>();
  return results.map((i) => `- ${i.name} x${i.quantity}: ${formatVnd(i.unit_price * i.quantity)}`).join('\n');
}

/** Tạo thông báo cho các thay đổi đơn hàng trong 24 giờ qua chưa được xếp hàng. Chạy lại nhiều lần vẫn không trùng. */
export async function enqueueFromEvents(db: D1Database, env: Env, now = Date.now()): Promise<number> {
  const mail = emailEnabled(env); const tg = telegramEnabled(env); const admins = mail ? await adminRecipients(db, env) : [];
  if (!mail && !tg) return 0;
  const { results } = await db.prepare(`SELECT e.id, e.order_id, e.from_status, e.to_status, e.actor_type, e.reason, e.created_at, o.code, o.total, o.payment_method, o.payment_status,
      o.customer_name, o.customer_phone, o.customer_email, o.shipping_address
    FROM order_events e JOIN orders o ON o.id = e.order_id
    WHERE e.created_at > ? AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.dedupe_key = 'ev:' || e.id || ':done')
    ORDER BY e.created_at LIMIT 100`).bind(now - DAY).all<EventRow>();
  let n = 0;
  const pickupAt = results.length ? (await getShopSettings(db)).shipping.pickupAddress : '';
  for (const e of results) {
    const stmts: D1PreparedStatement[] = [];
    const add = (audience: 'customer' | 'admin', channel: 'email' | 'telegram', recipient: string, subject: string, body: string) =>
      stmts.push(db.prepare('INSERT OR IGNORE INTO notifications (id, dedupe_key, audience, channel, recipient, order_id, subject, body, next_try_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), `ev:${e.id}:${audience}:${channel}:${recipient}`, audience, channel, recipient, e.order_id, subject, body, now, now));
    const addr = (() => { try { const a = JSON.parse(e.shipping_address) as Record<string, string>; return a.ward === '' ? `Nhận tại cửa hàng${pickupAt ? `: ${pickupAt}` : ''}` : `Giao đến: ${[a.street, a.ward, a.provinceName].filter(Boolean).join(', ')}`; } catch { return ''; } })();
    const isNew = e.from_status == null;
    const label = ORDER_STATUS_LABEL[e.to_status];
    if (mail && e.customer_email && CUSTOMER_STATUSES[e.to_status]) {
      const items = isNew ? await itemsText(db, e.order_id) : '';
      const body = [`Xin chào ${e.customer_name},`, '', CUSTOMER_STATUSES[e.to_status], '', `Mã đơn: ${e.code}`, `Trạng thái: ${label}`, `Tổng tiền: ${formatVnd(e.total)}`, `Thanh toán: ${PAY[e.payment_method] ?? e.payment_method}`,
        ...(isNew ? ['', 'Sản phẩm:', items, '', addr] : []), '', `Cảm ơn quý khách đã tin tưởng ${SHOP}.`].join('\n');
      add('customer', 'email', e.customer_email, `${SHOP}: đơn ${e.code} - ${label}`, body);
    }
    const adminSubject = isNew ? `🛒 Đơn mới ${e.code} - ${formatVnd(e.total)}` : `🔔 Đơn ${e.code}: ${e.from_status ? ORDER_STATUS_LABEL[e.from_status] : ''} → ${label}`;
    const adminBody = [`Khách: ${e.customer_name} - ${e.customer_phone}`, `Tổng: ${formatVnd(e.total)} (${PAY[e.payment_method] ?? e.payment_method}, ${e.payment_status === 'paid' ? 'đã thanh toán' : 'chưa thanh toán'})`,
      ...(isNew ? [await itemsText(db, e.order_id), addr] : []), `Do: ${ACTOR[e.actor_type] ?? e.actor_type}${e.reason ? ` (${e.reason})` : ''}`].join('\n');
    if (tg) add('admin', 'telegram', 'telegram', adminSubject, adminBody);
    for (const a of admins) add('admin', 'email', a, adminSubject, adminBody);
    stmts.push(db.prepare("INSERT OR IGNORE INTO notifications (id, dedupe_key, audience, channel, recipient, order_id, subject, body, status, next_try_at, created_at, sent_at) VALUES (?, ?, 'admin', 'telegram', 'marker', ?, '', '', 'sent', ?, ?, ?)")
      .bind(crypto.randomUUID(), `ev:${e.id}:done`, e.order_id, now, now, now));
    await db.batch(stmts);
    n++;
  }
  return n;
}

const BACKOFF = [60_000, 5 * 60_000, 30 * 60_000, 2 * 3600_000];
/** Gửi các thông báo đến hạn. Thử tối đa 5 lần rồi đánh dấu thất bại; địa chỉ bị chặn thì báo lỗi ngay. */
export async function dispatchDue(db: D1Database, env: Env, now = Date.now(), f: typeof fetch = fetch): Promise<{ sent: number; failed: number }> {
  const { results } = await db.prepare("SELECT id, channel, recipient, subject, body, attempts FROM notifications WHERE status = 'pending' AND next_try_at <= ? AND recipient != 'marker' ORDER BY created_at LIMIT 30").bind(now).all<{ id: string; channel: 'email' | 'telegram'; recipient: string; subject: string; body: string; attempts: number }>();
  let sent = 0; let failed = 0;
  for (const r of results) {
    try {
      await sendOne(env, r, f);
      await db.prepare("UPDATE notifications SET status = 'sent', sent_at = ?, attempts = attempts + 1, last_error = NULL WHERE id = ?").bind(now, r.id).run();
      sent++;
    } catch (e) {
      const attempts = r.attempts + 1;
      const detail = errorDetail(e);
      const dead = attempts >= 5 || isPermanent(detail);
      await db.prepare('UPDATE notifications SET status = ?, attempts = ?, next_try_at = ?, last_error = ? WHERE id = ?').bind(dead ? 'failed' : 'pending', attempts, now + (BACKOFF[attempts - 1] ?? BACKOFF[3]!), detail, r.id).run();
      if (dead) failed++;
    }
  }
  await db.prepare("DELETE FROM notifications WHERE created_at < ?").bind(now - 30 * DAY).run();
  return { sent, failed };
}

export async function runNotifications(db: D1Database, env: Env) {
  await enqueueFromEvents(db, env);
  return dispatchDue(db, env);
}

// ───────────── Cài đặt người nhận (admin tự chỉnh) ─────────────
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export async function getNotifyEmails(db: D1Database): Promise<string[]> {
  const r = await db.prepare("SELECT value FROM settings WHERE key = 'notify'").first<{ value: string }>();
  try { const v = JSON.parse(r?.value ?? '{}') as { emails?: unknown }; return Array.isArray(v.emails) ? v.emails.filter((e): e is string => typeof e === 'string' && EMAIL_RE.test(e)) : []; } catch { return []; }
}
/** Email admin nhận thông báo; chưa cài email nào thì dùng địa chỉ mặc định. */
async function adminRecipients(db: D1Database, env: Env): Promise<string[]> {
  const list = [...new Set([...adminEmails(env), ...(await getNotifyEmails(db))])];
  return list.length ? list : [DEFAULT_ADMIN_EMAIL];
}
/** Lệnh xếp hàng một thông báo cho cửa hàng theo các kênh đang bật (đăng ký đại lý, yêu cầu đặt trước). */
export async function adminNotices(db: D1Database, env: Env, key: string, subject: string, body: string, now: number): Promise<D1PreparedStatement[]> {
  const targets = [
    ...(emailEnabled(env) ? (await adminRecipients(db, env)).map((recipient) => ({ channel: 'email', recipient })) : []),
    ...(telegramEnabled(env) ? [{ channel: 'telegram', recipient: 'telegram' }] : []),
  ];
  return targets.map((t) => db.prepare("INSERT INTO notifications (id, dedupe_key, audience, channel, recipient, subject, body, next_try_at, created_at) VALUES (?, ?, 'admin', ?, ?, ?, ?, ?, ?)")
    .bind(crypto.randomUUID(), `${key}:${t.channel}:${t.recipient}`, t.channel, t.recipient, subject, body, now, now));
}
export async function setNotifyEmails(db: D1Database, actor: string, raw: string, now = Date.now()) {
  const emails = [...new Set(raw.split(/[\s,;]+/).map((e) => e.trim().toLowerCase()).filter(Boolean))];
  if (emails.length > 10) throw new ApiError(422, 'too_many', 'Tối đa 10 email nhận thông báo');
  const bad = emails.find((e) => !EMAIL_RE.test(e));
  if (bad) throw new ApiError(422, 'bad_email', `Email không hợp lệ: ${bad}`);
  const before = await getNotifyEmails(db);
  await db.batch([
    db.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('notify', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(JSON.stringify({ emails }), now),
    db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), actor, 'settings.notify', 'settings', 'notify', JSON.stringify({ emails: before }), JSON.stringify({ emails }), now),
  ]);
}
export interface NotifRow { id: string; audience: string; channel: string; recipient: string; subject: string; status: string; attempts: number; last_error: string | null; created_at: number }
/** Thư đã hỏng hẳn, hoặc đang chờ nhưng đã hỏng ít nhất 2 lần (đủ để báo sớm, không đợi hết 5 lần thử). */
export const MAIL_TROUBLE = "recipient != 'marker' AND (status = 'failed' OR (status = 'pending' AND attempts >= 2))";
export type MailFilter = 'loi' | 'cho' | 'gui';
const MAIL_FILTER: Record<MailFilter, string> = { loi: MAIL_TROUBLE, cho: "status = 'pending'", gui: "status = 'sent'" };
export const mailFilterOf = (v: string | undefined): MailFilter | undefined => (v === 'loi' || v === 'cho' || v === 'gui' ? v : undefined);
const MAIL_PAGE = 30;
export interface MailList { rows: NotifRow[]; total: number; page: number; pages: number; q?: string; loc?: MailFilter }
export async function listNotifications(db: D1Database, f: { q?: string; loc?: MailFilter; page: number }): Promise<MailList> {
  const text = f.q?.replace(/[%_]/g, '').trim();
  const where = `recipient != 'marker'${f.loc ? ` AND (${MAIL_FILTER[f.loc]})` : ''}${text ? ' AND (recipient LIKE ?1 OR subject LIKE ?1)' : ''}`;
  const args = text ? [`%${text}%`] : [];
  const total = (await db.prepare(`SELECT COUNT(*) AS n FROM notifications WHERE ${where}`).bind(...args).first<{ n: number }>())!.n;
  const pages = Math.max(1, Math.ceil(total / MAIL_PAGE));
  const page = Math.min(f.page, pages);
  const { results } = await db.prepare(`SELECT id, audience, channel, recipient, subject, status, attempts, last_error, created_at FROM notifications WHERE ${where} ORDER BY created_at DESC, id LIMIT ${MAIL_PAGE} OFFSET ${(page - 1) * MAIL_PAGE}`).bind(...args).all<NotifRow>();
  return { rows: results, total, page, pages, q: f.q, loc: f.loc };
}
export interface MailHealth { failing: number; /** Địa chỉ nhận của cửa hàng đang bị chặn gửi: đơn mới sẽ không có email báo. */ blockedAdmins: string[] }
export async function mailHealth(db: D1Database): Promise<MailHealth> {
  const [count, last] = await Promise.all([
    db.prepare(`SELECT COUNT(*) AS n FROM notifications WHERE ${MAIL_TROUBLE}`).first<{ n: number }>(),
    // Lần gửi gần nhất của từng địa chỉ: SQLite lấy các cột còn lại theo dòng có MAX(created_at)
    db.prepare("SELECT recipient, status, last_error, MAX(created_at) FROM notifications WHERE audience = 'admin' AND channel = 'email' AND (status != 'pending' OR attempts > 0) GROUP BY recipient").all<{ recipient: string; status: string; last_error: string | null }>(),
  ]);
  return { failing: count?.n ?? 0, blockedAdmins: last.results.filter((r) => r.status !== 'sent' && isBlockedRecipient(r.last_error)).map((r) => r.recipient) };
}
/** Xếp lại một thư lỗi vào hàng đợi, cron gửi trong vòng một phút. Bấm hai lần chỉ gửi một lần. */
export async function resendNotification(db: D1Database, actor: string, id: string, now = Date.now()): Promise<void> {
  const row = await db.prepare("SELECT recipient, subject, last_error FROM notifications WHERE id = ? AND recipient != 'marker'").bind(id).first<{ recipient: string; subject: string; last_error: string | null }>();
  if (!row) throw new ApiError(404, 'not_found', 'Không tìm thấy thư này');
  const r = await db.prepare("UPDATE notifications SET status = 'pending', attempts = 0, next_try_at = ? WHERE id = ? AND status = 'failed'").bind(now, id).run();
  if (!r.meta.changes) throw new ApiError(409, 'not_failed', 'Thư này đã gửi hoặc đang chờ gửi');
  await db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), actor, 'notification.resend', 'notification', id, null, JSON.stringify({ email: row.recipient, name: row.subject }), now).run();
}
