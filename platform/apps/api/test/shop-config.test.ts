import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { env as baseEnv, exports } from 'cloudflare:workers';
import type { Env } from '../src/env';
import { createFirstOwner, login } from '../src/admin/auth';
import { hashPassword } from '../src/lib/password';
import { hmacHex, signString } from '../src/lib/payos';
import { seal, unseal } from '../src/lib/secret-box';
import { activeGhn, activePayos, checkKeys, deleteKeys, loadGhn, loadPayos, providerStatus, saveKeys } from '../src/data/integrations';
import { getShopSettings, readPaymentForm, readShippingForm, savePayment, saveShipping } from '../src/data/shop-config';
import { createOrder } from '../src/data/orders';
import { createShipment } from '../src/data/shipments';

const KEY = 'k'.repeat(20) + '0123456789abcdef';
const env = { ...baseEnv, DB: baseEnv.DB, SETTINGS_KEY: KEY } as unknown as Env;
const app = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
const now = Date.now();
let ownerCk = ''; let salesCk = '';
const SHIP = { hcmFee: '30.000', otherFee: '45.000', freeThreshold: '2.000.000', store: '1' };
const PAY = { cod: '1', holdWebMinutes: '30', holdStaffHours: '24' };
const BANK = { bankTransfer: '1', bankId: '970436', accountNo: '0123 456 789', accountName: 'Công ty TNHH Quang Phú' };
const ship = (f: Record<string, string>, ready = false) => saveShipping(env.DB, 'o1', readShippingForm(f), ready);
const pay = (f: Record<string, string>, ready = false) => savePayment(env.DB, 'o1', readPaymentForm(f), ready);
const post = async (path: string, ck: string, f: Record<string, string>) => {
  const csrf = /name="_csrf" value="([^"]+)"/.exec(await (await app('/quan-tri/tong-quan', { headers: { cookie: ck } })).text())![1]!;
  return app(path, { method: 'POST', headers: { cookie: ck, 'content-type': 'application/x-www-form-urlencoded', origin: 'https://shop.test' }, body: new URLSearchParams({ _csrf: csrf, ...f }).toString() });
};
const json = (path: string, body: unknown) => app(`/api/v1${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const items = [{ variantId: 'scv', quantity: 1 }];
const customer = { name: 'Khách Lấy Hàng', phone: '0912345678' };
const addr = { recipientName: customer.name, phone: customer.phone, provinceCode: 'hcm', ward: 'Bến Nghé', street: '1 Lê Lợi' };
const payosKeys = { clientId: 'client-id-0001', apiKey: 'api-key-secret-0002', checksumKey: 'checksum-secret-0003' };

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO categories (id, slug, name, created_at, updated_at) VALUES ('scc','sc-c','SC',?,?)").bind(now, now),
    env.DB.prepare("INSERT INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('scp','sc-p','Máy SC','scc',?,?)").bind(now, now),
    env.DB.prepare("INSERT INTO product_variants (id, product_id, sku, price_retail, allow_backorder, created_at, updated_at) VALUES ('scv','scp','SC1',500000,1,?,?)").bind(now, now),
  ]);
  await createFirstOwner(env.DB, { email: 'chu@toyoko.vn', name: 'Chủ', password: 'mat-khau-dai-123' });
  await env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('sc1','ban@toyoko.vn','Bán',?,'role_sales',?,?)").bind(await hashPassword('mat-khau-ban-456'), now, now).run();
  ownerCk = `qp_admin=${await login(env.DB, 'chu@toyoko.vn', 'mat-khau-dai-123', '7.7.7.1', 't')}`;
  salesCk = `qp_admin=${await login(env.DB, 'ban@toyoko.vn', 'mat-khau-ban-456', '7.7.7.2', 't')}`;
});
beforeEach(async () => { await env.DB.prepare("DELETE FROM settings WHERE key IN ('shipping','payment','bank','secret.ghn','secret.payos')").run(); });
afterEach(() => vi.restoreAllMocks());

describe('mã hoá khoá', () => {
  it('giải mã đúng với khoá chính, sai khoá chính hoặc chép sang ô khác thì không đọc được', async () => {
    const s = await seal(KEY, 'a', 'bí mật'); const again = await seal(KEY, 'a', 'bí mật');
    expect(await unseal(KEY, 'a', s)).toBe('bí mật');
    expect(s.ct).not.toBe(again.ct);
    await expect(unseal('x'.repeat(40), 'a', s)).rejects.toThrow();
    await expect(unseal(KEY, 'b', s)).rejects.toThrow();
  });
  it('cơ sở dữ liệu, trang quản trị và nhật ký không chứa khoá thật', async () => {
    await saveKeys(env, 'o1', 'payos', payosKeys);
    const all = JSON.stringify([(await env.DB.prepare('SELECT * FROM settings').all()).results, (await env.DB.prepare("SELECT * FROM audit_logs WHERE action = 'settings.keys'").all()).results, await providerStatus(env, 'payos', 'https://x')]);
    for (const v of Object.values(payosKeys)) expect(all).not.toContain(v);
    expect(all).toContain('Checksum Key');
    expect(await loadPayos(env)).toEqual(payosKeys);
    expect((await providerStatus(env, 'payos', 'https://x')).fields[1]).toMatchObject({ saved: true, tail: '0002' });
  });
  it('ô trống giữ khoá cũ; thiếu ô ở lần đầu, khoá có khoảng trắng hoặc không đổi gì thì báo lỗi', async () => {
    await expect(saveKeys(env, 'o1', 'payos', { clientId: 'client-id-0001' })).rejects.toMatchObject({ code: 'key_missing' });
    await saveKeys(env, 'o1', 'payos', payosKeys);
    await saveKeys(env, 'o1', 'payos', { apiKey: 'api-key-moi-9999' });
    expect(await loadPayos(env)).toEqual({ ...payosKeys, apiKey: 'api-key-moi-9999' });
    await expect(saveKeys(env, 'o1', 'payos', { apiKey: 'co khoang trang' })).rejects.toMatchObject({ code: 'key_invalid' });
    await expect(saveKeys(env, 'o1', 'payos', {})).rejects.toMatchObject({ code: 'no_change' });
  });
  it('máy chủ thiếu khoá chính thì không lưu; đổi khoá chính thì báo cần nhập lại chứ không lỗi trang', async () => {
    await expect(saveKeys({ ...env, SETTINGS_KEY: undefined }, 'o1', 'payos', payosKeys)).rejects.toMatchObject({ code: 'settings_key_missing' });
    await saveKeys(env, 'o1', 'payos', payosKeys);
    const other = { ...env, SETTINGS_KEY: 'z'.repeat(40) };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await loadPayos(other)).toBeNull();
    expect((await providerStatus(other, 'payos', 'https://x')).state).toBe('unreadable');
  });
  it('chưa nhập ở trang quản trị thì dùng khoá đặt trên máy chủ', async () => {
    const e = { ...env, GHN_TOKEN: 't', GHN_SHOP_ID: '1', GHN_WEBHOOK_KEY: 'w' };
    expect(await loadGhn(e)).toMatchObject({ token: 't' });
    await saveKeys(e, 'o1', 'ghn', { token: 'token-moi-12345', shopId: '885' });
    expect(await loadGhn(e)).toMatchObject({ token: 'token-moi-12345', shopId: '885' });
  });
});

describe('kiểm tra kết nối', () => {
  const reply = (status: number, body: unknown) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(body, { status }));
  it('GHN: đúng shop thì kết nối, bật được và giữ nguyên khoá webhook khi đổi token', async () => {
    await saveKeys(env, 'o1', 'ghn', { token: 'token-ghn-12345', shopId: '885' });
    const hook = (await loadGhn(env))!.webhookKey;
    expect(hook).toMatch(/^[0-9a-f]{48}$/);
    expect(await activeGhn(env)).toBeNull();
    reply(200, { code: 200, data: { shops: [{ _id: 885, name: 'Toyoko', address: '1 Lê Lợi' }] } });
    expect(await checkKeys(env, 'ghn', 'https://x')).toMatchObject({ ok: true, message: 'Shop Toyoko, lấy hàng tại 1 Lê Lợi' });
    expect(await providerStatus(env, 'ghn', 'https://x')).toMatchObject({ state: 'ok', webhookUrl: `https://x/api/v1/webhooks/ghn?key=${hook}` });
    await ship({ ...SHIP, ghn: '1' }, true);
    expect(await activeGhn(env)).toMatchObject({ shopId: '885' });
    await expect(deleteKeys(env, 'o1', 'ghn')).rejects.toMatchObject({ code: 'in_use' });
    await saveKeys(env, 'o1', 'ghn', { token: 'token-ghn-67890' });
    expect((await loadGhn(env))!.webhookKey).toBe(hook);
    expect((await providerStatus(env, 'ghn', 'https://x')).state).toBe('unchecked');
  });
  it('GHN: sai token, sai mã shop; mất mạng thì giữ kết quả cũ', async () => {
    await saveKeys(env, 'o1', 'ghn', { token: 'token-ghn-12345', shopId: '885' });
    reply(401, { code: 401, message: 'Token is not valid!' });
    expect((await checkKeys(env, 'ghn', 'https://x')).ok).toBe(false);
    expect((await providerStatus(env, 'ghn', 'https://x')).state).toBe('failed');
    reply(200, { code: 200, data: { shops: [{ _id: 1 }] } });
    expect((await checkKeys(env, 'ghn', 'https://x')).message).toContain('885');
    reply(200, { code: 200, data: { shops: [{ _id: 885 }] } });
    await checkKeys(env, 'ghn', 'https://x');
    reply(503, {});
    expect(await checkKeys(env, 'ghn', 'https://x')).toMatchObject({ ok: false, unreachable: true });
    expect((await providerStatus(env, 'ghn', 'https://x')).state).toBe('ok');
  });
  it('PayOS: đăng ký webhook bằng khoá đã lưu và chỉ dùng cho khách khi được bật', async () => {
    await saveKeys(env, 'o1', 'payos', payosKeys);
    const f = reply(200, { code: '00', data: { accountNumber: '123', accountName: 'QUANG PHU' } });
    expect(await checkKeys(env, 'payos', 'https://quangphugroup.com')).toMatchObject({ ok: true });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe('https://api-merchant.payos.vn/confirm-webhook');
    expect(init!.body).toBe(JSON.stringify({ webhookUrl: 'https://quangphugroup.com/api/v1/webhooks/payos' }));
    expect(await activePayos(env)).toBeNull();
    await pay({ ...PAY, payos: '1' }, true);
    expect(await activePayos(env)).toEqual(payosKeys);
  });
});

