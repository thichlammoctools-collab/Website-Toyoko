import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { createStaff } from '../src/data/admin-staff';
import { createOrder } from '../src/data/orders';

const now = Date.now(); const PW = 'mat-khau-dai-123';
const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
const ck: Record<string, { cookie: string; csrf: string }> = {};
const post = (path: string, f: Record<string, string> = {}, who = 'chu') => call(path, { method: 'POST', headers: { cookie: ck[who]!.cookie, origin: 'https://shop.test' }, body: new URLSearchParams({ _csrf: ck[who]!.csrf, ...f }) });
const get = (path: string, who = 'chu') => call(path, { headers: { cookie: ck[who]!.cookie } });
const html = async (path: string, who = 'chu') => { const r = await get(path, who); expect(r.status, path).toBe(200); return r.text(); };
const one = <T,>(sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a).first<T>();
const stock = async (v: string) => (await one<{ on_hand: number }>('SELECT on_hand FROM inventory WHERE variant_id = ?', v))?.on_hand ?? null;
const signIn = async (who: string, pw = PW) => {
  const cookie = `qp_admin=${await login(env.DB, `${who}@am.vn`, pw, '8.8.4.4', 't')}`;
  return { cookie, csrf: /name="_csrf" value="([^"]+)"/.exec(await (await call('/quan-tri/tong-quan', { headers: { cookie } })).text())![1]! };
};
let seq = 0;
/** Đơn đã giao: hàng đã trừ kho, tiền đã thu đủ, có sẵn yêu cầu hoàn đang chờ. */
const sold = async (qty: number) => {
  const { code } = await createOrder(env.DB, { items: [{ variantId: 'amv1', quantity: qty }], customer: { name: 'Khách trả', phone: '09388' + String(20000 + ++seq) }, shippingAddress: { recipientName: 'K', phone: '0938895934', provinceCode: 'hcm', ward: 'Phường 10', street: '1 Bình Thới' }, shippingOption: { carrier: 'store' }, paymentMethod: 'cod' });
  const o = (await one<{ id: string; total: number }>('SELECT id, total FROM orders WHERE code = ?', code))!;
  for (const [name, f] of [['thanh-toan', { requestId: crypto.randomUUID(), method: 'cash', amount: String(o.total), reference: '' }], ['xac-nhan', {}], ['dong-goi', {}], ['da-dong-goi', { check1: '1', check2: '1', check3: '1' }], ['van-chuyen', { carrier: 'store', courier: 'ext', courierName: 'Shipper', courierPhone: '0901112223' }], ['da-giao', {}]] as const) {
    expect((await post(`/quan-tri/don-hang/${code}/${name}`, f)).status, name).toBe(303);
  }
  const req = crypto.randomUUID();
  await env.DB.prepare('INSERT INTO refund_requests (id, order_id, amount, reason, created_at) VALUES (?, ?, ?, ?, ?)').bind(req, o.id, o.total, 'Khách trả hàng', now).run();
  return { code, req };
};

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO warehouses (id, code, name, is_default, created_at) VALUES ('amw','AMW','Kho',1,?)").bind(now),
    env.DB.prepare("INSERT INTO categories (id, slug, name, is_visible, created_at, updated_at) VALUES ('amc1','may-khoan-am','Máy khoan AM',1,?1,?1), ('amc2','phu-kien-am','Phụ kiện AM',0,?1,?1)").bind(now),
    env.DB.prepare("INSERT INTO products (id, slug, name, category_id, status, created_at, updated_at) VALUES ('amp','may-am','Máy AM','amc1','active',?1,?1)").bind(now),
    ...['amv1', 'amv2', 'amv3', 'amv4'].map((id, i) => env.DB.prepare('INSERT INTO product_variants (id, product_id, sku, price_retail, allow_backorder, created_at, updated_at) VALUES (?1,\'amp\',?2,500000,1,?3,?3)').bind(id, `AM-${i + 1}`, now)),
    env.DB.prepare("INSERT INTO inventory (variant_id, warehouse_id, on_hand, reserved, updated_at) VALUES ('amv1','amw',100,0,?)").bind(now),
    env.DB.prepare("INSERT INTO serials (serial, variant_id) VALUES ('SN-AM-1','amv1')"),
    env.DB.prepare("INSERT INTO warranties (id, code, variant_id, serial, phone, source, activated_at, expires_at, created_at) VALUES ('amw1','BHAM1','amv1','SN-AM-1','0938000111','store',?1,?1,?1)").bind(now),
    env.DB.prepare("INSERT INTO warranty_claims (id, warranty_id, description, status, created_at, updated_at) VALUES ('amcl1','amw1','Máy không lên nguồn','received',?1,?1), ('amcl2','amw1','Kêu to khi chạy','done',?1,?1)").bind(now),
  ]);
  await createFirstOwner(env.DB, { email: 'chu@am.vn', name: 'Chủ AM', password: PW });
  await createStaff(env.DB, 'x', { email: 'sales@am.vn', name: 'Bình Sale', password: PW, roleId: 'role_sales' });
  for (const k of ['chu', 'sales']) ck[k] = await signIn(k);
});

