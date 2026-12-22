import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { createAccount, setAccountType, listAccounts } from '../src/data/dealers';
import { dealerBoard, filterDealers } from '../src/data/dealer-stats';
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
let retailTok = ''; let dealerTok = '';

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO categories (id, slug, name, created_at, updated_at) VALUES ('cd','khoan-d','K',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO warehouses (id, code, name, is_default, created_at) VALUES ('wd','KHOD','Kho',1,?)").bind(now),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('pd1','khoan-d1','Máy khoan D1','cd',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, price_dealer, allow_backorder, created_at, updated_at) VALUES ('vd1','pd1','D1',100000,70000,1,?,?)").bind(now, now),
    env.DB.prepare("INSERT INTO customer_accounts (id, email, name, created_at) VALUES ('ad1','daily@dealer.test','Đại lý A',?), ('ad2','le@retail.test','Khách lẻ',?)").bind(now, now, ),
  ]);
  await createFirstOwner(env.DB, { email: 'chu-dl@toyoko.vn', name: 'Chủ', password: 'mat-khau-dai-123' });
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
    const moved = await web('/quan-tri/khach-hang?type=dealer&q=abc', { headers: { cookie: owner } });
    expect(moved.headers.get('location')).toBe('/quan-tri/dai-ly?q=abc');
    const page = await (await web('/quan-tri/dai-ly', { headers: { cookie: owner } })).text();
    expect(page).toContain('daily@dealer.test'); expect(page).not.toContain('le@retail.test');
    expect((await web('/quan-tri/khach-hang', { headers: { cookie: sales } })).status).toBe(200);
    const csrf = /name="_csrf" value="([^"]+)"/.exec(await (await web('/quan-tri/don-hang', { headers: { cookie: sales } })).text())![1]!;
    const res = await web('/quan-tri/khach-hang/ad2', { method: 'POST', headers: { cookie: sales, 'content-type': 'application/x-www-form-urlencoded', origin: 'https://shop.test' }, body: new URLSearchParams({ _csrf: csrf, type: 'dealer' }).toString() });
    expect(res.status).toBe(403);
    const orders = await (await web('/quan-tri/don-dai-ly', { headers: { cookie: owner } })).text();
    expect(orders).toContain('Đại lý');
  });
  it('tạo khách hàng và đại lý mới: kiểm tra dữ liệu, trùng email, phân quyền và ghi nhật ký', async () => {
    const staff = await env.DB.prepare('SELECT id FROM staff LIMIT 1').first<{ id: string }>();
    await env.DB.prepare("INSERT OR IGNORE INTO customer_groups (id, name, discount_percent, debt_days, debt_mode, credit_limit, is_active, created_at) VALUES ('g-dl-new','Đại lý cấp 1',10,30,'per_order',0,1,?)").bind(now).run();

    const r1 = await createAccount(env.DB, staff!.id, { email: '  Moi@Khach.Test ', name: 'Khách Mới', type: 'retail' }, now);
    expect(r1.email).toBe('moi@khach.test');
    expect(r1.type).toBe('retail');

    const r2 = await createAccount(env.DB, staff!.id, { email: 'dl-moi@congty.test', name: 'Anh B', company_name: 'Cty B', tax_code: '0312345679', group_id: 'g-dl-new', starts_on: '2026-01-01', ends_on: '2026-12-31' }, now);
    expect(r2.type).toBe('dealer'); // gán nhóm tự đặt là đại lý
    const row2 = await env.DB.prepare('SELECT type, company_name, tax_code, group_id FROM customer_accounts WHERE id = ?').bind(r2.id).first();
    expect(row2).toEqual({ type: 'dealer', company_name: 'Cty B', tax_code: '0312345679', group_id: 'g-dl-new' });

    const audit = await env.DB.prepare("SELECT action, entity_id FROM audit_logs WHERE action = 'account.create' AND entity_id = ?").bind(r2.id).first();
    expect(audit).toEqual({ action: 'account.create', entity_id: r2.id });

    await expect(createAccount(env.DB, staff!.id, { email: 'moi@khach.test' })).rejects.toMatchObject({ status: 409, code: 'duplicate_email' });
    await expect(createAccount(env.DB, staff!.id, { email: 'sai-email' })).rejects.toMatchObject({ status: 422 });
    await expect(createAccount(env.DB, staff!.id, { email: 'x@y.test', type: 'vip' })).rejects.toMatchObject({ status: 422 });
    await expect(createAccount(env.DB, staff!.id, { email: 'x@y.test', tax_code: 'abc' })).rejects.toMatchObject({ status: 422 });
    await expect(createAccount(env.DB, staff!.id, { email: 'x@y.test', group_id: 'khong-co' })).rejects.toMatchObject({ status: 422 });
    await expect(createAccount(env.DB, staff!.id, { email: 'x@y.test', group_id: 'g-dl-new', starts_on: '2026-12-31', ends_on: '2026-01-01' })).rejects.toMatchObject({ status: 422 });

    const web = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
    const ck = async (e: string, p: string, ip: string) => `qp_admin=${await login(env.DB, e, p, ip, 't')}`;
    const owner = await ck('chu-dl@toyoko.vn', 'mat-khau-dai-123', '7.7.7.3');
    const sales = await ck('ban-dl@toyoko.vn', 'mat-khau-ban-789', '7.7.7.4');

    const custHtml = await (await web('/quan-tri/khach-hang', { headers: { cookie: owner } })).text();
    expect(custHtml).toContain('+ Tạo khách hàng');
    const ownerCsrf = /name="_csrf" value="([^"]+)"/.exec(custHtml)![1]!;
    const dealHtml = await (await web('/quan-tri/dai-ly', { headers: { cookie: owner } })).text();
    expect(dealHtml).toContain('data-dialog="dealer-new"');
    expect(dealHtml).not.toMatch(/<dialog[^>]* open/);

    // Nhân viên chỉ có quyền xem không thấy form tạo và bị 403 khi POST
    const salesCustHtml = await (await web('/quan-tri/khach-hang', { headers: { cookie: sales } })).text();
    expect(salesCustHtml).not.toContain('+ Tạo khách hàng');
    const salesCsrf = /name="_csrf" value="([^"]+)"/.exec(await (await web('/quan-tri/don-hang', { headers: { cookie: sales } })).text())![1]!;
    const f1 = await web('/quan-tri/khach-hang', { method: 'POST', headers: { cookie: sales, 'content-type': 'application/x-www-form-urlencoded', origin: 'https://shop.test' }, body: new URLSearchParams({ _csrf: salesCsrf, email: 'no@perm.test' }).toString() });
    expect(f1.status).toBe(403);
    const f2 = await web('/quan-tri/dai-ly', { method: 'POST', headers: { cookie: sales, 'content-type': 'application/x-www-form-urlencoded', origin: 'https://shop.test' }, body: new URLSearchParams({ _csrf: salesCsrf, email: 'no2@perm.test' }).toString() });
    expect(f2.status).toBe(403);

    // Chủ cửa hàng tạo khách qua /quan-tri/khach-hang và đại lý qua /quan-tri/dai-ly
    const cRes = await web('/quan-tri/khach-hang', { method: 'POST', headers: { cookie: owner, 'content-type': 'application/x-www-form-urlencoded', origin: 'https://shop.test' }, body: new URLSearchParams({ _csrf: ownerCsrf, email: 'web-khach@test.vn', name: 'Web Khách', type: 'retail' }).toString() });
    expect(cRes.status).toBe(303);
    expect(cRes.headers.get('location')).toContain('/quan-tri/khach-hang?ok=');

    const dRes = await web('/quan-tri/dai-ly', { method: 'POST', headers: { cookie: owner, 'content-type': 'application/x-www-form-urlencoded', origin: 'https://shop.test' }, body: new URLSearchParams({ _csrf: ownerCsrf, email: 'web-daily@test.vn', name: 'Web ĐL', company_name: 'Cty Web', tax_code: '0311112222' }).toString() });
    expect(dRes.status).toBe(303);
    expect(dRes.headers.get('location')).toContain('/quan-tri/dai-ly?ok=');

    // Trùng email trả 409 kèm thông báo lỗi
    const dupRes = await web('/quan-tri/dai-ly', { method: 'POST', headers: { cookie: owner, 'content-type': 'application/x-www-form-urlencoded', origin: 'https://shop.test' }, body: new URLSearchParams({ _csrf: ownerCsrf, email: 'web-daily@test.vn' }).toString() });
    expect(dupRes.status).toBe(409);
    const dupHtml = await dupRes.text();
    expect(dupHtml).toContain('Email này đã tồn tại');
    // Lỗi thì pop up mở lại và giữ dữ liệu đã nhập
    expect(dupHtml).toMatch(/<dialog id="dealer-new"[^>]* open/); expect(dupHtml).toContain('value="web-daily@test.vn"');

    // Đổi nhóm bằng pop up ngay trên danh sách
    const dl = (await env.DB.prepare("SELECT id FROM customer_accounts WHERE email = 'web-daily@test.vn'").first<{ id: string }>())!.id;
    const setGroup = (cookie: string, csrf: string, f: Record<string, string>) => web(`/quan-tri/dai-ly/${dl}`, { method: 'POST', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded', origin: 'https://shop.test' }, body: new URLSearchParams({ _csrf: csrf, ...f }).toString() });
    expect((await setGroup(sales, salesCsrf, { group_id: 'g-dl-new' })).status).toBe(403);
    const badGroup = await setGroup(owner, ownerCsrf, { group_id: 'g-dl-new', starts_on: '2026-12-31', ends_on: '2026-01-01' });
    expect(badGroup.status).toBe(422); expect(await badGroup.text()).toMatch(new RegExp(`<dialog id="dealer-${dl}"[^>]* open`));
    expect((await setGroup(owner, ownerCsrf, { group_id: 'g-dl-new', starts_on: '2026-01-01' })).status).toBe(303);
    expect(await env.DB.prepare('SELECT group_id FROM customer_accounts WHERE id = ?').bind(dl).first()).toEqual({ group_id: 'g-dl-new' });
    const noDealer = await (await web('/quan-tri/dai-ly?q=c%E1%BB%A5m+kh%C3%B4ng+c%C3%B3', { headers: { cookie: owner } })).text();
    expect(noDealer).toContain('Không tìm thấy đại lý phù hợp');

    // Lỗi khi tạo: pop up mở lại sẵn và giữ nội dung đã gõ
    const post = (path: string, f: Record<string, string>) => web(path, { method: 'POST', headers: { cookie: owner, 'content-type': 'application/x-www-form-urlencoded', origin: 'https://shop.test' }, body: new URLSearchParams({ _csrf: ownerCsrf, ...f }).toString() });
    const bad = await post('/quan-tri/khach-hang', { email: 'web-khach@test.vn', name: 'Gõ Dở', type: 'retail' });
    expect(bad.status).toBe(409);
    const badHtml = await bad.text();
    expect(badHtml).toMatch(/<dialog id="customer-new"[^>]* open/);
    expect(badHtml).toContain('Gõ Dở');

    // Trang Khách hàng chỉ có khách lẻ; đại lý quản lý ở trang Đại lý
    const read = async (path: string) => (await web(path, { headers: { cookie: owner } })).text();
    const retailList = await read('/quan-tri/khach-hang');
    expect(retailList).toContain('web-khach@test.vn'); expect(retailList).not.toContain('web-daily@test.vn'); expect(retailList).not.toContain('name="group_id"');
    const { id } = (await env.DB.prepare("SELECT id FROM customer_accounts WHERE email = 'web-khach@test.vn'").first<{ id: string }>())!;
    const row = () => env.DB.prepare('SELECT type, company_name, contact_name, contact_phone, address, group_id FROM customer_accounts WHERE id = ?').bind(id).first();
    // Sửa khách lẻ không đổi được loại hay nhóm
    expect((await post(`/quan-tri/khach-hang/${id}`, { type: 'dealer', group_id: 'g-dl-new', company_name: 'Cty Lẻ', tax_code: '', address: '1 Lê Lợi' })).status).toBe(303);
    expect(await row()).toMatchObject({ type: 'retail', company_name: 'Cty Lẻ', address: '1 Lê Lợi', group_id: null });
    // Email của khách lẻ: báo cách chuyển thành đại lý
    expect(await (await post('/quan-tri/dai-ly', { email: 'web-khach@test.vn' })).text()).toContain('Chuyển thành đại lý');
    // Chuyển thành đại lý giữ nguyên thông tin, sau đó form khách lẻ không hạ cấp được
    expect((await post(`/quan-tri/khach-hang/${id}/thanh-dai-ly`, {})).headers.get('location')).toContain('/quan-tri/dai-ly?q=web-khach%40test.vn');
    expect(await row()).toMatchObject({ type: 'dealer', company_name: 'Cty Lẻ', address: '1 Lê Lợi' });
    expect((await post(`/quan-tri/khach-hang/${id}`, { company_name: 'X' })).status).toBe(422);
    // Sửa hồ sơ đại lý: chuẩn hoá SĐT, từ chối SĐT sai, hiện và tìm được ở danh sách
    const dealer = { company_name: 'Cty Sửa', contact_name: 'Chị Liên', contact_phone: '+84 903 123 456', address: '12 Lê Lợi, TP.HCM', tax_code: '', group_id: 'g-dl-new', starts_on: '2026-01-01', ends_on: '' };
    expect((await post(`/quan-tri/dai-ly/${id}`, dealer)).status).toBe(303);
    const saved = { type: 'dealer', company_name: 'Cty Sửa', contact_name: 'Chị Liên', contact_phone: '0903123456', address: '12 Lê Lợi, TP.HCM', group_id: 'g-dl-new' };
    expect(await row()).toEqual(saved);
    const badEdit = await post(`/quan-tri/dai-ly/${id}`, { ...dealer, contact_phone: '123' });
    expect(badEdit.status).toBe(422);
    expect(await badEdit.text()).toMatch(new RegExp(`<dialog id="dealer-${id}"[^>]* open`));
    expect(await row()).toEqual(saved);
    const found = await read('/quan-tri/dai-ly?q=0903123456');
    expect(found).toContain('Chị Liên'); expect(found).toContain('12 Lê Lợi, TP.HCM'); expect(found).not.toContain('web-daily@test.vn');
    // Chuyển về khách lẻ thì bỏ nhóm, giữ công ty và địa chỉ
    expect((await post(`/quan-tri/dai-ly/${id}/thanh-khach-le`, {})).status).toBe(303);
    expect(await row()).toMatchObject({ type: 'retail', company_name: 'Cty Sửa', address: '12 Lê Lợi, TP.HCM', group_id: null });

    // Hiện diện trong cả hai danh sách
    expect(await (await web('/quan-tri/khach-hang', { headers: { cookie: owner } })).text()).toContain('web-khach@test.vn');
    expect(await (await web('/quan-tri/dai-ly', { headers: { cookie: owner } })).text()).toContain('web-daily@test.vn');
  });
  it('lọc đại lý theo đơn hàng, ngày tham gia, nhóm và hạn nhóm; khách lẻ lọc riêng', async () => {
    const DAY = 86_400_000; const t = Date.now();
    await env.DB.prepare("INSERT OR IGNORE INTO customer_groups (id, name, discount_percent, debt_days, debt_mode, credit_limit, is_active, created_at) VALUES ('g-loc','Nhóm lọc',5,30,'per_order',0,1,?)").bind(t).run();
    const add = (id: string, type: string, group: string | null, ends: number | null, created: number) => env.DB.prepare('INSERT INTO customer_accounts (id, email, type, group_id, group_ends_at, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, `${id}@loc.test`, type, group, ends, created).run();
    await add('loc-con', 'dealer', 'g-loc', null, t - DAY); await add('loc-sap', 'dealer', 'g-loc', t + 10 * DAY, t - 60 * DAY);
    await add('loc-het', 'dealer', 'g-loc', t - DAY, t - 200 * DAY); await add('loc-khong', 'dealer', null, null, t - 500 * DAY); await add('loc-le', 'retail', null, null, t - DAY);
    const board = await dealerBoard(env.DB, t);
    const ids = (f: object) => filterDealers(board, { q: '@loc.test', ...f }, t).map((r) => r.id).sort();
    expect(ids({})).toEqual(['loc-con', 'loc-het', 'loc-khong', 'loc-sap']);
    expect(ids({ group: 'g-loc' })).toEqual(['loc-con', 'loc-het', 'loc-sap']);
    expect(ids({ group: 'none' })).toEqual(['loc-khong']);
    expect(ids({ term: 'con' })).toEqual(['loc-con', 'loc-sap']);
    expect(ids({ term: 'sap' })).toEqual(['loc-sap']);
    expect(ids({ term: 'het' })).toEqual(['loc-het']);
    expect(ids({ joined: '90' })).toEqual(['loc-con', 'loc-sap']);
    expect(ids({ orders: 'co' })).toEqual([]);
    expect(filterDealers(board, { orders: 'co' }, t).every((r) => r.all_orders > 0)).toBe(true);
    expect((await listAccounts(env.DB, { q: '@loc.test', type: 'retail', joined: '30', page: 1 }, t)).rows.map((r) => r.id)).toEqual(['loc-le']);

    const cookie = `qp_admin=${await login(env.DB, 'chu-dl@toyoko.vn', 'mat-khau-dai-123', '7.7.7.9', 't')}`;
    const html = async (path: string) => (await (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { headers: { cookie } })).text();
    const d = await html('/quan-tri/dai-ly?q=loc.test&nhom=none');
    expect(d).toContain('loc-khong@loc.test'); expect(d).not.toContain('loc-con@loc.test'); expect(d).toContain('Xoá bộ lọc');
    // Mục lọc nhanh: số ghi trên mục khớp với danh sách khi bấm vào, giữ từ khoá đang tìm
    const soon = await html('/quan-tri/dai-ly?q=loc.test&loc=sap-het-han');
    expect(soon).toContain('loc-sap@loc.test'); expect(soon).not.toContain('loc-con@loc.test'); expect(soon).toContain('Sắp hết hạn nhóm <b>1</b>'); expect(soon).toContain('Tất cả <b>4</b>');
    expect(soon).toContain('Đã hết hạn nhóm <b>1</b>'); expect(soon).toContain('loc=chua-nhom&amp;q=loc.test');
    expect(ids({ tab: 'het-han' })).toEqual(['loc-het']); expect(ids({ tab: 'chua-don' })).toHaveLength(4);
    const r = await html('/quan-tri/khach-hang?q=loc.test&nhom=g-loc&don=xyz');
    expect(r).toContain('loc-le@loc.test'); expect(r).not.toContain('loc-con@loc.test'); expect(r).not.toContain('name="nhom"'); expect(r).not.toContain('Xoá bộ lọc');
  });
});
