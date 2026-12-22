import type { ShopSettings } from '../data/shop-config';
import type { SkuOption } from '../data/admin-extra';
import { raw } from 'hono/html';
import type { Category, ProductCard, ProductDetail, SiteConfig } from '../data/catalog';
import { isPreorder } from '../data/preorders';
import { Breadcrumbs, Grid, Pagination, splitName } from './components';
import { Icon, emojiIcon, type IconName } from './icons';
import { PromoNote } from './promo';
import { legacyImage, mediaUrl, telHref, vnd, zaloHref, DEFAULT_PHONE } from './format';

const COMMITMENTS: { icon: IconName; title: string; note: string }[] = [
  { icon: 'shield', title: 'Hàng Toyoko chính hãng', note: 'Nhập khẩu trực tiếp' },
  { icon: 'truck', title: 'Giao hàng toàn quốc', note: 'TP.HCM giao trong ngày' },
  { icon: 'box', title: 'Bảo hành 6 tháng', note: 'Hỗ trợ kỹ thuật qua Zalo và điện thoại' },
  { icon: 'phone', title: 'Hơn 400 đại lý', note: 'Có mặt trên toàn quốc' },
];
const FIGURES = [['10+', 'năm kinh nghiệm'], ['400+', 'đại lý toàn quốc'], ['50+', 'dòng sản phẩm'], ['6 tháng', 'bảo hành']];

