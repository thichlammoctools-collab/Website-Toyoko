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
  it('tạo yêu cầu hoàn một phần: chặn quá số tiền, bấm hai lần chỉ tạo một, huỷ được khi tạo nhầm', async () => {
    const o = await mk(6, 'bank_transfer');
    const sc = await csrfOf(salesCookie);
    const form = (extra: Record<string, string> = {}) => ({ _csrf: sc, requestId: crypto.randomUUID(), code: o.code, amount: '200.000', reason: 'Giao thiếu phụ kiện', ...extra });
    const send = (f: Record<string, string>, ck = salesCookie) => post('/quan-tri/hoan-tien/tao', ck, f);
    const requests = async () => (await env.DB.prepare('SELECT id, amount, status, reason FROM refund_requests WHERE order_id = (SELECT id FROM orders WHERE code = ?) ORDER BY rowid').bind(o.code).all<{ id: string; amount: number; status: string; reason: string }>()).results;
    const pick = async () => (await call('/quan-tri/hoan-tien/tao?q=' + o.code, { headers: { cookie: salesCookie } })).text();

    expect(await pick()).not.toContain(`don=${o.code}`); // chưa nhận tiền
    expect((await send(form())).status).toBe(409);
    await post(`/quan-tri/don-hang/${o.code}/da-nhan-tien`, cookie, { _csrf: csrf });
    expect(await pick()).toContain(`don=${o.code}`);

    expect((await send(form({ amount: '0' }))).status).toBe(422);
    expect((await send(form({ amount: '-5000' }))).status).toBe(422);
    expect((await send(form({ reason: ' ' }))).status).toBe(422);
    expect((await send(form({ bank: 'Vietcombank' }))).status).toBe(422); // thiếu số tài khoản
    expect((await send(form({ accountNo: '0123456789' }))).status).toBe(422); // thiếu ngân hàng
    expect((await send(form({ accountName: 'NGUYEN VAN A' }))).status).toBe(422);
    expect((await send(form({ bank: 'ACB', accountNo: '12<b>' }))).status).toBe(422);
    expect((await send(form({ amount: String(o.total + 1) }))).status).toBe(409);
    expect(await requests()).toEqual([]);

    const f = form({ bank: 'vcb', accountNo: '0123 456 789', accountName: 'NGUYEN VAN A' });
    expect((await send(f)).status).toBe(303);
    expect((await send(f)).status).toBe(303);
    expect(await requests()).toEqual([{ id: f.requestId, amount: 200000, status: 'pending', reason: 'Giao thiếu phụ kiện' }]);
    expect(await env.DB.prepare('SELECT payee_bank, payee_account_no, payee_account_name FROM refund_requests WHERE id = ?').bind(f.requestId).first()).toEqual({ payee_bank: 'Vietcombank', payee_account_no: '0123456789', payee_account_name: 'NGUYEN VAN A' });
    expect((await send(form({ amount: String(o.total - 200000 + 1) }))).status).toBe(409); // phần đang chờ cũng tính

    const page = await (await call('/quan-tri/hoan-tien', { headers: { cookie } })).text();
    expect(page).toContain('Người tạo: Nhân viên bán');
    for (const t of ['Vietcombank', '0123456789', 'NGUYEN VAN A']) expect(page).toContain(t);
    expect((await post(`/quan-tri/hoan-tien/${f.requestId}/huy`, salesCookie, { _csrf: sc })).status).toBe(303);
    expect((await post(`/quan-tri/hoan-tien/${f.requestId}/huy`, salesCookie, { _csrf: sc })).status).toBe(409);

    const g = form();
    expect((await send(g)).status).toBe(303);
    expect((await post(`/quan-tri/hoan-tien/${g.requestId}/hoan-xong`, cookie, { _csrf: csrf, method: 'cash' })).status).toBe(303);
    expect(await env.DB.prepare('SELECT payment_status FROM orders WHERE code = ?').bind(o.code).first()).toEqual({ payment_status: 'partially_refunded' });
    // Đơn gốc và danh sách đơn phải thể hiện khoản đã hoàn
    const detailHtml = await (await call(`/quan-tri/don-hang/${o.code}`, { headers: { cookie } })).text();
    expect(detailHtml).toContain('Đã hoàn 200.000đ cho khách');
    expect(detailHtml).toContain('id="hoan-tien"');
    const listOf = async (ck: string) => (await call('/quan-tri/don-le?q=' + o.code, { headers: { cookie: ck } })).text();
    expect(await listOf(cookie)).toContain('Đã hoàn 200.000đ');
    await env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('s-kho-xem','kho-xem@toyoko.vn','Kho xem','" + (await hashPassword('mat-khau-kho-789')) + "','role_warehouse',?,?)").bind(now, now).run();
    const whCookie = await session('kho-xem@toyoko.vn', 'mat-khau-kho-789', '2.2.2.44');
    expect(await listOf(whCookie)).toContain(o.code);
    expect(await listOf(whCookie)).not.toContain('Đã hoàn 200.000đ');
    expect(await (await call(`/quan-tri/don-hang/${o.code}`, { headers: { cookie: whCookie } })).text()).not.toContain('Đã hoàn 200.000đ');
    expect((await requests()).map((r) => r.status)).toEqual(['rejected', 'done']);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE entity_type = 'refund_request' AND entity_id IN (?, ?)").bind(f.requestId, g.requestId).first()).toEqual({ n: 3 });
  });
  it('hai yêu cầu cùng lúc không vượt quá tiền đã nhận', async () => {
    const o = await mk(7, 'bank_transfer');
    await post(`/quan-tri/don-hang/${o.code}/da-nhan-tien`, cookie, { _csrf: csrf });
    const rs = await Promise.all([1, 2].map(() => post('/quan-tri/hoan-tien/tao', cookie, { _csrf: csrf, requestId: crypto.randomUUID(), code: o.code, amount: String(o.total), reason: 'Khách trả hàng' })));
    expect(rs.map((r) => r.status).sort()).toEqual([303, 409]);
  });
  it('không huỷ được yêu cầu hệ thống tự tạo; đơn công nợ không tạo được; kho không có quyền tạo', async () => {
    const o = await mk(8, 'bank_transfer');
    await post(`/quan-tri/don-hang/${o.code}/da-nhan-tien`, cookie, { _csrf: csrf });
    await post(`/quan-tri/don-hang/${o.code}/huy`, cookie, { _csrf: csrf, reason: 'Hết hàng' });
    const id = (await env.DB.prepare('SELECT id FROM refund_requests WHERE order_id = (SELECT id FROM orders WHERE code = ?)').bind(o.code).first<{ id: string }>())!.id;
    expect((await post(`/quan-tri/hoan-tien/${id}/huy`, cookie, { _csrf: csrf })).status).toBe(409);

    const d = await mk(9, 'bank_transfer');
    await post(`/quan-tri/don-hang/${d.code}/da-nhan-tien`, cookie, { _csrf: csrf });
    await env.DB.prepare('UPDATE orders SET on_credit = 1 WHERE code = ?').bind(d.code).run();
    expect((await post('/quan-tri/hoan-tien/tao', cookie, { _csrf: csrf, requestId: crypto.randomUUID(), code: d.code, amount: '1000', reason: 'Khách trả hàng' })).status).toBe(409);

    await env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('s-kho-hoan','kho-hoan@toyoko.vn','Kho','" + (await hashPassword('mat-khau-kho-789')) + "','role_warehouse',?,?)").bind(now, now).run();
    const wh = await session('kho-hoan@toyoko.vn', 'mat-khau-kho-789', '2.2.2.4');
    expect((await call('/quan-tri/hoan-tien/tao', { headers: { cookie: wh } })).status).toBe(403);
  });
  it('đăng xuất thì phiên không dùng lại được', async () => {
    const c2 = await session('chu@toyoko.vn', 'mat-khau-dai-123', '2.2.2.9');
    const cs = await csrfOf(c2);
    expect((await post('/quan-tri/dang-xuat', c2, { _csrf: cs })).status).toBe(303);
    expect((await call('/quan-tri/don-hang', { headers: { cookie: c2 } })).status).toBe(302);
  });
});

