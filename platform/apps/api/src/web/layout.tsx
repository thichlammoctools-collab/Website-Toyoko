import type { Child } from 'hono/jsx';
import { FAVICON, Logo, LOGO_192, LOGO_512, TOUCH_ICON } from './brand';
import { raw } from 'hono/html';
import type { Category, SiteConfig } from '../data/catalog';
import type { CompanyInfo, GoogleTags } from '../data/storefront-config';
import type { StockState } from '../data/stock-status';
import { companyLines, POLICIES, policyPath } from './policy-pages';
import { Icon } from './icons';
import { DEFAULT_PHONE, SITE_NAME, telHref, zaloHref } from './format';

export interface Seo {
  title: string;
  description?: string;
  canonical: string;
  image?: string;
  imageAlt?: string;
  ogType?: 'website' | 'product' | 'article';
  article?: { published: number; modified: number; section?: string };
  prev?: string;
  next?: string;
  noindex?: boolean;
  productMeta?: {
    price?: number;
    currency?: string;
    availability?: StockState;
    brand?: string;
    sku?: string;
  };
  jsonLd?: object[];
}

/** Google Analytics. Địa chỉ gửi đi chỉ giữ tham số quảng cáo, bỏ số serial, mã đơn và các tham số khác. */
const analytics = (id: string) => `window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments)}
(function(){var u=new URL(location.href),q=new URLSearchParams();u.searchParams.forEach(function(v,k){if(/^(utm_|gclid$|gbraid$|wbraid$|srsltid$)/.test(k))q.set(k,v)});var s=q.toString();
gtag('js',new Date());gtag('config','${id}',{page_location:u.origin+u.pathname+(s?'?'+s:''),allow_google_signals:false})})();`;

