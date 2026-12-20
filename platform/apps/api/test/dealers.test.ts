import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { setAccountType, listAccounts } from '../src/data/dealers';
import { listOrders } from '../src/data/admin-orders';
import { hashPassword } from '../src/lib/password';
import { accountFromToken } from '../src/data/accounts';

const now = Date.now();
const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test/api/v1${path}`, init);
const post = (path: string, body: unknown, token?: string) => call(path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const tokenFor = async (accountId: string) => {
  const t = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
  await env.DB.prepare("INSERT INTO sessions (id, subject_type, subject_id, device, ip, expires_at, created_at) VALUES (?, 'customer', ?, 'test', '1.1.1.1', ?, ?)").bind(await sha(t), accountId, now + 3600_000, now).run();
  return t;
};
const addr = { recipientName: 'Người nhận A', phone: '0938895941', provinceCode: 'hcm' as const, ward: 'P10', street: '1 Bình Thới' };
const body = (phone: string) => ({ items: [{ variantId: 'vd1', quantity: 2 }], customer: { name: 'Đại lý A', phone }, shippingAddress: { ...addr, phone }, shippingOption: { carrier: 'store' }, paymentMethod: 'cod' });
let ownerId = ''; let retailTok = ''; let dealerTok = '';

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO categories (id, slug, name, created_at, updated_at) VALUES ('cd','khoan-d','K',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO warehouses (id, code, name, is_default, created_at) VALUES ('wd','KHOD','Kho',1,?)").bind(now),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('pd1','khoan-d1','Máy khoan D1','cd',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, price_dealer, allow_backorder, created_at, updated_at) VALUES ('vd1','pd1','D1',100000,70000,1,?,?)").bind(now, now),
    env.DB.prepare("INSERT INTO customer_accounts (id, email, name, created_at) VALUES ('ad1','daily@dealer.test','Đại lý A',?), ('ad2','le@retail.test','Khách lẻ',?)").bind(now, now, ),
  ]);
  ownerId = (await createFirstOwner(env.DB, { email: 'chu-dl@toyoko.vn', name: 'Chủ', password: 'mat-khau-dai-123' })) as unknown as string;
  retailTok = await tokenFor('ad2');
  dealerTok = await tokenFor('ad1');
});

describe('khách lẻ và đại lý', () => {
  it('không đăng nhập hoặc là khách lẻ thì tính giá lẻ', async () => {
    for (const tok of [undefined, retailTok, 'a'.repeat(64)]) {
      const q = await (await post('/cart/quote', { items: [{ variantId: 'vd1', quantity: 2 }] }, tok)).json() as { data: { subtotal: number } };
      expect(q.data.subtotal).toBe(200000);
    }
  });
  it('đại lý được đánh dấu thì thấy giá đại lý và đơn gắn nhãn đại lý', async () => {
    expect((await accountFromToken(env.DB, dealerTok))!.type).toBe('retail');
    const staff = await env.DB.prepare('SELECT id FROM staff LIMIT 1').first<{ id: string }>();
    await setAccountType(env.DB, staff!.id, 'ad1', { type: 'dealer', company_name: 'Cty A', tax_code: '0312345678' });
    const q = await (await post('/cart/quote', { items: [{ variantId: 'vd1', quantity: 2 }] }, dealerTok)).json() as { data: { subtotal: number } };
    expect(q.data.subtotal).toBe(140000);
    const r = await post('/orders', body('0938895941'), dealerTok);
    expect(r.status).toBe(201);
    const code = ((await r.json()) as { data: { code: string } }).data.code;
    const o = await env.DB.prepare('SELECT customer_type, customer_email, subtotal FROM orders WHERE code = ?').bind(code).first<{ customer_type: string; customer_email: string; subtotal: number }>();
    expect(o).toEqual({ customer_type: 'dealer', customer_email: 'daily@dealer.test', subtotal: 140000 });
    // khách lẻ cùng sản phẩm vẫn giá lẻ
    const r2 = await post('/orders', body('0938895942'), retailTok);
    const c2 = ((await r2.json()) as { data: { code: string } }).data.code;
    expect((await env.DB.prepare('SELECT customer_type, subtotal FROM orders WHERE code = ?').bind(c2).first())).toEqual({ customer_type: 'retail', subtotal: 200000 });
    expect((await listOrders(env.DB, { type: 'dealer', page: 1 })).rows.map((x) => x.code)).toContain(code);
    expect((await listOrders(env.DB, { type: 'dealer', page: 1 })).rows.map((x) => x.code)).not.toContain(c2);
  });
  it('đại lý chưa có giá riêng thì dùng giá lẻ; danh sách và kiểm tra dữ liệu', async () => {
    await env.DB.prepare("UPDATE product_variants SET price_dealer = NULL WHERE id = 'vd1'").run();
    const q = await (await post('/cart/quote', { items: [{ variantId: 'vd1', quantity: 1 }] }, dealerTok)).json() as { data: { subtotal: number } };
    expect(q.data.subtotal).toBe(100000);
    const staff = await env.DB.prepare('SELECT id FROM staff LIMIT 1').first<{ id: string }>();
    await expect(setAccountType(env.DB, staff!.id, 'ad1', { type: 'vip' })).rejects.toThrow();
    await expect(setAccountType(env.DB, staff!.id, 'ad1', { type: 'dealer', tax_code: 'abc' })).rejects.toThrow();
    await expect(setAccountType(env.DB, staff!.id, 'khong-co', { type: 'dealer' })).rejects.toThrow();
    const l = await listAccounts(env.DB, { type: 'dealer', page: 1 });
    expect(l.rows.map((a) => a.email)).toEqual(['daily@dealer.test']);
    expect(l.rows[0]!.orders).toBeGreaterThanOrEqual(1);
  });
  it('trang quản trị: chỉ người có quyền mới đổi loại khách, lọc đơn theo loại', async () => {
    const h = await hashPassword('mat-khau-ban-789');
    await env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('dl-s','ban-dl@toyoko.vn','Bán',?,'role_sales',?,?)").bind(h, now, now).run();
    const web = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
    const ck = async (e: string, p: string, ip: string) => `qp_admin=${await login(env.DB, e, p, ip, 't')}`;
    const owner = await ck('chu-dl@toyoko.vn', 'mat-khau-dai-123', '7.7.7.1'); const sales = await ck('ban-dl@toyoko.vn', 'mat-khau-ban-789', '7.7.7.2');
    const page = await (await web('/quan-tri/khach-hang?type=dealer', { headers: { cookie: owner } })).text();
    expect(page).toContain('daily@dealer.test'); expect(page).not.toContain('le@retail.test');
    expect((await web('/quan-tri/khach-hang', { headers: { cookie: sales } })).status).toBe(200);
    const csrf = /name="_csrf" value="([^"]+)"/.exec(await (await web('/quan-tri/don-hang', { headers: { cookie: sales } })).text())![1]!;
    const res = await web('/quan-tri/khach-hang/ad2', { method: 'POST', headers: { cookie: sales, 'content-type': 'application/x-www-form-urlencoded', origin: 'https://shop.test' }, body: new URLSearchParams({ _csrf: csrf, type: 'dealer' }).toString() });
    expect(res.status).toBe(403);
    const orders = await (await web('/quan-tri/don-hang?type=dealer', { headers: { cookie: owner } })).text();
    expect(orders).toContain('Đại lý');
  });
});
