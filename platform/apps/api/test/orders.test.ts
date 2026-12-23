import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { cancelOrderByCustomer, expirePendingOrders } from '../src/data/orders';
import { getOrderView } from '../src/data/order-lookup';

const api = (path: string, init?: RequestInit & { ip?: string }) =>
  (exports as { default: Fetcher }).default.fetch(`https://shop.test/api/v1${path}`, {
    ...init, headers: { 'content-type': 'application/json', 'cf-connecting-ip': init?.ip ?? '1.1.1.' + Math.floor(Math.random() * 200), ...(init?.headers ?? {}) },
  });
const post = (path: string, body: unknown, ip?: string) => api(path, { method: 'POST', body: JSON.stringify(body), ip });
const now = Date.now();

const address = { recipientName: 'Nguyễn Văn A', phone: '0938895934', provinceCode: 'hcm', ward: 'Phường 10', street: '234 Bình Thới' };
const order = (over: Record<string, unknown> = {}) => ({
  items: [{ variantId: 'vo1', quantity: 1 }], customer: { name: 'Nguyễn Văn A', phone: '0938895934' },
  shippingAddress: address, paymentMethod: 'cod', ...over,
});

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO categories (id, slug, name, created_at, updated_at) VALUES ('co','khoan','Khoan',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO warehouses (id, code, name, is_default, created_at) VALUES ('wo','KHO','Kho chính',1,?)").bind(now),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('po1','khoan-a','Máy khoan A','co',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('po2','khoan-b','Máy khoan B (có tồn kho)','co',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('po3','khoan-c','Máy khoan C (liên hệ)','co',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, allow_backorder, created_at, updated_at) VALUES ('vo1','po1','A1',1000000,1,?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, allow_backorder, created_at, updated_at) VALUES ('vo2','po2','B1',500000,0,?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, allow_backorder, created_at, updated_at) VALUES ('vo3','po3','C1',0,1,?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO inventory (variant_id, warehouse_id, on_hand, reserved, updated_at) VALUES ('vo2','wo',2,0,?)").bind(now),
    env.DB.prepare("INSERT OR IGNORE INTO coupons (id, code, kind, value, max_discount, min_subtotal, per_customer_limit, created_at) VALUES ('cp1','GIAM10','percent',10,50000,500000,1,?)").bind(now),
  ]);
});

describe('báo giá giỏ hàng', () => {
  it('tính giá từ cơ sở dữ liệu, cộng phí ship theo vùng', async () => {
    const r = await post('/cart/quote', { items: [{ variantId: 'vo1', quantity: 2 }], provinceCode: 'hcm' });
    expect(((await r.json()) as { data: Record<string, unknown> }).data).toMatchObject({ subtotal: 2_000_000, shippingFee: 0, total: 2_000_000, paymentMethods: ['cod'] });
    const r2 = await post('/cart/quote', { items: [{ variantId: 'vo1', quantity: 1 }], provinceCode: 'ha-noi' });
    expect(((await r2.json()) as { data: { shippingFee: number; total: number } }).data).toMatchObject({ shippingFee: 45_000, total: 1_045_000 });
  });
  it('áp mã giảm giá có trần, báo lý do khi mã sai', async () => {
    const ok = (await (await post('/cart/quote', { items: [{ variantId: 'vo1', quantity: 1 }], provinceCode: 'hcm', couponCode: 'giam10' })).json()) as { data: { discount: number; coupon: { applied: boolean } } };
    expect(ok.data).toMatchObject({ discount: 50_000, coupon: { applied: true } });
    const bad = (await (await post('/cart/quote', { items: [{ variantId: 'vo1', quantity: 1 }], couponCode: 'KHONGCO' })).json()) as { data: { coupon: { applied: boolean; message: string } } };
    expect(bad.data.coupon.applied).toBe(false);
  });
  it('từ chối sản phẩm không bán, giá liên hệ, quá tồn kho', async () => {
    expect((await post('/cart/quote', { items: [{ variantId: 'khong-co', quantity: 1 }] })).status).toBe(422);
    expect(((await (await post('/cart/quote', { items: [{ variantId: 'vo3', quantity: 1 }] })).json()) as { error: { code: string } }).error.code).toBe('price_on_request');
    const over = await post('/cart/quote', { items: [{ variantId: 'vo2', quantity: 3 }] });
    expect(over.status).toBe(409);
  });
});

