import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { loginWithGoogle } from '../src/data/accounts';
import { activateWarranty } from '../src/data/admin-extra';
import { approveWarrantyRequest } from '../src/data/warranty-requests';

const DB = env.DB;
type Json = { data: any; error?: { code: string; message: string } };
const call = async (method: string, path: string, token?: string, body?: unknown) => {
  const r = await (exports as { default: Fetcher }).default.fetch(`https://shop.test/api/v1${path}`, { method, headers: { 'content-type': 'application/json', 'cf-connecting-ip': '7.7.7.7', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, headers: r.headers, ...(await r.json() as Json) };
};
const signIn = async (email: string) => (await loginWithGoogle(DB, { sub: `g-${email}`, email, name: null }, '', '')).token;
const order = (phone: string, email?: string) => ({
  items: [{ variantId: 'vcp', quantity: 2 }], customer: { name: 'Khách CP', phone, email },
  shippingAddress: { recipientName: 'Khách CP', phone, provinceCode: 'hcm', ward: 'Phường 10', street: '1 Bình Thới' }, paymentMethod: 'cod',
});
let an = ''; let binh = '';

beforeAll(async () => {
  await DB.batch([
    DB.prepare("INSERT OR IGNORE INTO categories (id, slug, name, created_at, updated_at) VALUES ('ccp','cp','CP',1,1)"),
    DB.prepare("INSERT OR IGNORE INTO warehouses (id, code, name, is_default, created_at) VALUES ('wcp','KHOCP','Kho',1,1)"),
    DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, warranty_months, created_at, updated_at) VALUES ('pcp','khoan-cp','Máy khoan CP','ccp',12,1,1)"),
    DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, allow_backorder, created_at, updated_at) VALUES ('vcp','pcp','CP1',100000,1,1,1)"),
  ]);
  an = await signIn('an-cp@example.com'); binh = await signIn('binh-cp@example.com');
});

describe('tài khoản khách: đơn hàng', () => {
  it('chưa đăng nhập thì mọi địa chỉ /me đều bị từ chối', async () => {
    for (const [m, p] of [['GET', '/me'], ['PUT', '/me'], ['GET', '/me/orders'], ['GET', '/me/orders/X'], ['POST', '/me/orders/X/cancel'], ['POST', '/me/orders/link'], ['GET', '/me/payments'], ['GET', '/me/warranties'], ['POST', '/me/warranties/link'], ['POST', '/me/warranties/X/claims']] as const)
      expect((await call(m, p, undefined, m === 'GET' ? undefined : {})).status, `${m} ${p}`).toBe(401);
  });

  it('đặt hàng khi đăng nhập thì đơn vào tài khoản dù dùng email khác; người khác không xem hay huỷ được', async () => {
    const o = (await call('POST', '/orders', an, order('0938895001', 'cong-ty@example.com'))).data;
    const list = await call('GET', '/me/orders', an);
    expect(list.data.rows[0]).toMatchObject({ code: o.code, first_item: 'Máy khoan CP', item_count: 1, status_label: 'Chờ xác nhận' });
    expect(list.headers.get('cache-control')).toBe('no-store');
    expect(list.data.counts).toEqual({ all: 1, open: 1, shipping: 0, done: 0, cancelled: 0 });
    expect((await call('GET', `/me/orders/${o.code}`, an)).data).toMatchObject({ remaining: o.total, can_cancel: true, payments: [], warranty_skus: [] });
    expect((await call('GET', `/me/orders/${o.code}`, binh)).status).toBe(404);
    expect((await call('POST', `/me/orders/${o.code}/cancel`, binh)).status).toBe(404);
    expect((await call('GET', '/me/orders?group=cancelled', an)).data.rows).toEqual([]);
    expect((await call('POST', `/me/orders/${o.code}/cancel`, an)).status).toBe(200);
    expect((await call('GET', '/me/orders?group=cancelled', an)).data.rows[0].code).toBe(o.code);
    expect((await call('GET', '/me/orders', an)).data.counts).toMatchObject({ all: 1, open: 0, cancelled: 1 });
    expect((await call('GET', '/me/orders', binh)).data.counts.all).toBe(0);
  });

  it('bỏ trống email thì dùng email tài khoản để gửi thông báo', async () => {
    const o = (await call('POST', '/orders', an, order('0938895002'))).data;
    expect(await DB.prepare('SELECT customer_email FROM orders WHERE code = ?').bind(o.code).first('customer_email')).toBe('an-cp@example.com');
  });

  it('thêm đơn cũ cần đúng mã đơn và số điện thoại; đơn đã có chủ thì không lấy được', async () => {
    const o = (await call('POST', '/orders', undefined, order('0938895003'))).data;
    expect((await call('GET', `/me/orders/${o.code}`, binh)).status).toBe(404);
    expect((await call('POST', '/me/orders/link', binh, { code: o.code, phone: '0938895999' })).status).toBe(404);
    expect((await call('POST', '/me/orders/link', binh, { code: o.code, phone: '0938895003' })).status).toBe(200);
    expect((await call('GET', `/me/orders/${o.code}`, binh)).status).toBe(200);
    expect((await call('POST', '/me/orders/link', an, { code: o.code, phone: '0938895003' })).error?.code).toBe('order_linked');
  });

  it('nhập số điện thoại của người khác vào hồ sơ không làm lộ đơn của họ', async () => {
    const o = (await call('POST', '/orders', undefined, order('0938895004'))).data;
    await call('PUT', '/me', an, { name: 'An', phone: '0938895004', address: null });
    expect((await call('GET', '/me/orders', an)).data.rows.map((x: { code: string }) => x.code)).not.toContain(o.code);
  });
});