export function Layout(props: { seo: Seo; site: SiteConfig; company: CompanyInfo; google: GoogleTags; categories: Category[]; origin: string; q?: string; children: Child }) {
  const { seo, site, company, google, categories, origin } = props;
  const phone = site.footer?.phone || DEFAULT_PHONE;
  const path = seo.canonical.split('?')[0]!;
  // Đặt trước và thanh toán cần tập trung: không hiện thanh điều hướng dưới. Đặt trước trên điện thoại còn ẩn cả đầu trang, chân trang.
  const bare = path.startsWith('/dat-truoc/');
  const tabs = !bare && path !== '/thanh-toan';
  const home = path === '/';
  // Trang chủ và trang sản phẩm: đầu trang lớn trên điện thoại (Tài khoản, Giỏ hàng, hotline, tra cứu đơn).
  const large = home || path.startsWith('/san-pham/');
  const shownCats = categories.filter((c) => (c.product_count ?? 1) > 0);
  // Chân trang do admin nhập: bỏ emoji ghim vì thiết kế dùng mũi tên sau liên kết; trụ sở và kho ngăn bằng dấu |.
  const footDesc = (site.footer?.desc || `${company.name} – nhà nhập khẩu và phân phối thương hiệu Toyoko tại Việt Nam.`).replace(/📍\s*/gu, '');
  const addresses = (site.footer?.address ?? '').split(/\s*\|\s*/).filter(Boolean);
  const abs = (p?: string) => (p && p.startsWith('/') ? origin + p : p);
  const ogImage = abs(seo.image) || origin + LOGO_512;
  const org = {
    '@context': 'https://schema.org', '@type': 'Organization', name: company.name, taxID: company.taxCode || undefined, brand: 'Toyoko',
    url: origin, logo: origin + LOGO_192, telephone: phone, email: site.footer?.email,
    address: site.footer?.address ? { '@type': 'PostalAddress', streetAddress: site.footer.address, addressCountry: 'VN' } : undefined,
  };
  return (
    <html lang="vi">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <title>{seo.title}</title>
        {seo.description && <meta name="description" content={seo.description} />}
        {google.verification && <meta name="google-site-verification" content={google.verification} />}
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
        {seo.article && <><meta property="article:published_time" content={new Date(seo.article.published).toISOString()} /><meta property="article:modified_time" content={new Date(seo.article.modified).toISOString()} /></>}
        {seo.article?.section && <meta property="article:section" content={seo.article.section} />}
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={seo.title} />
        {seo.description && <meta name="twitter:description" content={seo.description} />}
        <meta name="twitter:image" content={ogImage} />
        <meta name="theme-color" content="#c9131c" />
        <link rel="icon" href={FAVICON} type="image/svg+xml" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="apple-touch-icon" href={TOUCH_ICON} />
        <script src="/assets/pwa.js?v=2" defer></script>
        <script src="/assets/ios-install.js?v=2" defer></script>
        <link rel="preload" href="/assets/inter-latin.woff2" as="font" type="font/woff2" crossorigin="" />
        <link rel="preload" href="/assets/inter-vietnamese.woff2" as="font" type="font/woff2" crossorigin="" />
        <link rel="stylesheet" href="/assets/app.css?v=38" />
        {/* Trang không cho lập chỉ mục (tài khoản, thanh toán, bản thử) thì không đo. */}
        {google.ga4 && !seo.noindex && <><script async src={`https://www.googletagmanager.com/gtag/js?id=${google.ga4}`}></script><script>{raw(analytics(google.ga4))}</script></>}
        {[org, ...(seo.jsonLd ?? [])].map((j) => (
          <script type="application/ld+json">{raw(JSON.stringify(j).replace(/</g, '\\u003c'))}</script>
        ))}
      </head>
      <body class={[tabs && 'has-tabs', home && 'home', large && 'hdr-lg', bare && 'bare'].filter(Boolean).join(' ')} data-web>
        <a class="skip" href="#main">Bỏ qua tới nội dung</a>
        <header class="hdr">
          <div class="wrap hdr-row">
            <a href="/" class="logo" aria-label="Trang chủ Toyoko Quang Phú">
              <Logo sub="Quang Phú" />
            </a>
            <form class="search" action="/tim-kiem" method="get" role="search">
              <button type="submit" aria-label="Tìm"><Icon name="search" /></button>
              <input type="search" name="q" value={props.q ?? ''} placeholder="Tìm sản phẩm" aria-label="Tìm sản phẩm" autocomplete="off" />
            </form>
            <a href={telHref(phone)} class="hdr-link hdr-call d-only" aria-label={`Gọi ${phone}`}><Icon name="phone" /><span>{phone}</span></a>
            <a href="/tra-cuu-don" class="hdr-link d-only" title="Tra cứu đơn"><Icon name="box" /><span>Tra cứu đơn</span></a>
            <a href="/tin-tuc" class="hdr-link hdr-news d-only" aria-current={path.startsWith('/tin-tuc') ? 'page' : undefined}><Icon name="doc" /><span>Tin tức</span></a>
            <a href="/tai-khoan" class="hdr-link hdr-user" title="Tài khoản"><Icon name="user" /><span>Tài khoản</span></a>
            <a href="/gio-hang" class="hdr-link cart-btn" title="Giỏ hàng">
              <Icon name="cart" /><span>Giỏ hàng</span>
              <b class="cart-count" data-cart-count hidden>0</b>
            </a>
          </div>
        </header>
        {large && (
          <div class="hdr-quick m-only">
            <a href={telHref(phone)} class="hdr-call"><Icon name="phone" />{phone}</a>
            <a href="/tra-cuu-don"><Icon name="box" />Tra cứu đơn</a>
            <a href="/tin-tuc"><Icon name="doc" />Tin tức</a>
          </div>
        )}
        <nav class="cats" aria-label="Danh mục sản phẩm và tin tức">
          <div class="wrap cats-row">
            <a href="/san-pham" class="cats-all">Tất cả sản phẩm</a>
            {shownCats.map((c) => <a href={`/danh-muc/${c.slug}`}>{c.name}</a>)}
            <a href="/tin-tuc" class="cats-news m-only" aria-current={path.startsWith('/tin-tuc') ? 'page' : undefined}>Tin tức</a>
          </div>
        </nav>
        <main id="main">{props.children}</main>
        <footer class="ftr">
          <div class="wrap ftr-grid">
            <div class="ftr-about">
              <div class="logo logo-light"><Logo sub="Quang Phú" /></div>
              {/* Nội dung chân trang do admin nhập, cho phép HTML cơ bản (liên kết, xuống dòng) */}
              <p>{raw(footDesc)}</p>
            </div>
            <div class="ftr-sec">
              <h2>Sản phẩm</h2>
              <ul>{categories.slice(0, 6).map((c) => <li><a href={`/danh-muc/${c.slug}`}>{c.name}</a></li>)}</ul>
            </div>
            <div class="ftr-sec">
              <h2>Hỗ trợ</h2>
              <ul>
                <li><a href="/tra-cuu-don">Tra cứu đơn hàng</a></li>
                <li><a href="/bao-hanh">Bảo hành điện tử</a></li>
                <li><a href="/dai-ly">Đăng ký đại lý</a></li>
                <li><a href="/tin-tuc">Tin tức</a></li>
                <li><a href="/lien-he">Liên hệ</a></li>
              </ul>
            </div>
            <div class="ftr-sec ftr-policy">
              <h2>Chính sách</h2>
              <ul>
                {POLICIES.map((p) => <li><a href={policyPath(p.slug)}>{p.title}</a></li>)}
                <li><a href="/bao-hanh#chinh-sach">Chính sách bảo hành</a></li>
              </ul>
            </div>
            <div class="ftr-contact">
              <h2>Liên hệ</h2>
              <ul>
                <li class="ftr-hot"><a href={telHref(phone)}>{phone}</a> · <a href={zaloHref(phone)} target="_blank" rel="noopener">Zalo</a></li>
                {site.footer?.email && <li><a href={`mailto:${site.footer.email}`}>{site.footer.email}</a></li>}
                {addresses.length > 0 && <li>{addresses.map((x) => <div>{raw(x)}</div>)}</li>}
                {site.footer?.hours && <li class="ftr-hours">{site.footer.hours}</li>}
              </ul>
            </div>
          </div>
          <div class="wrap ftr-bottom">
            <p class="ftr-legal"><strong>{company.name}</strong>{companyLines(company).map((x) => <span>{x}</span>)}</p>
            {site.footer?.copyright || `© ${new Date().getFullYear()} ${company.name}`}
          </div>
        </footer>
        <div class="fab">
          <a href={zaloHref(phone)} target="_blank" rel="noopener" class="fab-zalo" aria-label="Chat Zalo">Zalo</a>
          <a href={telHref(phone)} class="fab-call" aria-label={`Gọi ${phone}`}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1l-2.3 2.2z" /></svg>
          </a>
        </div>
        {tabs && <TabBar path={path} phone={phone} />}
        <script src="/assets/app.js?v=31" defer></script>
        {path.startsWith('/tai-khoan') && <script src="/assets/account.js?v=6" defer></script>}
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