describe('đặt hàng', () => {
  it('COD: tạo đơn chờ xác nhận, giá lấy từ máy chủ, có lịch sử và thanh toán', async () => {
    const res = await post('/orders', order({ items: [{ variantId: 'vo1', quantity: 2 }], note: 'Giao giờ hành chính' }));
    expect(res.status).toBe(201);
    const { data } = (await res.json()) as { data: { code: string; status: string; total: number } };
    expect(data).toMatchObject({ status: 'pending_confirm', total: 2_000_000 });
    expect(data.code).toMatch(/^QP\d{6}[A-Z0-9]{4}$/);
    const row = await env.DB.prepare('SELECT o.status, o.customer_id, (SELECT COUNT(*) FROM order_items WHERE order_id = o.id) AS items, (SELECT COUNT(*) FROM order_events WHERE order_id = o.id) AS events, (SELECT provider FROM payments WHERE order_id = o.id) AS provider FROM orders o WHERE code = ?').bind(data.code).first<Record<string, unknown>>();
    expect(row).toMatchObject({ status: 'pending_confirm', items: 1, events: 1, provider: 'cod' });
    expect(row!.customer_id).toBeTruthy();
  });

  it('chuyển khoản: cần cấu hình ngân hàng; có thì trả QR kèm mã đơn và số tiền', async () => {
    const no = await post('/orders', order({ paymentMethod: 'bank_transfer' }));
    expect(no.status).toBe(422);
    await env.DB.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('bank', ?, ?)").bind(JSON.stringify({ bankId: 'VCB', accountNo: '0011223344', accountName: 'CONG TY QUANG PHU' }), now).run();
    const res = await post('/orders', order({ paymentMethod: 'bank_transfer' }));
    const { data } = (await res.json()) as { data: { code: string; status: string } };
    expect(data.status).toBe('pending_payment');
    const view = await getOrderView(env.DB, data.code, '0938895934');
    expect(view!.payment!.qr_url).toContain(`addInfo=${data.code}`);
    expect(view!.payment!.qr_url).toContain('amount=1030000');
  });

  it('từ chối cổng chưa hỗ trợ, mã giảm giá sai, số điện thoại sai', async () => {
    expect((await post('/orders', order({ paymentMethod: 'payos' }))).status).toBe(422);
    expect((await post('/orders', order({ couponCode: 'KHONGCO' }))).status).toBe(422);
    expect((await post('/orders', order({ customer: { name: 'An', phone: '123' } }))).status).toBe(422);
  });

  it('mã giảm giá giới hạn 1 lượt mỗi số điện thoại', async () => {
    const first = await post('/orders', order({ couponCode: 'giam10' }));
    expect(first.status).toBe(201);
    const second = await post('/orders', order({ couponCode: 'GIAM10' }));
    expect(second.status).toBe(422);
  });

  it('giữ hàng khi còn tồn, chặn khi hết, trả lại khi huỷ', async () => {
    const mk = (q: number) => post('/orders', order({ items: [{ variantId: 'vo2', quantity: q }] }));
    const a = await mk(2);
    expect(a.status).toBe(201);
    expect(await env.DB.prepare("SELECT reserved FROM inventory WHERE variant_id = 'vo2'").first()).toEqual({ reserved: 2 });
    expect((await mk(1)).status).toBe(409);
    const { data } = (await a.json()) as { data: { code: string } };
    await cancelOrderByCustomer(env.DB, data.code, '0938895934');
    expect(await env.DB.prepare("SELECT reserved FROM inventory WHERE variant_id = 'vo2'").first()).toEqual({ reserved: 0 });
    const again = await mk(2);
    expect(again.status).toBe(201);
    const c = (await again.json()) as { data: { code: string } };
    await cancelOrderByCustomer(env.DB, c.data.code, '0938895934');
  });
});

