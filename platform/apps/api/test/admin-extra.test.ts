import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { hashPassword } from '../src/lib/password';
import { activateWarranty, addMonthsVn } from '../src/data/admin-extra';

const now = Date.now();
const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
let ownerCk = ''; let salesCk = ''; let whCk = '';
const sess = async (e: string, p: string, ip: string) => `qp_admin=${await login(env.DB, e, p, ip, 't')}`;
async function post(path: string, ck: string, fields: Record<string, string>) {
  const html = await (await call('/quan-tri/don-hang', { headers: { cookie: ck } })).text();
  const csrf = /name="_csrf" value="([^"]+)"/.exec(html)![1]!;
  return call(path, { method: 'POST', headers: { cookie: ck, 'content-type': 'application/x-www-form-urlencoded', origin: 'https://shop.test' }, body: new URLSearchParams({ _csrf: csrf, ...fields }).toString() });
}

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO categories (id, slug, name, created_at, updated_at) VALUES ('cd','khoan-d','Khoan',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, warranty_months, created_at, updated_at) VALUES ('pd1','khoan-d1','Máy khoan D1','cd',12,?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, warranty_months, created_at, updated_at) VALUES ('pd2','khoan-d2','Phụ kiện D2','cd',0,?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, created_at, updated_at) VALUES ('vd1','pd1','D1',100000,?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, created_at, updated_at) VALUES ('vd2','pd2','D2',100000,?,?)").bind(now, now),
  ]);
  await createFirstOwner(env.DB, { email: 'chu@toyoko.vn', name: 'Chủ', password: 'mat-khau-dai-123' });
  const h = await hashPassword('mat-khau-kho-456');
  await env.DB.batch([
    env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('x1','ban@toyoko.vn','Bán',?,'role_sales',?,?)").bind(h, now, now),
    env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('x2','kho@toyoko.vn','Kho',?,'role_warehouse',?,?)").bind(h, now, now),
  ]);
  ownerCk = await sess('chu@toyoko.vn', 'mat-khau-dai-123', '6.6.6.1');
  salesCk = await sess('ban@toyoko.vn', 'mat-khau-kho-456', '6.6.6.2');
  whCk = await sess('kho@toyoko.vn', 'mat-khau-kho-456', '6.6.6.3');
});

describe('bảo hành điện tử', () => {
  it('kích hoạt đặt hạn đúng theo tháng bảo hành và tra được bằng số điện thoại', async () => {
    const r = await activateWarranty(env.DB, 'x1', { serial: 'sn-0001', sku: 'D1', phone: '0938 895 934', source: 'store' }, now);
    expect(r.code).toMatch(/^BH[A-Z0-9]{6}$/);
    expect(r.expires - now).toBeGreaterThan(364 * 86_400_000);
    expect(r.expires - now).toBeLessThan(367 * 86_400_000);
    const html = await (await call('/quan-tri/bao-hanh?q=0938895934', { headers: { cookie: salesCk } })).text();
    expect(html).toContain(r.code);
    expect(html).toContain('SN-0001');
  });
  it('hạn bảo hành cộng tháng lịch theo giờ Việt Nam, không trôi giờ', () => {
    // 21/12/2026 10:30 giờ VN = 03:30 UTC; cộng 12 tháng phải ra đúng 21/12/2027 10:30 giờ VN.
    expect(addMonthsVn(Date.UTC(2026, 11, 21, 3, 30), 12)).toBe(Date.UTC(2027, 11, 21, 3, 30));
    // 31/01 cộng 1 tháng kẹp về cuối tháng 2, giữ nguyên giờ.
    expect(addMonthsVn(Date.UTC(2027, 0, 31, 3, 30), 1)).toBe(Date.UTC(2027, 1, 28, 3, 30));
  });
  it('từ chối serial trùng, sản phẩm không bảo hành, SKU lạ, số điện thoại sai', async () => {
    await expect(activateWarranty(env.DB, 'x1', { serial: 'SN-0001', sku: 'D1', phone: '0938895934' })).rejects.toMatchObject({ code: 'serial_taken' });
    await expect(activateWarranty(env.DB, 'x1', { serial: 'SN-0002', sku: 'D2', phone: '0938895934' })).rejects.toMatchObject({ code: 'no_warranty' });
    await expect(activateWarranty(env.DB, 'x1', { serial: 'SN-0003', sku: 'ZZ', phone: '0938895934' })).rejects.toMatchObject({ code: 'bad_sku' });
    await expect(activateWarranty(env.DB, 'x1', { serial: 'SN-0004', sku: 'D1', phone: '12345' })).rejects.toMatchObject({ code: 'bad_phone' });
  });
  it('qua web: bán hàng kích hoạt được, thủ kho thì không', async () => {
    expect((await post('/quan-tri/bao-hanh', salesCk, { serial: 'SN-0010', sku: 'D1', phone: '0912345678' })).status).toBe(303);
    expect((await post('/quan-tri/bao-hanh', whCk, { serial: 'SN-0011', sku: 'D1', phone: '0912345678' })).status).toBe(403);
    expect((await post('/quan-tri/bao-hanh', salesCk, { serial: 'SN-0010', sku: 'D1', phone: '0912345678' })).status).toBe(409);
  });
});

