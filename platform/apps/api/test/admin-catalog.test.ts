import { beforeAll, describe, expect, it } from 'vitest';
import { createCategory, updateCategory } from '../src/data/admin-categories';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { hashPassword } from '../src/lib/password';
import { listStock, receiveStock, setStock } from '../src/data/admin-stock';
import { createCoupon } from '../src/data/coupons';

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
    // Ô trống không được hiểu là 0 rồi xoá sạch tồn.
    expect((await post('/quan-tri/ton-kho/vc1/kiem-ke', wareCk, { qty: '' })).status).toBe(422);
    expect(await onHand('vc1')).toBe(15);
  });
  it('hàng đang luân chuyển chỉ tính đơn đã rời kho mà chưa giao xong, kể cả mã chưa theo dõi tồn', async () => {
    await env.DB.prepare("INSERT INTO product_variants (id, product_id, sku, price_retail, created_at, updated_at) VALUES ('vtr', 'pc1', 'TRANSIT-1', 1000, ?1, ?1)").bind(now).run();
    const qty = { packing: 1, handed_over: 2, shipping: 3, returning: 5, delivered: 10, returned: 20, cancelled: 40 };
    for (const [status, n] of Object.entries(qty)) await env.DB.batch([
      env.DB.prepare(`INSERT INTO orders (id, code, channel, status, payment_method, payment_status, subtotal, total, customer_name, customer_phone, shipping_address, created_at, updated_at)
        VALUES (?1, ?1, 'web', ?2, 'cod', 'unpaid', 1, 1, 'K', '0938895912', '{}', 1, 1)`).bind(`tr-${status}`, status),
      env.DB.prepare("INSERT INTO order_items (id, order_id, variant_id, sku, name, unit_price, quantity) VALUES (?1, ?1, 'vtr', 'TRANSIT-1', 'M', 1, ?2)").bind(`tr-${status}`, n),
    ]);
    const row = async () => (await listStock(env.DB, { q: 'TRANSIT-1', page: 1 })).rows[0];
    expect(await row()).toMatchObject({ on_hand: null, in_transit: 10 });
    await setStock(env.DB, 'w1', 'vtr', 7);
    expect(await row()).toMatchObject({ on_hand: 7, in_transit: 10 }); // không cộng vào tồn kho
    const html = await (await call('/quan-tri/ton-kho/vtr', { headers: { cookie: wareCk } })).text();
    expect(html).toContain('<dt>Luân chuyển</dt><dd>10</dd>');
    // Danh sách trên điện thoại: số đang giữ và luân chuyển chỉ nêu khi có.
    const list = await (await call('/quan-tri/ton-kho?q=TRANSIT-1', { headers: { cookie: wareCk } })).text();
    expect(list).toContain('<span class="sk-more">Luân chuyển 10</span>');
  });
  it('lọc theo tình trạng, số đếm trên từng mục và quay lại đúng bộ lọc sau khi lưu', async () => {
    const v = (id: string, sku: string) => env.DB.prepare('INSERT INTO product_variants (id, product_id, sku, price_retail, created_at, updated_at) VALUES (?, ?, ?, 1000, ?, ?)').bind(id, 'pc1', sku, now, now);
    await env.DB.batch([env.DB.prepare("UPDATE products SET status = 'active' WHERE id = 'pc1'"), v('vlow', 'KHO-LOW'), v('vout', 'KHO-OUT'), v('vnone', 'KHO-NONE')]);
    await setStock(env.DB, 'w1', 'vlow', 3);
    await setStock(env.DB, 'w1', 'vout', 0);
    const list = async (loc?: 'can-nhap' | 'du-hang' | 'chua-theo-doi') => { const r = await listStock(env.DB, { q: 'KHO-', page: 1, loc }); return { skus: r.rows.map((x) => x.sku), total: r.total, counts: r.counts }; };
    expect((await list()).counts).toEqual({ all: 3, 'can-nhap': 2, 'du-hang': 0, 'chua-theo-doi': 1, 'an-sap-het': 0 });
    expect(await list('can-nhap')).toMatchObject({ skus: ['KHO-OUT', 'KHO-LOW'], total: 2 }); // ít nhất lên trước
    expect((await list('chua-theo-doi')).skus).toEqual(['KHO-NONE']);

    const r = await post('/quan-tri/ton-kho/vout/nhap?loc=can-nhap&q=KHO-', wareCk, { qty: '9' });
    const to = new URL(r.headers.get('location')!, 'https://shop.test');
    expect([to.pathname, to.searchParams.get('loc'), to.searchParams.get('q'), to.hash]).toEqual(['/quan-tri/ton-kho', 'can-nhap', 'KHO-', '#v-vout']);
    expect(to.searchParams.get('ok')).toContain('tồn hiện tại 9');
    const d = await post('/quan-tri/ton-kho/vout/kiem-ke?ve=chi-tiet', wareCk, { qty: '8' });
    expect(d.headers.get('location')).toMatch(/^\/quan-tri\/ton-kho\/vout\?ok=/);
    // Trang vượt quá số trang (danh sách vừa ngắn lại) thì lùi về trang cuối.
    expect(await (await call('/quan-tri/ton-kho?q=KHO-&page=9', { headers: { cookie: wareCk } })).text()).toContain('KHO-NONE');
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
  it('tạo, thêm/xoá phiên bản, sửa danh mục/slug, chặn xoá khi có tồn kho và xoá sản phẩm mới', async () => {
    const newHtml = await (await call('/quan-tri/san-pham/moi', { headers: { cookie: ownerCk } })).text();
    expect(newHtml).toContain('<option value="draft" selected="">Nháp</option>');
    expect(newHtml).not.toContain('<option value="active" selected="">Đang bán</option>');
    expect((await call('/quan-tri/san-pham/moi', { headers: { cookie: salesCk } })).status).toBe(403);

    const cr = await post('/quan-tri/san-pham/moi', ownerCk, {
      name: 'Máy mài góc Đĩa 100mm',
      category_id: 'cc',
      brand: 'Toyoko Pro',
      status: 'active',
      warranty_months: '12',
      sku: 'mg-100',
      price_retail: '890000',
      price_dealer: '750000',
      allow_backorder: '1',
    });
    expect(cr.status).toBe(303);
    const loc = cr.headers.get('location') ?? '';
    const pid = /\/quan-tri\/san-pham\/([^?]+)/.exec(loc)?.[1];
    expect(pid).toBeTruthy();

    const created = await env.DB.prepare('SELECT slug, brand, category_id FROM products WHERE id = ?').bind(pid).first<{ slug: string; brand: string; category_id: string | null }>();
    expect(created).toEqual({ slug: 'may-mai-goc-dia-100mm', brand: 'Toyoko Pro', category_id: 'cc' });

    // Trùng slug / trùng SKU bị từ chối 409
    expect((await post('/quan-tri/san-pham/moi', ownerCk, { name: 'Trùng slug', slug: 'may-mai-goc-dia-100mm', sku: 'MG-999', price_retail: '100000' })).status).toBe(409);
    expect((await post('/quan-tri/san-pham/moi', ownerCk, { name: 'Trùng SKU', slug: 'trung-sku-sp', sku: 'MG-100', price_retail: '100000' })).status).toBe(409);

    // Không được xoá phiên bản duy nhất
    const v1 = await env.DB.prepare('SELECT id FROM product_variants WHERE product_id = ?').bind(pid).first<{ id: string }>();
    expect((await post(`/quan-tri/san-pham/${pid}/phien-ban/${v1!.id}/xoa`, ownerCk, {})).status).toBe(422);

    // Thêm phiên bản thứ 2 rồi kiểm tra trang bán hàng chọn được SKU, form cũ không xoá giá phiên bản mới, rồi xoá phiên bản đó
    expect((await post(`/quan-tri/san-pham/${pid}/phien-ban`, ownerCk, { sku: 'mg-100-pin', variant_name: 'Kèm 2 pin', price_retail: '1250000', allow_backorder: '1' })).status).toBe(303);
    expect((await post(`/quan-tri/san-pham/${pid}/phien-ban`, ownerCk, { sku: 'MG-100-PIN', price_retail: '1250000' })).status).toBe(409);
    const v2 = await env.DB.prepare("SELECT id, allow_backorder FROM product_variants WHERE product_id = ? AND sku = 'MG-100-PIN'").bind(pid).first<{ id: string; allow_backorder: number }>();
    expect(v2).toMatchObject({ allow_backorder: 1 });

    // Kiểm tra trang sửa sản phẩm có data-confirm khi xoá sản phẩm và phiên bản, và link Xem trên website trỏ về tên miền bán hàng
    const editRes = await (exports as { default: Fetcher }).default.fetch(`https://admin.quangphugroup.com/quan-tri/san-pham/${pid}`, { headers: { cookie: ownerCk } });
    const editHtml = await editRes.text();
    expect(editHtml).toContain('href="https://quangphugroup.com/san-pham/may-mai-goc-dia-100mm"');
    expect(editHtml).toContain(`action="/quan-tri/san-pham/${pid}/phien-ban/${v2!.id}/xoa" class="inline" data-confirm=`);
    expect(editHtml).toContain(`action="/quan-tri/san-pham/${pid}/xoa" data-confirm=`);
    // Nút xoá phiên bản và ô thêm phiên bản nằm trong form chính nhưng phải gửi về form riêng
    expect(editHtml).toContain(`form="xoa-${v2!.id}"`);
    expect(editHtml).toMatch(/<input name="sku" form="vf"/);
    expect(editHtml).toContain('/assets/product-form.js');
    expect((await call('/assets/product-form.js')).status).toBe(200);

    // Trang sản phẩm cho phép chọn phiên bản thứ 2 qua ?sku=
    const pubHtml = await (await call('/san-pham/may-mai-goc-dia-100mm?sku=MG-100-PIN')).text();
    expect(pubHtml).toContain('MG-100-PIN');
    expect(pubHtml).toContain('1.250.000');

    // Form cũ chỉ gửi price của v1 không được xoá giá hay tắt v2; đồng thời làm sạch script trong description_html
    expect((await post(`/quan-tri/san-pham/${pid}`, ownerCk, {
      name: 'Máy mài góc Đĩa 100mm',
      status: 'active',
      warranty_months: '12',
      description_html: '<p onclick="evil()">Công suất < 1000W, áp lực > 5 bar <b>an toàn</b></p><script>alert(1)</script><img src=x onerror=alert(2)>',
      [`price_${v1!.id}`]: '890000',
      [`active_${v1!.id}`]: '1',
    })).status).toBe(303);
    const v2After = await env.DB.prepare('SELECT price_retail, is_active FROM product_variants WHERE id = ?').bind(v2!.id).first<{ price_retail: number; is_active: number }>();
    expect(v2After).toEqual({ price_retail: 1250000, is_active: 1 });
    const descAfter = await env.DB.prepare('SELECT description_html FROM products WHERE id = ?').bind(pid).first<{ description_html: string }>();
    expect(descAfter!.description_html).toBe('<p>Công suất &lt; 1000W, áp lực > 5 bar <b>an toàn</b></p>');

    expect((await post(`/quan-tri/san-pham/${pid}/phien-ban/${v2!.id}/xoa`, ownerCk, {})).status).toBe(303);

    // Bỏ tích allow_backorder khi tạo phải lưu 0, và không gửi status mặc định là draft
    const crNoBo = await post('/quan-tri/san-pham/moi', ownerCk, { name: 'Máy cắt không backorder', sku: 'NO-BO-1', price_retail: '500000' });
    expect(crNoBo.status).toBe(303);
    const pidNoBo = /\/quan-tri\/san-pham\/([^?]+)/.exec(crNoBo.headers.get('location') ?? '')?.[1]!;
    const pNoBo = await env.DB.prepare('SELECT status FROM products WHERE id = ?').bind(pidNoBo).first<{ status: string }>();
    expect(pNoBo!.status).toBe('draft');
    const vNoBo = await env.DB.prepare('SELECT allow_backorder FROM product_variants WHERE product_id = ?').bind(pidNoBo).first<{ allow_backorder: number }>();
    expect(vNoBo!.allow_backorder).toBe(0);
    expect((await post(`/quan-tri/san-pham/${pidNoBo}/xoa`, ownerCk, {})).status).toBe(303);

    // Sản phẩm đã có lịch sử tồn kho (pc1) không thể xoá cứng -> 409
    expect((await post('/quan-tri/san-pham/pc1/xoa', ownerCk, {})).status).toBe(409);

    // Sản phẩm mới chưa phát sinh dữ liệu xoá được -> 303 và ghi nhật ký
    const del = await post(`/quan-tri/san-pham/${pid}/xoa`, ownerCk, {});
    expect(del.status).toBe(303);
    expect(await env.DB.prepare('SELECT id FROM products WHERE id = ?').bind(pid).first()).toBeNull();
    const auditDel = await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action='product.delete' AND entity_id=?").bind(pid).first<{ n: number }>();
    expect(auditDel!.n).toBe(1);
  });
});

