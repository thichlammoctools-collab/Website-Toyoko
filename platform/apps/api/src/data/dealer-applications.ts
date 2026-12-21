import { normalizeVnPhone } from '@toyoko/shared';
import type { Env } from '../env';
import { ApiError } from '../lib/errors';
import { emailEnabled, telegramEnabled } from '../lib/notify';
import { adminRecipients } from './notifications';

/** Số di động chuẩn hoá, hoặc số máy bàn (02x, 10-11 số) vì cửa hàng hay dùng. */
export const contactPhone = (raw: string): string | null => {
  const digits = raw.replace(/[\s.\-()]/g, '').replace(/^\+84/, '0');
  return normalizeVnPhone(raw) ?? (/^02\d{8,9}$/.test(digits) ? digits : null);
};

/** Lưu đăng ký đại lý từ trang /dai-ly và xếp hàng báo cho admin theo các kênh đang bật. */
export async function submitDealerApplication(db: D1Database, env: Env, form: Record<string, unknown>, now = Date.now()): Promise<string> {
  const text = (key: string, max: number) => (typeof form[key] === 'string' ? form[key].trim().slice(0, max) : '') || null;
  const name = text('name', 100);
  const phone = contactPhone(text('phone', 20) ?? '');
  if (!name || !phone) throw new ApiError(422, 'bad_application', 'Họ tên hoặc số điện thoại không hợp lệ');
  const email = text('email', 120); const company = text('company', 150); const province = text('province', 80); const note = text('note', 500);

  const id = crypto.randomUUID();
  const subject = `Đăng ký đại lý mới: ${name.replace(/\s+/g, ' ')} - ${phone}`;
  const body = [`Họ tên: ${name}`, `Điện thoại: ${phone}`, email && `Email: ${email}`, company && `Cửa hàng/công ty: ${company}`, province && `Tỉnh/thành: ${province}`, note && `Ghi chú: ${note}`].filter(Boolean).join('\n');
  const targets = [
    ...(emailEnabled(env) ? (await adminRecipients(db, env)).map((recipient) => ({ channel: 'email', recipient })) : []),
    ...(telegramEnabled(env) ? [{ channel: 'telegram', recipient: 'telegram' }] : []),
  ];
  await db.batch([
    db.prepare('INSERT INTO dealer_applications (id, name, phone, email, company_name, province, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, name, phone, email, company, province, note, now),
    ...targets.map((t) => db.prepare("INSERT INTO notifications (id, dedupe_key, audience, channel, recipient, subject, body, next_try_at, created_at) VALUES (?, ?, 'admin', ?, ?, ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), `dealer:${id}:${t.channel}:${t.recipient}`, t.channel, t.recipient, subject, body, now, now)),
  ]);
  return id;
}