export function HomePage({ site, categories, covers, newest, rows, total }: { site: SiteConfig; categories: Category[]; covers: Record<string, string>; newest: ProductCard[]; rows: { category: Category; products: ProductCard[] }[]; total: number }) {
  const h = site.hero ?? {};
  const about = site.about;
  const cats = categories.filter((c) => (c.product_count ?? 0) > 0);
  // Số cột trên máy tính sao cho hàng cuối (kể cả ô "Tất cả sản phẩm") ít bị trống nhất.
  const gap = (cols: number) => (cols - ((cats.length + 1) % cols)) % cols;
  const catCols = [7, 8, 6].reduce((best, n) => (gap(n) < gap(best) ? n : best));
  // Điện thoại 3 cột, máy tính bảng 4 cột: ô "Tất cả sản phẩm" lấp hết phần còn lại của hàng cuối.
  const fill = (cols: number) => cols - (cats.length % cols);
  const why = site.why?.cards ?? [
    { icon: '🏆', title: 'Chính hãng 100%', description: 'Nhập khẩu và phân phối trực tiếp thương hiệu Toyoko.' },
    { icon: '🚚', title: 'Giao hàng toàn quốc', description: 'Hơn 400 đại lý, giao nhanh, theo dõi đơn trực tuyến.' },
    { icon: '🔧', title: 'Bảo hành điện tử', description: 'Kích hoạt và tra cứu bảo hành bằng số điện thoại.' },
    { icon: '💰', title: 'Giá tốt cho thợ', description: 'Giá niêm yết rõ ràng, ưu đãi cho đại lý.' },
  ];
  return (
    <>
      <section class="hero">
        <div class="wrap hero-row">
          <div class="hero-text">
            {h.badge && <span class="hero-tag">{h.badge}</span>}
            <h1><span class="sr">{h.titlePrefix || 'TOYOKO'} </span>{h.titleRest || <>Máy cầm tay<br />chính hãng <br class="d-only" />cho thợ Việt</>}</h1>
            {h.description && <p>{h.description}</p>}
            <div class="hero-cta">
              <a href="/san-pham" class="btn btn-primary">Xem sản phẩm<Icon name="arrow" /></a>
              <a href="/bao-hanh/kich-hoat" class="btn btn-line">Kích hoạt bảo hành</a>
            </div>
          </div>
          {h.image && <img class="hero-img" src={legacyImage(h.image)} alt={h.imageAlt || 'Máy cầm tay Toyoko'} width="728" height="453" fetchpriority="high" />}
        </div>
      </section>

      {/* Máy tính: cam kết nằm trên danh mục. Điện thoại: danh mục lên trước (đảo thứ tự bằng CSS). */}
      <div class="home-top">
        <section class="commit" aria-label="Cam kết mua hàng">
          <div class="wrap commit-row">
            {COMMITMENTS.map((x) => <div class="commit-item"><span class="ico-box"><Icon name={x.icon} /></span><div><strong>{x.title}</strong><small>{x.note}</small></div></div>)}
          </div>
        </section>
        <section class="wrap sec sec-cats">
          <div class="sec-head"><h2 class="sec-title">Danh mục sản phẩm</h2><span class="sec-count">{total} sản phẩm</span></div>
          <div class="cat-grid" style={`--cols:${catCols};--fill3:${fill(3)};--fill4:${fill(4)}`}>
            {cats.map((c) => (
              <a href={`/danh-muc/${c.slug}`} class="cat-tile">
                <img src={mediaUrl(c.image_key || covers[c.id])} alt="" loading="lazy" decoding="async" width="91" height="72" />
                <span>{c.name}</span><small>{c.product_count} sản phẩm</small>
              </a>
            ))}
            <a href="/san-pham" class="cat-tile cat-all"><Icon name="grid" /><span>Tất cả sản phẩm</span><small>Xem danh mục <Icon name="arrow" size={12} /></small></a>
          </div>
        </section>
      </div>

      {/* pwa.js chèn lời mời cài ứng dụng vào đây, không che nội dung */}
      <div class="wrap" data-pwa-slot hidden></div>

      <section class="wrap sec sec-new">
        <div class="sec-head"><h2 class="sec-title">Sản phẩm mới</h2><a href="/san-pham" class="sec-more">Xem tất cả<Icon name="arrow" size={14} /></a></div>
        <Grid products={newest} />
      </section>

      {rows.map(({ category, products }) => (
        <section class="wrap sec home-row">
          <div class="sec-head"><h2 class="sec-title">{category.name}</h2><a href={`/danh-muc/${category.slug}`} class="sec-more">Xem tất cả {category.product_count} sản phẩm<Icon name="arrow" size={14} /></a></div>
          <Grid products={products} />
        </section>
      ))}

      <section class="wrap sec panels">
        <div class="panel panel-dealer">
          <div class="panel-tag"><Icon name="store" />Hợp tác</div>
          <h2>Trở thành đại lý Toyoko</h2>
          <p>Chính sách đại lý hấp dẫn, hỗ trợ trưng bày và marketing.</p>
          <div class="panel-cta"><a href="/dai-ly" class="btn">Đăng ký đại lý</a></div>
        </div>
        <div class="panel">
          <div class="panel-tag"><Icon name="shield" size={18} />Hậu mãi</div>
          <h2>Bảo hành điện tử</h2>
          <p>Kích hoạt và tra cứu bảo hành bằng số điện thoại.</p>
          <div class="panel-cta"><a href="/bao-hanh/kich-hoat" class="btn">Kích hoạt bảo hành</a><a href="/bao-hanh" class="btn btn-line">Tra cứu bảo hành</a></div>
        </div>
      </section>

      {about?.title && (
        <section class="about">
          <div class="wrap">
            <div class="about-row">
              {/* Ảnh kho hiện tại là áp phích vuông có sẵn chữ: chỉ lấy phần ảnh chụp như thiết kế. Ảnh khác thì cắt giữa. */}
              {about.image && <div class={about.image.includes('kho-toyoko-quang-phu-pro') ? 'about-img about-kho' : 'about-img'}><img src={legacyImage(about.image)} alt={about.imageAlt || about.title} loading="lazy" decoding="async" width="508" height="318" /></div>}
              <div>
                <div class="about-tag">Về Toyoko Quang Phú</div>
                {/* Nhãn phía trên đã có tên thương hiệu nên bỏ phần "Toyoko –" ở đầu tiêu đề */}
                <h2>{about.title.replace(/^toyoko\s*[–-]\s*/i, '')}</h2>
                {/* Nội dung do admin nhập, cho phép HTML cơ bản như phần chân trang */}
                {about.description1 && <p>{raw(about.description1)}</p>}
                {about.description2 && <p>{raw(about.description2)}</p>}
                <a href="/lien-he" class="about-more">Liên hệ Quang Phú<Icon name="arrow" size={14} /></a>
              </div>
            </div>
            <div class="figures">{FIGURES.map(([n, label]) => <div><strong>{n}</strong><span>{label}</span></div>)}</div>
          </div>
        </section>
      )}

      <section class="why">
        <div class="wrap">
          <h2 class="sec-title">{site.why?.title || 'Vì sao chọn Toyoko Quang Phú'}</h2>
          <div class="why-grid">
            {why.slice(0, 6).map((w) => {
              const icon = emojiIcon(w.icon);
              return <div class="why-card"><span class="ico-box">{icon ? <Icon name={icon} size={20} /> : w.icon}</span><div><h3>{w.title}</h3><p>{w.description}</p></div></div>;
            })}
          </div>
        </div>
      </section>
    </>
  );
}