describe('tra cứu, huỷ, hết hạn', () => {
  it('tra cứu cần đúng mã đơn và số điện thoại', async () => {
    const { data } = (await (await post('/orders', order())).json()) as { data: { code: string } };
    const ok = await api(`/orders/track?code=${data.code.toLowerCase()}&phone=%2B84938895934`);
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { data: { items: unknown[]; status_label: string } }).data).toMatchObject({ status_label: 'Chờ xác nhận' });
    expect((await api(`/orders/track?code=${data.code}&phone=0912345678`)).status).toBe(404);
  });

  it('khách huỷ được đơn chờ xác nhận, không huỷ được đơn đã xử lý', async () => {
    const { data } = (await (await post('/orders', order())).json()) as { data: { code: string } };
    expect((await post(`/orders/${data.code}/cancel`, { phone: '0938895934' })).status).toBe(200);
    expect((await getOrderView(env.DB, data.code, '0938895934'))!.status).toBe('cancelled');
    const b = (await (await post('/orders', order())).json()) as { data: { code: string } };
    await env.DB.prepare("UPDATE orders SET status = 'packing' WHERE code = ?").bind(b.data.code).run();
    expect((await post(`/orders/${b.data.code}/cancel`, { phone: '0938895934' })).status).toBe(409);
  });

  it('cron huỷ đơn chuyển khoản quá hạn và trả hàng giữ', async () => {
    await env.DB.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('bank', ?, ?)").bind(JSON.stringify({ bankId: 'VCB', accountNo: '1', accountName: 'X' }), now).run();
    const r = await post('/orders', order({ paymentMethod: 'bank_transfer', items: [{ variantId: 'vo2', quantity: 1 }] }));
    const body = await r.clone().text();
    if (r.status !== 201) throw new Error(body);
    const { data } = (await r.json()) as { data: { code: string } };
    expect(await expirePendingOrders(env.DB, now + 10 * 60_000)).toBe(0); // chưa quá hạn
    expect(await expirePendingOrders(env.DB, now + 31 * 60_000)).toBeGreaterThanOrEqual(1);
    expect((await getOrderView(env.DB, data.code, '0938895934'))!.status).toBe('cancelled');
    expect(await env.DB.prepare("SELECT reserved FROM inventory WHERE variant_id = 'vo2'").first()).toEqual({ reserved: 0 });
    expect(await env.DB.prepare("SELECT status FROM payments WHERE order_id = (SELECT id FROM orders WHERE code = ?)").bind(data.code).first()).toEqual({ status: 'cancelled' });
  });

  it('giới hạn tốc độ đặt hàng theo IP', async () => {
    const ip = '9.9.9.9';
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await post('/orders', order({ customer: { name: 'An', phone: '123' } }), ip)).status;
    expect(last).toBe(429);
  });
});

