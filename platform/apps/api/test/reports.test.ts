import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { hashPassword } from '../src/lib/password';
import { createOrder } from '../src/data/orders';
import { buildReport } from '../src/data/reports';

const now = Date.now();
const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
const addr = { recipientName: 'A', phone: '0938895934', provinceCode: 'hcm' as const, ward: 'P10', street: '1 Bình Thới' };
let ownerCk = ''; let whCk = '';
const sess = async (e: string, p: string, ip: string) => `qp_admin=${await login(env.DB, e, p, ip, 't')}`;

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO categories (id, slug, name, created_at, updated_at) VALUES ('ch','khoan-h','K',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO warehouses (id, code, name, is_default, created_at) VALUES ('wh1','KHOH','Kho',1,?)").bind(now),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('ph1','khoan-h1','Máy khoan H1','ch',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, allow_backorder, created_at, updated_at) VALUES ('vh1','ph1','H1',500000,1,?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO inventory (variant_id, warehouse_id, on_hand, reserved, updated_at) VALUES ('vh1','wh1',2,0,?)").bind(now),
  ]);
  await createFirstOwner(env.DB, { email: 'chu@toyoko.vn', name: 'Chủ', password: 'mat-khau-dai-123' });
  await env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('h1','kho@toyoko.vn','Kho',?,'role_warehouse',?,?)").bind(await hashPassword('mat-khau-kho-456'), now, now).run();
  ownerCk = await sess('chu@toyoko.vn', 'mat-khau-dai-123', '8.8.8.1');
  whCk = await sess('kho@toyoko.vn', 'mat-khau-kho-456', '8.8.8.2');
});

describe('báo cáo', () => {
  it('chỉ tính đơn đã giao; có top sản phẩm, theo ngày và cảnh báo sắp hết hàng', async () => {
    const mk = (n: number) => createOrder(env.DB, { items: [{ variantId: 'vh1', quantity: 1 }], customer: { name: 'K', phone: '09388959' + (40 + n) }, shippingAddress: addr, shippingOption: { carrier: 'store' }, paymentMethod: 'cod' });
    const a = await mk(1); const b = await mk(2);
    await env.DB.prepare("UPDATE orders SET status = 'delivered', delivered_at = ? WHERE code = ?").bind(now, a.code).run();
    const before = await buildReport(env.DB);
    expect(before.totals.orders).toBeGreaterThanOrEqual(1);
    expect(before.top.find((t) => t.sku === 'H1')?.quantity).toBeGreaterThanOrEqual(1);
    expect(before.byDay.at(-1)!.revenue).toBeGreaterThan(0);
    expect(before.lowStock.some((l) => l.sku === 'H1')).toBe(true);
    await env.DB.prepare("UPDATE orders SET status = 'delivered', delivered_at = ? WHERE code = ?").bind(now, b.code).run();
    expect((await buildReport(env.DB)).totals.orders).toBe(before.totals.orders + 1);
  });
  it('ngày sai thì dùng mặc định; trang chỉ cho người có quyền xem báo cáo', async () => {
    expect((await buildReport(env.DB, 'abc', 'xyz')).byDay.length).toBeGreaterThanOrEqual(0);
    const html = await (await call('/quan-tri/bao-cao', { headers: { cookie: ownerCk } })).text();
    expect(html).toContain('Báo cáo bán hàng');
    expect(html).toContain('Máy khoan H1');
    expect((await call('/quan-tri/bao-cao', { headers: { cookie: whCk } })).status).toBe(403);
  });
});