describe('quản trị: danh mục', () => {
  it('xem, tạo (tự sinh slug), chống trùng, sửa, xoá và phân quyền', async () => {
    const page = await call('/quan-tri/danh-muc', { headers: { cookie: ownerCk } });
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('Ảnh, tên và thứ tự hiển thị trên website.');

    // Tạo danh mục mới, tự sinh slug tiếng Việt; bỏ tích is_visible lưu 0
    const crHidden = await post('/quan-tri/danh-muc', ownerCk, { name: 'Danh mục ẩn' });
    expect(crHidden.status).toBe(303);
    const hiddenCat = await env.DB.prepare("SELECT id, is_visible FROM categories WHERE slug = 'danh-muc-an'").first<{ id: string; is_visible: number }>();
    expect(hiddenCat!.is_visible).toBe(0);
    expect((await post(`/quan-tri/danh-muc/${hiddenCat!.id}/xoa`, ownerCk, {})).status).toBe(303);

    const cr = await post('/quan-tri/danh-muc', ownerCk, { name: 'Máy cắt gỗ Đĩa', sort_order: '5', description: 'Dòng máy cắt', is_visible: '1' });
    expect(cr.status).toBe(303);
    const cat = await env.DB.prepare("SELECT id, slug, sort_order, is_visible FROM categories WHERE slug = 'may-cat-go-dia'").first<{ id: string; slug: string; sort_order: number; is_visible: number }>();
    expect(cat).toMatchObject({ slug: 'may-cat-go-dia', sort_order: 5, is_visible: 1 });

    // Trùng slug -> 409; tên quá ngắn -> 422
    expect((await post('/quan-tri/danh-muc', ownerCk, { name: 'Trùng', slug: 'may-cat-go-dia' })).status).toBe(409);
    expect((await post('/quan-tri/danh-muc', ownerCk, { name: 'A' })).status).toBe(422);

    // Sửa danh mục
    const up = await post(`/quan-tri/danh-muc/${cat!.id}`, ownerCk, { name: 'Máy cắt gỗ', slug: 'may-cat-go', sort_order: '2', description: 'Cập nhật' });
    expect(up.status).toBe(303);
    const after = await env.DB.prepare('SELECT name, slug, sort_order, is_visible FROM categories WHERE id = ?').bind(cat!.id).first<{ name: string; slug: string; sort_order: number; is_visible: number }>();
    expect(after).toEqual({ name: 'Máy cắt gỗ', slug: 'may-cat-go', sort_order: 2, is_visible: 0 });

    // Nhân viên bán hàng không có quyền ghi danh mục
    expect((await post('/quan-tri/danh-muc', salesCk, { name: 'Hack cat' })).status).toBe(403);
    expect((await post(`/quan-tri/danh-muc/${cat!.id}/xoa`, salesCk, {})).status).toBe(403);

    // Xoá danh mục
    expect((await post(`/quan-tri/danh-muc/${cat!.id}/xoa`, ownerCk, {})).status).toBe(303);
    expect(await env.DB.prepare('SELECT id FROM categories WHERE id = ?').bind(cat!.id).first()).toBeNull();
    const aud = await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE entity_id = ? AND action IN ('category.create','category.update','category.delete')").bind(cat!.id).first<{ n: number }>();
    expect(aud!.n).toBe(3);
  });
});