export function ListingPage(props: {
  title: string; intro?: string; crumbs: { name: string; href?: string }[]; products: ProductCard[];
  page: number; pages: number; total: number; sort: string; base: (params: Record<string, string | number>) => string;
  /** Chỉ có khi khách tìm mà không ra sản phẩm nào. */
  noResult?: { q: string; phone: string; categories: { slug: string; name: string }[]; popular: ProductCard[]; sold: boolean };
}) {
  const none = props.noResult;
  if (none) return (
    <div class="wrap sec list">
      <Breadcrumbs items={props.crumbs} />
      <h1 class="page-title">{props.title}</h1>
      <div class="noresult">
        <span class="noresult-mark" aria-hidden="true"><Icon name="search" /></span>
        <h2>Không tìm thấy sản phẩm cho “{none.q}”</h2>
        <p>Thử từ ngắn hơn hoặc mã máy, ví dụ: khoan, T0150G.</p>
        <div class="acts"><a class="btn btn-primary" href="/san-pham">Xem tất cả sản phẩm</a><a class="btn btn-ghost" href={zaloHref(none.phone)} target="_blank" rel="noopener">Hỏi cửa hàng qua Zalo</a></div>
      </div>
      {none.categories.length > 0 && <><h2 class="noresult-h">Tìm theo danh mục</h2><div class="noresult-cats">{none.categories.map((c) => <a href={`/danh-muc/${c.slug}`}>{c.name}</a>)}</div></>}
      {none.popular.length > 0 && <><h2 class="noresult-h">{none.sold ? 'Sản phẩm được mua nhiều' : 'Sản phẩm mới'}</h2><Grid products={none.popular} /></>}
    </div>
  );
  const sorts = [['newest', 'Mới nhất'], ['price_asc', 'Giá tăng dần'], ['price_desc', 'Giá giảm dần'], ['name', 'Tên A–Z']];
  return (
    <div class="wrap sec list">
      <Breadcrumbs items={props.crumbs} />
      <h1 class="page-title">{props.title}</h1>
      <div class="list-head">
        <p class="muted">{props.total} sản phẩm{props.intro ? ` · ${props.intro}` : ''}</p>
        <nav class="sorts" aria-label="Sắp xếp">
          <em class="d-only">Sắp xếp:</em>
          {sorts.map(([v, label]) => (v === props.sort ? <span aria-current="true">{label}</span> : <a href={props.base({ sort: v!, page: 1 })} rel="nofollow">{label}</a>))}
        </nav>
      </div>
      <Grid products={props.products} eagerFirst={4} heading="h2" />
      <Pagination page={props.page} pages={props.pages} base={(p) => props.base({ page: p })} />
    </div>
  );
}

/** Dòng rác từ dữ liệu cũ ("Thông số: Giá trị" là tiêu đề bảng bị nhập nhầm thành thông số). */
const realSpecs = (p: ProductDetail) => p.specs.filter((x) => !(x.name.trim().toLowerCase() === 'thông số' && x.value.trim().toLowerCase() === 'giá trị'));

