import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { hashPassword } from '../src/lib/password';
import { receiveStock, setStock, createCoupon } from '../src/data/admin-catalog';

const now = Date.now();
const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
let ownerCk = ''; let wareCk = ''; let salesCk = '';
const sess = async (e: string, p: string, ip: string) => `qp_admin=${await login(env.DB, e, p, ip, 't')}`;
async function csrfOf(ck: string) {
  const html = await (await call('/quan-tri/don-hang', { headers: { cookie: ck } })).text();
  return /name="_csrf" value="([^"]+)"/.exec(html)![1]!;
}
async function post(path: string, ck: string, fields: Record<string, string>) {
  return call(path, { method: 'POST', headers: { cookie: ck, 'content-type': 'application/x-www-form-urlencoded', origin: 'https://shop.test' }, body: new URLSearchParams({ _csrf: await csrfOf(ck), ...fields }).toString() });
}
const onHand = async (v: string) => (await env.DB.prepare('SELECT on_hand FROM inventory WHERE variant_id = ?').bind(v).first<{ on_hand: number }>())?.on_hand;

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO categories (id, slug, name, created_at, updated_at) VALUES ('cc','khoan-c','Khoan',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO warehouses (id, code, name, is_default, created_at) VALUES ('wc','KHOC','Kho C',1,?)").bind(now),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('pc1','khoan-c1','Máy khoan C1','cc',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, allow_backorder, created_at, updated_at) VALUES ('vc1','pc1','C1',500000,1,?,?)").bind(now, now),
  ]);
  await createFirstOwner(env.DB, { email: 'chu@toyoko.vn', name: 'Chủ', password: 'mat-khau-dai-123' });
  const h = await hashPassword('mat-khau-kho-456');
  await env.DB.batch([
    env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('w1','kho@toyoko.vn','Thủ kho',?,'role_warehouse',?,?)").bind(h, now, now),
    env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('w2','ban@toyoko.vn','Bán hàng',?,'role_sales',?,?)").bind(h, now, now),
  ]);
  ownerCk = await sess('chu@toyoko.vn', 'mat-khau-dai-123', '5.5.5.1');
  wareCk = await sess('kho@toyoko.vn', 'mat-khau-kho-456', '5.5.5.2');
  salesCk = await sess('ban@toyoko.vn', 'mat-khau-kho-456', '5.5.5.3');
});

describe('quản trị: tồn kho', () => {
  it('nhập kho cộng tồn và ghi lịch sử; số lượng sai bị từ chối', async () => {
    await receiveStock(env.DB, 'w1', 'vc1', 10);
    await receiveStock(env.DB, 'w1', 'vc1', 5);
    expect(await onHand('vc1')).toBe(15);
    await expect(receiveStock(env.DB, 'w1', 'vc1', 0)).rejects.toMatchObject({ code: 'bad_qty' });
    await expect(receiveStock(env.DB, 'w1', 'vc1', 1.5)).rejects.toMatchObject({ code: 'bad_qty' });
    await expect(receiveStock(env.DB, 'w1', 'khong-co', 1)).rejects.toMatchObject({ status: 404 });
    const html = await (await call('/quan-tri/ton-kho/vc1', { headers: { cookie: wareCk } })).text();
    expect(html).toContain('Nhập kho');
  });
  it('kiểm kê đặt lại tồn và ghi chênh lệch', async () => {
    await setStock(env.DB, 'w1', 'vc1', 12);
    expect(await onHand('vc1')).toBe(12);
    const m = await env.DB.prepare("SELECT delta_on_hand FROM stock_movements WHERE variant_id='vc1' AND reason='stocktake'").first<{ delta_on_hand: number }>();
    expect(m?.delta_on_hand).toBe(-3);
    await expect(setStock(env.DB, 'w1', 'vc1', -1)).rejects.toMatchObject({ code: 'bad_qty' });
  });
  it('qua trang web: thủ kho nhập được, nhân viên bán hàng bị chặn', async () => {
    const ok = await post('/quan-tri/ton-kho/vc1/nhap', wareCk, { qty: '3' });
    expect(ok.status).toBe(303);
    expect(await onHand('vc1')).toBe(15);
    expect((await post('/quan-tri/ton-kho/vc1/nhap', salesCk, { qty: '3' })).status).toBe(403);
    expect(await onHand('vc1')).toBe(15);
    const bad = await post('/quan-tri/ton-kho/vc1/nhap', wareCk, { qty: 'abc' });
    expect(bad.status).toBe(422);
  });
});

