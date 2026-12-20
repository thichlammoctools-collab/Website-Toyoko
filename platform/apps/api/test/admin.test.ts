import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createOrder } from '../src/data/orders';
import { createFirstOwner, login } from '../src/admin/auth';
import { hashPassword } from '../src/lib/password';

const now = Date.now();
const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
const address = { recipientName: 'Nguyễn Văn A', phone: '0938895934', provinceCode: 'hcm' as const, ward: 'Phường 10', street: '234 Bình Thới' };
const mk = (n: number, paymentMethod: 'cod' | 'bank_transfer' = 'cod') => createOrder(env.DB, {
  items: [{ variantId: 'va1', quantity: 1 }], customer: { name: 'Khách ' + n, phone: '09388959' + (10 + n) }, shippingAddress: address,
  shippingOption: { carrier: 'store' }, paymentMethod,
});
let cookie = ''; let csrf = ''; let salesCookie = '';

async function session(email: string, password: string, ip: string) {
  const token = await login(env.DB, email, password, ip, 'test');
  return token ? `qp_admin=${token}` : '';
}
async function csrfOf(ck: string) {
  const html = await (await call('/quan-tri/don-hang', { headers: { cookie: ck } })).text();
  return /name="_csrf" value="([^"]+)"/.exec(html)![1]!;
}
const post = (path: string, ck: string, fields: Record<string, string>) =>
  call(path, { method: 'POST', headers: { cookie: ck, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() });

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO categories (id, slug, name, created_at, updated_at) VALUES ('ca','khoan-a','Khoan',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO warehouses (id, code, name, is_default, created_at) VALUES ('wa','KHOA','Kho',1,?)").bind(now),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('pa1','khoan-a1','Máy khoan A1','ca',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, allow_backorder, created_at, updated_at) VALUES ('va1','pa1','A1',1000000,1,?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES ('bank', ?, ?)").bind(JSON.stringify({ bankId: 'VCB', accountNo: '1', accountName: 'X' }), now),
  ]);
  await createFirstOwner(env.DB, { email: 'Chu@Toyoko.vn', name: 'Chủ cửa hàng', password: 'mat-khau-dai-123' });
  await env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('s2','ban@toyoko.vn','Nhân viên bán','" + (await hashPassword('mat-khau-ban-456')) + "','role_sales',?,?)").bind(now, now).run();
  cookie = await session('chu@toyoko.vn', 'mat-khau-dai-123', '2.2.2.2');
  salesCookie = await session('ban@toyoko.vn', 'mat-khau-ban-456', '2.2.2.3');
  csrf = await csrfOf(cookie);
});

describe('quản trị: đăng nhập', () => {
  it('chưa đăng nhập bị chuyển về trang đăng nhập, không lộ dữ liệu', async () => {
    const r = await call('/quan-tri/don-hang');
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe('/quan-tri/dang-nhap');
    expect((await call('/quan-tri/hoan-tien')).status).toBe(302);
  });
  it('sai mật khẩu không đăng nhập được; thử quá nhiều lần bị khoá tạm', async () => {
    expect(await session('chu@toyoko.vn', 'sai-mat-khau', '3.3.3.3')).toBe('');
    expect(await session('khong-co@toyoko.vn', 'x', '3.3.3.4')).toBe('');
    let blocked = false;
    for (let i = 0; i < 12; i++) { try { await login(env.DB, 'chu@toyoko.vn', 'sai', '3.3.3.5', 't'); } catch { blocked = true; } }
    expect(blocked).toBe(true);
  });
  it('trang thiết lập tài khoản đầu tiên không mở khi đã có tài khoản hoặc chưa có mã', async () => {
    expect((await call('/quan-tri/thiet-lap')).status).toBe(404);
    await expect(createFirstOwner(env.DB, { email: 'x@y.vn', name: 'X', password: 'mat-khau-dai-123' })).rejects.toMatchObject({ code: 'already_setup' });
  });
  it('trang quản trị không cho Google lập chỉ mục và không lưu cache', async () => {
    const r = await call('/quan-tri/dang-nhap');
    expect(r.headers.get('cache-control')).toBe('no-store');
    expect(r.headers.get('x-robots-tag')).toContain('noindex');
  });
});