export function ProductPage({ p, related, site, sku }: { p: ProductDetail; related: ProductCard[]; site: SiteConfig; sku?: string }) {
  const v = (sku ? p.variants.find((x) => x.sku === sku) : undefined) ?? p.variants[0];
  const phone = site.footer?.phone || DEFAULT_PHONE;
  const { title, spec } = splitName(p.name);
  const crumbs = [
    { name: 'Trang chủ', href: '/' },
    p.category_slug ? { name: p.category_name ?? '', href: `/danh-muc/${p.category_slug}` } : { name: 'Sản phẩm', href: '/san-pham' },
    { name: v?.sku ?? title },
  ];
  const canBuy = !!v && v.price_retail > 0 && (v.available > 0 || v.allow_backorder === 1);
  const preorder = isPreorder(v);
  // Giới hạn số lượng đặt được: còn tồn thì không quá tồn, nhận đặt trước thì tối đa 99 như giỏ hàng.
  const maxQty = v && v.allow_backorder !== 1 ? Math.max(1, Math.min(99, v.available)) : 99;
  const stockText = !v || v.price_retail <= 0 ? null
    : v.available > 0 ? 'Còn hàng'
    : v.allow_backorder === 1 ? 'Nhận đặt trước'
    : 'Tạm hết hàng';
  const stock = stockText && <span class={canBuy ? 'pd-stock' : 'pd-stock oos'} data-stock-status>{stockText}</span>;
  const cartItem = v ? JSON.stringify({ variantId: v.id, slug: p.slug, name: p.name, sku: v.sku, price: v.price_retail, image: mediaUrl(p.images[0]?.r2_key), maxQty }) : '';
  const mainAlt = p.images[0]?.alt || (v?.sku ? `${p.name} (${v.sku})` : p.name);
  // "Thông số sản phẩm:" là tiêu đề còn sót trong mô tả ngắn cũ, không có nội dung.
  const short = p.short_description && !/^thông số( sản phẩm)?:?$/i.test(p.short_description.trim()) ? p.short_description : '';
  const specs = realSpecs(p);
  const has = (re: RegExp) => specs.some((x) => re.test(x.name.trim()));
  const rows = [
    ...(v && !has(/^(mã|mã sản phẩm|model)$/i) ? [{ name: 'Mã sản phẩm', value: v.sku }] : []),
    ...specs,
    ...(specs.length ? [] : [...(p.category_name ? [{ name: 'Danh mục', value: p.category_name }] : []), ...(spec ? [{ name: 'Thông số', value: spec }] : [])]),
    ...(has(/^thương hiệu$/i) ? [] : [{ name: 'Thương hiệu', value: p.brand }]),
  ];
  const addButton = <button type="button" class="btn btn-ghost pd-add" data-add-to-cart={cartItem}><Icon name="cartAdd" />Thêm vào giỏ</button>;
  const qty = (
    <div class="pd-qty">
      <label for="pd-qty">Số lượng</label>
      <div class="qty" data-qty>
        <button type="button" data-qty-dec aria-label="Giảm">−</button>
        <input id="pd-qty" type="number" name="sl" min="1" max={maxQty} value="1" data-qty-input data-max-qty={maxQty} />
        <button type="button" data-qty-inc aria-label="Tăng">+</button>
      </div>
    </div>
  );
  return (
    <div class="wrap pdp">
      <Breadcrumbs items={crumbs} />
      <div class="pd">
        <div class="pd-box pd-gallery" data-gallery>
          <div class="pd-top"><span>Ảnh sản phẩm</span>{v && <b>{v.sku}</b>}</div>
          <img class="pd-main" src={mediaUrl(p.images[0]?.r2_key)} alt={mainAlt} width="600" height="600" fetchpriority="high" data-gallery-main />
          {p.images.length > 1 && (
            <div class="pd-thumbs">
              {p.images.map((im, i) => {
                const thumbAlt = im.alt || `${p.name} - ảnh ${i + 1}`;
                return (
                  <button type="button" data-gallery-thumb={mediaUrl(im.r2_key)} data-gallery-alt={thumbAlt} aria-label={`Ảnh ${i + 1}`} class={i === 0 ? 'on' : ''}>
                    <img src={mediaUrl(im.r2_key)} alt={thumbAlt} width="72" height="72" loading="lazy" />
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <div class="pd-box pd-info">
          <div class="pd-tags">
            {p.category_slug && <a href={`/danh-muc/${p.category_slug}`}>{p.category_name}</a>}
            {stock && <span class="d-only">{stock}</span>}
          </div>
          <div class="pd-name">
            <h1>{title}</h1>
            {spec && <p>{spec}</p>}
          </div>
          <div class="pd-price">
            <div>
              <strong>{vnd(v?.price_retail ?? 0)}</strong>
              {v?.price_compare && v.price_compare > v.price_retail && <s>{vnd(v.price_compare)}</s>}
            </div>
            {stock && <span class="m-only">{stock}</span>}
          </div>
          {v?.promotion && <PromoNote p={v.promotion} />}
          {p.variants.length > 1 && (
            <div class="pd-variants">
              {p.variants.map((vr) => (
                <a href={`/san-pham/${p.slug}?sku=${encodeURIComponent(vr.sku)}`} class={vr.id === v?.id ? 'btn btn-primary' : 'btn btn-ghost'}>
                  {vr.name ? `${vr.name} (${vr.sku})` : vr.sku}
                </a>
              ))}
            </div>
          )}
          {short && <p class="pd-short">{short}</p>}
          <hr />
          {preorder ? (
            <form class="pd-order" action={`/dat-truoc/${p.slug}`} method="get">
              <input type="hidden" name="sku" value={v.sku} />
              {qty}
              <div class="pd-buy">{addButton}<button type="submit" class="btn btn-primary">Đặt trước ngay<Icon name="arrow" /></button></div>
            </form>
          ) : canBuy ? (
            <div class="pd-order">
              {qty}
              <div class="pd-buy">{addButton}<button type="button" class="btn btn-primary" data-buy-now={cartItem}>Mua ngay<Icon name="arrow" /></button></div>
            </div>
          ) : (
            <div class="pd-buy"><a href={zaloHref(phone)} class="btn btn-primary" target="_blank" rel="noopener">Liên hệ đặt hàng qua Zalo</a></div>
          )}
          {canBuy && <p class="error" data-qty-error role="alert" hidden></p>}
          <p class="pd-help">{preorder ? 'Tư vấn đặt trước' : 'Tư vấn mua hàng'}: <a href={telHref(phone)}>{phone}</a></p>
        </div>
        <section class="pd-box pd-specs">
          <h2>Thông tin sản phẩm</h2>
          <table class="specs"><tbody>{rows.map((x) => <tr><th scope="row">{x.name}</th><td>{x.value}</td></tr>)}</tbody></table>
        </section>
        <section class="pd-warranty">
          <span class="pd-wtag"><Icon name="shield" size={15} />Bảo hành điện tử</span>
          <h2>Bảo hành {p.warranty_months} tháng</h2>
          <p>Kích hoạt và tra cứu bảo hành bằng số điện thoại.</p>
          <div class="pd-wcta"><a href="/bao-hanh/kich-hoat" class="btn">Kích hoạt bảo hành</a><a href="/bao-hanh" class="btn btn-line">Tra cứu bảo hành</a></div>
          <small>Hỗ trợ kỹ thuật qua Zalo và điện thoại: <a href={telHref(phone)}>{phone}</a></small>
        </section>
      </div>

      {p.description_html && <section class="pd-box pd-sec prose"><h2>Mô tả sản phẩm</h2>{raw(p.description_html)}</section>}
      {p.faqs.length > 0 && (
        <section class="pd-box pd-sec">
          <h2>Câu hỏi thường gặp</h2>
          {p.faqs.map((f) => <details class="faq"><summary>{f.question}</summary><p>{f.answer}</p></details>)}
        </section>
      )}
      {related.length > 0 && <section class="pd-related"><h2>Sản phẩm cùng loại</h2><Grid products={related} /></section>}
    </div>
  );
}

export { productJsonLd } from './seo';

export function faqJsonLd(faqs: { question: string; answer: string }[]) {
  return faqs.length ? { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.question, acceptedAnswer: { '@type': 'Answer', text: f.answer } })) } : null;
}

/** Đầu trang dùng chung cho các trang ngoài danh sách và chi tiết sản phẩm: đường dẫn, tiêu đề, câu mô tả. */
const PageTop = ({ title, lead, parent }: { title: string; lead?: unknown; parent?: { name: string; href: string } }) => (
  <>
    <Breadcrumbs items={[{ name: 'Trang chủ', href: '/' }, ...(parent ? [parent] : []), { name: title }]} />
    <h1 class="page-title">{title}</h1>
    {lead && <p class="page-lead">{lead as never}</p>}
  </>
);

/** Khung xám theo hình nội dung trong lúc chờ. Trình đọc màn hình đọc dòng chữ. */
const Skeleton = ({ label, kind }: { label: string; kind?: 'cart' }) => (
  <div class="sk-wrap" role="status">
    {[0, 1, 2].slice(0, kind === 'cart' ? 3 : 2).map(() => (kind === 'cart'
      ? <div class="sk-card sk-item" aria-hidden="true"><i class="sk sk-img"></i><span><i class="sk sk-t"></i><i class="sk sk-s"></i></span></div>
      : <div class="sk-card" aria-hidden="true"><i class="sk sk-t"></i><i class="sk"></i><i class="sk sk-s"></i></div>))}
    <p class="muted">{label}</p>
  </div>
);

export function CartPage() {
  return (
    <div class="wrap sec page cart-page">
      <PageTop title="Giỏ hàng" />
      <p class="cart-warn" data-cart-warn role="status" hidden></p>
      <div class="cart-cols">
        <div data-cart-list><Skeleton kind="cart" label="Đang tải giỏ hàng…" /></div>
        <aside class="cart-summary" data-cart-skel aria-hidden="true"><i class="sk sk-t"></i><i class="sk"></i><i class="sk sk-btn"></i></aside>
        <aside class="cart-summary" data-cart-summary hidden>
          <h2>Tóm tắt giỏ hàng</h2>
          <div class="row"><span>Số lượng</span><b data-cart-qty-sum>0 sản phẩm</b></div>
          <div class="row total"><span>Tạm tính</span><strong data-cart-subtotal>0đ</strong></div>
          <p class="muted">Phí vận chuyển và mã giảm giá tính ở bước thanh toán.</p>
          <a href="/thanh-toan" class="btn btn-primary btn-block" data-cart-checkout>Tiến hành đặt hàng<Icon name="arrow" /></a>
          <a href="/san-pham" class="btn btn-ghost btn-block">Chọn thêm sản phẩm</a>
          <p class="muted" data-cart-note hidden>Bỏ hàng ngừng bán khỏi giỏ để đặt tiếp. Hàng ngừng bán không tính vào tạm tính.</p>
        </aside>
      </div>
    </div>
  );
}

export function CheckoutPage({ provinces, settings }: { provinces: { code: string; name: string }[]; settings: ShopSettings }) {
  const { shipping, payment } = settings;
  return (
    <div class="wrap sec page checkout-page">
      <PageTop title="Thanh toán" parent={{ name: 'Giỏ hàng', href: '/gio-hang' }} />
      <div data-checkout-empty hidden class="empty">Giỏ hàng đang trống. <a href="/san-pham">Xem sản phẩm</a></div>
      <form class="checkout" data-checkout novalidate>
        <div class="checkout-main">
          <p class="co-account" data-checkout-login hidden><a href="/tai-khoan?next=/thanh-toan">Đăng nhập hoặc tạo tài khoản</a> để tự điền địa chỉ và theo dõi đơn hàng. Không có tài khoản vẫn đặt được.</p>
          <p class="co-account" data-checkout-account hidden></p>
          <fieldset><legend><i>01</i>Thông tin nhận hàng</legend>
            <label class="half">Họ tên người nhận<input name="recipientName" autocomplete="name" required /></label>
            <label class="half">Số điện thoại<input name="phone" type="tel" inputmode="tel" autocomplete="tel" required /></label>
            <label>Email (không bắt buộc)<input name="email" type="email" autocomplete="email" /></label>
            {shipping.pickup && (
              <div class="ship-ways" role="radiogroup" aria-label="Cách nhận hàng">
                <label class="radio"><input type="radio" name="delivery" value="ship" checked /> Giao tận nơi</label>
                <label class="radio"><input type="radio" name="delivery" value="pickup" /> <span>Nhận tại cửa hàng, miễn phí<small>{shipping.pickupAddress}{shipping.pickupHours && <><br />{shipping.pickupHours}</>}</small></span></label>
              </div>
            )}
            <label class="half" data-ship>Tỉnh/Thành phố
              <select name="provinceCode" required>
                <option value="">Chọn tỉnh/thành</option>
                {provinces.map((x) => <option value={x.code}>{x.name}</option>)}
              </select>
            </label>
            <label class="half" data-ship>Phường/Xã<input name="ward" autocomplete="address-level3" required /></label>
            <label data-ship>Số nhà, tên đường<input name="street" autocomplete="street-address" required /></label>
            <label>Ghi chú<textarea name="note" rows={2} maxlength={500}></textarea></label>
            <label class="radio" data-save-address hidden><input type="checkbox" name="saveAddress" /> Lưu thông tin này cho lần mua sau</label>
          </fieldset>
          <fieldset class="pay-ways"><legend><i>02</i>Phương thức thanh toán</legend>
            <label class="radio" data-pay-cod hidden={!payment.cod}><input type="radio" name="paymentMethod" value="cod" checked={payment.cod} /> Thanh toán khi nhận hàng (COD)</label>
            <label class="radio" data-pay-payos hidden><input type="radio" name="paymentMethod" value="payos" /> Thanh toán online (QR ngân hàng, thẻ, ví) qua PayOS</label>
            <label class="radio" data-pay-debt hidden><input type="radio" name="paymentMethod" value="debt" /> <span data-pay-debt-text>Ghi công nợ</span></label>
            <label class="radio" data-pay-bank hidden><input type="radio" name="paymentMethod" value="bank_transfer" /> Chuyển khoản ngân hàng (quét mã QR)</label>
          </fieldset>
        </div>
        <aside class="cart-summary">
          <h2>Tóm tắt đơn hàng</h2>
          <div data-checkout-lines></div>
          <div data-checkout-stock role="status"></div>
          <div class="coupon"><input name="couponCode" placeholder="Mã giảm giá" autocomplete="off" /><button type="button" class="btn btn-ghost" data-apply-coupon>Áp dụng</button></div>
          <p class="coupon-msg" data-coupon-msg role="alert" hidden></p>
          <div class="row"><span>Tạm tính</span><span data-q-subtotal>0đ</span></div>
          <div class="row"><span>Giảm giá</span><span data-q-discount>0đ</span></div>
          <div class="row"><span>Vận chuyển</span><span data-q-shipping>Chọn tỉnh/thành</span></div>
          <div class="row total"><span>Tổng cộng</span><strong data-q-total>0đ</strong></div>
          <p class="error" data-checkout-error role="alert" hidden></p>
          <button type="submit" class="btn btn-primary btn-block" data-checkout-submit>Đặt hàng</button>
        </aside>
      </form>
    </div>
  );
}

export function TrackPage({ code }: { code?: string }) {
  return (
    <div class="wrap sec page narrow track-page">
      <PageTop title="Tra cứu đơn hàng" lead="Nhập mã đơn và số điện thoại lúc đặt để xem tình trạng giao hàng và thanh toán." />
      <form class="track-form box two-col" data-track-form>
        <label>Mã đơn hàng<input name="code" value={code ?? ''} placeholder="QP2612xxxxxx" required autocomplete="off" /></label>
        <label>Số điện thoại đặt hàng<input name="phone" type="tel" inputmode="tel" required /></label>
        <button class="btn btn-primary" type="submit">Tra cứu</button>
      </form>
      <p class="error" data-track-error role="alert" hidden></p>
      <div data-track-result></div>
    </div>
  );
}

const icon = (d: string) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
export const ACCOUNT_VIEWS = [
  { key: 'dealer', path: '/tai-khoan/dat-hang', label: 'Đặt hàng', icon: 'M3 4h2.5l2.2 11h10.6L20.5 7H6.3M9 20.2a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4zM17 20.2a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4z' },
  { key: 'orders', path: '/tai-khoan', label: 'Đơn hàng', icon: 'M12 3l8 4.3v9.4L12 21l-8-4.3V7.3zM4 7.3l8 4.4 8-4.4M12 11.7V21' },
  { key: 'delivery', path: '/tai-khoan/giao-hang', label: 'Giao hàng', icon: 'M3 6h11v10H3zM14 9.5h4l3 3.5v3h-7zM7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z' },
  { key: 'payments', path: '/tai-khoan/thanh-toan', label: 'Thanh toán', icon: 'M3 6h18v12.5H3zM3 10.5h18M7 15h4' },
  { key: 'warranty', path: '/tai-khoan/bao-hanh', label: 'Bảo hành', icon: 'M12 3l7.5 2.8v5.7c0 4.6-3.1 7.8-7.5 9.5-4.4-1.7-7.5-4.9-7.5-9.5V5.8zM8.5 12l2.5 2.5 4.5-5' },
  { key: 'profile', path: '/tai-khoan/thong-tin', label: 'Thông tin', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20c.6-3.6 3.6-5.5 7.5-5.5s6.9 1.9 7.5 5.5z' },
] as const;

export function AccountPage({ view, code, provinces }: { view: (typeof ACCOUNT_VIEWS)[number]['key']; code?: string; provinces: readonly { code: string; name: string }[] }) {
  return (
    <div class="wrap sec page acc" data-account={view} data-code={code}>
      <link rel="stylesheet" href="/assets/account.css?v=5" />
      <Breadcrumbs items={[{ name: 'Trang chủ', href: '/' }, ...(code || view !== 'orders' ? [{ name: 'Tài khoản', href: '/tai-khoan' }] : []), { name: code ? `Đơn ${code}` : view === 'orders' ? 'Tài khoản' : ACCOUNT_VIEWS.find((v) => v.key === view)!.label }]} />
      <nav class="acc-nav" aria-label="Tài khoản" data-account-nav hidden>
        <p class="acc-who" data-account-who></p>
        {ACCOUNT_VIEWS.map((v) => <a href={v.path} aria-current={v.key === view ? 'page' : undefined} data-dealer-only={v.key === 'dealer'} hidden={v.key === 'dealer'}>{icon(v.icon)}{v.label}</a>)}
        <button type="button" data-nav-logout>{icon('M14 4H5v16h9M10 12h11M17.5 8.5L21 12l-3.5 3.5')}Đăng xuất</button>
      </nav>
      <div class="acc-main">
        <p class="error" data-account-error role="alert" hidden></p>
        <div data-account-body><Skeleton label="Đang tải…" /></div>
      </div>
      <template data-provinces>{provinces.map((p) => <option value={p.code}>{p.name}</option>)}</template>
    </div>
  );
}

export function WarrantyPage() {
  return (
    <div class="wrap sec page narrow" data-warranty>
      <PageTop title="Bảo hành điện tử" lead="Kích hoạt sản phẩm mới mua, tra cứu thời hạn và gửi yêu cầu bảo hành." />
      <div class="cta-dark">
        <div><strong>Mới mua sản phẩm?</strong><span>Quét mã trên máy để bắt đầu tính bảo hành.</span></div>
        <a href="/bao-hanh/kich-hoat" class="btn">Kích hoạt bảo hành<Icon name="arrow" /></a>
      </div>
      <form class="track-form box two-col" data-warranty-form>
        <h2>Tra cứu bảo hành</h2>
        <label>Số serial trên sản phẩm<input name="serial" required autocomplete="off" /></label>
        <label>Số điện thoại đã đăng ký bảo hành<input name="phone" type="tel" inputmode="tel" required /></label>
        <button class="btn btn-primary" type="submit">Tra cứu bảo hành</button>
      </form>
      <p class="error" data-warranty-error role="alert" hidden></p>
      <div data-warranty-result></div>
    </div>
  );
}

/** Khách tự kích hoạt: quét mã trên sản phẩm rồi gửi, cửa hàng duyệt. */
export function WarrantyActivatePage({ skus, form = {}, error, sent }: { skus: SkuOption[]; form?: Record<string, unknown>; error?: string; sent?: boolean }) {
  const v = (k: string) => (typeof form[k] === 'string' ? form[k] : '');
  if (sent) return (
    <div class="wrap sec page narrow">
      <div class="po-ok">
        <span class="po-check"><Icon name="check" size={28} /></span>
        <h1>Đã nhận yêu cầu kích hoạt</h1>
        <p role="status">Toyoko Quang Phú sẽ kiểm tra và duyệt. Thời hạn bảo hành vẫn tính từ lúc anh chị gửi yêu cầu.</p>
        <p>Để xem kết quả, anh chị tra cứu bằng số serial và số điện thoại đã đăng ký.</p>
        <div class="acts"><a href="/bao-hanh" class="btn btn-primary">Tra cứu bảo hành</a><a href="/bao-hanh/kich-hoat" class="btn btn-ghost">Kích hoạt sản phẩm khác</a></div>
      </div>
    </div>
  );
  return (
    <div class="wrap sec page narrow">
      <link rel="stylesheet" href="/assets/scan.css?v=2" />
      <script src="/assets/scan.js?v=1" defer></script>
      <script src="/assets/warranty-scan.js?v=1" defer></script>
      <script src="/assets/webp.js?v=1" defer></script>
      <PageTop title="Kích hoạt bảo hành" parent={{ name: 'Bảo hành', href: '/bao-hanh' }} lead="Quét mã QR hoặc mã vạch trên sản phẩm để điền nhanh, hoặc nhập tay số serial." />
      <form method="post" action="/bao-hanh/kich-hoat" enctype="multipart/form-data" class="track-form box warranty-form" data-webp="1280">
        {error && <p class="error" role="alert">{error}{typeof form.phone === 'string' ? ' Nếu đã chọn ảnh, vui lòng chọn lại.' : ''}</p>}
        <button type="button" class="btn btn-primary btn-scan" data-warranty-scan="/api/v1/warranty/scan">Quét mã trên sản phẩm</button>
        <p data-scan-note role="status" hidden></p>
        <label>Số serial *<input name="serial" value={v('serial')} required maxlength={40} autocomplete="off" autocapitalize="characters" /></label>
        <label>Sản phẩm (mã SKU) *<input name="sku" value={v('sku')} list="warranty-skus" required autocomplete="off" placeholder="Gõ mã hoặc tên sản phẩm rồi chọn" /></label>
        <datalist id="warranty-skus">{skus.map((s) => <option value={s.sku}>{s.name}</option>)}</datalist>
        <label>Số điện thoại *<input name="phone" type="tel" inputmode="tel" autocomplete="tel" value={v('phone')} required maxlength={20} /></label>
        <label>Nơi mua<select name="source">{[['store', 'Cửa hàng Toyoko Quang Phú'], ['dealer', 'Đại lý, cửa hàng khác'], ['online', 'Mua online']].map(([value, label]) => <option value={value} selected={v('source') === value}>{label}</option>)}</select></label>
        <label class="warranty-dealer">Tên đại lý, cửa hàng đã mua *<input name="shop_name" value={v('shop_name')} maxlength={150} /></label>
        <label>Ảnh sản phẩm 1 (không bắt buộc)<input type="file" name="image1" accept="image/png,image/jpeg,image/webp" /></label>
        <label>Ảnh sản phẩm 2 (không bắt buộc)<input type="file" name="image2" accept="image/png,image/jpeg,image/webp" /></label>
        <p class="muted">Có ảnh sản phẩm hoặc hoá đơn thì cửa hàng duyệt nhanh hơn.</p>
        <button class="btn btn-primary" type="submit">Gửi kích hoạt</button>
      </form>
    </div>
  );
}

export function SimplePage({ title, lead, children }: { title: string; lead?: string; children?: unknown }) {
  return <div class="wrap sec page narrow"><PageTop title={title} lead={lead} />{children as never}</div>;
}
