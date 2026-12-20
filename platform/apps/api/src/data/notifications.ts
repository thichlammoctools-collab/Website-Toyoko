import { formatVnd, ORDER_STATUS_LABEL, type OrderStatus } from '@toyoko/shared';
import type { Env } from '../env';
import { adminEmails, emailEnabled, sendOne, telegramEnabled } from '../lib/notify';

const SHOP = 'Quang Phú Toyoko';
const DAY = 86_400_000;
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
  const mail = emailEnabled(env); const tg = telegramEnabled(env); const admins = mail ? adminEmails(env) : [];
  if (!mail && !tg) return 0;
  const { results } = await db.prepare(`SELECT e.id, e.order_id, e.from_status, e.to_status, e.actor_type, e.reason, e.created_at, o.code, o.total, o.payment_method, o.payment_status,
      o.customer_name, o.customer_phone, o.customer_email, o.shipping_address
    FROM order_events e JOIN orders o ON o.id = e.order_id
    WHERE e.created_at > ? AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.dedupe_key = 'ev:' || e.id || ':done')
    ORDER BY e.created_at LIMIT 100`).bind(now - DAY).all<EventRow>();
  let n = 0;
  for (const e of results) {
    const stmts: D1PreparedStatement[] = [];
    const add = (audience: 'customer' | 'admin', channel: 'email' | 'telegram', recipient: string, subject: string, body: string) =>
      stmts.push(db.prepare('INSERT OR IGNORE INTO notifications (id, dedupe_key, audience, channel, recipient, order_id, subject, body, next_try_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), `ev:${e.id}:${audience}:${channel}:${recipient}`, audience, channel, recipient, e.order_id, subject, body, now, now));
    const addr = (() => { try { const a = JSON.parse(e.shipping_address) as Record<string, string>; return [a.street, a.ward, a.provinceName].filter(Boolean).join(', '); } catch { return ''; } })();
    const isNew = e.from_status == null;
    const label = ORDER_STATUS_LABEL[e.to_status];
    if (mail && e.customer_email && CUSTOMER_STATUSES[e.to_status]) {
      const items = isNew ? await itemsText(db, e.order_id) : '';
      const body = [`Xin chào ${e.customer_name},`, '', CUSTOMER_STATUSES[e.to_status], '', `Mã đơn: ${e.code}`, `Trạng thái: ${label}`, `Tổng tiền: ${formatVnd(e.total)}`, `Thanh toán: ${PAY[e.payment_method] ?? e.payment_method}`,
        ...(isNew ? ['', 'Sản phẩm:', items, '', `Giao đến: ${addr}`] : []), '', `Cảm ơn quý khách đã tin tưởng ${SHOP}.`].join('\n');
      add('customer', 'email', e.customer_email, `${SHOP}: đơn ${e.code} - ${label}`, body);
    }
    const adminSubject = isNew ? `🛒 Đơn mới ${e.code} - ${formatVnd(e.total)}` : `🔔 Đơn ${e.code}: ${e.from_status ? ORDER_STATUS_LABEL[e.from_status] : ''} → ${label}`;
    const adminBody = [`Khách: ${e.customer_name} - ${e.customer_phone}`, `Tổng: ${formatVnd(e.total)} (${PAY[e.payment_method] ?? e.payment_method}, ${e.payment_status === 'paid' ? 'đã thanh toán' : 'chưa thanh toán'})`,
      ...(isNew ? [await itemsText(db, e.order_id), `Giao đến: ${addr}`] : []), `Do: ${ACTOR[e.actor_type] ?? e.actor_type}${e.reason ? ` (${e.reason})` : ''}`].join('\n');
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
/** Gửi các thông báo đến hạn. Thử tối đa 5 lần rồi đánh dấu thất bại. */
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
      const dead = attempts >= 5;
      await db.prepare('UPDATE notifications SET status = ?, attempts = ?, next_try_at = ?, last_error = ? WHERE id = ?').bind(dead ? 'failed' : 'pending', attempts, now + (BACKOFF[attempts - 1] ?? BACKOFF[3]!), String(e instanceof Error ? e.message : e).slice(0, 200), r.id).run();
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