describe('bảo hành mua qua đại lý', () => {
  beforeAll(async () => {
    await env.DB.prepare("INSERT OR IGNORE INTO customer_accounts (id, email, name, type, company_name, created_at) VALUES ('dlbh1','dl1@bh.test','Anh Ba','dealer','Điện máy Ba Miền',?), ('dlbh2','dl2@bh.test','Chị Tư','dealer',NULL,?), ('lebh','le@bh.test','Khách lẻ BH','retail',NULL,?)").bind(now, now, now).run();
  });
  it('biểu mẫu chỉ liệt kê đại lý, không có khách lẻ', async () => {
    const html = await (await call('/quan-tri/bao-hanh', { headers: { cookie: salesCk } })).text();
    expect(html).toContain('<option value="dlbh1">Điện máy Ba Miền</option>');
    expect(html).toContain('<option value="dlbh2">Chị Tư</option>');
    expect(html).not.toContain('Khách lẻ BH');
    expect(html).toContain('data-dialog="warranty-new"');
    expect(html).not.toMatch(/<dialog id="warranty-new"[^>]* open/); // mặc định đóng
  });
  it('lưu đại lý đã chọn, hiện trong danh sách và tìm được theo tên đại lý', async () => {
    expect((await post('/quan-tri/bao-hanh', salesCk, { serial: 'SN-DL-01', sku: 'D1', phone: '0912345678', source: 'dealer', dealer_id: 'dlbh1' })).status).toBe(303);
    expect(await env.DB.prepare("SELECT source, dealer_id FROM warranties WHERE serial = 'SN-DL-01'").first()).toEqual({ source: 'dealer', dealer_id: 'dlbh1' });
    const html = await (await call(`/quan-tri/bao-hanh?q=${encodeURIComponent('Ba Miền')}`, { headers: { cookie: salesCk } })).text();
    expect(html).toContain('SN-DL-01');
    expect(html).toContain('Đại lý: Điện máy Ba Miền');
    expect(html).toContain('<small>1 phiếu</small>');
  });
  it('nguồn đại lý mà chưa chọn hoặc chọn sai thì báo lỗi và giữ dữ liệu đã nhập', async () => {
    const r = await post('/quan-tri/bao-hanh', salesCk, { serial: 'SN-DL-02', sku: 'D1', phone: '0912345678', source: 'dealer', dealer_id: '' });
    expect(r.status).toBe(422);
    const html = await r.text();
    expect(html).toContain('Chọn đại lý đã bán sản phẩm');
    expect(html).toContain('value="SN-DL-02"');
    expect(html).toMatch(/<dialog id="warranty-new"[^>]* open/);
    expect((await post('/quan-tri/bao-hanh', salesCk, { serial: 'SN-DL-02', sku: 'D1', phone: '0912345678', source: 'dealer', dealer_id: 'lebh' })).status).toBe(422);
  });
  it('nguồn khác đại lý thì không ghi đại lý', async () => {
    await activateWarranty(env.DB, 'x1', { serial: 'SN-DL-03', sku: 'D1', phone: '0912345678', source: 'store', dealer_id: 'dlbh1' });
    expect(await env.DB.prepare("SELECT dealer_id FROM warranties WHERE serial = 'SN-DL-03'").first()).toEqual({ dealer_id: null });
  });
});

