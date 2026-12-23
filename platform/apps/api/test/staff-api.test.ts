import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner } from '../src/admin/auth';
import { hashPassword } from '../src/lib/password';
import { createOrder } from '../src/data/orders';

const now = Date.now();
const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test/api/v1${path}`, init);
const post = (path: string, body: unknown, token?: string) => call(path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
const get = (path: string, token?: string) => call(path, { headers: token ? { authorization: `Bearer ${token}` } : {} });
let owner = ''; let sales = ''; let wh = '';
const addr = { recipientName: 'A', phone: '0938895934', provinceCode: 'hcm' as const, ward: 'P10', street: '1 Bình Thới' };
const loginAs = async (email: string, password: string) => ((await (await post('/staff/login', { email, password })).json()) as { data: { token: string } }).data.token;

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO categories (id, slug, name, created_at, updated_at) VALUES ('cg','khoan-g','K',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO warehouses (id, code, name, is_default, created_at) VALUES ('wg','KHOG','Kho',1,?)").bind(now),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('pg1','khoan-g1','Máy khoan G1','cg',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, allow_backorder, created_at, updated_at) VALUES ('vg1','pg1','G1',100000,1,?,?)").bind(now, now),
  ]);
  await createFirstOwner(env.DB, { email: 'chu@toyoko.vn', name: 'Chủ', password: 'mat-khau-dai-123' });
  const h = await hashPassword('mat-khau-kho-456');
  await env.DB.batch([
    env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('g1','ban@toyoko.vn','Bán',?,'role_sales',?,?)").bind(h, now, now),
    env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('g2','kho@toyoko.vn','Kho',?,'role_warehouse',?,?)").bind(h, now, now),
  ]);
  owner = await loginAs('chu@toyoko.vn', 'mat-khau-dai-123');
  sales = await loginAs('ban@toyoko.vn', 'mat-khau-kho-456');
  wh = await loginAs('kho@toyoko.vn', 'mat-khau-kho-456');
});

describe('API app nhân viên', () => {
  it('đăng nhập sai bị từ chối; không có token thì 401', async () => {
    expect((await post('/staff/login', { email: 'ban@toyoko.vn', password: 'sai' })).status).toBe(401);
    expect((await get('/staff/orders')).status).toBe(401);
    expect((await get('/staff/orders', 'token-khong-hop-le-xxxxxxxxxxxx')).status).toBe(401);
    expect(((await (await get('/staff/me', sales)).json()) as { data: { name: string } }).data.name).toBe('Bán');
  });
  it('xử lý đơn: xác nhận, đóng gói, giao; đúng quyền theo vai trò', async () => {
    const o = await createOrder(env.DB, { items: [{ variantId: 'vg1', quantity: 1 }], customer: { name: 'K', phone: '0938895930' }, shippingAddress: addr, shippingOption: { carrier: 'store' }, paymentMethod: 'cod' });
    const list = await (await get('/staff/orders?q=' + o.code, sales)).json() as { data: { code: string }[] };
    expect(list.data[0]!.code).toBe(o.code);
    // Số yêu cầu hoàn tiền chỉ trả về cho người được xem hoàn tiền
    const meta = async (t: string) => ((await (await get('/staff/orders', t)).json()) as { meta: Record<string, unknown> }).meta;
    expect(await meta(sales)).toHaveProperty('pendingRefunds'); expect(await meta(wh)).not.toHaveProperty('pendingRefunds');
    expect((await get(`/staff/orders/${o.code}`, sales)).status).toBe(200);
    expect((await post(`/staff/orders/${o.code}/confirm`, {}, wh)).status).toBe(403); // thủ kho không xác nhận đơn
    expect((await post(`/staff/orders/${o.code}/confirm`, {}, sales)).status).toBe(200);
    expect((await post(`/staff/orders/${o.code}/pack`, {}, sales)).status).toBe(403); // bán hàng không đóng gói
    expect((await post(`/staff/orders/${o.code}/pack`, {}, wh)).status).toBe(200);
    expect((await post(`/staff/orders/${o.code}/handover`, { trackingCode: 'T1' }, wh)).status).toBe(200);
    expect((await post(`/staff/orders/${o.code}/delivered`, {}, wh)).status).toBe(200);
    const d = await (await get(`/staff/orders/${o.code}`, sales)).json() as { data: { order: { status: string } } };
    expect(d.data.order.status).toBe('delivered');
    expect((await post(`/staff/orders/${o.code}/confirm`, {}, sales)).status).toBeGreaterThanOrEqual(400); // sai trạng thái
    expect((await post(`/staff/orders/${o.code}/khong-co`, {}, sales)).status).toBe(404);
  });
  it('hoàn hàng và hoàn tiền trong app', async () => {
    const o = await createOrder(env.DB, { items: [{ variantId: 'vg1', quantity: 1 }], customer: { name: 'K', phone: '0938895931' }, shippingAddress: addr, shippingOption: { carrier: 'store' }, paymentMethod: 'cod' });
    for (const a of ['confirm', 'pack']) expect((await post(`/staff/orders/${o.code}/${a}`, {}, a === 'confirm' ? sales : wh)).status).toBe(200);
    expect((await post(`/staff/orders/${o.code}/handover`, { carrier: 'store', trackingCode: 'T2' }, wh)).status).toBe(200);
    expect((await post(`/staff/orders/${o.code}/returning`, {}, wh)).status).toBe(200);
    expect((await post(`/staff/orders/${o.code}/returned`, {}, wh)).status).toBe(200);
    const row = await env.DB.prepare('SELECT id FROM orders WHERE code = ?').bind(o.code).first<{ id: string }>();
    await env.DB.prepare("INSERT INTO refund_requests (id, order_id, amount, reason, created_at) VALUES ('rq-app1', ?, 50000, 'test', ?)").bind(row!.id, Date.now()).run();
    const l = await (await get('/staff/refunds', sales)).json() as { data: { pending: { id: string }[] } };
    expect(l.data.pending.some((r) => r.id === 'rq-app1')).toBe(true);
    expect((await post('/staff/refunds/rq-app1/done', { method: 'cash' }, wh)).status).toBe(403);
    expect((await post('/staff/refunds/rq-app1/done', { method: 'cash' }, owner)).status).toBe(200);
    expect((await post('/staff/refunds/rq-app1/done', { method: 'cash' }, owner)).status).toBe(409);
  });
  it('kho: nhập kho và kiểm kê; bán hàng không có quyền', async () => {
    expect((await post('/staff/stock/vg1/receive', { qty: 5 }, wh)).status).toBe(200);
    expect((await post('/staff/stock/vg1/count', { qty: 4 }, wh)).status).toBe(200);
    expect((await post('/staff/stock/vg1/receive', { qty: 5 }, sales)).status).toBe(403);
    expect((await post('/staff/stock/vg1/receive', { qty: -1 }, wh)).status).toBe(422);
    const s = await (await get('/staff/stock?q=G1', wh)).json() as { data: { on_hand: number }[] };
    expect(s.data[0]!.on_hand).toBe(4);
  });
  it('đăng xuất thì token hết hiệu lực', async () => {
    const t = await loginAs('ban@toyoko.vn', 'mat-khau-kho-456');
    expect((await get('/staff/me', t)).status).toBe(200);
    await post('/staff/logout', {}, t);
    expect((await get('/staff/me', t)).status).toBe(401);
  });
});
