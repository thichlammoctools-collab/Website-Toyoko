import { beforeAll, describe, expect, it, vi } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import app from '../src/index';
import { createOrder, transitionOrder } from '../src/data/orders';
import { getOrderView } from '../src/data/order-lookup';
import { ensureRefundRequest } from '../src/data/payments';

const now = Date.now();
const phone = '0938895934';
const address = { recipientName: 'Nguyễn Văn A', phone, provinceCode: 'hcm' as const, ward: 'Phường 10', street: '234 Bình Thới' };
const staff = { type: 'staff' as const, id: 's1' };

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO categories (id, slug, name, created_at, updated_at) VALUES ('cst','may-mai-t','Máy mài',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO warehouses (id, code, name, is_default, created_at) VALUES ('wst','KHOT','Kho',1,?)").bind(now),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('pst1','may-t1','Máy T1','cst',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, allow_backorder, created_at, updated_at) VALUES ('vt1','pst1','T1',300000,1,?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, allow_backorder, is_active, created_at, updated_at) VALUES ('vt2','pst1','T2',200000,1,0,?,?)").bind(now, now),
  ]);
});

const check = async (body: unknown) => (await (await (exports as { default: Fetcher }).default.fetch('https://x/api/v1/cart/check', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json<{ data: { variantId: string; available: boolean; category_slug: string }[] }>()).data;

describe('kiểm tra hàng trong giỏ', () => {
  it('báo hàng còn bán và hàng ngừng bán, kèm danh mục', async () => {
    const data = await check({ ids: ['vt1', 'vt2', 'khong-co'] });
    expect(data.map((v) => [v.variantId, v.available]).sort()).toEqual([['vt1', true], ['vt2', false]]);
    expect(data[0]!.category_slug).toBe('may-mai-t');
  });
  it('tra theo SKU để đặt lại đơn cũ', async () => {
    expect((await check({ skus: ['T1'] })).map((v) => v.variantId)).toEqual(['vt1']);
    expect(await check({})).toEqual([]);
  });
});

describe('đơn đã huỷ: tiền đã trả và hoàn tiền', () => {
  it('đơn chưa huỷ thì không có phần này; huỷ rồi thì có lý do và số tiền chờ hoàn', async () => {
    const o = await createOrder(env.DB, { items: [{ variantId: 'vt1', quantity: 1 }], customer: { name: 'Khách', phone }, shippingAddress: address, shippingOption: { carrier: 'store' }, paymentMethod: 'cod' });
    expect((await getOrderView(env.DB, o.code, phone))!.closed).toBeNull();
    const row = (await env.DB.prepare('SELECT id, status, total FROM orders WHERE code = ?').bind(o.code).first<{ id: string; status: never; total: number }>())!;
    await env.DB.prepare("INSERT INTO payments (id, order_id, provider, amount, status, created_at, paid_at) VALUES (?, ?, 'bank_transfer', ?, 'succeeded', ?, ?)").bind(crypto.randomUUID(), row.id, row.total, now, now).run();
    await transitionOrder(env.DB, row, 'cancelled', staff, 'Hết hàng');
    await ensureRefundRequest(env.DB, row.id, 'Hết hàng');
    const view = (await getOrderView(env.DB, o.code, phone))!;
    expect(view.closed).toMatchObject({ reason: 'Hết hàng', received: row.total, pending: row.total, refunded: 0 });
    expect(view.closed!.at).toBeGreaterThan(0);
    expect(view.store_phone).toBeTruthy();
  });
});

describe('trang lỗi hệ thống', () => {
  /** Cơ sở dữ liệu lỗi ở `times` lần đầu gặp truy vấn khớp `bad`. */
  const broken = (bad: RegExp, times: number) => ({ ...env, DB: new Proxy(env.DB, { get: (db, k) => (k === 'prepare' ? (sql: string) => { if (bad.test(sql) && times-- > 0) throw new Error('db down'); return db.prepare(sql); } : Reflect.get(db, k).bind(db)) }) });
  const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
  const get = (path: string, bad: RegExp, accept: string, times = 1) => app.fetch(new Request('https://x' + path, { headers: { accept } }), broken(bad, times), ctx);

  it('trình duyệt thấy trang lỗi có mã lỗi, lời gọi API vẫn nhận JSON', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const page = await get('/san-pham', /FROM products/, 'text/html');
    expect(page.status).toBe(500);
    expect(page.headers.get('cache-control')).toBe('no-store');
    const html = await page.text();
    expect(html).toContain('Trang đang gặp sự cố');
    expect(html).toMatch(/Mã lỗi <b>[0-9A-F]{6}<\/b>/);
    expect(html).toContain('class="ftr');
    const api = await get('/api/v1/catalog/products', /FROM products/, 'text/html');
    expect(api.headers.get('content-type')).toContain('application/json');
    log.mockRestore();
  });

  it('mất cả cơ sở dữ liệu thì vẫn ra trang tối giản', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const page = await get('/san-pham', /./, 'text/html', 999);
    expect(page.status).toBe(500);
    expect(await page.text()).toContain('Trang đang gặp sự cố');
    log.mockRestore();
  });
});

describe('tìm không ra sản phẩm', () => {
  const page = async (path: string) => (await (exports as { default: Fetcher }).default.fetch('https://x' + path)).text();
  it('gợi ý danh mục, sản phẩm và Zalo; tìm ra thì không hiện', async () => {
    const none = await page('/tim-kiem?q=may+han+xyz');
    expect(none).toContain('Không tìm thấy sản phẩm cho “may han xyz”');
    expect(none).toContain('href="/danh-muc/may-mai-t"');
    expect(none).toContain('https://zalo.me/');
    expect(none).toContain('href="/san-pham/may-t1"');
    expect(await page('/tim-kiem?q=T1')).not.toContain('Không tìm thấy sản phẩm cho');
  });
  it('giỏ hàng hiện khung đang tải trước khi có dữ liệu', async () => {
    expect(await page('/gio-hang')).toContain('Đang tải giỏ hàng…');
  });
});
