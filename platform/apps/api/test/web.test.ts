import { describe, expect, it, beforeAll } from 'vitest';
import { env, exports } from 'cloudflare:workers';

const get = (path: string) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual' });
const now = Date.now();

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO categories (id, slug, name, created_at, updated_at) VALUES ('cw','may-mai','Máy mài',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, warranty_months, created_at, updated_at) VALUES ('pw','may-mai-t100','Máy mài góc T100 <b>','cw',12,?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, is_default, created_at, updated_at) VALUES ('vw','pw','T100',890000,1,?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_specs (id, product_id, name, value) VALUES ('sw','pw','Công suất','850W')"),
    env.DB.prepare("INSERT OR REPLACE INTO redirects (from_path, to_path, created_at) VALUES ('/product/may-mai-cu','/san-pham/may-mai-t100',?)").bind(now),
  ]);
});

describe('trang web khách', () => {
  it('PWA: manifest web và quản trị, service worker, trang có liên kết manifest', async () => {
    const m = await (await get('/manifest.webmanifest')).json() as { display: string; scope: string; icons: unknown[] };
    expect(m.display).toBe('standalone'); expect(m.icons.length).toBe(2);
    const a = await get('/quan-tri/manifest.webmanifest');
    expect(a.status).toBe(200);
    expect(((await a.json()) as { scope: string }).scope).toBe('/quan-tri/');
    const sw = await get('/sw.js');
    expect(sw.status).toBe(200); expect(sw.headers.get('service-worker-allowed')).toBe('/');
    expect(await sw.text()).toContain("startsWith('/assets/')");
    expect((await get('/assets/pwa.js')).status).toBe(200);
    expect(await (await get('/')).text()).toContain('rel="manifest"');
    expect(await (await get('/quan-tri/dang-nhap')).text()).toContain('/quan-tri/manifest.webmanifest');
  });
  it('trang chủ hiển thị sản phẩm mới', async () => {
    const res = await get('/');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<html lang="vi">');
    expect(html).toContain('/san-pham/may-mai-t100');
  });

  it('chi tiết sản phẩm: giá, thông số, JSON-LD Product, thoát ký tự HTML', async () => {
    const html = await (await get('/san-pham/may-mai-t100')).text();
    expect(html).toContain('890.000đ');
    expect(html).toContain('850W');
    expect(html).toContain('"@type":"Product"');
    expect(html).toContain('"priceCurrency":"VND"');
    expect(html).not.toContain('T100 <b>');
    expect(html).toContain('Bảo hành: <b>12 tháng</b>');
  });

  it('danh mục và tìm kiếm', async () => {
    expect(await (await get('/danh-muc/may-mai')).text()).toContain('Máy mài góc');
    expect(await (await get('/tim-kiem?q=T100')).text()).toContain('/san-pham/may-mai-t100');
    expect((await get('/danh-muc/khong-co')).status).toBe(404);
  });

  it('chuyển hướng URL cũ 301', async () => {
    const r1 = await get('/product/may-mai-cu');
    expect(r1.status).toBe(301);
    expect(r1.headers.get('location')).toBe('/san-pham/may-mai-t100');
    const r2 = await get('/products.html');
    expect(r2.headers.get('location')).toBe('/san-pham');
  });

  it('staging không cho Google lập chỉ mục', async () => {
    expect(await (await get('/robots.txt')).text()).toContain('Disallow: /');
    expect((await get('/')).headers.get('x-robots-tag')).toBe('noindex');
  });

  it('sitemap có sản phẩm, trang 404 thân thiện', async () => {
    expect(await (await get('/sitemap.xml')).text()).toContain('/san-pham/may-mai-t100');
    const nf = await get('/khong-ton-tai');
    expect(nf.status).toBe(404);
    expect(await nf.text()).toContain('Không tìm thấy trang');
  });
});

describe('tệp tĩnh', () => {
  it('phục vụ CSS, JS, logo đóng gói trong Worker', async () => {
    const css = await get('/assets/app.css');
    expect(css.headers.get('content-type')).toContain('text/css');
    expect(await css.text()).toContain('--red');
    expect((await get('/assets/app.js')).headers.get('content-type')).toContain('javascript');
    expect((await get('/assets/logo.png')).headers.get('content-type')).toBe('image/png');
    expect((await get('/assets/khong.css')).status).toBe(404);
  });

  it('trang thanh toán và tra cứu đơn: không cache, có form, danh sách tỉnh', async () => {
    const co = await get('/thanh-toan');
    expect(co.status).toBe(200);
    expect(co.headers.get('cache-control')).toBe('no-store');
    const html = await co.text();
    expect(html).toContain('data-checkout');
    expect(html).toContain('Hồ Chí Minh');
    const tr = await get('/tra-cuu-don?code=QP1');
    expect(tr.headers.get('cache-control')).toBe('no-store');
    expect(await tr.text()).toContain('data-track-form');
    expect((await get('/don-hang/QP123')).status).toBe(302);
  });

  it('trang tài khoản có khung đăng nhập, không cho Google lập chỉ mục', async () => {
    const r = await get('/tai-khoan');
    expect(r.status).toBe(200);
    const html = await r.text();
    expect(html).toContain('data-account');
    expect(html).toContain('noindex');
  });
});

describe('ảnh cấu hình cũ', () => {
  it('đổi đường dẫn /images/products/x.jpg sang khoá WebP trên R2', async () => {
    const { legacyImage } = await import('../src/web/format');
    expect(legacyImage('/images/products/abc_1.jpg')).toBe('/media/products/abc_1.webp');
    expect(legacyImage('/images/products/a.b.png')).toBe('/media/products/a.b.webp');
    expect(legacyImage(undefined)).toBeUndefined();
  });
});

describe('tách tên miền quản trị', () => {
  it('chuyển /quan-tri sang tên miền admin và chặn trang bán hàng trên tên miền admin', async () => {
    const e = { ...env, ADMIN_HOST: 'admin.shop.test' } as typeof env;
    const { default: worker } = await import('../src/index');
    const call = (url: string) => worker.fetch(new Request(url, { redirect: 'manual' }), e, { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext);
    const a = await call('https://shop.test/quan-tri/don-hang?x=1');
    expect(a.status).toBe(302);
    expect(a.headers.get('location')).toBe('https://admin.shop.test/quan-tri/don-hang?x=1');
    const b = await call('https://admin.shop.test/');
    expect(b.headers.get('location')).toBe('/quan-tri');
    expect((await call('https://admin.shop.test/gio-hang')).status).toBe(404);
    expect((await call('https://admin.shop.test/assets/admin.css')).status).toBe(200);
  });
});