describe('quản trị: nhân viên và phân quyền', () => {
  const ownerId = () => env.DB.prepare("SELECT id FROM staff WHERE email = 'chu@toyoko.vn'").first<{ id: string }>().then((r) => r!.id);
  const form = (fields: [string, string][]) => ({ method: 'POST', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() });

  it('nhân viên không phải chủ không vào được màn hình nhân sự', async () => {
    expect((await call('/quan-tri/nhan-vien', { headers: { cookie: salesCookie } })).status).toBe(403);
    expect((await call('/quan-tri/phan-quyen', { headers: { cookie: salesCookie } })).status).toBe(403);
    const sc = await csrfOf(salesCookie);
    expect((await post('/quan-tri/nhan-vien/s2/vai-tro', salesCookie, { _csrf: sc, roleId: 'role_owner' })).status).toBe(403);
  });
  it('chủ tạo vai trò mới với quyền chọn; quyền lạ và dấu * bị loại', async () => {
    const r = await call('/quan-tri/phan-quyen', form([['_csrf', csrf], ['name', 'Giao hàng'], ['perm', 'orders.read'], ['perm', 'shipments.write'], ['perm', '*'], ['perm', 'hack.all']]));
    expect(r.status).toBe(303);
    const role = (await env.DB.prepare("SELECT id, permissions FROM roles WHERE name = 'Giao hàng'").first<{ id: string; permissions: string }>())!;
    expect(JSON.parse(role.permissions)).toEqual(['orders.read', 'shipments.write']);
    expect((await call('/quan-tri/phan-quyen', form([['_csrf', csrf], ['name', 'Giao hàng']]))).status).toBe(409);
  });
  it('sửa quyền vai trò; vai trò chủ cửa hàng không sửa/xoá được; vai trò đang dùng không xoá được', async () => {
    const role = (await env.DB.prepare("SELECT id FROM roles WHERE name = 'Giao hàng'").first<{ id: string }>())!;
    expect((await call(`/quan-tri/phan-quyen/${role.id}`, form([['_csrf', csrf], ['name', 'Giao hàng'], ['perm', 'orders.read']]))).status).toBe(303);
    expect(JSON.parse((await env.DB.prepare('SELECT permissions FROM roles WHERE id = ?').bind(role.id).first<{ permissions: string }>())!.permissions)).toEqual(['orders.read']);
    expect((await call('/quan-tri/phan-quyen/role_owner', form([['_csrf', csrf], ['name', 'X'], ['perm', 'orders.read']]))).status).toBe(409);
    expect((await call('/quan-tri/phan-quyen/role_owner/xoa', form([['_csrf', csrf]]))).status).toBe(409);
    expect((await call('/quan-tri/phan-quyen/role_sales/xoa', form([['_csrf', csrf]]))).status).toBe(409); // còn nhân viên dùng
    expect((await call(`/quan-tri/phan-quyen/${role.id}/xoa`, form([['_csrf', csrf]]))).status).toBe(303);
  });
  it('thêm nhân viên mặc định Nhân viên bán hàng, ẩn khoá/đổi vai trò với chủ duy nhất, xoá vai trò phải xác nhận', async () => {
    const html = await (await call('/quan-tri/nhan-vien', { headers: { cookie } })).text();
    expect(html).toContain('<option value="role_sales" selected="">Nhân viên bán hàng</option>');
    expect(html).not.toContain('<option value="role_owner" selected="">');
    expect(html).toContain('(mọi quyền)');
    expect(html).toContain('Chủ duy nhất');
    const owner = (await env.DB.prepare("SELECT id FROM staff WHERE role_id = 'role_owner'").first<{ id: string }>())!;
    expect(html).not.toContain(`/quan-tri/nhan-vien/${owner.id}/vai-tro`);
    expect(html).not.toContain(`/quan-tri/nhan-vien/${owner.id}/khoa`);
    const rolesHtml = await (await call('/quan-tri/phan-quyen', { headers: { cookie } })).text();
    expect(rolesHtml).toContain('data-confirm');
    expect((await call('/quan-tri/nhan-vien', form([['_csrf', csrf], ['name', 'Chưa Vai'], ['email', 'chuavai@toyoko.vn'], ['password', 'mat-khau-dai-123'], ['roleId', '']]))).status).toBe(422);
  });
  it('tạo nhân viên: email trùng, mật khẩu yếu bị từ chối; tạo xong đăng nhập được', async () => {
    const mkStaff = (email: string, password: string) => call('/quan-tri/nhan-vien', form([['_csrf', csrf], ['name', 'Kho Một'], ['email', email], ['password', password], ['roleId', 'role_warehouse']]));
    expect((await mkStaff('kho@toyoko.vn', 'ngan')).status).toBe(422);
    expect((await mkStaff('kho@toyoko.vn', 'mat-khau-kho-789')).status).toBe(303);
    expect((await mkStaff('KHO@toyoko.vn', 'mat-khau-kho-789')).status).toBe(409);
    expect(await session('kho@toyoko.vn', 'mat-khau-kho-789', '4.4.4.4')).not.toBe('');
  });
  it('đổi vai trò, khoá hoặc đặt lại mật khẩu thì phiên cũ bị thu hồi', async () => {
    const id = (await env.DB.prepare("SELECT id FROM staff WHERE email = 'kho@toyoko.vn'").first<{ id: string }>())!.id;
    const ck = await session('kho@toyoko.vn', 'mat-khau-kho-789', '4.4.4.5');
    expect((await call('/quan-tri/don-hang', { headers: { cookie: ck } })).status).toBe(200);
    expect((await call(`/quan-tri/nhan-vien/${id}/vai-tro`, form([['_csrf', csrf], ['roleId', 'role_sales']]))).status).toBe(303);
    expect((await call('/quan-tri/don-hang', { headers: { cookie: ck } })).status).toBe(302);
    const ck2 = await session('kho@toyoko.vn', 'mat-khau-kho-789', '4.4.4.6');
    expect((await call(`/quan-tri/nhan-vien/${id}/khoa`, form([['_csrf', csrf]]))).status).toBe(303);
    expect((await call('/quan-tri/don-hang', { headers: { cookie: ck2 } })).status).toBe(302);
    expect(await session('kho@toyoko.vn', 'mat-khau-kho-789', '4.4.4.7')).toBe('');
    expect((await call(`/quan-tri/nhan-vien/${id}/mo-khoa`, form([['_csrf', csrf]]))).status).toBe(303);
    expect((await call(`/quan-tri/nhan-vien/${id}/mat-khau`, form([['_csrf', csrf], ['password', 'mat-khau-moi-1234']]))).status).toBe(303);
    expect(await session('kho@toyoko.vn', 'mat-khau-kho-789', '4.4.4.8')).toBe('');
    expect(await session('kho@toyoko.vn', 'mat-khau-moi-1234', '4.4.4.9')).not.toBe('');
  });
  it('không khoá hoặc hạ quyền chủ cửa hàng cuối cùng, không tự khoá mình', async () => {
    const id = await ownerId();
    expect((await call(`/quan-tri/nhan-vien/${id}/khoa`, form([['_csrf', csrf]]))).status).toBe(409);
    expect((await call(`/quan-tri/nhan-vien/${id}/vai-tro`, form([['_csrf', csrf], ['roleId', 'role_sales'], ['confirm', 'mat-khau-dai-123']]))).status).toBe(409);
    expect(await env.DB.prepare("SELECT role_id, is_active FROM staff WHERE id = ?").bind(id).first()).toEqual({ role_id: 'role_owner', is_active: 1 });
  });
  it('mọi thay đổi được ghi vào nhật ký', async () => {
    const n = (await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action LIKE 'staff.%' OR action LIKE 'role.%'").first<{ n: number }>())!.n;
    expect(n).toBeGreaterThanOrEqual(8);
  });
});

describe('quản trị: giao hàng', () => {
  it('đóng gói → giao cho hãng → giao thành công; nhân viên bán hàng không được thao tác kho/giao', async () => {
    const o = await mk(20);
    const base = `/quan-tri/don-hang/${o.code}`;
    expect((await post(`${base}/xac-nhan`, cookie, { _csrf: csrf })).status).toBe(303);
    const sc = await csrfOf(salesCookie);
    expect((await post(`${base}/dong-goi`, salesCookie, { _csrf: sc })).status).toBe(403);
    expect((await post(`${base}/dong-goi`, cookie, { _csrf: csrf })).status).toBe(303);
    expect((await post(`${base}/van-chuyen`, salesCookie, { _csrf: sc, carrier: 'store' })).status).toBe(403);
    expect((await post(`${base}/van-chuyen`, cookie, { _csrf: csrf, carrier: 'store', trackingCode: 'TAY123', courier: 'ext', courierName: 'Anh Tư', courierPhone: '0909888777' })).status).toBe(303);
    expect((await post(`${base}/van-chuyen`, cookie, { _csrf: csrf, carrier: 'store' })).status).toBe(409);
    expect((await post(`${base}/da-giao`, cookie, { _csrf: csrf })).status).toBe(303);
    const html = await (await call(base, { headers: { cookie } })).text();
    expect(html).toContain('TAY123');
    expect(html).toContain('Hoàn tất đơn');
  });
});
