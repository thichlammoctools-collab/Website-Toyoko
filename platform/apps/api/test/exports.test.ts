import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { hashPassword } from '../src/lib/password';
import { cell } from '../src/data/exports';
import { createOrder } from '../src/data/orders';

const now = Date.now();
const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
let acctCk = ''; let salesCk = '';
const sess = async (e: string, p: string, ip: string) => `qp_admin=${await login(env.DB, e, p, ip, 't')}`;
const vnDay = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);
const addr = { recipientName: 'A', phone: '0938895934', provinceCode: 'hcm' as const, ward: 'P10', street: '1 Bình Thới' };

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO categories (id, slug, name, created_at, updated_at) VALUES ('ce','khoan-e','K',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO warehouses (id, code, name, is_default, created_at) VALUES ('we','KHOE','Kho',1,?)").bind(now),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('pe1','khoan-e1','Máy khoan E1','ce',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, allow_backorder, created_at, updated_at) VALUES ('ve1','pe1','E1',200000,1,?,?)").bind(now, now),
  ]);
  await createFirstOwner(env.DB, { email: 'chu@toyoko.vn', name: 'Chủ', password: 'mat-khau-dai-123' });
  const h = await hashPassword('mat-khau-kho-456');
  await env.DB.batch([
    env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('e1','ketoan@toyoko.vn','Kế toán',?,'role_accountant',?,?)").bind(h, now, now),
    env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('e2','ban@toyoko.vn','Bán',?,'role_sales',?,?)").bind(h, now, now),
  ]);
  acctCk = await sess('ketoan@toyoko.vn', 'mat-khau-kho-456', '7.7.7.1');
  salesCk = await sess('ban@toyoko.vn', 'mat-khau-kho-456', '7.7.7.2');
});

describe('xuất file MISA', () => {
  it('ô CSV chặn công thức Excel và đóng ngoặc kép', () => {
    expect(cell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(cell('a,b')).toBe('"a,b"');
    expect(cell(-5)).toBe('-5');
    expect(cell(null)).toBe('');
  });
  it('kế toán tải được file bán hàng của đơn đã giao; đơn chưa giao không có', async () => {
    const done = await createOrder(env.DB, { items: [{ variantId: 've1', quantity: 2 }], customer: { name: '=cmd|calc', phone: '0938895911' }, shippingAddress: addr, shippingOption: { carrier: 'store' }, paymentMethod: 'cod' });
    const open = await createOrder(env.DB, { items: [{ variantId: 've1', quantity: 1 }], customer: { name: 'Chưa giao', phone: '0938895912' }, shippingAddress: addr, shippingOption: { carrier: 'store' }, paymentMethod: 'cod' });
    await env.DB.prepare("UPDATE orders SET status = 'delivered', delivered_at = ? WHERE code = ?").bind(now, done.code).run();
    const day = vnDay(now);
    const r = await call(`/quan-tri/xuat-misa/tai?type=ban-hang&from=${day}&to=${day}`, { headers: { cookie: acctCk } });
    expect(r.status).toBe(200);
    expect(r.headers.get('content-disposition')).toContain('misa-ban-hang');
    const csv = await r.text();
    expect(csv).toContain(done.code);
    expect(csv).toContain("'=cmd|calc");
    expect(csv).toContain('Máy khoan E1');
    expect(csv).not.toContain(open.code);
    const hh = await (await call(`/quan-tri/xuat-misa/tai?type=hang-hoa&from=${day}&to=${day}`, { headers: { cookie: acctCk } })).text();
    expect(hh).toContain('E1');
  });
  it('nhân viên bán hàng không tải được; khoảng ngày sai bị từ chối', async () => {
    const day = vnDay(now);
    expect((await call(`/quan-tri/xuat-misa/tai?type=ban-hang&from=${day}&to=${day}`, { headers: { cookie: salesCk } })).status).toBe(403);
    expect((await call(`/quan-tri/xuat-misa/tai?type=ban-hang&from=2020-01-01&to=2026-01-01`, { headers: { cookie: acctCk } })).status).toBe(422);
    expect((await call(`/quan-tri/xuat-misa/tai?type=la&from=${day}&to=${day}`, { headers: { cookie: acctCk } })).status).toBeGreaterThanOrEqual(400);
  });
});

describe('llms.txt', () => {
  it('có tệp, và không lộ ra khi chạy thử', async () => {
    const r = await call('/llms.txt');
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('text/plain');
  });
});
