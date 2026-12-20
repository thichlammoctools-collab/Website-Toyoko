import { ApiError } from './errors';

export interface GoogleIdentity { sub: string; email: string; name: string | null }
const b64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
const json = <T,>(s: string) => JSON.parse(new TextDecoder().decode(b64(s))) as T;
const bad = () => new ApiError(401, 'bad_google_token', 'Không xác thực được tài khoản Google, vui lòng thử lại');

let cache: { keys: JsonWebKey[]; exp: number } | null = null;
async function googleKeys(f: typeof fetch, now: number): Promise<JsonWebKey[]> {
  if (cache && cache.exp > now) return cache.keys;
  const r = await f('https://www.googleapis.com/oauth2/v3/certs');
  if (!r.ok) throw new ApiError(502, 'google_unavailable', 'Không kết nối được Google, vui lòng thử lại');
  const keys = ((await r.json()) as { keys: JsonWebKey[] }).keys;
  cache = { keys, exp: now + 3600_000 };
  return keys;
}

/** Kiểm tra ID token của Google: chữ ký RS256, người phát hành, đối tượng (Client ID của mình), hạn dùng, email đã xác minh. */
export async function verifyGoogleToken(idToken: string, clientIds: string[], f: typeof fetch = fetch, now = Date.now()): Promise<GoogleIdentity> {
  if (!clientIds.length) throw new ApiError(503, 'google_not_configured', 'Chưa bật đăng nhập bằng Google');
  const parts = idToken.split('.');
  if (parts.length !== 3 || idToken.length > 4096) throw bad();
  let header: { alg?: string; kid?: string }; let p: { iss?: string; aud?: string; exp?: number; iat?: number; sub?: string; email?: string; email_verified?: boolean | string; name?: string };
  try { header = json(parts[0]!); p = json(parts[1]!); } catch { throw bad(); }
  if (header.alg !== 'RS256' || !header.kid) throw bad();
  let jwk = (await googleKeys(f, now)).find((k) => (k as { kid?: string }).kid === header.kid);
  if (!jwk) { cache = null; jwk = (await googleKeys(f, now)).find((k) => (k as { kid?: string }).kid === header.kid); }
  if (!jwk) throw bad();
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64(parts[2]!), new TextEncoder().encode(parts[0] + '.' + parts[1]));
  if (!ok) throw bad();
  if (p.iss !== 'https://accounts.google.com' && p.iss !== 'accounts.google.com') throw bad();
  if (!p.aud || !clientIds.includes(p.aud)) throw bad();
  if (!p.exp || p.exp * 1000 < now - 60_000) throw bad();
  if (!p.sub || !p.email || !(p.email_verified === true || p.email_verified === 'true')) throw bad();
  return { sub: p.sub, email: p.email.toLowerCase(), name: p.name ?? null };
}
