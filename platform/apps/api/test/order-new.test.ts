import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { hashPassword } from '../src/lib/password';
import { ORDER_STATUSES } from '@toyoko/shared';
import { ORDER_BOARD } from '../src/admin/order-list-view';
import { expirePendingOrders } from '../src/data/orders';

const now = Date.now();
const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test/quan-tri/don-hang${path}`, { redirect: 'manual', ...init });
const P = 'mat-khau-dai-123';
const who: Record<string, { cookie: string; csrf: string }> = {};
const post = (path: string, fields: Record<string, string>, as = 'sales') =>
  call('/tao' + path, { method: 'POST', headers: { cookie: who[as]!.cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: who[as]!.csrf, ...fields }).toString() });
const read = async (r: Response) => (await r.json()) as { data?: any; error?: { code: string; message: string } };
const items = (qty = 1, id = 'vn1') => JSON.stringify([{ id, qty }]);
const base = () => ({ key: crypto.randomUUID(), loai: 'le', items: items(), name: 'Anh Tư', phone: '0938 895 961', delivery: 'ship', provinceCode: 'hcm', ward: 'Phường 10', street: '234 Bình Thới', payment: 'cod' });
const dealer = () => ({ ...base(), loai: 'dai-ly', dealer_id: 'dn1', name: 'Chị Năm', phone: '0938895962' });
const row = (code: string) => env.DB.prepare('SELECT * FROM orders WHERE code = ?').bind(code).first<Record<string, any>>();
const reserved = async () => (await env.DB.prepare("SELECT reserved FROM inventory WHERE variant_id = 'vn2'").first<{ reserved: number }>())!.reserved;

beforeAll(async () => {
  const run = (sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a);
  await env.DB.batch([
    run("INSERT INTO categories (id, slug, name, created_at, updated_at) VALUES ('cn','khoan-n','K',1,1)"),
    run("INSERT INTO warehouses (id, code, name, is_default, created_at) VALUES ('wn','KHON','Kho',1,1)"),
    run("INSERT INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('pn1','n1','Máy khoan </script> N1','cn',1,1), ('pn2','n2','Máy cắt N2','cn',1,1)"),
    run("INSERT INTO product_variants (id, product_id, sku, price_retail, price_dealer, allow_backorder, created_at, updated_at) VALUES ('vn1','pn1','N1',100000,77777,1,1,1), ('vn2','pn2','N2',500000,NULL,0,1,1)"),
    run("INSERT INTO inventory (variant_id, warehouse_id, on_hand, reserved, updated_at) VALUES ('vn2','wn',3,0,1)"),
    run("INSERT INTO settings (key, value, updated_at) VALUES ('bank', ?, 1) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify({ bankId: 'VCB', accountNo: '1', accountName: 'X' })),
    run("INSERT INTO customer_groups (id, name, discount_percent, debt_days, debt_mode, credit_limit, created_at) VALUES ('gn','Bạc N',10,30,'per_order',500000,1)"),
    run("INSERT INTO customer_accounts (id, email, name, type, company_name, tax_code, group_id, created_at) VALUES ('dn1','daily-n@d.test','Năm','dealer','Cty N','0312345678','gn',1), ('dn2','khongnhom@d.test','Sáu','dealer',NULL,NULL,NULL,1), ('rn1','le-n@d.test','Lẻ','retail',NULL,NULL,NULL,1)"),
    run(`INSERT INTO roles (id, name, permissions) VALUES ('r_only','Chỉ đơn','["orders.read","orders.write"]')`),
  ]);
  await createFirstOwner(env.DB, { email: 'chu@n.vn', name: 'Chủ', password: P });
  const h = await hashPassword(P);
  for (const [id, role] of [['sales', 'role_sales'], ['kho', 'role_warehouse'], ['only', 'r_only']] as const) await run('INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 1, 1)', id, `${id}@n.vn`, 'NV ' + id, h, role).run();
  let i = 0;
  for (const k of ['chu', 'sales', 'kho', 'only']) {
    const cookie = `qp_admin=${await login(env.DB, `${k}@n.vn`, P, `8.8.8.${++i}`, 't')}`;
    who[k] = { cookie, csrf: /name="_csrf" value="([^"]+)"/.exec(await (await call('', { headers: { cookie } })).text())![1]! };
  }
});

describe('nhân viên tạo đơn lẻ', () => {
  it('đơn COD vào thẳng trạng thái đã xác nhận, ghi người tạo và dùng giá lẻ', async () => {
    const r = await post('', { ...base(), email: 'tu@k.test', note: 'Gọi trước' });
    const { data } = await read(r);
    expect(r.status).toBe(200);
    const o = (await row(data.code))!;
    expect(o).toMatchObject({ channel: 'admin', status: 'confirmed', created_by: 'sales', customer_type: 'retail', customer_phone: '0938895961', customer_email: 'tu@k.test', subtotal: 100000, shipping_fee: 30000, total: 130000, customer_note: 'Gọi trước' });
    expect(o.confirmed_at).toBeGreaterThan(0);
    const page = await (await call('/' + data.code, { headers: { cookie: who.sales!.cookie } })).text();
    expect(page).toContain('NV sales'); expect(page).toContain('Nhân viên tạo đơn');
  });
  it('gửi lại cùng khoá chỉ tạo một đơn', async () => {
    const f = base();
    const [a, b] = [await read(await post('', f)), await read(await post('', f))];
    expect(a.data.code).toBe(b.data.code);
  });
  it('phí giao: nhập riêng, bằng 0, nhận tại cửa hàng, và sai định dạng', async () => {
    const fee = async (x: Record<string, string>) => (await row((await read(await post('', { ...base(), ...x }))).data.code))!;
    expect((await fee({ shipping_fee: '55.000' })).shipping_fee).toBe(55000);
    expect((await fee({ shipping_fee: '20000', items: items(30) })).shipping_fee).toBe(20000); // vượt ngưỡng miễn phí vẫn giữ phí đã nhập
    expect((await fee({ shipping_fee: '0' })).shipping_fee).toBe(0);
    const p = await fee({ delivery: 'pickup', provinceCode: '', ward: '', street: '' });
    expect(p.shipping_fee).toBe(0);
    expect(JSON.parse(p.shipping_address)).toMatchObject({ street: 'Khách nhận tại cửa hàng', ward: '' });
    expect((await read(await post('', { ...base(), shipping_fee: '-5' }))).error!.code).toBe('bad_fee');
  });
  it('chuyển khoản giữ hàng 24 giờ rồi mới tự huỷ', async () => {
    const { data } = await read(await post('', { ...base(), payment: 'bank_transfer', items: items(1, 'vn2') }));
    const o = (await row(data.code))!;
    expect(o.status).toBe('pending_payment'); expect(o.confirmed_at).toBeNull();
    expect(await reserved()).toBe(1);
    await expirePendingOrders(env.DB, now + 23 * 3600_000);
    expect((await row(data.code))!.status).toBe('pending_payment');
    await expirePendingOrders(env.DB, now + 25 * 3600_000);
    expect((await row(data.code))!.status).toBe('cancelled');
    expect(await reserved()).toBe(0);
  });
  it('không bán quá tồn kho và báo lỗi tiếng Việt theo từng ô', async () => {
    expect((await read(await post('', { ...base(), items: items(4, 'vn2') }))).error!.code).toBe('out_of_stock');
    const err = async (x: Record<string, string>) => (await read(await post('', { ...base(), ...x }))).error!.message;
    expect(await err({ items: '[]' })).toBe('Chọn ít nhất một sản phẩm');
    expect(await err({ items: 'hỏng' })).toBe('Chọn ít nhất một sản phẩm');
    expect(await err({ items: items(0) })).toContain('Số lượng');
    expect(await err({ name: '' })).toContain('tên khách');
    expect(await err({ phone: '123' })).toContain('Số điện thoại');
    expect(await err({ email: 'sai' })).toContain('Email');
    expect(await err({ provinceCode: '' })).toContain('tỉnh');
    expect(await err({ payment: 'payos' })).toContain('chưa được hỗ trợ');
    expect(await err({ payment: 'credit' })).toContain('đại lý');
    expect(await err({ invoice: '1', inv_company: 'A' })).toContain('hoá đơn');
  });
  it('lưu thông tin xuất hoá đơn', async () => {
    const { data } = await read(await post('', { ...base(), invoice: '1', inv_company: 'Cty A', inv_tax: '0312345678', inv_address: '1 Lê Lợi' }));
    expect(JSON.parse((await row(data.code))!.invoice_info)).toEqual({ companyName: 'Cty A', taxCode: '0312345678', address: '1 Lê Lợi' });
  });
});

describe('tìm nhanh khách lẻ', () => {
  const find = async (q: string, as = 'sales') => (await read(await call('/tao/khach?q=' + encodeURIComponent(q), { headers: { cookie: who[as]!.cookie } }))).data;
  it('theo tên không dấu, theo số điện thoại; mỗi số một dòng, địa chỉ của đơn giao gần nhất', async () => {
    const c = { ...base(), name: 'Đỗ Thị Hường', phone: '0977 111 222', email: 'huong@d.test' };
    await post('', c);
    await post('', { ...c, key: crypto.randomUUID(), email: '', delivery: 'pickup' });
    const huong = { name: 'Đỗ Thị Hường', phone: '0977111222', email: 'huong@d.test', address: { provinceCode: 'hcm', ward: 'Phường 10', street: '234 Bình Thới' }, orders: 2 };
    for (const q of ['do thi huong', 'Hường', 'hương đỗ', '0977111', '+84 977 111', '1222']) expect(await find(q), q).toMatchObject([huong]);
    for (const q of ['hung thi', 'h', '09', '%%%', '']) expect(await find(q), q).toEqual([]);
  });
  it('gồm tài khoản khách lẻ chưa có đơn, không gồm đại lý', async () => {
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO customer_accounts (id, email, name, type, phone, ship_address, created_at) VALUES ('rq1','quyen@d.test','Lê Quyên','retail','0966333444','{"provinceCode":"hue","ward":"Phường Vỹ Dạ","street":"1 Hàn Mặc Tử"}',1)`),
      env.DB.prepare("INSERT INTO customer_accounts (id, email, name, type, contact_phone, address, created_at) VALUES ('rq2','quyet@d.test','Trần Quyết','retail','0966333555','5 Hai Bà Trưng, Phường Cửa Nam, Hà Nội',2), ('dq1','quyend@d.test','Quyên đại lý','dealer','0966333666',NULL,3)"),
    ]);
    expect(await find('quyen')).toEqual([{ name: 'Lê Quyên', phone: '0966333444', email: 'quyen@d.test', address: { provinceCode: 'hue', ward: 'Phường Vỹ Dạ', street: '1 Hàn Mặc Tử' }, orders: 0, lastOrderAt: null }]);
    expect(await find('0966333')).toMatchObject([{ name: 'Trần Quyết', address: { provinceCode: 'ha-noi', ward: 'Phường Cửa Nam', street: '5 Hai Bà Trưng' } }, { name: 'Lê Quyên' }]);
  });
  it('cần quyền xem khách', async () => {
    expect((await call('/tao/khach?q=huong', { headers: { cookie: who.only!.cookie } })).status).toBe(403);
    const page = async (as: string) => (await call('/tao?loai=le', { headers: { cookie: who[as]!.cookie } })).text();
    expect(await page('sales')).toContain('id="on-customers"'); expect(await page('only')).not.toContain('id="on-customers"');
  });
});