describe('lưu cấu hình', () => {
  it('vận chuyển: đọc số có dấu chấm, chặn tắt hết cách giao, bật GHN khi chưa kết nối, nhận tại cửa hàng thiếu địa chỉ', async () => {
    await ship({ ...SHIP, hcmFee: '25.000' });
    expect((await getShopSettings(env.DB)).shipping).toMatchObject({ hcmFee: 25000, store: true, ghn: false });
    await expect(ship({ ...SHIP, store: '' })).rejects.toMatchObject({ code: 'no_carrier' });
    await expect(ship({ ...SHIP, ghn: '1' })).rejects.toMatchObject({ code: 'ghn_not_ready' });
    await expect(ship({ ...SHIP, pickup: '1' })).rejects.toMatchObject({ code: 'pickup_address' });
    await expect(ship({ ...SHIP, hcmFee: '-5' })).rejects.toMatchObject({ code: 'bad_number' });
  });
  it('thanh toán: chuẩn hoá tài khoản, phải còn ít nhất một hình thức, giới hạn thời gian giữ', async () => {
    await pay({ ...PAY, ...BANK });
    expect((await getShopSettings(env.DB)).bank).toEqual({ bankId: '970436', bankName: 'Vietcombank', accountNo: '0123456789', accountName: 'CONG TY TNHH QUANG PHU' });
    await expect(pay({ ...PAY, cod: '' })).rejects.toMatchObject({ code: 'no_method' });
    await expect(pay({ ...PAY, bankTransfer: '1' })).rejects.toMatchObject({ code: 'need_bank' });
    await expect(pay({ ...PAY, payos: '1' })).rejects.toMatchObject({ code: 'payos_not_ready' });
    await expect(pay({ ...PAY, ...BANK, bankId: '123456' })).rejects.toMatchObject({ code: 'bad_bank' });
    await expect(pay({ ...PAY, holdWebMinutes: '5' })).rejects.toMatchObject({ code: 'bad_number' });
  });
  it('chỉ chủ cửa hàng mở và lưu được; nhật ký ghi bằng tiếng Việt; lỗi thì giữ nội dung vừa nhập', async () => {
    for (const p of ['cau-hinh-van-chuyen', 'cau-hinh-thanh-toan']) {
      expect((await app(`/quan-tri/${p}`, { headers: { cookie: salesCk } })).status).toBe(403);
      for (const sub of ['', '/khoa', '/khoa/xoa', '/kiem-tra']) expect((await post(`/quan-tri/${p}${sub}`, salesCk, {})).status).toBe(403);
      expect((await app(`/quan-tri/${p}`, { headers: { cookie: ownerCk } })).status).toBe(200);
    }
    expect((await post('/quan-tri/cau-hinh-van-chuyen', ownerCk, { ...SHIP, hcmFee: '22.000' })).status).toBe(303);
    const log = await (await app('/quan-tri/nhat-ky', { headers: { cookie: ownerCk } })).text();
    expect(log).toContain('Đổi cấu hình vận chuyển'); expect(log).toContain('22.000đ');
    const bad = await post('/quan-tri/cau-hinh-thanh-toan', ownerCk, { ...PAY, ...BANK, accountNo: '1' });
    expect(bad.status).toBe(422); expect(await bad.text()).toContain('CONG TY TNHH QUANG PHU');
  });
});