describe('quản trị: đơn hàng', () => {
  it('danh sách, tìm kiếm và chi tiết đơn', async () => {
    const o = await mk(1);
    const list = await (await call('/quan-tri/don-hang', { headers: { cookie } })).text();
    expect(list).toContain(o.code);
    const found = await (await call('/quan-tri/don-hang?q=0938895911', { headers: { cookie } })).text();
    expect(found).toContain(o.code);
    const none = await (await call('/quan-tri/don-hang?q=khongco', { headers: { cookie } })).text();
    expect(none).not.toContain(o.code);
    const d = await call(`/quan-tri/don-hang/${o.code}`, { headers: { cookie } });
    expect(d.status).toBe(200);
    expect(await d.text()).toContain('Xác nhận đơn');
  });
  it('thao tác POST thiếu mã CSRF hoặc sai nguồn bị từ chối', async () => {
    const o = await mk(2);
    expect((await post(`/quan-tri/don-hang/${o.code}/xac-nhan`, cookie, {})).status).toBe(403);
    const r = await call(`/quan-tri/don-hang/${o.code}/xac-nhan`, { method: 'POST', headers: { cookie, origin: 'https://evil.test', 'content-type': 'application/x-www-form-urlencoded' }, body: `_csrf=${csrf}` });
    expect(r.status).toBe(403);
    expect(await env.DB.prepare('SELECT status FROM orders WHERE code = ?').bind(o.code).first()).toEqual({ status: 'pending_confirm' });
  });
  it('xác nhận rồi đóng gói; bấm lần 2 không làm gì sai', async () => {
    const o = await mk(3);
    expect((await post(`/quan-tri/don-hang/${o.code}/xac-nhan`, cookie, { _csrf: csrf })).status).toBe(303);
    expect((await post(`/quan-tri/don-hang/${o.code}/xac-nhan`, cookie, { _csrf: csrf })).status).toBe(409);
    expect((await post(`/quan-tri/don-hang/${o.code}/dong-goi`, cookie, { _csrf: csrf })).status).toBe(303);
    expect(await env.DB.prepare('SELECT status FROM orders WHERE code = ?').bind(o.code).first()).toEqual({ status: 'packing' });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM order_events WHERE order_id = (SELECT id FROM orders WHERE code = ?) AND actor_type = 'staff'").bind(o.code).first()).toEqual({ n: 2 });
  });
  it('huỷ đơn cần lý do; ghi chú nội bộ lưu theo nhân viên', async () => {
    const o = await mk(4);
    expect((await post(`/quan-tri/don-hang/${o.code}/huy`, cookie, { _csrf: csrf, reason: '' })).status).toBe(422);
    expect((await post(`/quan-tri/don-hang/${o.code}/ghi-chu`, cookie, { _csrf: csrf, body: 'Khách hẹn giao chiều' })).status).toBe(303);
    expect((await post(`/quan-tri/don-hang/${o.code}/huy`, cookie, { _csrf: csrf, reason: 'Khách đổi ý' })).status).toBe(303);
    const html = await (await call(`/quan-tri/don-hang/${o.code}`, { headers: { cookie } })).text();
    expect(html).toContain('Khách hẹn giao chiều');
    expect(html).toContain('Khách đổi ý');
  });
  it('đơn chuyển khoản: ghi nhận đã nhận tiền → chờ xác nhận; huỷ đơn đã trả tiền tạo yêu cầu hoàn', async () => {
    const o = await mk(5, 'bank_transfer');
    expect((await post(`/quan-tri/don-hang/${o.code}/da-nhan-tien`, cookie, { _csrf: csrf })).status).toBe(303);
    expect(await env.DB.prepare('SELECT status, payment_status FROM orders WHERE code = ?').bind(o.code).first()).toEqual({ status: 'pending_confirm', payment_status: 'paid' });
    expect((await post(`/quan-tri/don-hang/${o.code}/da-nhan-tien`, cookie, { _csrf: csrf })).status).toBe(409);
    expect((await post(`/quan-tri/don-hang/${o.code}/huy`, cookie, { _csrf: csrf, reason: 'Hết hàng' })).status).toBe(303);
    expect(await env.DB.prepare("SELECT amount, status FROM refund_requests WHERE order_id = (SELECT id FROM orders WHERE code = ?)").bind(o.code).first()).toEqual({ amount: o.total, status: 'pending' });
  });
});

describe('quản trị: hoàn tiền và phân quyền', () => {
  it('nhân viên bán hàng xem được đơn nhưng không duyệt được hoàn tiền', async () => {
    const sc = await csrfOf(salesCookie);
    const id = (await env.DB.prepare("SELECT id FROM refund_requests WHERE status = 'pending' LIMIT 1").first<{ id: string }>())!.id;
    expect((await call('/quan-tri/hoan-tien', { headers: { cookie: salesCookie } })).status).toBe(200);
    expect((await post(`/quan-tri/hoan-tien/${id}/hoan-xong`, salesCookie, { _csrf: sc, method: 'cash' })).status).toBe(403);
  });
  it('chủ cửa hàng ghi nhận hoàn tiền một lần duy nhất', async () => {
    const id = (await env.DB.prepare("SELECT id FROM refund_requests WHERE status = 'pending' LIMIT 1").first<{ id: string }>())!.id;
    expect((await post(`/quan-tri/hoan-tien/${id}/hoan-xong`, cookie, { _csrf: csrf, method: 'bank_transfer', note: 'GD 123' })).status).toBe(303);
    expect((await post(`/quan-tri/hoan-tien/${id}/hoan-xong`, cookie, { _csrf: csrf, method: 'bank_transfer' })).status).toBe(409);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM refunds WHERE note = ?').bind('GD 123').first()).toEqual({ n: 1 });
    expect(await env.DB.prepare("SELECT payment_status FROM orders WHERE id = (SELECT order_id FROM refund_requests WHERE id = ?)").bind(id).first()).toEqual({ payment_status: 'refunded' });
  });
  it('đăng xuất thì phiên không dùng lại được', async () => {
    const c2 = await session('chu@toyoko.vn', 'mat-khau-dai-123', '2.2.2.9');
    const cs = await csrfOf(c2);
    expect((await post('/quan-tri/dang-xuat', c2, { _csrf: cs })).status).toBe(303);
    expect((await call('/quan-tri/don-hang', { headers: { cookie: c2 } })).status).toBe(302);
  });
});