describe('nhân viên tạo đơn đại lý', () => {
  it('tính giá đại lý, chiết khấu nhóm và ghi công nợ trong hạn mức', async () => {
    const f = { ...dealer(), items: items(2), shipping_fee: '0', payment: 'credit' };
    const q = (await read(await post('/tinh-gia', f))).data;
    expect(q).toMatchObject({ subtotal: 155554, groupDiscount: 15555, total: 139999 });
    const { data } = await read(await post('', f));
    expect(await row(data.code)).toMatchObject({ customer_type: 'dealer', customer_email: 'daily-n@d.test', on_credit: 1, debt_days: 30, group_name: 'Bạc N', total: 139999, status: 'confirmed' });
    const over = { ...dealer(), items: items(9), shipping_fee: '0', payment: 'credit' };
    expect((await read(await post('', over))).error!.message).toBe('Đơn này vượt hạn mức công nợ của đại lý');
    expect((await read(await post('', { ...over, key: crypto.randomUUID() }, 'chu'))).error!.message).toContain('360.001');
  });
  it('hồ sơ chưa có liên hệ thì điền theo đơn gần nhất; hạn mức chỉ hiện khi được xem công nợ', async () => {
    const get = async (as: string) => (await read(await call('/tao/dai-ly/dn1', { headers: { cookie: who[as]!.cookie } }))).data;
    const s = await get('sales');
    expect(s.prefill).toMatchObject({ name: 'Chị Năm', phone: '0938895962', registered: null, last: { provinceCode: 'hcm', ward: 'Phường 10', street: '234 Bình Thới' }, companyName: 'Cty N', taxCode: '0312345678' });
    expect(s.credit).toEqual({ days: 30, mode: 'per_order', remaining: null });
    expect((await get('chu')).credit.remaining).toBe(360001);
  });
  it('điền theo hồ sơ đã đăng ký dù đơn gần nhất giao nơi khác', async () => {
    const get = async (id: string) => (await read(await call('/tao/dai-ly/' + id, { headers: { cookie: who.sales!.cookie } }))).data.prefill;
    await env.DB.prepare("INSERT INTO customer_accounts (id, email, name, type, company_name, contact_name, contact_phone, address, created_at) VALUES ('dn3','hoso@d.test','Bảy','dealer','Cty Bảy','Anh Bảy','0938895963','12 Lê Lợi, P.5, Quận Gò Vấp, TP.HCM',1), ('dn4','mayban@d.test','Tám','dealer','Cty Tám',NULL,'02838123456','Chợ Tân Bình',1)").run();
    const { registered } = await get('dn3');
    expect(registered).toEqual({ text: '12 Lê Lợi, P.5, Quận Gò Vấp, TP.HCM', provinceCode: 'hcm', ward: 'Phường 5', street: '12 Lê Lợi, Quận Gò Vấp' });
    const mine = await read(await post('', { ...dealer(), dealer_id: 'dn3', delivery: 'dealer', ...registered }));
    expect(JSON.parse((await row(mine.data.code))!.shipping_address)).toMatchObject({ provinceCode: 'hcm', ward: 'Phường 5' });
    const other = await read(await post('', { ...dealer(), dealer_id: 'dn3', delivery: 'ship', provinceCode: 'ha-noi', ward: 'Phường Láng', street: '9 Láng Hạ' }));
    expect(JSON.parse((await row(other.data.code))!.shipping_address)).toMatchObject({ provinceCode: 'ha-noi', street: '9 Láng Hạ' });
    expect(await get('dn3')).toMatchObject({ name: 'Anh Bảy', phone: '0938895963', registered });
    expect(await get('dn4')).toMatchObject({ name: 'Tám', phone: '02838123456', registered: { provinceCode: '', ward: '', street: 'Chợ Tân Bình' } });
  });
  it('từ chối khách không phải đại lý và đại lý chưa có công nợ', async () => {
    expect((await read(await post('', { ...dealer(), dealer_id: 'rn1' }))).error!.code).toBe('bad_dealer');
    expect((await read(await post('', { ...dealer(), dealer_id: '' }))).error!.code).toBe('bad_dealer');
    expect((await read(await post('', { ...dealer(), dealer_id: 'dn2', payment: 'credit' }))).error!.message).toBe('Đại lý này chưa được ghi công nợ');
  });
});

