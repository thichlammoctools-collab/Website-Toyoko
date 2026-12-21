import type { Env } from '../env';

export interface Outgoing { channel: 'email' | 'telegram'; recipient: string; subject: string; body: string }
/** Cloudflare Email Sending (binding send_email). Tự khai báo phần cần dùng để không phụ thuộc phiên bản kiểu. */
export interface EmailBinding { send(m: { from: string | { email: string; name: string }; to: string | string[]; subject: string; text?: string; html?: string }): Promise<{ messageId: string }> }
type Cfg = Pick<Env, 'EMAIL' | 'MAIL_FROM' | 'MAIL_FROM_NAME' | 'TELEGRAM_BOT_TOKEN' | 'TELEGRAM_CHAT_ID' | 'ADMIN_NOTIFY_EMAIL'>;

export const emailEnabled = (e: Cfg) => !!(e.EMAIL && e.MAIL_FROM);
export const telegramEnabled = (e: Cfg) => !!(e.TELEGRAM_BOT_TOKEN && e.TELEGRAM_CHAT_ID);
/** Nhận thông báo khi chưa ai cài email nào (trong cài đặt hay ADMIN_NOTIFY_EMAIL). */
export const DEFAULT_ADMIN_EMAIL = 'info@quangphugroup.com';
export const adminEmails = (e: Cfg) => (e.ADMIN_NOTIFY_EMAIL ?? '').split(',').map((s) => s.trim()).filter((s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s));

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Gửi một thông báo. Ném lỗi nếu bên nhận từ chối, để hàng đợi thử lại. */
export async function sendOne(env: Cfg, n: Outgoing, f: typeof fetch = fetch): Promise<void> {
  if (n.channel === 'email') {
    if (!emailEnabled(env)) throw new Error('email_not_configured');
    const html = `<div style="font-family:sans-serif;white-space:pre-line">${esc(n.body)}</div>`;
    await env.EMAIL!.send({ from: env.MAIL_FROM_NAME ? { email: env.MAIL_FROM!, name: env.MAIL_FROM_NAME } : env.MAIL_FROM!, to: n.recipient, subject: n.subject, text: n.body, html });
    return;
  }
  if (!telegramEnabled(env)) throw new Error('telegram_not_configured');
  const r = await f(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: `${n.subject}\n${n.body}`.slice(0, 4000), disable_web_page_preview: true }),
  });
  if (!r.ok) throw new Error(`telegram_${r.status}`);
}
