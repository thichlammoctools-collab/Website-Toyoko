// Gửi Web Push: mã hoá nội dung theo RFC 8291 (aes128gcm) và ký VAPID theo RFC 8292, chỉ dùng WebCrypto.
export interface PushTarget { endpoint: string; p256dh: string; auth: string }
export interface Vapid { publicKey: string; privateJwk: JsonWebKey }
type Bytes = Uint8Array<ArrayBuffer>;

const utf8 = (s: string) => new TextEncoder().encode(s) as Bytes;
export const b64u = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b as ArrayBuffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export const unb64u = (s: string): Bytes => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const join = (...parts: Uint8Array[]): Bytes => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let i = 0; for (const p of parts) { out.set(p, i); i += p.length; } return out; };

/** Chỉ gửi tới máy chủ thông báo của các trình duyệt, để không ai dùng hệ thống gọi tới địa chỉ khác. */
export function allowedEndpoint(url: string): boolean {
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  return u.protocol === 'https:' && !u.port && ['fcm.googleapis.com', 'push.apple.com', 'push.services.mozilla.com', 'notify.windows.com'].some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
}
export const validKeys = (t: PushTarget) => { try { const k = unb64u(t.p256dh); return k.length === 65 && k[0] === 4 && unb64u(t.auth).length === 16; } catch { return false; } };

export async function newVapid(): Promise<Vapid> {
  const k = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  return { publicKey: b64u((await crypto.subtle.exportKey('raw', k.publicKey)) as ArrayBuffer), privateJwk: (await crypto.subtle.exportKey('jwk', k.privateKey)) as JsonWebKey };
}

async function hkdf(salt: Bytes, ikm: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8));
}

/** `fixed` chỉ dùng khi kiểm thử với bộ số mẫu của RFC 8291. */
export async function encrypt(t: PushTarget, text: string, fixed?: { keys: CryptoKeyPair; salt: Bytes }): Promise<Bytes> {
  const keys = fixed?.keys ?? ((await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair);
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const theirs = unb64u(t.p256dh);
  const ours = new Uint8Array((await crypto.subtle.exportKey('raw', keys.publicKey)) as ArrayBuffer);
  const pub = await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: pub } as unknown as SubtleCryptoDeriveKeyAlgorithm, keys.privateKey, 256));
  const ikm = await hkdf(unb64u(t.auth), secret, join(utf8('WebPush: info\0'), theirs, ours), 32);
  const cek = await crypto.subtle.importKey('raw', await hkdf(salt, ikm, utf8('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(salt, ikm, utf8('Content-Encoding: nonce\0'), 12);
  const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cek, join(utf8(text), new Uint8Array([2]))));
  return join(salt, new Uint8Array([0, 0, 16, 0, ours.length]), ours, data);
}

async function vapidHeader(v: Vapid, endpoint: string, subject: string, now: number): Promise<string> {
  const part = (o: object) => b64u(utf8(JSON.stringify(o)));
  const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })}`;
  const key = await crypto.subtle.importKey('jwk', v.privateJwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  return `vapid t=${body}.${b64u(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, utf8(body)))}, k=${v.publicKey}`;
}

/** `gone`: người dùng đã gỡ quyền hoặc xoá ứng dụng, nên bỏ đăng ký này. */
export async function sendPush(v: Vapid, t: PushTarget, payload: object, subject: string, now = Date.now()): Promise<'ok' | 'gone' | 'failed'> {
  const res = await fetch(t.endpoint, {
    method: 'POST', body: await encrypt(t, JSON.stringify(payload)), redirect: 'manual', signal: AbortSignal.timeout(10_000),
    headers: { 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high', Authorization: await vapidHeader(v, t.endpoint, subject, now) },
  });
  await res.body?.cancel();
  if (res.ok) return 'ok';
  console.error('push rejected', res.status);
  return res.status === 404 || res.status === 410 ? 'gone' : 'failed';
}