describe('giảm giá, ghi chú từng sản phẩm và mã vạch', () => {
  const line = (x: Record<string, unknown>) => ({ ...base(), shipping_fee: '0', items: JSON.stringify([{ id: 'vn1', qty: 3, ...x }]) });
  const saved = async (f: Record<string, string>) => {
    const { data } = await read(await post('', f));
    return { code: data.code, order: (await row(data.code))!, item: (await env.DB.prepare('SELECT i.* FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.code = ?').bind(data.code).first<Record<string, any>>())! };
  };
  it('giảm theo tiền trên mỗi sản phẩm, kèm ghi chú hiện ở chi tiết đơn', async () => {
    const s = await saved(line({ discountKind: 'amount', discount: '10.000', note: ' Lấy hộp mới ' }));
    expect(s.item).toMatchObject({ unit_price: 90000, unit_discount: 10000, note: 'Lấy hộp mới' });
    expect(s.order).toMatchObject({ subtotal: 270000, total: 270000 });
    const page = await (await call('/' + s.code, { headers: { cookie: who.sales!.cookie } })).text();
    expect(page).toContain('Ghi chú: Lấy hộp mới'); expect(page).toContain('Đã giảm 10.000đ mỗi sản phẩm, từ 100.000đ');
  });
  it('giảm theo phần trăm, kể cả số lẻ, và cộng với chiết khấu nhóm đại lý', async () => {
    expect((await saved(line({ discountKind: 'percent', discount: '7,5' }))).item).toMatchObject({ unit_price: 92500, unit_discount: 7500 });
    const q = (await read(await post('/tinh-gia', { ...line({ discountKind: 'percent', discount: '10' }), loai: 'dai-ly', dealer_id: 'dn1' }))).data;
    expect(q).toMatchObject({ subtotal: 210000, groupDiscount: 21000, total: 189000 }); // 77.777 - 7.777 = 70.000 mỗi cái
    expect(q.lines[0]).toEqual({ id: 'vn1', unitPrice: 70000, unitDiscount: 7777 });
  });
  it('sản phẩm đang khuyến mãi: ô chọn hàng hiện giá đã giảm, nhân viên giảm tiếp trên giá đó', async () => {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO promotions (id, name, kind, value, scope, allow_coupon, is_active, created_at, updated_at) VALUES ('km1','KM N2','percent',20,'product',1,1,1,1)"),
      env.DB.prepare("INSERT INTO promotion_targets (promotion_id, target_id) VALUES ('km1','pn2')"),
    ]);
    const page = await (await call('/tao?loai=le', { headers: { cookie: who.sales!.cookie } })).text();
    expect(page).toMatch(/"sku":"N2"[^}]*"price":400000/);
    const s = await saved({ ...line({}), items: JSON.stringify([{ id: 'vn2', qty: 1, discountKind: 'percent', discount: '10' }]) });
    expect(s.item).toMatchObject({ list_price: 500000, unit_price: 360000, unit_discount: 40000, promotion_id: 'km1' });
    await env.DB.prepare("UPDATE promotions SET is_active = 0 WHERE id = 'km1'").run();
  });
  it('chặn giảm quá giá, quá 100% và nhập sai', async () => {
    for (const x of [{ discount: '100001' }, { discountKind: 'percent', discount: '101' }, { discount: '-5' }, { discount: 'abc' }]) expect((await read(await post('', line(x)))).error!.code).toBe('bad_discount');
    expect((await saved(line({ discountKind: 'percent', discount: '100' }))).order.total).toBe(0); // hàng tặng
  });
  it('lưu mã vạch ở trang sản phẩm, không cho trùng, và trang tạo đơn tìm được', async () => {
    const save = (pid: string, vid: string, code: string) => (exports as { default: Fetcher }).default.fetch(`https://shop.test/quan-tri/san-pham/${pid}`, {
      method: 'POST', redirect: 'manual', headers: { cookie: who.chu!.cookie, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ _csrf: who.chu!.csrf, name: 'Máy cắt N2', status: 'active', warranty_months: '12', [`price_${vid}`]: '500000', [`active_${vid}`]: '1', [`barcode_${vid}`]: code }).toString(),
    });
    expect((await save('pn2', 'vn2', '8934567890123')).status).toBe(303);
    expect(await (await call('/tao?loai=le', { headers: { cookie: who.sales!.cookie } })).text()).toContain('"barcode":"8934567890123"');
    const dup = await save('pn1', 'vn1', '8934567890123');
    expect(dup.status).toBe(409); expect(await dup.text()).toContain('đang dùng cho SKU N2');
    expect((await save('pn1', 'vn1', 'có dấu')).status).toBe(422);
  });
});

