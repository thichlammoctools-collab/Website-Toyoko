import { describe, expect, it, beforeAll } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { splitName } from '../src/web/components';

const get = (path: string) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual' });
const now = Date.now();

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO categories (id, slug, name, description, meta_title, meta_description, created_at, updated_at) VALUES ('cw','may-mai','Máy mài','Máy mài góc Toyoko chính hãng','Máy mài Toyoko giá tốt','Tổng hợp máy mài góc Toyoko chính hãng, bảo hành điện tử.',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, warranty_months, created_at, updated_at) VALUES ('pw','may-mai-t100','Máy mài góc T100 <b>','cw',12,?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, barcode, price_retail, is_default, allow_backorder, created_at, updated_at) VALUES ('vw','pw','T100','8930000000012',890000,1,0,?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_specs (id, product_id, name, value) VALUES ('sw','pw','Công suất','850W')"),
    env.DB.prepare("INSERT OR IGNORE INTO product_images (id, product_id, r2_key, alt, sort_order) VALUES ('imw1','pw','products/t100.webp','Máy mài T100 mặt trước',0)"),
    env.DB.prepare("INSERT OR IGNORE INTO warehouses (id, code, name, is_default, created_at) VALUES ('ww','KHO-WEB','Kho web',0,?)").bind(now),
    env.DB.prepare("INSERT OR IGNORE INTO inventory (variant_id, warehouse_id, on_hand, reserved, updated_at) VALUES ('vw','ww',5,0,?)").bind(now),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, warranty_months, created_at, updated_at) VALUES ('pw2','may-mai-multi','Máy mài đa phiên bản','cw',6,?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, is_default, sort_order, created_at, updated_at) VALUES ('vw2a','pw2','M-BODY',500000,1,0,?,?), ('vw2b','pw2','M-FULL',950000,0,1,?,?)").bind(now, now, now, now),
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
  it('lời mời cài app trên iPhone: có ở trang khách và quản trị, tệp tải được', async () => {
    for (const path of ['/', '/quan-tri/dang-nhap']) expect(await (await get(path)).text()).toContain('/assets/ios-install.js');
    for (const f of ['ios-install.js', 'ios-install.css', 'apple-touch-icon.png']) expect((await get(`/assets/${f}`)).status).toBe(200);
  });
  it('trang chủ hiển thị sản phẩm mới và WebSite SearchAction JSON-LD', async () => {
    const res = await get('/');
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<html lang="vi">');
    expect(html).toContain('/san-pham/may-mai-t100');
    expect(html).toContain('"@type":"WebSite"');
    expect(html).toContain('SearchAction');
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    // Thanh danh mục ở đầu trang: "Tất cả sản phẩm" rồi tới mọi danh mục có sản phẩm
    const nav = html.split('<div class="wrap cats-row">')[1]!.split('</nav>')[0]!;
    expect(nav).toContain('class="cats-all">Tất cả sản phẩm</a>');
    expect(nav).toContain('/danh-muc/may-mai"');
    // Danh mục chưa có ảnh riêng thì dùng ảnh sản phẩm
    expect(html).toMatch(/class="cat-tile"><img src="\/media\/products\/t100\.webp"/);
    // Ảnh ô danh mục lấy alt theo tên sản phẩm trong ảnh, không để trống
    expect(html).toMatch(/class="cat-tile"><img [^>]*alt="[^"]+"/);
    expect(html).not.toMatch(/class="cat-tile"><img [^>]*alt=""/);
    // Thanh điều hướng dưới: có ở trang chủ, không có ở trang sản phẩm và thanh toán
    expect(html).toContain('class="tabbar"');
    expect(await (await get('/san-pham/may-mai-t100')).text()).toContain('class="tabbar"');
    expect(await (await get('/thanh-toan')).text()).not.toContain('class="tabbar"');
  });

  it('trang chủ: hàng theo danh mục chỉ hiện khi đủ 5 món chưa có ở Sản phẩm mới', async () => {
    const row = '<section class="wrap sec home-row">';
    expect(await (await get('/')).text()).not.toContain(row);
    const old = now - 1e9;
    await env.DB.batch([
      env.DB.prepare("INSERT INTO categories (id, slug, name, created_at, updated_at) VALUES ('chr','hang-rieng','Hàng riêng',?,?)").bind(now, now),
      ...Array.from({ length: 16 }, (_, i) => [
        env.DB.prepare('INSERT INTO products (id, slug, name, category_id, warranty_months, created_at, updated_at) VALUES (?,?,?,?,6,?,?)').bind(`phr${i}`, `hang-rieng-${i}`, `Hàng riêng ${i}`, 'chr', old - i, now),
        env.DB.prepare('INSERT INTO product_variants (id, product_id, sku, price_retail, is_default, created_at, updated_at) VALUES (?,?,?,100000,1,?,?)').bind(`vhr${i}`, `phr${i}`, `HR-${i}`, now, now),
      ]).flat(),
    ]);
    const html = await (await get('/?r=2')).text();
    const section = html.split(row)[1]!.split('</section>')[0]!;
    expect(section).toContain('Xem tất cả 16 sản phẩm');
    expect(section.match(/<article/g)).toHaveLength(5);
    const newest = [...html.split('sec-new')[1]!.split('</section>')[0]!.matchAll(/href="(\/san-pham\/[^"]+)" class="card-img"/g)].slice(0, 10).map((x) => x[1]!);
    expect(newest).toHaveLength(10);
    for (const href of newest) expect(section).not.toContain(`"${href}"`);
  });

  it('chi tiết sản phẩm: giá, thông số, OG/Twitter SEO, JSON-LD Product, AggregateOffer, thoát ký tự HTML', async () => {
    const html = await (await get('/san-pham/may-mai-t100')).text();
    expect(html).toContain('890.000đ');
    expect(html).toContain('850W');
    expect(html).toContain('"@type":"Product"');
    expect(html).toContain('"priceCurrency":"VND"');
    expect(html).toContain('"mpn":"T100"');
    expect(html).toContain('"gtin":"8930000000012"');
    expect(html).toContain('"priceValidUntil"');
    expect(html).toContain('"shippingDetails"');
    expect(html).toContain('"hasMerchantReturnPolicy"');
    expect(html).toContain('property="og:type" content="product"');
    expect(html).toContain('property="og:locale" content="vi_VN"');
    expect(html).toContain('property="product:price:amount" content="890000"');
    expect(html).toContain('property="product:brand" content="Toyoko"');
    expect(html).toContain('name="twitter:card" content="summary_large_image"');
    expect(html).not.toContain('. .');
    expect(html).not.toContain('T100 <b>');
    expect(html).toContain('Bảo hành 12 tháng');
    expect(html).toContain('href="/danh-muc/may-mai"');

    const multiHtml = await (await get('/san-pham/may-mai-multi')).text();
    expect(multiHtml).toContain('"@type":"AggregateOffer"');
    expect(multiHtml).toContain('"lowPrice":500000');
    expect(multiHtml).toContain('"highPrice":950000');
    expect(multiHtml).toContain('"offerCount":2');
  });

  it('danh mục và tìm kiếm: SEO category, ItemList, h2 card, canonical sạch khi sort', async () => {
    const catHtml = await (await get('/danh-muc/may-mai')).text();
    expect(catHtml).toContain('Máy mài góc');
    expect(catHtml).toContain('<title>Máy mài Toyoko giá tốt</title>');
    expect(catHtml).toContain('content="Tổng hợp máy mài góc Toyoko chính hãng, bảo hành điện tử."');
    expect(catHtml).toContain('"@type":"CollectionPage"');
    expect(catHtml).toContain('"@type":"ItemList"');
    expect(catHtml).toContain('<h2 class="card-title">');

    const sortedHtml = await (await get('/danh-muc/may-mai?sort=price_asc')).text();
    expect(sortedHtml).toContain('<link rel="canonical" href="https://shop.test/danh-muc/may-mai"/>');
    expect(sortedHtml).toContain('<meta name="robots" content="noindex, follow"/>');
    expect(sortedHtml).not.toContain('"@type":"ItemList"');

    expect(await (await get('/tim-kiem?q=T100')).text()).toContain('/san-pham/may-mai-t100');
    // Tìm không dấu phải ra sản phẩm có dấu
    expect(await (await get('/tim-kiem?q=may%20mai')).text()).toContain('/san-pham/may-mai-t100');
    expect((await get('/danh-muc/khong-co')).status).toBe(404);
  });

  it('thẻ sản phẩm hiện còn hàng và nút thêm giỏ nhanh, chi tiết giới hạn số lượng theo tồn', async () => {
    const list = await (await get('/danh-muc/may-mai')).text();
    expect(list).toContain('Còn hàng');
    expect(list).toContain('data-add-to-cart');
    expect(list).toContain('Thêm vào giỏ');
    expect(list).toContain('data-buy-now');
    expect(list).toContain('Mua ngay');
    const detail = await (await get('/san-pham/may-mai-t100')).text();
    expect(detail).toContain('data-stock-status');
    expect(detail).toContain('Còn hàng');
    expect(detail).toContain('data-max-qty="5"');
    expect(detail).toContain('data-qty-error');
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

  it('trang đại lý và liên hệ hiện thông tin thật, không lộ giá đại lý', async () => {
    const dealer = await (await get('/dai-ly')).text();
    expect(dealer).toContain('Đăng ký đại lý');
    expect(dealer).toContain('Bảng giá đại lý không công khai');
    const contact = await (await get('/lien-he')).text();
    expect(contact).toContain('Hotline');
    expect(contact).not.toContain('đang được hoàn thiện');
  });

  it('sitemap có sản phẩm, ảnh sản phẩm, bảo hành; trang 404 thân thiện', async () => {
    const xml = await (await get('/sitemap.xml')).text();
    expect(xml).toContain('xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"');
    expect(xml).toContain('/san-pham/may-mai-t100');
    expect(xml).toContain('<image:image><image:loc>https://shop.test/media/products/t100.webp</image:loc>');
    expect(xml).toContain('/bao-hanh');
    const nf = await get('/khong-ton-tai');
    expect(nf.status).toBe(404);
    expect(await nf.text()).toContain('Không tìm thấy trang');
  });
});

