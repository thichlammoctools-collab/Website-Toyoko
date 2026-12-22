import type { Child } from 'hono/jsx';
import { raw } from 'hono/html';
import type { Category, SiteConfig } from '../data/catalog';
import { DEFAULT_PHONE, SITE_NAME, telHref, zaloHref } from './format';

export interface Seo {
  title: string;
  description?: string;
  canonical: string;
  image?: string;
  imageAlt?: string;
  ogType?: 'website' | 'product';
  prev?: string;
  next?: string;
  noindex?: boolean;
  productMeta?: {
    price?: number;
    currency?: string;
    availability?: 'in stock' | 'out of stock';
    brand?: string;
    sku?: string;
  };
  jsonLd?: object[];
}

export function Layout(props: { seo: Seo; site: SiteConfig; categories: Category[]; origin: string; q?: string; children: Child }) {
  const { seo, site, categories, origin } = props;
  const phone = site.footer?.phone || DEFAULT_PHONE;
  const path = seo.canonical.split('?')[0]!;
  // Trang sản phẩm có thanh mua cố định, trang thanh toán cần tập trung: không hiện thanh điều hướng dưới.
  const tabs = !path.startsWith('/san-pham/') && path !== '/thanh-toan';
  // Máy tính chỉ gợi ý 6 danh mục nhiều sản phẩm nhất; điện thoại vẫn vuốt ngang được tất cả.
  const shownCats = categories.filter((c) => (c.product_count ?? 1) > 0);
  const quick = new Set([...shownCats].sort((a, b) => (b.product_count ?? 0) - (a.product_count ?? 0)).slice(0, 6).map((c) => c.id));
  const abs = (p?: string) => (p && p.startsWith('/') ? origin + p : p);
  const ogImage = abs(seo.image) || origin + '/assets/logo-512.png';
  const org = {
    '@context': 'https://schema.org', '@type': 'Organization', name: 'Công ty TNHH Quang Phú', brand: 'Toyoko',
    url: origin, logo: origin + '/assets/logo.png', telephone: phone, email: site.footer?.email,
    address: site.footer?.address ? { '@type': 'PostalAddress', streetAddress: site.footer.address, addressCountry: 'VN' } : undefined,
  };
  return (
    <html lang="vi">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <title>{seo.title}</title>
        {seo.description && <meta name="description" content={seo.description} />}
        <link rel="canonical" href={origin + seo.canonical} />
        {seo.prev && <link rel="prev" href={origin + seo.prev} />}
        {seo.next && <link rel="next" href={origin + seo.next} />}
        {seo.noindex ? <meta name="robots" content="noindex, follow" /> : <meta name="robots" content="index, follow, max-image-preview:large" />}
        <meta property="og:locale" content="vi_VN" />
        <meta property="og:type" content={seo.ogType ?? 'website'} />
        <meta property="og:site_name" content={SITE_NAME} />
        <meta property="og:title" content={seo.title} />
        {seo.description && <meta property="og:description" content={seo.description} />}
        <meta property="og:url" content={origin + seo.canonical} />
        <meta property="og:image" content={ogImage} />
        <meta property="og:image:alt" content={seo.imageAlt || seo.title} />
        {seo.productMeta?.brand && <meta property="product:brand" content={seo.productMeta.brand} />}
        {seo.productMeta?.sku && <meta property="product:retailer_item_id" content={seo.productMeta.sku} />}
        {seo.productMeta?.availability && <meta property="product:availability" content={seo.productMeta.availability} />}
        {seo.productMeta?.price != null && seo.productMeta.price > 0 && <meta property="product:price:amount" content={String(seo.productMeta.price)} />}
        {seo.productMeta?.price != null && seo.productMeta.price > 0 && <meta property="product:price:currency" content={seo.productMeta.currency ?? 'VND'} />}
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={seo.title} />
        {seo.description && <meta name="twitter:description" content={seo.description} />}
        <meta name="twitter:image" content={ogImage} />
        <meta name="theme-color" content="#d70000" />
        <link rel="icon" href="/assets/favicon.svg" type="image/svg+xml" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="apple-touch-icon" href="/assets/logo.png" />
        <script src="/assets/pwa.js?v=2" defer></script>
        <link rel="stylesheet" href="/assets/app.css?v=24" />
        {[org, ...(seo.jsonLd ?? [])].map((j) => (
          <script type="application/ld+json">{raw(JSON.stringify(j).replace(/</g, '\\u003c'))}</script>
        ))}
      </head>
      <body class={[tabs && 'has-tabs', path === '/' && 'home'].filter(Boolean).join(' ')} data-web>
        <a class="skip" href="#main">Bỏ qua tới nội dung</a>
        <header class="hdr">
          <div class="wrap hdr-row">
            <a href="/" class="logo" aria-label="Trang chủ Toyoko Quang Phú">
              <img src="/assets/logo.png" alt="Toyoko" width="44" height="44" />
              <span>TOYOKO<small>Quang Phú</small></span>
            </a>
            <form class="search" action="/tim-kiem" method="get" role="search">
              <input type="search" name="q" value={props.q ?? ''} placeholder="Tìm sản phẩm" aria-label="Tìm sản phẩm" autocomplete="off" />
              <button type="submit" aria-label="Tìm">
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M10 4a6 6 0 1 0 3.7 10.7l4.3 4.3 1.4-1.4-4.3-4.3A6 6 0 0 0 10 4zm0 2a4 4 0 1 1 0 8 4 4 0 0 1 0-8z" /></svg>
              </button>
            </form>
            <a href={telHref(phone)} class="hdr-call">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1l-2.3 2.2z" /></svg>
              <span>{phone}</span>
            </a>
            <a href="/tra-cuu-don" class="hdr-link d-only" aria-label="Tra cứu đơn" title="Tra cứu đơn">
              <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M12 3l8 4.3v9.4L12 21l-8-4.3V7.3zM4 7.3l8 4.4 8-4.4M12 11.7V21" /></svg>
              <span>Tra cứu đơn</span>
            </a>
            <a href="/tai-khoan" class="hdr-link d-only" aria-label="Tài khoản" title="Tài khoản">
              <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20c.6-3.6 3.6-5.5 7.5-5.5s6.9 1.9 7.5 5.5z" /></svg>
              <span>Tài khoản</span>
            </a>
            <a href="/gio-hang" class="cart-btn" aria-label="Giỏ hàng">
              <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"><path fill="currentColor" d="M7 18a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm10 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM5.2 4l.9 2H21l-3.4 7.1c-.3.6-1 .9-1.6.9H8.1l-.9 1.6V16H19v2H7c-1.5 0-2.4-1.6-1.7-2.9L6.6 13 3 4H1V2h3.3l.9 2z" /></svg>
              <span class="cart-count" data-cart-count hidden>0</span>
            </a>
          </div>
        </header>
        <nav class="cats" aria-label="Danh mục sản phẩm">
          <div class="wrap cats-row">
            <span class="cats-label d-only">Gợi ý tìm nhanh:</span>
            <a href="/san-pham" class="m-only">Tất cả</a>
            {shownCats.map((c) => <a href={`/danh-muc/${c.slug}`} class={quick.has(c.id) ? undefined : 'm-only'}>{c.name}</a>)}
            <a href="/san-pham" class="cats-more d-only">Tất cả sản phẩm ›</a>
          </div>
        </nav>
        <main id="main">{props.children}</main>
        <footer class="ftr">
          <div class="wrap ftr-grid">
            <div class="ftr-about">
              <div class="logo logo-light"><img src="/assets/logo.png" alt="" width="40" height="40" /><span>TOYOKO<small>Quang Phú</small></span></div>
              {/* Nội dung chân trang do admin nhập, cho phép HTML cơ bản (liên kết, xuống dòng) */}
              <p>{raw(site.footer?.desc || 'Công ty TNHH Quang Phú – nhà sản xuất và phân phối thương hiệu Toyoko tại Việt Nam.')}</p>
            </div>
            <div class="ftr-sec">
              <input type="checkbox" id="ftr-sp" aria-label="Mở nhóm Sản phẩm" />
              <h2><label for="ftr-sp">Sản phẩm</label></h2>
              <ul>{categories.slice(0, 6).map((c) => <li><a href={`/danh-muc/${c.slug}`}>{c.name}</a></li>)}</ul>
            </div>
            <div class="ftr-sec">
              <input type="checkbox" id="ftr-ht" aria-label="Mở nhóm Hỗ trợ" />
              <h2><label for="ftr-ht">Hỗ trợ</label></h2>
              <ul>
                <li><a href="/tra-cuu-don">Tra cứu đơn hàng</a></li>
                <li><a href="/bao-hanh">Bảo hành điện tử</a></li>
                <li><a href="/dai-ly">Đăng ký đại lý</a></li>
                <li><a href="/lien-he">Liên hệ</a></li>
                <li><a href="/chinh-sach/doi-tra">Chính sách đổi trả</a></li>
                <li><a href="/chinh-sach/van-chuyen">Chính sách vận chuyển</a></li>
              </ul>
            </div>
            <div>
              <h2>Liên hệ</h2>
              <ul class="contact">
                <li><a href={telHref(phone)}>📞 {phone}</a></li>
                {site.footer?.email && <li><a href={`mailto:${site.footer.email}`}>✉️ {site.footer.email}</a></li>}
                {site.footer?.address && <li>📍 {raw(site.footer.address)}</li>}
                {site.footer?.hours && <li>🕒 {site.footer.hours}</li>}
              </ul>
            </div>
          </div>
          <div class="wrap ftr-bottom">{site.footer?.copyright || `© ${new Date().getFullYear()} Công ty TNHH Quang Phú`}</div>
        </footer>
        <div class="fab">
          <a href={zaloHref(phone)} target="_blank" rel="noopener" class="fab-zalo" aria-label="Chat Zalo">Zalo</a>
          <a href={telHref(phone)} class="fab-call" aria-label={`Gọi ${phone}`}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1l-2.3 2.2z" /></svg>
          </a>
        </div>
        {tabs && <TabBar path={path} phone={phone} />}
        <script src="/assets/app.js?v=22" defer></script>
        {path.startsWith('/tai-khoan') && <script src="/assets/account.js?v=2" defer></script>}
      </body>
    </html>
  );
}