it('bộ đọc mã vạch dự phòng được đóng gói nguyên tệp', async () => {
  const js = await (await (exports as { default: Fetcher }).default.fetch('https://shop.test/assets/zxing.js')).text();
  expect(js.length).toBeGreaterThan(100_000); // sai cấu hình "rules" thì tệp chỉ còn "[object Object]"
});

describe('trang đơn lẻ và trang đơn đại lý tách riêng', () => {
  it('mỗi trang chỉ có đơn, số đếm và nút tạo của loại mình; chi tiết quay về đúng trang', async () => {
    const web = async (path: string) => (await (exports as { default: Fetcher }).default.fetch(`https://shop.test/quan-tri${path}`, { headers: { cookie: who.sales!.cookie } })).text();
    const r = (await read(await post('', base()))).data.code; const d = (await read(await post('', dealer()))).data.code;
    const le = await web('/don-le'); const dl = await web('/don-dai-ly');
    expect(le).toContain(r); expect(le).not.toContain(d); expect(le).toContain('+ Tạo đơn lẻ'); expect(le).not.toContain('+ Tạo đơn đại lý');
    expect(dl).toContain(d); expect(dl).not.toContain(r); expect(dl).toContain('+ Tạo đơn đại lý'); expect(dl).toContain('Cty N');
    const n = (await env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE customer_type = 'dealer'").first<{ n: number }>())!.n;
    expect(dl).toContain(`Tất cả <b>${n}</b>`);
    expect(await web('/don-dai-ly?q=Cty N')).toContain(d); expect(await web('/don-le?q=Cty N')).not.toContain(d);
    const all = await web('/don-hang'); expect(all).toContain(r); expect(all).toContain(d);
    expect(await web('/don-hang/' + d)).toContain('<a class="btn" href="/quan-tri/don-dai-ly">← Về danh sách đơn đại lý</a>');
    expect(await web('/don-hang/' + r)).toContain('<a class="btn" href="/quan-tri/don-le">← Về danh sách đơn lẻ</a>');
  });
});

describe('bảng theo dõi nhanh trạng thái đơn', () => {
  const web = async (path: string) => (await (exports as { default: Fetcher }).default.fetch(`https://shop.test/quan-tri${path}`, { headers: { cookie: who.sales!.cookie } })).text();
  const tile = (html: string, label: string) => { const m = html.match(new RegExp(`<a href="([^"]*)"([^>]*)><span>${label}</span>(?:<i>)?(?:<svg.*?</svg>)?(?:</i>)?<strong>(\\d+)</strong><small title="([^"]*)"`))!; return { href: m[1]!, attrs: m[2]!, n: Number(m[3]), value: Number(m[4]!.replace(/\D/g, '')) }; };
  it('mỗi trạng thái nằm trong đúng một ô', () => {
    expect(ORDER_BOARD.flatMap((t) => t.statuses).sort()).toEqual([...ORDER_STATUSES].sort());
  });
  it('đếm và cộng tiền riêng từng loại đơn; bấm vào ô ra đúng số đơn đó', async () => {
    const add = (id: string, type: string, status: string, total: number) => env.DB.prepare(`INSERT INTO orders (id, code, channel, status, payment_method, payment_status, subtotal, total, customer_name, customer_phone, customer_type, shipping_address, created_at, updated_at)
      VALUES (?1, ?1, 'web', ?2, 'cod', 'unpaid', ?3, ?3, 'K', '0938895963', ?4, '{}', 1, 1)`).bind(id, status, total, type);
    const before = tile(await web('/don-dai-ly'), 'Cần đóng gói'); const allBefore = tile(await web('/don-hang'), 'Cần đóng gói');
    await env.DB.batch([add('BRD1', 'retail', 'confirmed', 1000), add('BRD2', 'retail', 'packing', 2000), add('BRD3', 'dealer', 'packing', 5000)]);
    const dl = tile(await web('/don-dai-ly?q=khong-co'), 'Cần đóng gói'); const all = tile(await web('/don-hang'), 'Cần đóng gói');
    expect([dl.n - before.n, dl.value - before.value]).toEqual([1, 5000]); // không đổi theo từ khoá đang tìm
    expect([all.n - allBefore.n, all.value - allBefore.value]).toEqual([3, 8000]);
    expect(dl.attrs).toContain('hot'); expect(dl.href).toBe('/quan-tri/don-dai-ly?status=confirmed,packing');
    const picked = await web(dl.href.replace('/quan-tri', ''));
    expect(picked).toContain('BRD3'); expect(picked).not.toContain('BRD1');
    expect(picked).toContain(`<small>${dl.n} đơn khớp bộ lọc</small>`); expect(tile(picked, 'Cần đóng gói').attrs).toContain('aria-current'); expect(tile(picked, 'Tất cả đơn').attrs).not.toContain('aria-current');
  });
  it('trang đơn lẻ lọc bằng thẻ trạng thái, xem nhanh từng đơn và đổi được thứ tự', async () => {
    const le = await web('/don-le?status=packing');
    expect(le).toContain('id="xem-BRD2"'); expect(le).not.toContain('BRD1'); expect(le).not.toContain('order-board');
    await env.DB.prepare("UPDATE orders SET created_at = 2 WHERE code = 'BRD2'").run();
    const at = (h: string, c: string) => h.indexOf(`id="xem-${c}"`);
    const cu = await web('/don-le?q=BRD&sap=cu'); expect(at(cu, 'BRD1')).toBeLessThan(at(cu, 'BRD2'));
    const moi = await web('/don-le?q=BRD'); expect(at(moi, 'BRD2')).toBeLessThan(at(moi, 'BRD1'));
  });
});

describe('xác nhận đóng gói', () => {
  const act = (code: string, path: string, fields: Record<string, string>, as = 'kho') =>
    call(`/${code}/${path}`, { method: 'POST', headers: { cookie: who[as]!.cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: who[as]!.csrf, ...fields }).toString() });
  const all3 = { check1: '1', check2: '1', check3: '1' };
  it('phải đủ 3 mục kiểm tra; chỉ ghi giờ và người đóng gói, không đổi tồn kho', async () => {
    const code = (await read(await post('', { ...base(), items: items(1, 'vn2') }))).data.code; const held = await reserved();
    expect(await (await call(`/${code}/dong-goi`, { headers: { cookie: who.kho!.cookie } })).text()).toContain('Kiểm tra đóng gói');
    await act(code, 'da-dong-goi', { check1: '1', check2: '1' });
    expect(await row(code)).toMatchObject({ status: 'confirmed', packed_at: null });
    const ok = await act(code, 'da-dong-goi', all3);
    expect(ok.headers.get('location')).toContain(`/don-hang/${code}/dong-goi`);
    const o = (await row(code))!; expect(o).toMatchObject({ status: 'packing', packed_by: 'kho' }); expect(o.packed_at).toBeGreaterThan(0);
    expect(await reserved()).toBe(held);
    await act(code, 'da-dong-goi', all3); expect((await row(code))!.packed_at).toBe(o.packed_at);
    expect(await (await call(`/${code}/dong-goi`, { headers: { cookie: who.kho!.cookie } })).text()).toContain('Đơn đã đóng gói');
  });
  it('không có quyền giao hàng thì không xác nhận được; đơn chưa xác nhận thì quay về trang đơn', async () => {
    const code = (await read(await post('', base()))).data.code;
    expect((await act(code, 'da-dong-goi', all3, 'only')).status).toBe(403);
    await env.DB.prepare("UPDATE orders SET status = 'pending_confirm' WHERE code = ?").bind(code).run();
    expect((await call(`/${code}/dong-goi`, { headers: { cookie: who.kho!.cookie } })).headers.get('location')).toBe(`/quan-tri/don-hang/${code}`);
  });
});

