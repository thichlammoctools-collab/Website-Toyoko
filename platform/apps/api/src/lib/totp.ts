/** Mã 6 số đổi mỗi 30 giây theo RFC 6238 (SHA-1), đúng chuẩn mà Google Authenticator và Microsoft Authenticator dùng. */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const STEP_MS = 30_000;

export function newSecret(): string {
  // 32 ký tự base32 là 160 bit; 32 là ước của 256 nên lấy dư không làm lệch.
  return [...crypto.getRandomValues(new Uint8Array(32))].map((b) => B32[b % 32]).join('');
}

function fromBase32(s: string): Uint8Array<ArrayBuffer> {
  const out: number[] = []; let bits = 0; let buf = 0;
  for (const ch of s) { buf = (buf << 5) | B32.indexOf(ch); bits += 5; if (bits >= 8) { bits -= 8; out.push((buf >> bits) & 255); buf &= (1 << bits) - 1; } }
  return new Uint8Array(out);
}

export async function codeAt(secret: string, step: number): Promise<string> {
  const msg = new DataView(new ArrayBuffer(8)); msg.setUint32(0, Math.floor(step / 2 ** 32)); msg.setUint32(4, step >>> 0);
  const key = await crypto.subtle.importKey('raw', fromBase32(secret), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const mac = new DataView(await crypto.subtle.sign('HMAC', key, msg.buffer));
  return String((mac.getUint32(mac.getUint8(19) & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** Bước khớp với mã, chấp nhận đồng hồ điện thoại lệch một bước mỗi bên; không khớp thì null. */
export async function matchStep(secret: string, code: string, now: number): Promise<number | null> {
  const at = Math.floor(now / STEP_MS);
  for (const step of [at, at - 1, at + 1]) if ((await codeAt(secret, step)) === code) return step;
  return null;
}

export const otpauthUrl = (secret: string, email: string) =>
  `otpauth://totp/${encodeURIComponent(`Toyoko:${email}`)}?secret=${secret}&issuer=Toyoko`;
