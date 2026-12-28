import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { hashPassword } from '../src/lib/password';
import { getStorefront, readCompany, readGoogle, saveStorefront } from '../src/data/storefront-config';
import { Layout } from '../src/web/layout';
import { POLICIES, policyPath } from '../src/web/policy-pages';

const app = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
const html = async (path: string, init?: RequestInit) => (await app(path, init)).text();
const now = Date.now();
const company = { name: 'Công ty TNHH Phát triển Quang Phú', taxCode: '0314840881', regDate: '2018-01-19', regPlace: 'TP.HCM', representative: 'Người A' };
const save = (cart: boolean, preorder: boolean) => saveStorefront(env.DB, 'o1', { cart, preorder }, company);
let owner = ''; let sales = '';

beforeAll(async () => {
  const product = (id: string, backorder: number) => [
    env.DB.prepare("INSERT INTO products (id, slug, name, category_id, created_at, updated_at) VALUES (?1, ?1, 'Máy ' || ?1, 'sfc', ?2, ?2)").bind(id, now),
    env.DB.prepare("INSERT INTO product_variants (id, product_id, sku, price_retail, is_default, allow_backorder, created_at, updated_at) VALUES ('v-' || ?1, ?1, 'SKU-' || ?1, 500000, 1, ?2, ?3, ?3)").bind(id, backorder, now),
  ];
  await env.DB.batch([env.DB.prepare("INSERT INTO categories (id, slug, name, created_at, updated_at) VALUES ('sfc','sf-c','SF',?1,?1)").bind(now), ...product('sf-con', 0), ...product('sf-cho', 1),
    env.DB.prepare("UPDATE product_variants SET stock_status = 'backorder' WHERE id = 'v-sf-cho'"),
    env.DB.prepare("INSERT INTO warehouses (id, code, name, is_default, created_at) VALUES ('wsf','KHOSF','Kho',1,1)"),
    env.DB.prepare("INSERT INTO inventory (variant_id, warehouse_id, on_hand, updated_at) VALUES ('v-sf-con','wsf',5,1)")]);
  await createFirstOwner(env.DB, { email: 'chu@toyoko.vn', name: 'Chủ', password: 'mat-khau-dai-123' });
  await env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('sf1','ban@toyoko.vn','Bán',?,'role_sales',?,?)").bind(await hashPassword('mat-khau-ban-456'), now, now).run();
  owner = `qp_admin=${await login(env.DB, 'chu@toyoko.vn', 'mat-khau-dai-123', '7.7.8.1', 't')}`;
  sales = `qp_admin=${await login(env.DB, 'ban@toyoko.vn', 'mat-khau-ban-456', '7.7.8.2', 't')}`;
});
afterEach(async () => { await env.DB.prepare("DELETE FROM settings WHERE key IN ('selling','company','google')").run(); });

const order = (variantId: string, headers: Record<string, string> = {}) => app('/api/v1/orders', { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': crypto.randomUUID(), ...headers }, body: JSON.stringify({
  items: [{ variantId, quantity: 1 }], customer: { name: 'Khách A', phone: '0912345678' }, paymentMethod: 'cod', idempotencyKey: crypto.randomUUID(),
  shippingAddress: { recipientName: 'Khách A', phone: '0912345678', provinceCode: 'hcm', ward: 'Bến Nghé', street: '1 Lê Lợi' } }) });

describe('tạm ẩn nút mua hàng', () => {
  it('mặc định mở; tắt thì mọi trang bỏ nút, hiện nút liên hệ và máy chủ chặn đơn khách lẻ', async () => {
    expect(await html('/san-pham/sf-con')).toContain('data-add-to-cart');
    expect(await html('/san-pham/sf-cho')).toContain('Đặt trước ngay');
    await save(false, false);
    for (const p of ['/', '/san-pham', '/danh-muc/sf-c', '/san-pham/sf-con', '/san-pham/sf-cho']) {
      const h = await html(p);
      for (const s of ['data-add-to-cart', 'data-buy-now', 'Đặt trước ngay']) expect(`${p} ${s} ${h.includes(s)}`).toBe(`${p} ${s} false`);
    }
    const pdp = await html('/san-pham/sf-con');
    expect(pdp).toContain('Đặt hàng qua Zalo'); expect(pdp).toContain('Còn hàng'); expect(pdp).toContain('Giá bán lẻ đề xuất, đã gồm VAT');
    const r = await order('v-sf-con');
    expect(r.status).toBe(403); expect(((await r.json()) as { error: { code: string } }).error.code).toBe('buying_paused');
    expect(await html("/gio-hang")).toMatch(/<a [^>]*data-cart-checkout[^>]* hidden/);
    expect((await app('/dat-truoc/sf-cho')).headers.get('location')).toBe('/san-pham/sf-cho');
    const po = await app('/dat-truoc/sf-cho', { method: 'POST', body: new URLSearchParams({ sku: 'SKU-sf-cho', sl: '1', name: 'An', phone: '0912345678' }) });
    expect(po.headers.get('location')).toBe('/san-pham/sf-cho?sku=SKU-sf-cho');
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM preorder_requests WHERE variant_id = 'v-sf-cho'").first('n')).toBe(0);
  });

  it('hai công tắc độc lập; bật lại thì đặt được', async () => {
    await save(false, true);
    const wait = await html('/san-pham/sf-cho');
    expect(wait).toContain('Đặt trước ngay'); expect(wait).not.toContain('data-add-to-cart');
    await save(true, false);
    expect(await html('/san-pham/sf-con')).toContain('data-buy-now');
    expect(await html('/san-pham/sf-cho')).not.toContain('v-sf-cho');
    expect((await order('v-sf-con')).status).toBe(201);
  });

  it('đại lý đăng nhập vẫn đặt được khi tắt', async () => {
    await save(false, false);
    const token = 'a'.repeat(64);
    const id = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))].map((b) => b.toString(16).padStart(2, '0')).join('');
    await env.DB.batch([
      env.DB.prepare("INSERT INTO customer_accounts (id, email, name, type, created_at) VALUES ('sfd','dl@x.vn','Đại lý','dealer',?)").bind(now),
      env.DB.prepare("INSERT INTO sessions (id, subject_type, subject_id, expires_at, created_at) VALUES (?,'customer','sfd',?,?)").bind(id, now + 1e8, now),
    ]);
    expect((await order('v-sf-con', { authorization: `Bearer ${token}` })).status).toBe(201);
  });
});

