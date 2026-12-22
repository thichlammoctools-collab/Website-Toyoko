// Mã hoá các khoá kết nối (GHN, PayOS) trước khi lưu vào cơ sở dữ liệu.
// Khoá chính nằm ở Worker secret SETTINGS_KEY, nên bản sao cơ sở dữ liệu một mình không đọc được gì.
import { ApiError } from './errors';

/** Một giá trị đã mã hoá (AES-GCM 256): iv và ct ở dạng base64. */
export interface Sealed { iv: string; ct: string }

const enc = new TextEncoder();
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** SETTINGS_KEY phải là chuỗi ngẫu nhiên từ 32 ký tự; ngắn hơn coi như chưa có. */
export const secretReady = (master: string | undefined): master is string => !!master && master.length >= 32;

async function aesKey(master: string | undefined): Promise<CryptoKey> {
  if (!secretReady(master)) throw new ApiError(503, 'settings_key_missing', 'Máy chủ chưa có khoá mã hoá nên chưa lưu được khoá kết nối');
  const base = await crypto.subtle.importKey('raw', enc.encode(master), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode('toyoko-settings-v1') }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** `label` gắn bản mã với đúng ô của nó: chép bản mã sang ô khác thì không giải mã được. */
export async function seal(master: string | undefined, label: string, text: string): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(label) }, await aesKey(master), enc.encode(text));
  return { iv: b64(iv), ct: b64(new Uint8Array(ct)) };
}

export async function unseal(master: string | undefined, label: string, s: Sealed): Promise<string> {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(s.iv), additionalData: enc.encode(label) }, await aesKey(master), unb64(s.ct));
  return new TextDecoder().decode(plain);
}