describe('khách hàng, đại lý, nhóm khách', () => {
  const idOf = async (email: string) => (await one<{ id: string }>('SELECT id FROM customer_accounts WHERE email = ?', email))?.id;

  it('tạo khách có số điện thoại, sửa được tên, email, số điện thoại; email trùng thì báo lỗi', async () => {
    expect((await post('/quan-tri/khach-hang', { email: 'mot@am.vn', name: 'Khách Một', contact_phone: '0938111222' })).status).toBe(303);
    await post('/quan-tri/khach-hang', { email: 'hai@am.vn', name: 'Khách Hai' });
    const id = (await idOf('mot@am.vn'))!;
    expect(await html('/quan-tri/khach-hang?q=0938111222')).toContain('Khách Một');
    expect((await post(`/quan-tri/khach-hang/${id}`, { email: 'mot-moi@am.vn', name: 'Khách Một Mới', contact_phone: '0938111333' })).status).toBe(303);
    expect(await one('SELECT email, name, contact_phone FROM customer_accounts WHERE id = ?', id)).toEqual({ email: 'mot-moi@am.vn', name: 'Khách Một Mới', contact_phone: '0938111333' });
    expect((await post(`/quan-tri/khach-hang/${id}`, { email: 'hai@am.vn', name: 'X', contact_phone: '' })).status).toBe(409);
    expect((await post(`/quan-tri/khach-hang/${id}`, { email: 'mot-moi@am.vn', name: 'X', contact_phone: '12' })).status).toBe(422);
  });

  it('khách đã đăng nhập thì khoá email để không đứt liên kết với đơn cũ', async () => {
    const id = (await idOf('hai@am.vn'))!;
    await env.DB.prepare('UPDATE customer_accounts SET last_login_at = ? WHERE id = ?').bind(now, id).run();
    expect((await post(`/quan-tri/khach-hang/${id}`, { email: 'khac@am.vn', name: 'Khách Hai', contact_phone: '' })).status).toBe(422);
    expect(await idOf('hai@am.vn')).toBe(id);
  });

  it('xoá khách, đại lý, nhóm chưa dùng; có đơn hoặc có thành viên thì giữ lại', async () => {
    const id = (await idOf('mot-moi@am.vn'))!;
    expect((await post(`/quan-tri/khach-hang/${id}/xoa`, {}, 'sales')).status).not.toBe(500);
    await post('/quan-tri/khach-hang', { email: 'xoa@am.vn', name: 'Khách Xoá' });
    expect((await post(`/quan-tri/khach-hang/${await idOf('xoa@am.vn')}/xoa`)).status).toBe(303);
    expect(await idOf('xoa@am.vn')).toBeUndefined();

    await env.DB.prepare(`INSERT INTO orders (id, code, channel, status, payment_method, subtotal, total, customer_name, customer_phone, customer_email, shipping_address, created_at, updated_at) VALUES ('amo','AMO1','web','completed','cod',1,1,'K','0938','hai@am.vn','{}',?1,?1)`).bind(now).run();
    expect((await post(`/quan-tri/khach-hang/${await idOf('hai@am.vn')}/xoa`)).status).toBe(409);
    expect(await idOf('hai@am.vn')).toBeTruthy();

    await post('/quan-tri/nhom-khach', { name: 'Nhóm Trống AM', is_active: 'on' }); await post('/quan-tri/nhom-khach', { name: 'Nhóm Có AM', is_active: 'on' });
    const gid = async (n: string) => (await one<{ id: string }>('SELECT id FROM customer_groups WHERE name = ?', n))?.id;
    await post('/quan-tri/dai-ly', { email: 'dl@am.vn', company_name: 'Đại lý AM' });
    await env.DB.prepare('UPDATE customer_accounts SET group_id = ? WHERE email = ?').bind(await gid('Nhóm Có AM'), 'dl@am.vn').run();
    expect((await post(`/quan-tri/nhom-khach/${await gid('Nhóm Trống AM')}/xoa`)).status).toBe(303);
    expect((await post(`/quan-tri/nhom-khach/${await gid('Nhóm Có AM')}/xoa`)).status).toBe(409);
    expect(await gid('Nhóm Trống AM')).toBeUndefined();
    // Đường xoá của trang Khách hàng không xoá được đại lý.
    expect((await post(`/quan-tri/khach-hang/${await idOf('dl@am.vn')}/xoa`)).status).not.toBe(303);
    expect((await post(`/quan-tri/dai-ly/${await idOf('dl@am.vn')}/xoa`)).status).toBe(303);
    expect(await html('/quan-tri/nhat-ky')).toMatch(/Xoá nhóm khách/);
  });
});