describe('quản trị: sản phẩm', () => {
  it('chủ sửa tên, giá, cho đặt khi hết hàng; ghi nhật ký', async () => {
    const r = await post('/quan-tri/san-pham/pc1', ownerCk, { name: 'Máy khoan C1 mới', status: 'active', warranty_months: '12', price_vc1: '650000', active_vc1: '1' });
    expect(r.status).toBe(303);
    const v = await env.DB.prepare("SELECT price_retail, allow_backorder FROM product_variants WHERE id='vc1'").first<{ price_retail: number; allow_backorder: number }>();
    expect(v).toEqual({ price_retail: 650000, allow_backorder: 0 });
    const a = await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action='product.update' AND entity_id='pc1'").first<{ n: number }>();
    expect(a!.n).toBe(1);
  });
  it('giá âm hoặc tên quá ngắn bị từ chối, không đổi dữ liệu', async () => {
    expect((await post('/quan-tri/san-pham/pc1', ownerCk, { name: 'ab', status: 'active', warranty_months: '0', price_vc1: '1' })).status).toBeGreaterThanOrEqual(400);
    expect((await post('/quan-tri/san-pham/pc1', ownerCk, { name: 'Tên hợp lệ', status: 'active', warranty_months: '0', price_vc1: '-5' })).status).toBeGreaterThanOrEqual(400);
    const v = await env.DB.prepare("SELECT price_retail FROM product_variants WHERE id='vc1'").first<{ price_retail: number }>();
    expect(v!.price_retail).toBe(650000);
  });
  it('nhân viên bán hàng không có quyền sửa sản phẩm', async () => {
    expect((await post('/quan-tri/san-pham/pc1', salesCk, { name: 'Hack', status: 'active', warranty_months: '0', price_vc1: '1' })).status).toBe(403);
  });
  it('sửa SEO: slug tự tạo redirect 301, chặn slug trùng/sai, lưu meta và alt ảnh', async () => {
    await env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('pc2','khoan-c2','Máy khoan C2','cc',?,?)").bind(now, now).run();
    const editHtml = await (await call('/quan-tri/san-pham/pc1', { headers: { cookie: ownerCk } })).text();
    expect(editHtml).toContain('Tối ưu SEO');
    expect(editHtml).toContain('name="slug"');
    expect(editHtml).toContain('name="meta_title"');
    expect(editHtml).toContain('name="meta_description"');

    const badSlug = await post('/quan-tri/san-pham/pc1', ownerCk, { name: 'Máy khoan C1 mới', slug: 'Sai Đường Dẫn!', status: 'active', warranty_months: '12', price_vc1: '650000', active_vc1: '1' });
    expect(badSlug.status).toBe(422);

    const dupSlug = await post('/quan-tri/san-pham/pc1', ownerCk, { name: 'Máy khoan C1 mới', slug: 'khoan-c2', status: 'active', warranty_months: '12', price_vc1: '650000', active_vc1: '1' });
    expect(dupSlug.status).toBe(409);

    const ok = await post('/quan-tri/san-pham/pc1', ownerCk, {
      name: 'Máy khoan C1 mới',
      slug: 'may-khoan-c1-chinh-hang',
      meta_title: 'Máy khoan C1 chính hãng Toyoko',
      meta_description: 'Mua máy khoan C1 chính hãng, bảo hành 12 tháng, giao toàn quốc.',
      status: 'active',
      warranty_months: '12',
      price_vc1: '650000',
      active_vc1: '1',
    });
    expect(ok.status).toBe(303);

    const redir = await call('/san-pham/khoan-c1');
    expect(redir.status).toBe(301);
    expect(redir.headers.get('location')).toBe('/san-pham/may-khoan-c1-chinh-hang');

    const prodHtml = await (await call('/san-pham/may-khoan-c1-chinh-hang')).text();
    expect(prodHtml).toContain('<title>Máy khoan C1 chính hãng Toyoko</title>');
    expect(prodHtml).toContain('content="Mua máy khoan C1 chính hãng, bảo hành 12 tháng, giao toàn quốc."');

    const { addProductImage, getProductForEdit } = await import('../src/data/admin-catalog');
    await addProductImage(env.DB, env.MEDIA, 'owner', 'pc2', new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 1, 2, 3])], 'seo.png', { type: 'image/png' }), 'Alt cũ');
    const imgId = (await getProductForEdit(env.DB, 'pc2')).images[0]!.id;
    const altRes = await post(`/quan-tri/san-pham/pc2/anh/${imgId}/alt`, ownerCk, { alt: 'Máy khoan C2 góc nghiêng' });
    expect(altRes.status).toBe(303);
    expect((await getProductForEdit(env.DB, 'pc2')).images[0]!.alt).toBe('Máy khoan C2 góc nghiêng');
  });
});