describe('quyền và trang tạo đơn', () => {
  it('kho không tạo được đơn và không thấy nút', async () => {
    expect((await call('/tao', { headers: { cookie: who.kho!.cookie } })).status).toBe(403);
    expect((await post('', base(), 'kho')).status).toBe(403);
    expect(await (await call('', { headers: { cookie: who.kho!.cookie } })).text()).not.toContain('don-hang/tao');
    expect((await call('/tao')).status).toBe(302);
    expect((await post('', { ...base(), _csrf: 'sai' })).status).toBe(403);
  });
  it('không có quyền xem khách thì chỉ tạo đơn lẻ', async () => {
    const list = await (await call('', { headers: { cookie: who.only!.cookie } })).text();
    expect(list).toContain('+ Tạo đơn lẻ'); expect(list).not.toContain('+ Tạo đơn đại lý');
    expect((await post('', dealer(), 'only')).status).toBe(403);
    expect((await call('/tao/dai-ly/dn1', { headers: { cookie: who.only!.cookie } })).status).toBe(403);
  });
  it('trang đơn lẻ không chứa giá đại lý; tên sản phẩm không thoát khỏi thẻ script', async () => {
    const page = async (loai: string) => (await call('/tao?loai=' + loai, { headers: { cookie: who.sales!.cookie } })).text();
    const le = await page('le');
    expect(le).not.toContain('77777'); expect(le).not.toContain('khoan </script>'); expect(le).toContain('khoan \\u003c/script> N1');
    const dl = await page('dai-ly');
    expect(dl).toContain('77777'); expect(dl).toContain('"label":"Cty N","email":"daily-n@d.test"'); expect(dl).not.toContain('le-n@d.test');
  });
});