describe('quản trị: SEO sản phẩm', () => {
  it('sửa SEO: slug tự tạo redirect 301, chặn slug trùng/sai, lưu meta và alt ảnh', async () => {
    await env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('pc2','khoan-c2','Máy khoan C2','cc',?,?)").bind(now, now).run();
    const editHtml = await (await call('/quan-tri/san-pham/pc1', { headers: { cookie: ownerCk } })).text();
    expect(editHtml).toContain('Hiển thị trên Google');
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

    const { addProductImage } = await import('../src/data/product-images');
    const { getProductForEdit } = await import('../src/data/admin-catalog');
    await addProductImage(env.DB, env.MEDIA, 'owner', 'pc2', new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 1, 2, 3])], 'seo.png', { type: 'image/png' }), 'Alt cũ');
    const imgId = (await getProductForEdit(env.DB, 'pc2')).images[0]!.id;
    const altRes = await post(`/quan-tri/san-pham/pc2/anh/${imgId}/alt`, ownerCk, { alt: 'Máy khoan C2 góc nghiêng' });
    expect(altRes.status).toBe(303);
    expect((await getProductForEdit(env.DB, 'pc2')).images[0]!.alt).toBe('Máy khoan C2 góc nghiêng');
  });
});

describe('quản trị: mã giảm giá', () => {
  it('tạo mã, trùng mã bị từ chối, tắt và bật lại', async () => {
    const r = await post('/quan-tri/ma-giam-gia', ownerCk, { active: '1', code: 'tet10', kind: 'percent', value: '10', max_discount: '100000', min_subtotal: '500000', usage_limit: '50' });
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
    const { addProductImage, deleteProductImage, makeFirstImage } = await import('../src/data/product-images');
    const { getProductForEdit } = await import('../src/data/admin-catalog');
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
    const { toWebp } = await import('../src/data/images');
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
    for (const t of ['Bán hàng', 'Sản phẩm và kho', 'Khách lẻ', 'Đại lý', 'Báo cáo', 'Cài đặt', 'Phân quyền']) expect(own).toContain(t);
    const wh = await (await call('/quan-tri/don-hang', { headers: { cookie: wareCk } })).text();
    expect(wh).not.toContain('Phân quyền');
    expect(wh).not.toContain('Công nợ');
    expect(wh).toContain('Tồn kho');
  });
});