describe('quản trị: mã giảm giá', () => {
  it('tạo mã, trùng mã bị từ chối, tắt và bật lại', async () => {
    const r = await post('/quan-tri/ma-giam-gia', ownerCk, { code: 'tet10', kind: 'percent', value: '10', max_discount: '100000', min_subtotal: '500000', usage_limit: '50' });
    expect(r.status).toBe(303);
    const c = await env.DB.prepare("SELECT id, kind, value, is_active FROM coupons WHERE code='TET10'").first<{ id: string; kind: string; value: number; is_active: number }>();
    expect(c).toMatchObject({ kind: 'percent', value: 10, is_active: 1 });
    await expect(createCoupon(env.DB, 'x', { code: 'TET10', kind: 'amount', value: '5000' })).rejects.toMatchObject({ code: 'code_taken' });
    await post(`/quan-tri/ma-giam-gia/${c!.id}/tat`, ownerCk, {});
    expect((await env.DB.prepare('SELECT is_active FROM coupons WHERE id=?').bind(c!.id).first<{ is_active: number }>())!.is_active).toBe(0);
    await post(`/quan-tri/ma-giam-gia/${c!.id}/bat`, ownerCk, {});
    expect((await env.DB.prepare('SELECT is_active FROM coupons WHERE id=?').bind(c!.id).first<{ is_active: number }>())!.is_active).toBe(1);
  });
  it('giá trị không hợp lệ bị từ chối', async () => {
    await expect(createCoupon(env.DB, 'x', { code: 'AB', kind: 'amount', value: '1000' })).rejects.toMatchObject({ code: 'bad_code' });
    await expect(createCoupon(env.DB, 'x', { code: 'OVER150', kind: 'percent', value: '150' })).rejects.toBeTruthy();
    await expect(createCoupon(env.DB, 'x', { code: 'BADDATE', kind: 'amount', value: '1000', starts: '2026-02-10', ends: '2026-02-01' })).rejects.toMatchObject({ code: 'bad_date' });
  });
  it('chỉ người có quyền mới vào được trang mã giảm giá', async () => {
    expect((await call('/quan-tri/ma-giam-gia', { headers: { cookie: salesCk } })).status).toBe(403);
    expect((await call('/quan-tri/ma-giam-gia', { headers: { cookie: ownerCk } })).status).toBe(200);
  });
});