describe('tài khoản khách: giao hàng và thanh toán', () => {
  it('thấy vận đơn, hành trình, khoản đã trả, tiền hoàn và số còn phải trả', async () => {
    const token = await signIn('cuong-cp@example.com');
    const o = (await call('POST', '/orders', token, order('0938895005'))).data;
    const id = await DB.prepare('SELECT id FROM orders WHERE code = ?').bind(o.code).first<string>('id');
    await DB.batch([
      DB.prepare("UPDATE orders SET status = 'shipping' WHERE id = ?").bind(id),
      DB.prepare("INSERT INTO shipments (id, order_id, carrier, tracking_code, status, created_at, updated_at) VALUES ('scp', ?, 'ghn', 'GHNCP1', 'shipping', 1, 1), ('scp0', ?, 'ghn', 'GHNHUY', 'cancelled', 1, 1)").bind(id, id),
      DB.prepare("INSERT INTO shipment_events (id, shipment_id, carrier_status, description, occurred_at, created_at) VALUES ('ecp', 'scp', 'delivering', 'Đang giao tới khách', 5, 5)"),
      DB.prepare("INSERT INTO payments (id, order_id, provider, method, amount, status, reference, note, paid_at, created_at) VALUES ('pay1', ?1, 'bank_transfer', 'bank_transfer', 50000, 'succeeded', 'FT001', 'ghi chú nội bộ', 10, 10), ('pay2', ?1, 'cod', 'cash', 70000, 'cancelled', 'NHAM', NULL, 11, 11)").bind(id),
      DB.prepare("INSERT INTO refunds (id, order_id, amount, method, note, created_at) VALUES ('rf1', ?, 20000, 'bank_transfer', 'nội bộ', 20)").bind(id),
    ]);
    expect((await call('GET', '/me/orders?group=delivery', token)).data.rows[0]).toMatchObject({ code: o.code, tracking_code: 'GHNCP1', carrier: 'ghn' });
    const d = (await call('GET', `/me/orders/${o.code}`, token)).data;
    expect(d.shipments).toEqual([{ carrier: 'GHN', tracking_code: 'GHNCP1', tracking_url: expect.stringContaining('GHNCP1'), events: [{ description: 'Đang giao tới khách', occurred_at: 5 }] }]);
    expect(d.remaining).toBe(o.total - 50000);
    const p = await call('GET', '/me/payments', token);
    expect(p.data.rows).toEqual([
      { kind: 'refund', method: 'bank_transfer', amount: 20000, reference: null, at: 20, code: o.code },
      { kind: 'payment', method: 'bank_transfer', amount: 50000, reference: 'FT001', at: 10, code: o.code },
    ]);
    expect(p.data.due).toMatchObject([{ code: o.code, remaining: o.total - 50000 }]);
    expect((await call('GET', '/me/payments', binh)).data.rows).toEqual([]);
    await DB.prepare("UPDATE orders SET status = 'delivered' WHERE id = ?").bind(id).run();
    expect((await call('GET', `/me/orders/${o.code}`, token)).data.warranty_skus).toEqual(['CP1']);
  });

  it('danh sách dài thì chia trang, không mất đơn', async () => {
    const token = await signIn('nhieu-cp@example.com');
    const id = await DB.prepare("SELECT id FROM customer_accounts WHERE email = 'nhieu-cp@example.com'").first<string>('id');
    await DB.batch(Array.from({ length: 23 }, (_, i) => DB.prepare("INSERT INTO orders (id, code, account_id, channel, status, payment_method, subtotal, total, customer_name, customer_phone, shipping_address, created_at, updated_at) VALUES (?, ?, ?, 'web', 'delivered', 'cod', 1, 1, 'N', '0938895006', '{}', ?, 1)").bind(`ncp${i}`, `NCP${i}`, id, i + 1)));
    const a = (await call('GET', '/me/orders?page=1', token)).data; const b = (await call('GET', '/me/orders?page=2', token)).data;
    expect([a.rows.length, a.hasMore, b.rows.length, b.hasMore]).toEqual([20, true, 3, false]);
    expect(new Set([...a.rows, ...b.rows].map((x: { code: string }) => x.code)).size).toBe(23);
  });
});