describe('tồn kho', () => {
  it('nhập tồn đầu nhiều mã: bỏ qua ô trống, sai một ô thì không ghi mã nào, không ghi đè mã đã có tồn', async () => {
    expect(await html('/quan-tri/ton-kho/nhap-ton-dau')).toContain('AM-2');
    expect((await post('/quan-tri/ton-kho/nhap-ton-dau', { qty_amv2: '5', qty_amv3: '-1' })).status).toBe(422);
    expect(await stock('amv2')).toBeNull();
    expect((await post('/quan-tri/ton-kho/nhap-ton-dau', { qty_amv1: '7', qty_amv2: '5', qty_amv3: '0', qty_amv4: '' })).status).toBe(303);
    expect([await stock('amv1'), await stock('amv2'), await stock('amv3'), await stock('amv4')]).toEqual([100, 5, 0, null]);
    expect(await one("SELECT COUNT(*) AS n FROM stock_movements WHERE reason = 'stocktake' AND staff_id IS NOT NULL")).toEqual({ n: 2 });
    expect((await post('/quan-tri/ton-kho/nhap-ton-dau', {})).status).toBe(422);
    expect((await get('/quan-tri/ton-kho/nhap-ton-dau', 'sales')).status).toBe(403);
  });

  it('hoàn tiền kèm trả đủ hàng: cộng lại kho đúng một lần', async () => {
    const { code, req } = await sold(3);
    expect(await stock('amv1')).toBe(97);
    expect(await html('/quan-tri/hoan-tien')).toContain('nhập lại 3 sản phẩm vào kho');
    expect((await post(`/quan-tri/hoan-tien/${req}/hoan-xong`, { method: 'cash', restock: '1' })).status).toBe(303);
    expect(await stock('amv1')).toBe(100);
    expect((await post(`/quan-tri/don-hang/${code}/nhap-lai-kho`, { qty_amv1: '1' })).status).toBe(409);
    expect(await stock('amv1')).toBe(100);
  });

  it('hoàn tiền mà không tích ô thì kho giữ nguyên; nhập lại sau từng phần ở trang đơn', async () => {
    const { code, req } = await sold(4);
    await post(`/quan-tri/hoan-tien/${req}/hoan-xong`, { method: 'cash' });
    expect(await stock('amv1')).toBe(96);
    expect(await html('/quan-tri/hoan-tien?tab=done')).toContain('Chưa nhập lại kho');
    expect(await html(`/quan-tri/don-hang/${code}`)).toContain('Khách trả hàng</h2>');
    expect((await post(`/quan-tri/don-hang/${code}/nhap-lai-kho`, { qty_amv1: '5' })).status).toBe(422);
    expect((await post(`/quan-tri/don-hang/${code}/nhap-lai-kho`, { qty_amv1: '1' })).status).toBe(303);
    expect(await stock('amv1')).toBe(97);
    const both = await Promise.all([0, 1].map(() => post(`/quan-tri/don-hang/${code}/nhap-lai-kho`, { qty_amv1: '3' })));
    expect(both.map((r) => r.status).sort()).toEqual([303, 409]);
    expect(await stock('amv1')).toBe(100);
    expect(await html(`/quan-tri/don-hang/${code}`)).not.toContain('Khách trả hàng</h2>');
    expect((await post(`/quan-tri/don-hang/${code}/nhap-lai-kho`, { qty_amv1: '1' }, 'sales')).status).toBe(403);
  });
});