describe('ảnh sản phẩm', () => {
  const png = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 1, 2, 3]);
  it('thêm, đặt đại diện, xoá và từ chối file không phải ảnh', async () => {
    const { addProductImage, deleteProductImage, makeFirstImage, getProductForEdit } = await import('../src/data/admin-catalog');
    const pid = 'pc1';
    await addProductImage(env.DB, env.MEDIA, 'owner', pid, new File([png()], 'a.png', { type: 'image/png' }), 'Ảnh A');
    await addProductImage(env.DB, env.MEDIA, 'owner', pid, new File([png()], 'b.png'), '');
    let p = await getProductForEdit(env.DB, pid);
    expect(p.images.length).toBe(2);
    const [a, b] = p.images;
    expect(await env.MEDIA.head(a!.r2_key)).not.toBeNull();
    await makeFirstImage(env.DB, 'owner', pid, b!.id);
    p = await getProductForEdit(env.DB, pid);
    expect(p.images[0]!.id).toBe(b!.id);
    await deleteProductImage(env.DB, env.MEDIA, 'owner', pid, a!.id);
    expect(await env.MEDIA.head(a!.r2_key)).toBeNull();
    await expect(addProductImage(env.DB, env.MEDIA, 'owner', pid, new File(['<script>'], 'x.png', { type: 'image/png' }), '')).rejects.toThrow();
    await expect(addProductImage(env.DB, env.MEDIA, 'owner', pid, 'not-a-file', '')).rejects.toThrow();
  });
});

describe('nén WebP khi tải ảnh', () => {
  const big = new Uint8Array(2000).fill(7);
  const kind = { ext: 'png', type: 'image/png' };
  const fake = (out: Uint8Array | Error) => ({ input: () => ({ transform: () => ({ output: async () => { if (out instanceof Error) throw out; return { response: () => new Response(out) }; } }) }) }) as unknown as ImagesBinding;
  it('dùng bản WebP nhỏ hơn, giữ nguyên bản khi lỗi / không nhỏ hơn / không có dịch vụ', async () => {
    const { toWebp } = await import('../src/data/admin-catalog');
    expect((await toWebp(fake(new Uint8Array(300)), big, kind)).ext).toBe('webp');
    expect((await toWebp(fake(new Error('x')), big, kind)).ext).toBe('png');
    expect((await toWebp(fake(new Uint8Array(3000)), big, kind)).ext).toBe('png');
    expect((await toWebp(undefined, big, kind)).ext).toBe('png');
  });
});

describe('kiểm tra nguồn gốc form', () => {
  const ctx = (headers: Record<string, string>) => ({ req: { url: 'https://admin.shop.test/quan-tri/thiet-lap', header: (k: string) => headers[k.toLowerCase()] } }) as never;
  it('chấp nhận cùng nguồn, Origin null chỉ khi Sec-Fetch-Site same-origin, chặn nguồn khác', async () => {
    const { sameOrigin } = await import('../src/admin/auth');
    expect(sameOrigin(ctx({}))).toBe(true);
    expect(sameOrigin(ctx({ origin: 'https://admin.shop.test' }))).toBe(true);
    expect(sameOrigin(ctx({ origin: 'null', 'sec-fetch-site': 'same-origin' }))).toBe(true);
    expect(sameOrigin(ctx({ origin: 'null' }))).toBe(false);
    expect(sameOrigin(ctx({ origin: 'null', 'sec-fetch-site': 'cross-site' }))).toBe(false);
    expect(sameOrigin(ctx({ origin: 'https://evil.test' }))).toBe(false);
  });
});

describe('menu dọc', () => {
  it('nhóm theo chức năng và chỉ hiện mục được phép', async () => {
    const own = await (await call('/quan-tri/don-hang', { headers: { cookie: ownerCk } })).text();
    expect(own).toContain('class="ad-side"');
    for (const t of ['Bán hàng', 'Kho và sản phẩm', 'Khách hàng', 'Tài chính', 'Hệ thống', 'Phân quyền']) expect(own).toContain(t);
    const wh = await (await call('/quan-tri/don-hang', { headers: { cookie: wareCk } })).text();
    expect(wh).not.toContain('Phân quyền');
    expect(wh).not.toContain('Công nợ');
    expect(wh).toContain('Tồn kho');
  });
});