describe('tệp tĩnh', () => {
  it('phục vụ CSS, JS, logo đóng gói trong Worker', async () => {
    const css = await get('/assets/app.css');
    expect(css.headers.get('content-type')).toContain('text/css');
    const cssText = await css.text();
    expect(cssText).toContain('--red');
    // hidden phải thắng display của form/nhãn thanh toán, nếu không khách lẻ thấy "Ghi công nợ"
    // và giỏ trống vẫn hiện form đặt hàng.
    expect(cssText).toContain('[hidden]{display:none!important}');
    const js = await get('/assets/app.js');
    expect(js.headers.get('content-type')).toContain('javascript');
    const jsText = await js.text();
    // Mua ngay tới thẳng thanh toán, không ghé giỏ hàng.
    expect(jsText).toContain("location.href = '/thanh-toan'");
    expect(jsText).not.toContain("location.href = '/gio-hang'");
    // Số lượng sai và mã giảm giá sai phải báo rõ, không đổi ngầm hay im lặng.
    expect(jsText).toContain('Số lượng phải từ 1 trở lên');
    expect(jsText).toContain('data-coupon-msg');
    expect((await get('/assets/logo.png')).headers.get('content-type')).toBe('image/png');
    expect((await get('/assets/logo.svg')).headers.get('content-type')).toBe('image/svg+xml');
    for (const path of ['/', '/quan-tri/dang-nhap']) expect(await (await get(path)).text()).toContain('/assets/favicon.svg?v=');
    expect(await (await get('/')).text()).toContain('<img src="/assets/logo.svg?v=1" alt="TOYOKO"');
    const font = await get('/assets/inter-vietnamese.woff2');
    expect(font.headers.get('content-type')).toBe('font/woff2');
    expect(new Uint8Array(await font.arrayBuffer()).slice(0, 4)).toEqual(new TextEncoder().encode('wOF2'));
    expect((await get('/assets/khong.css')).status).toBe(404);
  });

  it('trang thanh toán và tra cứu đơn: không cache, có form, danh sách tỉnh', async () => {
    const co = await get('/thanh-toan');
    expect(co.status).toBe(200);
    expect(co.headers.get('cache-control')).toBe('no-store');
    const html = await co.text();
    expect(html).toContain('data-checkout');
    expect(html).toContain('Hồ Chí Minh');
    // Ghi công nợ mặc định ẩn, chỉ hiện khi máy chủ xác nhận đại lý có hạn mức.
    expect(html).toMatch(/data-pay-debt[^>]*hidden/);
    expect(html).toContain('data-coupon-msg');
    expect(html).toMatch(/data-checkout-empty[^>]*hidden/);
    const tr = await get('/tra-cuu-don?code=QP1');
    expect(tr.headers.get('cache-control')).toBe('no-store');
    expect(await tr.text()).toContain('data-track-form');
    expect((await get('/don-hang/QP123')).status).toBe(302);
  });

  it('trang tài khoản có khung đăng nhập, không cho Google lập chỉ mục', async () => {
    for (const p of ['', '/giao-hang', '/thanh-toan', '/bao-hanh', '/thong-tin', '/don-hang/QP123']) {
      const r = await get('/tai-khoan' + p);
      expect(r.status, p).toBe(200);
      expect(r.headers.get('cache-control')).toBe('no-store');
      const html = await r.text();
      expect(html).toContain('data-account=');
      expect(html).toContain('/assets/account.js');
      expect(html).toContain('noindex');
    }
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

describe('thẻ sản phẩm', () => {
  it('tách tên và thông số, giữ số thập phân có dấu phẩy', () => {
    expect(splitName('Pin Toyoko PIN001 – 21V, 5 cell')).toEqual({ title: 'Pin Toyoko PIN001', spec: '21V · 5 cell' });
    expect(splitName('Máy cân mực laser Toyoko TYK5LP – 5 tia xanh (kèm chân 1,2m, 2 pin + sạc)').spec).toBe('5 tia xanh · kèm chân 1,2m · 2 pin + sạc');
    expect(splitName('Sạc pin 1.3A Toyoko C1300')).toEqual({ title: 'Sạc pin 1.3A Toyoko C1300', spec: '' });
  });
});