describe('tìm, lọc và xuất danh sách', () => {
  it('danh mục: gõ không dấu vẫn ra, lọc theo hiển thị', async () => {
    const found = await html('/quan-tri/danh-muc?q=may+khoan+am');
    expect(found).toContain('<strong>Máy khoan AM</strong>'); expect(found).not.toContain('<strong>Phụ kiện AM</strong>');
    expect(await html('/quan-tri/danh-muc?loc=dang-an')).toContain('<strong>Phụ kiện AM</strong>');
    expect(await html('/quan-tri/danh-muc?q=khong-co-dau')).toContain('Không có danh mục phù hợp');
  });
  it('nhân viên: tìm theo tên không dấu, lọc vai trò', async () => {
    const found = await html('/quan-tri/nhan-vien?q=binh+sale');
    expect(found).toContain('<strong>Bình Sale</strong>'); expect(found).not.toContain('<strong>Chủ AM</strong>');
    expect(await html('/quan-tri/nhan-vien?vai-tro=role_sales')).not.toContain('<strong>Chủ AM</strong>');
    expect(await html('/quan-tri/nhan-vien?loc=da-khoa')).toContain('Không có nhân viên phù hợp');
  });
  it('yêu cầu bảo hành: tìm và lọc theo tình trạng', async () => {
    const fresh = await html('/quan-tri/bao-hanh/yeu-cau?loc=moi-nhan');
    expect(fresh).toContain('Máy không lên nguồn'); expect(fresh).not.toContain('Kêu to khi chạy');
    expect(await html('/quan-tri/bao-hanh/yeu-cau?q=SN-AM-1')).toContain('Kêu to khi chạy');
    expect(await html('/quan-tri/bao-hanh/yeu-cau?q=zzz')).toContain('Không có yêu cầu phù hợp');
  });
  it('xuất nhật ký, khách hàng, đại lý, bảo hành: Excel và bản in; nhân viên không có quyền thì bị chặn', async () => {
    for (const p of ['nhat-ky', 'khach-hang', 'dai-ly', 'bao-hanh']) {
      const r = await get(`/quan-tri/${p}/xuat?dang=excel`);
      expect(r.status, p).toBe(200); expect(r.headers.get('Content-Type'), p).toContain('spreadsheetml'); await r.arrayBuffer();
      await html(`/quan-tri/${p}/xuat?dang=in`);
      expect((await get(`/quan-tri/${p}/xuat?dang=excel`, 'sales')).status, p).toBe(403);
    }
    expect(await html('/quan-tri/bao-hanh/xuat?dang=in&q=SN-AM-1')).toContain('BHAM1');
  });
});

describe('tự đổi mật khẩu', () => {
  it('phải đúng mật khẩu cũ; đổi xong máy khác bị đăng xuất, máy đang dùng thì không', async () => {
    const other = await signIn('sales'); const NEW = 'mat-khau-moi-456';
    const change = (f: Record<string, string>) => post('/quan-tri/tai-khoan/mat-khau', f, 'sales');
    expect((await change({ current: 'sai-mat-khau', password: NEW, again: NEW })).status).toBe(422);
    expect((await change({ current: PW, password: 'ngan', again: 'ngan' })).status).toBe(422);
    expect((await change({ current: PW, password: NEW, again: NEW + 'x' })).status).toBe(422);
    expect((await change({ current: PW, password: NEW, again: NEW })).status).toBe(303);
    expect((await get('/quan-tri/tai-khoan', 'sales')).status).toBe(200);
    expect((await call('/quan-tri/tai-khoan', { headers: { cookie: other.cookie } })).status).not.toBe(200);
    expect(await login(env.DB, 'sales@am.vn', PW, '8.8.4.5', 't')).toBeNull();
    await signIn('sales', NEW);
  });
});
