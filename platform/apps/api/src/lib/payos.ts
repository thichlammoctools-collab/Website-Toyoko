import type { Env } from '../env';
import { ApiError } from './errors';
import type { CheckResult } from './ghn';

export interface PayosConfig { clientId: string; apiKey: string; checksumKey: string; baseUrl?: string }

/** Khoá đặt ở Worker secrets. Nơi khác gọi loadPayos (data/integrations.ts) để lấy cả khoá nhập ở trang quản trị. */
export function payosEnvConfig(env: Env): PayosConfig | null {
  if (!env.PAYOS_CLIENT_ID || !env.PAYOS_API_KEY || !env.PAYOS_CHECKSUM_KEY) return null;
  return { clientId: env.PAYOS_CLIENT_ID, apiKey: env.PAYOS_API_KEY, checksumKey: env.PAYOS_CHECKSUM_KEY };
}

const enc = new TextEncoder();
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

export async function hmacHex(key: string, data: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(data)));
}

/** So sánh không lộ độ dài khớp (chống dò chữ ký). */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/** PayOS ký trên chuỗi `key=value&...` với key sắp xếp theo thứ tự chữ cái; null/undefined → rỗng. */
export function signString(obj: Record<string, unknown>): string {
  return Object.keys(obj).sort().map((k) => {
    const v = obj[k];
    return `${k}=${v === null || v === undefined || v === 'null' || v === 'undefined' ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)}`;
  }).join('&');
}

export interface PayosLink { checkoutUrl: string; qrCode: string | null; paymentLinkId: string | null }

export async function createPayosLink(cfg: PayosConfig, p: { orderCode: number; amount: number; description: string; returnUrl: string; cancelUrl: string; expiredAt: number; items: { name: string; quantity: number; price: number }[] }): Promise<PayosLink> {
  const signature = await hmacHex(cfg.checksumKey, signString({ amount: p.amount, cancelUrl: p.cancelUrl, description: p.description, orderCode: p.orderCode, returnUrl: p.returnUrl }));
  const res = await fetch(`${cfg.baseUrl ?? 'https://api-merchant.payos.vn'}/v2/payment-requests`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-client-id': cfg.clientId, 'x-api-key': cfg.apiKey },
    body: JSON.stringify({ ...p, expiredAt: Math.floor(p.expiredAt / 1000), signature }),
  }).catch(() => null);
  const json = (await res?.json().catch(() => null)) as { code?: string; desc?: string; data?: { checkoutUrl?: string; qrCode?: string; paymentLinkId?: string } } | null;
  if (!res?.ok || json?.code !== '00' || !json.data?.checkoutUrl) {
    console.error('payos create link failed', res?.status, json?.code, json?.desc);
    throw new ApiError(502, 'payment_gateway_error', 'Không tạo được link thanh toán, vui lòng thử lại hoặc chọn cách thanh toán khác');
  }
  return { checkoutUrl: json.data.checkoutUrl, qrCode: json.data.qrCode ?? null, paymentLinkId: json.data.paymentLinkId ?? null };
}

/** Đăng ký địa chỉ webhook với PayOS. PayOS gửi thử một thông báo có chữ ký về địa chỉ đó, nên thành công nghĩa là cả ba khoá đều đúng. */
export async function checkPayos(cfg: PayosConfig, webhookUrl: string): Promise<CheckResult> {
  const res = await fetch(`${cfg.baseUrl ?? 'https://api-merchant.payos.vn'}/confirm-webhook`, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-client-id': cfg.clientId, 'x-api-key': cfg.apiKey }, body: JSON.stringify({ webhookUrl }),
  }).catch(() => null);
  const json = (await res?.json().catch(() => null)) as { code?: string; data?: { accountName?: string; accountNumber?: string; name?: string } | null } | null;
  if (!res || res.status >= 500) return { ok: false, unreachable: true, message: 'Chưa liên lạc được với PayOS, vui lòng thử lại sau ít phút' };
  if (res.status === 401 || res.status === 403) return { ok: false, message: 'PayOS không nhận Client ID hoặc API Key này. Hãy chép lại từ kênh thanh toán trên PayOS' };
  if (!res.ok || (json?.code != null && json.code !== '00')) return { ok: false, message: 'PayOS gửi thử thông báo nhưng không thành công. Thường là do Checksum Key chưa đúng' };
  const d = json?.data;
  return { ok: true, message: d?.accountNumber ? `Tiền về tài khoản ${d.accountNumber}${d.accountName ? `, ${d.accountName}` : ''}` : 'Đã đăng ký địa chỉ nhận thông báo với PayOS' };
}