/** Thanh điều hướng dưới, chỉ hiện trên điện thoại và máy tính bảng (CSS), thay cho hai nút nổi Zalo và Gọi. */
function TabBar({ path, phone }: { path: string; phone: string }) {
  const cur = (on: boolean) => (on ? 'page' : undefined);
  return (
    <nav class="tabbar" aria-label="Điều hướng nhanh">
      <a href="/" aria-current={cur(path === '/')}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11l8-7 8 7v9h-5.5v-6h-5v6H4z" /></svg>Trang chủ
      </a>
      <a href="/san-pham" aria-current={cur(path === '/san-pham' || path.startsWith('/danh-muc/'))}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z" /></svg>Sản phẩm
      </a>
      <a href={zaloHref(phone)} target="_blank" rel="noopener">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11.5h-8L7.5 20v-3.5H4zM8 9.2h8M8 12.4h5" /></svg>Chat Zalo
      </a>
      <a href={telHref(phone)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h3.6l1.6 4.4-2.1 1.7a12 12 0 0 0 5.8 5.8l1.7-2.1 4.4 1.6V19c0 .6-.4 1-1 1A15 15 0 0 1 4 5c0-.6.4-1 1-1z" /></svg>Gọi ngay
      </a>
      <a href="/tai-khoan" aria-current={cur(path.startsWith('/tai-khoan'))}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20c.6-3.6 3.6-5.5 7.5-5.5s6.9 1.9 7.5 5.5z" /></svg>Tài khoản
      </a>
    </nav>
  );
}