describe('trang cấu hình', () => {
  it('chủ lưu được và có nhật ký, nhân viên khác không mở được, sai mã số thuế thì báo lỗi', async () => {
    const path = '/quan-tri/cau-hinh-ban-hang';
    expect((await app(path, { headers: { cookie: sales } })).status).toBe(403);
    const csrf = /name="_csrf" value="([^"]+)"/.exec(await html(path, { headers: { cookie: owner } }))![1]!;
    const post = (f: Record<string, string>) => app(path, { method: 'POST', headers: { cookie: owner, origin: 'https://shop.test' }, body: new URLSearchParams({ _csrf: csrf, ...f }) });
    expect((await post({ ...company, preorder: '1' })).status).toBe(303);
    expect(await getStorefront(env.DB)).toEqual({ selling: { cart: false, preorder: true }, company, google: { verification: '', ga4: '' } });
    const bad = await post({ ...company, taxCode: '12' });
    expect(bad.status).toBe(422); expect(await bad.text()).toContain('Mã số thuế gồm 10 chữ số');
    expect(await html('/quan-tri/nhat-ky', { headers: { cookie: owner } })).toContain('Đổi cấu hình bán hàng trên web');
    expect(readCompany({ taxCode: ' 0314 840 881 ' }).taxCode).toBe('0314840881');
  });
});

describe('mã Google', () => {
  const token = 'abc_DEF-0123456789abcdefghijklmnopqrstuvwxy';
  const google = { verification: token, ga4: 'G-ABC123DEF4' };
  it('chưa nhập thì không gắn; nhập rồi thì có thẻ xác minh và GA4, trừ trang không lập chỉ mục', async () => {
    const before = await html('/');
    expect(before).not.toContain('google-site-verification'); expect(before).not.toContain('googletagmanager');
    await saveStorefront(env.DB, 'o1', { cart: true, preorder: true }, company, google);
    const env0 = await html('/');
    expect(env0).toContain(`<meta name="google-site-verification" content="${token}"/>`);
    // Môi trường thử luôn noindex nên không đo; phần gắn GA4 kiểm bằng Layout bên dưới.
    expect(env0).not.toContain('googletagmanager');
    const page = (noindex: boolean) => String(Layout({ seo: { title: 'T', canonical: '/', noindex }, site: {}, company, google, categories: [], origin: 'https://x.vn', children: '' }));
    expect(page(false)).toContain('https://www.googletagmanager.com/gtag/js?id=G-ABC123DEF4'); expect(page(false)).toContain("gtag('config','G-ABC123DEF4'");
    expect(page(true)).not.toContain('googletagmanager');
    expect(await html('/chinh-sach/bao-mat')).toContain('Google Analytics');
    // Lưu phần khác mà không gửi mã thì giữ mã cũ
    await save(true, false);
    expect((await getStorefront(env.DB)).google).toEqual(google);
  });
  it('nhận nguyên thẻ meta, chặn mã sai', async () => {
    expect(readGoogle({ verification: `<meta name="google-site-verification" content="${token}" />`, ga4: ' g-abc123def4 ' })).toEqual(google);
    for (const g of [{ verification: '"><script>', ga4: '' }, { verification: '', ga4: "UA-1');x" }]) await expect(saveStorefront(env.DB, 'o1', { cart: true, preorder: true }, company, g)).rejects.toThrow();
  });
});

describe('chính sách và chân trang', () => {
  it('sáu trang có nội dung, nằm trong sitemap và chân trang; bảo hành có chính sách; liên hệ có bản đồ', async () => {
    await save(true, true);
    const [map, home] = [await html('/sitemap.xml'), await html('/')];
    expect(POLICIES).toHaveLength(6);
    for (const p of POLICIES) {
      const h = await html(policyPath(p.slug));
      expect(h).toContain(`<h1 class="page-title">${p.title}</h1>`); expect(h).not.toContain('đang được hoàn thiện');
      expect(map).toContain(policyPath(p.slug)); expect(home).toContain(`href="${policyPath(p.slug)}"`);
    }
    expect(home).toContain('Mã số thuế, mã số doanh nghiệp: 0314840881'); expect(home).toContain('ngày 19/01/2018');
    expect(await html('/bao-hanh')).toContain('id="chinh-sach"');
    expect(await html('/lien-he')).toContain('output=embed');
  });
  it('phí giao trong chính sách theo cấu hình', async () => {
    await env.DB.prepare(`INSERT INTO settings (key, value, updated_at) VALUES ('shipping', '{"hcmFee":12000,"otherFee":34000,"freeThreshold":0}', 1)`).run();
    const h = await html('/chinh-sach/van-chuyen');
    expect(h).toContain('12.000đ'); expect(h).toContain('34.000đ'); expect(h).not.toContain('Miễn phí giao hàng');
    await env.DB.prepare("DELETE FROM settings WHERE key = 'shipping'").run();
  });
});
