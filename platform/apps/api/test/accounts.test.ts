import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { accountFromToken, loginWithGoogle, logoutToken, myOrders, requestOtp, verifyOtp } from '../src/data/accounts';
import { verifyGoogleToken } from '../src/lib/google';
import { createOrder } from '../src/data/orders';
import type { Env } from '../src/env';

const now = Date.now();
const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, init);
const cfg = { ...env, EMAIL: { send: async () => ({ messageId: 'x' }) }, MAIL_FROM: 'a@b.vn' } as Env;
let lastCode = '';
const capture = (async (_e: unknown, n: { body: string }) => { lastCode = /(\d{6})/.exec(n.body)![1]!; }) as never;
const ask = (email: string, t = Date.now()) => requestOtp(env.DB, cfg, email, t, capture);

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO categories (id, slug, name, created_at, updated_at) VALUES ('cf','khoan-f','K',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO warehouses (id, code, name, is_default, created_at) VALUES ('wf','KHOF','Kho',1,?)").bind(now),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('pf1','khoan-f1','Máy khoan F1','cf',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, allow_backorder, created_at, updated_at) VALUES ('vf1','pf1','F1',100000,1,?,?)").bind(now, now),
  ]);
});

describe('đăng nhập bằng OTP email', () => {
  it('nhận mã, đăng nhập, dùng phiên, đăng xuất', async () => {
    await ask('Khach@Example.com');
    const r = await verifyOtp(env.DB, 'khach@example.com', lastCode, 'ua', '1.1.1.1');
    expect(r.account.email).toBe('khach@example.com');
    expect((await accountFromToken(env.DB, r.token))?.id).toBe(r.account.id);
    await logoutToken(env.DB, r.token);
    expect(await accountFromToken(env.DB, r.token)).toBeNull();
    expect(await accountFromToken(env.DB, 'khong-hop-le')).toBeNull();
  });
  it('mã chỉ dùng một lần, mã mới huỷ mã cũ', async () => {
    await ask('mot@example.com');
    const first = lastCode;
    await ask('mot@example.com');
    const second = lastCode;
    if (first !== second) await expect(verifyOtp(env.DB, 'mot@example.com', first, '', '')).rejects.toMatchObject({ code: 'bad_otp' });
    await verifyOtp(env.DB, 'mot@example.com', second, '', '');
    await expect(verifyOtp(env.DB, 'mot@example.com', second, '', '')).rejects.toMatchObject({ code: 'bad_otp' });
  });
  it('sai quá 5 lần thì mã bị khoá, kể cả nhập đúng sau đó', async () => {
    await ask('sai@example.com');
    const good = lastCode; const wrong = good === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await expect(verifyOtp(env.DB, 'sai@example.com', wrong, '', '')).rejects.toMatchObject({ code: 'bad_otp' });
    await expect(verifyOtp(env.DB, 'sai@example.com', good, '', '')).rejects.toMatchObject({ code: 'bad_otp' });
  });
  it('mã hết hạn sau 10 phút; quá 5 mã mỗi giờ bị chặn; email sai bị từ chối', async () => {
    const t = Date.now();
    await ask('han@example.com', t);
    await expect(verifyOtp(env.DB, 'han@example.com', lastCode, '', '', t + 11 * 60_000)).rejects.toMatchObject({ code: 'bad_otp' });
    for (let i = 0; i < 4; i++) await ask('limit@example.com', t + i);
    await ask('limit@example.com', t + 5);
    await expect(ask('limit@example.com', t + 6)).rejects.toMatchObject({ status: 429 });
    await expect(ask('khong-phai-email')).rejects.toMatchObject({ code: 'bad_email' });
  });
  it('chưa cấu hình email thì báo rõ, không gửi', async () => {
    await expect(requestOtp(env.DB, env, 'a@example.com', Date.now(), capture)).rejects.toMatchObject({ status: 503 });
  });
  it('xem đơn của mình qua email và qua API', async () => {
    const o = await createOrder(env.DB, { items: [{ variantId: 'vf1', quantity: 1 }], customer: { name: 'K', phone: '0938895920', email: 'don@example.com' }, shippingAddress: { recipientName: 'K', phone: '0938895920', provinceCode: 'hcm', ward: 'P10', street: '1 Bình Thới' }, shippingOption: { carrier: 'store' }, paymentMethod: 'cod' });
    await ask('don@example.com');
    const { token } = await verifyOtp(env.DB, 'don@example.com', lastCode, '', '');
    expect((await myOrders(env.DB, 'don@example.com')).map((x) => x.code)).toEqual([o.code]);
    const h = { authorization: `Bearer ${token}` };
    const list = await (await call('/api/v1/me/orders', { headers: h })).json() as { data: { code: string }[] };
    expect(list.data[0]!.code).toBe(o.code);
    expect(JSON.stringify(list)).not.toContain('0938895920');
    expect((await call(`/api/v1/me/orders/${o.code}`, { headers: h })).status).toBe(200);
    expect((await call('/api/v1/me/orders/KHONGCO', { headers: h })).status).toBe(404);
    expect((await call('/api/v1/me/orders')).status).toBe(401);
  });
});

