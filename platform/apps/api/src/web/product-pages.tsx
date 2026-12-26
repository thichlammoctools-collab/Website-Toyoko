import type { ProductCard, ProductDetail, SiteConfig } from '../data/catalog';
import { Breadcrumbs, Grid, Pagination, splitName } from './components';
import { Icon } from './icons';
import { DEFAULT_PHONE, mediaUrl, telHref, vnd, zaloHref } from './format';
import { isPreorder } from '../data/preorders';
import { useSelling } from './selling';
import { parseProductText } from './product-text';
import { PromoNote } from './promo';
import { ProductVideos } from './video';
import { raw } from 'hono/html';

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
  const selling = useSelling();
  const inStockOrBackorder = !!v && v.price_retail > 0 && (v.available > 0 || v.allow_backorder === 1);
  const waiting = isPreorder(v);
  const preorder = waiting && selling.preorder;
  // Tắt nút mua mà còn nhận đặt trước thì trang vẫn có form đặt trước, chỉ bỏ nút giỏ hàng.
  const canBuy = preorder || (inStockOrBackorder && !waiting && selling.cart);
  // Giới hạn số lượng đặt được: còn tồn thì không quá tồn, nhận đặt trước thì tối đa 99 như giỏ hàng.
  const maxQty = v && v.allow_backorder !== 1 ? Math.max(1, Math.min(99, v.available)) : 99;
  const stockText = !v || v.price_retail <= 0 ? null
    : v.available > 0 ? 'Còn hàng'
    : waiting ? (preorder ? 'Nhận đặt trước' : 'Hàng đặt, vui lòng liên hệ')
    : 'Tạm hết hàng';
  const stock = stockText && <span class={v!.available > 0 || preorder ? 'pd-stock' : 'pd-stock oos'} data-stock-status>{stockText}</span>;
  const cartItem = v ? JSON.stringify({ variantId: v.id, slug: p.slug, name: p.name, sku: v.sku, price: v.price_retail, image: mediaUrl(p.images[0]?.r2_key), maxQty }) : '';
  const mainAlt = p.images[0]?.alt || p.name;
  const text = parseProductText(p.short_description);
  // Thông số nhập riêng được ưu tiên; dòng trùng tên trong mô tả và "Tên sản phẩm" (đã là tiêu đề trang) thì bỏ.
  const own = realSpecs(p);
  const key = (name: string) => name.trim().toLowerCase();
  const known = new Set(['tên sản phẩm', ...own.map((x) => key(x.name))]);
  const specs = [...own, ...text.specs.filter((x) => !known.has(key(x.name)))];
  const hasText = text.intro.length > 0 || text.lists.length > 0 || !!p.description_html;
  const has = (re: RegExp) => specs.some((x) => re.test(x.name.trim()));
  const rows = [
    ...(v && !has(/^(mã|mã sản phẩm|model)$/i) ? [{ name: 'Mã sản phẩm', value: v.sku }] : []),
    ...specs,
    ...(specs.length ? [] : [...(p.category_name ? [{ name: 'Danh mục', value: p.category_name }] : []), ...(spec ? [{ name: 'Thông số', value: spec }] : [])]),
    ...(has(/^thương hiệu$/i) ? [] : [{ name: 'Thương hiệu', value: p.brand }]),
  ];
  const addButton = selling.cart && <button type="button" class="btn btn-ghost pd-add" data-add-to-cart={cartItem}><Icon name="cartAdd" />Thêm vào giỏ</button>;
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
          {!!v && v.price_retail > 0 && <p class="pd-note">Giá bán lẻ đề xuất, đã gồm VAT, chưa gồm phí vận chuyển. <a href="/chinh-sach/van-chuyen">Xem phí vận chuyển</a></p>}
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
            <div class="pd-buy"><a href={telHref(phone)} class="btn btn-ghost pd-add"><Icon name="phone" />Gọi {phone}</a><a href={zaloHref(phone)} class="btn btn-primary" target="_blank" rel="noopener">Đặt hàng qua Zalo</a></div>
          )}
          {canBuy && <p class="error" data-qty-error role="alert" hidden></p>}
          <p class="pd-help">{preorder ? 'Tư vấn đặt trước' : 'Tư vấn mua hàng'}: <a href={telHref(phone)}>{phone}</a></p>
        </div>
      </div>

      {hasText && (
        <section class="pd-box pd-sec pd-desc">
          <h2>Mô tả sản phẩm</h2>
          {text.intro.map((x) => <p class="pd-intro">{x}</p>)}
          {text.lists.length > 0 && (
            <div class="pd-lists">
              {text.lists.map((l) => (
                <div><h3>{l.title}</h3><ul>{l.items.map((x) => <li><Icon name="check" size={18} /><span>{x}</span></li>)}</ul></div>
              ))}
            </div>
          )}
          {p.description_html && <div class="prose">{raw(p.description_html)}</div>}
        </section>
      )}
      <ProductVideos videos={p.videos} name={title} />
      <section class="pd-box pd-sec pd-specs">
        <h2>Thông số kỹ thuật</h2>
        <dl>{rows.map((x) => <div><dt>{x.name}</dt><dd>{x.value}</dd></div>)}</dl>
      </section>
      <section class="pd-sec pd-warranty">
        <div>
          <span class="pd-wtag"><Icon name="shield" size={15} />Bảo hành điện tử</span>
          <h2>Bảo hành {p.warranty_months} tháng</h2>
          <p>Kích hoạt và tra cứu bảo hành bằng số điện thoại.</p>
          <small>Hỗ trợ kỹ thuật qua Zalo và điện thoại: <a href={telHref(phone)}>{phone}</a></small>
        </div>
        <div class="pd-wcta"><a href="/bao-hanh/kich-hoat" class="btn">Kích hoạt bảo hành</a><a href="/bao-hanh" class="btn btn-line">Tra cứu bảo hành</a></div>
      </section>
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
