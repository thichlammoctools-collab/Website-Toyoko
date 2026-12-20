import type { Env } from '../env';
import { ApiError } from './errors';

export interface PayosConfig { clientId: string; apiKey: string; checksumKey: string; baseUrl?: string }

export function payosConfig(env: Env): PayosConfig | null {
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

export async function verifyPayosWebhook(cfg: PayosConfig, body: { data?: Record<string, unknown>; signature?: string }): Promise<boolean> {
  if (!body.data || typeof body.signature !== 'string') return false;
  return safeEqual(await hmacHex(cfg.checksumKey, signString(body.data)), body.signature.toLowerCase());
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