async function makeToken(claims: Record<string, unknown>, kid = 'k1') {
  const pair = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']) as CryptoKeyPair;
  const enc = (o: unknown) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const head = enc({ alg: 'RS256', kid, typ: 'JWT' }); const body = enc(claims);
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, new TextEncoder().encode(`${head}.${body}`)));
  const s = btoa(String.fromCharCode(...sig)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid };
  return { token: `${head}.${body}.${s}`, fetch: (async () => new Response(JSON.stringify({ keys: [jwk] }))) as unknown as typeof fetch };
}
const good = { iss: 'https://accounts.google.com', aud: 'cid-1', sub: 'g-123', email: 'Nguoi@Gmail.com', email_verified: true, name: 'Người Dùng', exp: Math.floor(Date.now() / 1000) + 3600 };

describe('đăng nhập bằng Google', () => {
  it('token hợp lệ: lấy được email, tạo tài khoản và phiên; đăng nhập lại cùng tài khoản', async () => {
    const t = await makeToken(good, 'good-kid');
    const g = await verifyGoogleToken(t.token, ['cid-0', 'cid-1'], t.fetch);
    expect(g).toEqual({ sub: 'g-123', email: 'nguoi@gmail.com', name: 'Người Dùng' });
    const a = await loginWithGoogle(env.DB, g, 'ua', '1.1.1.1');
    const b = await loginWithGoogle(env.DB, g, 'ua', '1.1.1.1');
    expect(b.account.id).toBe(a.account.id);
    expect((await accountFromToken(env.DB, a.token))?.email).toBe('nguoi@gmail.com');
  });
  it('từ chối token sai Client ID, hết hạn, email chưa xác minh, chữ ký bị sửa, hoặc chưa cấu hình', async () => {
    const t = await makeToken({ ...good, aud: 'cid-khac' }, 'kid-a');
    await expect(verifyGoogleToken(t.token, ['cid-1'], t.fetch)).rejects.toMatchObject({ code: 'bad_google_token' });
    const e = await makeToken({ ...good, exp: Math.floor(Date.now() / 1000) - 7200 }, 'kid-b');
    await expect(verifyGoogleToken(e.token, ['cid-1'], e.fetch)).rejects.toMatchObject({ code: 'bad_google_token' });
    const u = await makeToken({ ...good, email_verified: false }, 'kid-c');
    await expect(verifyGoogleToken(u.token, ['cid-1'], u.fetch)).rejects.toMatchObject({ code: 'bad_google_token' });
    const x = await makeToken(good, 'kid-d');
    const [h, , s] = x.token.split('.');
    const forged = `${h}.${btoa(JSON.stringify({ ...good, name: 'x', email: 'ke-gian@gmail.com' })).replace(/=+$/, '')}.${s}`;
    await expect(verifyGoogleToken(forged, ['cid-1'], x.fetch)).rejects.toMatchObject({ code: 'bad_google_token' });
    await expect(verifyGoogleToken(x.token, [], x.fetch)).rejects.toMatchObject({ status: 503 });
  });
  it('Google và OTP dùng chung một tài khoản theo email', async () => {
    const g = await loginWithGoogle(env.DB, { sub: 'g-777', email: 'chung@example.com', name: 'C' }, '', '');
    await ask('chung@example.com');
    const o = await verifyOtp(env.DB, 'chung@example.com', lastCode, '', '');
    expect(o.account.id).toBe(g.account.id);
    await expect(loginWithGoogle(env.DB, { sub: 'g-khac', email: 'chung@example.com', name: null }, '', '')).rejects.toMatchObject({ code: 'google_mismatch' });
  });
  it('tuỳ chọn đăng nhập hiển thị đúng', async () => {
    const r = await (await call('/api/v1/auth/options')).json() as { data: { otp: boolean; google: boolean } };
    expect(r.data).toMatchObject({ otp: false, google: false });
  });
});