describe('tài khoản khách: bảo hành', () => {
  it('thêm bằng serial và số điện thoại, gửi yêu cầu bảo hành; tài khoản khác không gửi được', async () => {
    const w = await activateWarranty(DB, 'nv', { serial: 'SNCP1', phone: '0938895007', sku: 'CP1', source: 'store' });
    expect((await call('POST', '/me/warranties/link', an, { serial: 'SNCP1', phone: '0938895000' })).status).toBe(404);
    expect((await call('GET', '/me/warranties', an)).data.warranties).toEqual([]);
    expect((await call('POST', '/me/warranties/link', an, { serial: 'sncp1', phone: '0938 895 007' })).status).toBe(200);
    expect((await call('POST', `/me/warranties/${w.code}/claims`, binh, { description: 'Máy không lên nguồn' })).status).toBe(404);
    expect((await call('POST', `/me/warranties/${w.code}/claims`, an, { description: 'Máy không lên nguồn' })).status).toBe(201);
    const list = await call('GET', '/me/warranties', an);
    expect(list.data.warranties).toMatchObject([{ code: w.code, serial: 'SNCP1', active: true, claims: [{ status: 'received', description: 'Máy không lên nguồn' }] }]);
    expect(JSON.stringify(list.data)).not.toContain('0938895007');
  });

  it('kích hoạt khi đăng nhập: thấy chờ duyệt, duyệt xong thì sản phẩm vào tài khoản', async () => {
    const fd = new FormData();
    for (const [k, v] of Object.entries({ serial: 'SNCP2', sku: 'CP1', phone: '0938895008', source: 'store', account_token: binh })) fd.set(k, v);
    const r = await (exports as { default: Fetcher }).default.fetch('https://shop.test/bao-hanh/kich-hoat', { method: 'POST', body: fd, redirect: 'manual' });
    expect(r.status).toBe(303);
    expect((await call('GET', '/me/warranties', binh)).data).toMatchObject({ warranties: [], requests: [{ serial: 'SNCP2', status: 'pending' }] });
    const id = await DB.prepare("SELECT id FROM warranty_requests WHERE serial = 'SNCP2'").first<string>('id');
    await approveWarrantyRequest(DB, 'nv', id!, { sku: 'CP1', source: 'store' });
    expect((await call('GET', '/me/warranties', binh)).data).toMatchObject({ requests: [], warranties: [{ serial: 'SNCP2' }] });
  });
});

describe('tài khoản khách: thông tin cá nhân', () => {
  it('lưu và đọc lại; số điện thoại, tỉnh sai thì từ chối', async () => {
    const address = { provinceCode: 'hcm', ward: 'Phường 10', street: '1 Bình Thới' };
    expect((await call('PUT', '/me', an, { name: 'Nguyễn An', phone: '0938 895 009', address })).status).toBe(200);
    expect((await call('GET', '/me', an)).data).toEqual({ email: 'an-cp@example.com', name: 'Nguyễn An', type: 'retail', phone: '0938895009', address });
    expect(await DB.prepare("SELECT contact_phone, address FROM customer_accounts WHERE email = 'an-cp@example.com'").first()).toEqual({ contact_phone: '0938895009', address: '1 Bình Thới, Phường 10, TP. Hồ Chí Minh' });
    expect((await call('PUT', '/me', an, { name: 'An', phone: '123', address: null })).status).toBe(422);
    expect((await call('PUT', '/me', an, { name: 'An', phone: '0938895009', address: { ...address, provinceCode: 'xx' } })).status).toBe(422);
  });
  it('đại lý tự sửa thông tin không ghi đè hồ sơ do nhân viên quản lý', async () => {
    const token = await signIn('dl-cp@example.com');
    await DB.prepare("UPDATE customer_accounts SET type = 'dealer', contact_phone = '0900000001', address = 'Kho đại lý' WHERE email = 'dl-cp@example.com'").run();
    await call('PUT', '/me', token, { name: 'Đại lý', phone: '0938895010', address: { provinceCode: 'hcm', ward: 'P1', street: '2 ABC' } });
    expect(await DB.prepare("SELECT contact_phone, address, phone FROM customer_accounts WHERE email = 'dl-cp@example.com'").first()).toEqual({ contact_phone: '0900000001', address: 'Kho đại lý', phone: '0938895010' });
  });
});