describe('trang đặt hàng theo cấu hình', () => {
  const order = (over: Record<string, unknown> = {}) => json('/orders', { items, customer, shippingAddress: addr, paymentMethod: 'cod', ...over });
  it('tắt COD thì khách không đặt COD được, nhân viên vẫn tạo được; phí giao theo cấu hình', async () => {
    await pay({ ...PAY, ...BANK, cod: '', holdWebMinutes: '60' }); await ship({ ...SHIP, hcmFee: '11.000' });
    const q = (await (await json('/cart/quote', { items, provinceCode: 'hcm' })).json()) as { data: { paymentMethods: string[]; shippingFee: number } };
    expect(q.data).toMatchObject({ paymentMethods: ['bank_transfer'], shippingFee: 11000 });
    expect((await order()).status).toBe(422);
    const ok = (await (await order({ paymentMethod: 'bank_transfer' })).json()) as { data: { expiresAt: number; code: string } };
    expect(Math.abs(ok.data.expiresAt - Date.now() - 3_600_000)).toBeLessThan(30_000);
    const input = { items, customer, shippingAddress: addr, paymentMethod: 'cod', shippingOption: { carrier: 'store' } } as never;
    await expect(createOrder(env.DB, input, 'admin', Date.now(), undefined, null, { staffId: 'sc1' })).resolves.toMatchObject({ status: 'confirmed' });
    await expect(pay({ ...PAY })).rejects.toMatchObject({ code: 'bank_in_use' });
  });
  it('nhận tại cửa hàng: tắt thì từ chối, bật thì miễn phí giao và khách thấy địa chỉ', async () => {
    const body = { pickup: true, shippingAddress: { recipientName: customer.name, phone: customer.phone } };
    expect((await order(body)).status).toBe(422);
    await ship({ ...SHIP, pickup: '1', pickupAddress: '12 Nguyễn Huệ', pickupHours: '8:00 đến 17:00' });
    expect(await (await app('/thanh-toan')).text()).toContain('12 Nguyễn Huệ');
    const { data } = (await (await order(body)).json()) as { data: { code: string; total: number } };
    expect(data.total).toBe(500000);
    const v = (await (await app(`/api/v1/orders/track?code=${data.code}&phone=${customer.phone}`)).json()) as { data: { pickup: unknown; shipping_fee: number } };
    expect(v.data).toMatchObject({ pickup: { address: '12 Nguyễn Huệ', hours: '8:00 đến 17:00' }, shipping_fee: 0 });
  });
  it('tắt Tự giao: đơn giao tận nơi không tự giao được, đơn nhận tại cửa hàng vẫn bàn giao được', async () => {
    await env.DB.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('shipping', ?, 1)").bind(JSON.stringify({ store: false, ghn: true, pickup: true, pickupAddress: 'x' })).run();
    const make = async (over: Record<string, unknown>) => { const { data } = (await (await order(over)).json()) as { data: { code: string } }; await env.DB.prepare("UPDATE orders SET status = 'packing' WHERE code = ?").bind(data.code).run(); return data.code; };
    const actor = { type: 'staff' as const, id: 'sc1' };
    await expect(createShipment(env.DB, null, await make({}), { carrier: 'store' }, actor)).rejects.toMatchObject({ code: 'carrier_unavailable' });
    await expect(createShipment(env.DB, null, await make({ pickup: true }), { carrier: 'store' }, actor)).resolves.toBeTruthy();
  });
});

describe('webhook dùng khoá nhập ở trang quản trị', () => {
  it('PayOS gửi thử có chữ ký đúng thì nhận, sai thì từ chối', async () => {
    // Worker dùng khoá chính của môi trường test nên lưu bằng chính môi trường đó
    if (!baseEnv.SETTINGS_KEY) throw new Error('vitest.config phải đặt SETTINGS_KEY');
    await saveKeys(baseEnv as unknown as Env, 'o1', 'payos', payosKeys);
    const data = { orderCode: 123, amount: 3000, description: 'VQRIO123', code: '00', desc: 'success', reference: 'thu-1' };
    const signature = await hmacHex(payosKeys.checksumKey, signString(data));
    expect((await json('/webhooks/payos', { code: '00', success: true, data, signature })).status).toBe(200);
    expect((await json('/webhooks/payos', { code: '00', success: true, data, signature: 'sai' })).status).toBe(401);
  });
});