describe('ảnh khi mua của phiếu bảo hành', () => {
  const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 1, 2, 3])], 'a.png', { type: 'image/png' });
  const media = { bucket: env.MEDIA };
  const row = (serial: string) => env.DB.prepare('SELECT id, images FROM warranties WHERE serial = ?').bind(serial).first<{ id: string; images: string | null }>();
  const stored = async () => (await env.MEDIA.list({ prefix: 'warranty/' })).objects.length;
  it('lưu tối đa 2 ảnh, chỉ nhân viên có quyền xem được, không lộ qua /media', async () => {
    await activateWarranty(env.DB, 'x1', { serial: 'SN-IMG-1', sku: 'D1', phone: '0912345678', image1: png(), image2: png(), image3: png() }, now, media);
    const w = (await row('SN-IMG-1'))!;
    const keys = JSON.parse(w.images!) as string[];
    expect(keys).toHaveLength(2);
    const res = await call(`/quan-tri/bao-hanh/${w.id}/anh/0`, { headers: { cookie: salesCk } });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    await res.arrayBuffer();
    expect((await call(`/quan-tri/bao-hanh/${w.id}/anh/0`)).status).toBe(302);
    expect((await call(`/media/${keys[0]}`)).status).toBe(404);
    expect(await (await call('/quan-tri/bao-hanh?q=SN-IMG-1', { headers: { cookie: salesCk } })).text()).toContain(`/quan-tri/bao-hanh/${w.id}/anh/1`);
  });
  it('gửi qua form nhiều phần: ô ảnh trống thì bỏ qua', async () => {
    const html = await (await call('/quan-tri/bao-hanh', { headers: { cookie: salesCk } })).text();
    expect(html).toContain('<option value="D1">Máy khoan D1</option>');
    expect(html).not.toContain('<option value="D2">');
    const fd = new FormData();
    for (const [k, v] of Object.entries({ _csrf: /name="_csrf" value="([^"]+)"/.exec(html)![1]!, serial: 'SN-IMG-2', sku: 'D1', phone: '0912345678', source: 'store' })) fd.set(k, v);
    fd.set('image1', png()); fd.set('image2', new File([], ''));
    expect((await call('/quan-tri/bao-hanh', { method: 'POST', headers: { cookie: salesCk, origin: 'https://shop.test' }, body: fd })).status).toBe(303);
    expect(JSON.parse((await row('SN-IMG-2'))!.images!)).toHaveLength(1);
  });
  it('file không phải ảnh thì từ chối, không tạo phiếu và không để lại ảnh thừa', async () => {
    const before = await stored();
    await expect(activateWarranty(env.DB, 'x1', { serial: 'SN-IMG-3', sku: 'D1', phone: '0912345678', image1: png(), image2: new File(['<script>'], 'x.png') }, now, media)).rejects.toMatchObject({ code: 'bad_type' });
    expect(await row('SN-IMG-3')).toBeNull();
    expect(await stored()).toBe(before);
  });
});

describe('nhật ký thao tác', () => {
  it('chỉ chủ xem được và có ghi việc kích hoạt bảo hành', async () => {
    expect((await call('/quan-tri/nhat-ky', { headers: { cookie: salesCk } })).status).toBe(403);
    const html = await (await call('/quan-tri/nhat-ky?q=warranty', { headers: { cookie: ownerCk } })).text();
    expect(html).toContain('Kích hoạt bảo hành');
  });
});

describe('cài đặt thông báo', () => {
  it('chỉ chủ lưu được email nhận; email sai bị từ chối', async () => {
    const before = await (await call('/quan-tri/thong-bao?tab=cai-dat', { headers: { cookie: ownerCk } })).text();
    expect(before).toContain('Chưa cài email nhận thông báo đơn mới');
    expect(before).toContain('info@quangphugroup.com');
    expect((await post('/quan-tri/thong-bao', salesCk, { emails: 'a@x.vn' })).status).toBe(403);
    expect((await post('/quan-tri/thong-bao', ownerCk, { emails: 'sai' })).status).toBe(422);
    expect((await post('/quan-tri/thong-bao', ownerCk, { emails: 'a@x.vn, b@x.vn' })).status).toBe(303);
    const html = await (await call('/quan-tri/thong-bao?tab=cai-dat', { headers: { cookie: ownerCk } })).text();
    expect(html).toContain('a@x.vn, b@x.vn');
    expect(html).not.toContain('Chưa cài email nhận thông báo đơn mới');
  });
});