describe('đặt đồng thời và bấm nhiều lần', () => {
  const setup = () => env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('po4','khoan-d','Máy khoan D (còn 1)','co',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, allow_backorder, created_at, updated_at) VALUES ('vo4','po4','D1',700000,0,?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO inventory (variant_id, warehouse_id, on_hand, reserved, updated_at) VALUES ('vo4','wo',1,0,?)").bind(now),
    env.DB.prepare("INSERT OR IGNORE INTO coupons (id, code, kind, value, usage_limit, created_at) VALUES ('cp2','CHI1LAN','amount',20000,1,?)").bind(now),
  ]);
  const status = (r: Response) => r.status;

  it('2 khách cùng đặt món cuối cùng: chỉ 1 người được, không bán lố', async () => {
    await setup();
    const rs = await Promise.all([1, 2, 3].map((i) => post('/orders', order({ items: [{ variantId: 'vo4', quantity: 1 }], customer: { name: 'Khách ' + i, phone: '09388959' + (30 + i) } }))));
    expect(rs.map(status).sort()).toEqual([201, 409, 409]);
    expect(await env.DB.prepare("SELECT reserved FROM inventory WHERE variant_id = 'vo4'").first()).toEqual({ reserved: 1 });
  });

  it('bấm đặt hàng nhiều lần (cùng khoá): chỉ tạo 1 đơn, giữ hàng 1 lần', async () => {
    await setup();
    const key = 'abc12345-key-' + now;
    const body = order({ items: [{ variantId: 'vo2', quantity: 1 }], idempotencyKey: key });
    const rs = await Promise.all([post('/orders', body), post('/orders', body), post('/orders', body)]);
    expect(rs.map(status)).toEqual([201, 201, 201]);
    const codes = new Set((await Promise.all(rs.map((r) => r.json()))).map((j) => (j as { data: { code: string } }).data.code));
    expect(codes.size).toBe(1);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM orders WHERE idempotency_key = ?').bind(key).first()).toEqual({ n: 1 });
    expect((await env.DB.prepare("SELECT reserved FROM inventory WHERE variant_id = 'vo2'").first<{ reserved: number }>())!.reserved).toBe(1);
  });

  it('mã giảm giá giới hạn lượt: đặt song song chỉ 1 đơn dùng được; huỷ đơn thì trả lại lượt', async () => {
    await setup();
    const mk = (i: number) => post('/orders', order({ couponCode: 'CHI1LAN', customer: { name: 'Khách ' + i, phone: '09388959' + (50 + i) } }));
    const rs = await Promise.all([mk(1), mk(2)]);
    expect(rs.map(status).sort()).toEqual([201, 422]);
    expect(await env.DB.prepare("SELECT used_count FROM coupons WHERE id = 'cp2'").first()).toEqual({ used_count: 1 });
    const ok = rs.find((r) => r.status === 201)!;
    const { data } = (await ok.json()) as { data: { code: string; phone: string } };
    await cancelOrderByCustomer(env.DB, data.code, data.phone);
    expect(await env.DB.prepare("SELECT used_count FROM coupons WHERE id = 'cp2'").first()).toEqual({ used_count: 0 });
  });

  it('huỷ đơn 2 lần/đồng thời: chỉ trả hàng giữ 1 lần; đơn đã thanh toán không tự huỷ được', async () => {
    await setup();
    const { data } = (await (await post('/orders', order({ items: [{ variantId: 'vo2', quantity: 1 }] }))).json()) as { data: { code: string } };
    const before = (await env.DB.prepare("SELECT reserved FROM inventory WHERE variant_id = 'vo2'").first<{ reserved: number }>())!.reserved;
    const rs = await Promise.allSettled([cancelOrderByCustomer(env.DB, data.code, '0938895934'), cancelOrderByCustomer(env.DB, data.code, '0938895934')]);
    expect(rs.filter((r) => r.status === 'fulfilled').length).toBe(1);
    expect((await env.DB.prepare("SELECT reserved FROM inventory WHERE variant_id = 'vo2'").first<{ reserved: number }>())!.reserved).toBe(before - 1);
    const p = (await (await post('/orders', order({ items: [{ variantId: 'vo1', quantity: 1 }] }))).json()) as { data: { code: string } };
    await env.DB.prepare("UPDATE orders SET payment_status = 'paid' WHERE code = ?").bind(p.data.code).run();
    expect((await post(`/orders/${p.data.code}/cancel`, { phone: '0938895934' })).status).toBe(409);
  });
});