describe('các trạng thái theo bản vẽ', () => {
  const page = async (path: string) => (await (exports as { default: Fetcher }).default.fetch(`https://shop.test/quan-tri${path}`, { headers: { cookie: who.chu!.cookie } })).text();
  it('thiếu hàng vẫn báo giá để trang tạo đơn cảnh báo, tạo đơn thì vẫn chặn', async () => {
    const f = { ...base(), items: items(4, 'vn2') };
    expect((await read(await post('/tinh-gia', f))).data).toMatchObject({ subtotal: 2000000 });
    expect((await read(await post('', f))).error!.code).toBe('out_of_stock');
  });
  it('báo mã đơn sau khi tạo, huỷ qua hộp thoại, đơn huỷ hiện lý do', async () => {
    const { data } = await read(await post('', base()));
    expect(decodeURIComponent(data.url)).toContain(`Đã tạo đơn ${data.code}. In phiếu hoặc quay về danh sách đơn lẻ.`);
    expect(await page(`/don-hang/${data.code}`)).toContain('id="huy"');
    await call(`/${data.code}/huy`, { method: 'POST', headers: { cookie: who.chu!.cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: who.chu!.csrf, reason: 'Khách đổi ý.' }).toString() });
    const after = await page(`/don-hang/${data.code}`);
    expect(after).toContain('Lý do: Khách đổi ý. Hàng giữ cho đơn đã trả về kho.');
    expect(after).not.toContain('id="huy"');
  });
  it('danh sách trống có lời giải thích và lối đi tiếp', async () => {
    const none = await page('/don-le?q=KHONGCO&status=cancelled');
    expect(none).toContain('Không tìm thấy đơn nào'); expect(none).toContain('Xoá bộ lọc'); expect(none).toContain('Tìm trong tất cả đơn');
    await env.DB.prepare("UPDATE orders SET status = 'cancelled' WHERE status IN ('confirmed','packing')").run();
    expect(await page('/don-hang?status=confirmed,packing')).toContain('Đã đóng gói hết');
  });
});