describe('ảnh danh mục', () => {
  const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 1, 2, 3])], 'a.png');
  const row = () => env.DB.prepare("SELECT id, image_key FROM categories WHERE slug = 'co-anh'").first<{ id: string; image_key: string | null }>();

  it('tải ảnh khi tạo, đổi, bỏ và dọn ảnh cũ; tệp sai thì không tạo', async () => {
    const media = { bucket: env.MEDIA };
    const bad = createCategory(env.DB, 'x', { name: 'Ảnh sai', image: new File(['abc'], 'a.txt') }, media);
    await expect(bad).rejects.toThrow('Chỉ nhận ảnh');
    expect(await env.DB.prepare("SELECT 1 AS x FROM categories WHERE slug = 'anh-sai'").first()).toBeNull();
    await createCategory(env.DB, 'x', { name: 'Có ảnh', image: png() }, media);
    const first = (await row())!;
    expect(first.image_key).toMatch(/^categories\//);
    expect(await env.MEDIA.head(first.image_key!)).not.toBeNull();
    await updateCategory(env.DB, 'x', first.id, { name: 'Có ảnh', slug: 'co-anh' }, media);
    expect((await row())!.image_key).toBe(first.image_key);
    await updateCategory(env.DB, 'x', first.id, { name: 'Có ảnh', slug: 'co-anh', image: png() }, media);
    const second = (await row())!.image_key!;
    expect(second).not.toBe(first.image_key);
    expect(await env.MEDIA.head(first.image_key!)).toBeNull();
    await updateCategory(env.DB, 'x', first.id, { name: 'Có ảnh', slug: 'co-anh', remove_image: '1' }, media);
    expect((await row())!.image_key).toBeNull();
    expect(await env.MEDIA.head(second)).toBeNull();
  });
});
