import { Hono, type Context } from 'hono';
import type { Child } from 'hono/jsx';
import { productListQuerySchema } from '@toyoko/shared';
import type { AppEnv } from '../env';
import { submitDealerApplication } from '../data/dealer-applications';
import { listWarrantySkus } from '../data/admin-extra';
import { submitWarrantyRequest } from '../data/warranty-requests';
import { accountFromToken } from '../data/accounts';
import { ApiError } from '../lib/errors';
import { clientIp, rateLimit } from '../lib/ratelimit';
import { findRedirect, getProduct, getSite, listCategories, listCategoryCovers, listProducts, popularProducts, type Category, type ProductCard } from '../data/catalog';
import { checkContact, getPreorderSummary, preorderQty, preorderTarget, submitPreorder } from '../data/preorders';
import { runningPromotions } from '../data/promotions';
import { dayMonth, PromoStrip } from './promo';
import { Layout, type Seo } from './layout';
import { PROVINCES } from '@toyoko/shared';
import { getShopSettings } from '../data/shop-config';
import { CartPage, CheckoutPage, TrackPage, ACCOUNT_VIEWS, AccountPage, WarrantyActivatePage, WarrantyPage, faqJsonLd, HomePage, ListingPage, ProductPage, SimplePage } from './pages';
import { PreorderDonePage, PreorderPage } from './preorder';
import { breadcrumbLd } from './components';
import { legacyImage, mediaUrl, telHref, zaloHref, DEFAULT_PHONE } from './format';
import { raw } from 'hono/html';
import { buildProductDescription, buildProductTitle, cleanText, itemListJsonLd, productJsonLd, truncateSeo, websiteJsonLd, xmlEsc } from './seo';

const HTML_CACHE = 'public, max-age=0, s-maxage=60, stale-while-revalidate=300';

const LEGACY: Record<string, string> = {
  '/index.html': '/', '/products.html': '/san-pham', '/product.html': '/san-pham', '/contact.html': '/lien-he',
  '/blog.html': '/tin-tuc', '/post.html': '/tin-tuc',
};

async function render(c: Context<AppEnv>, seo: Seo, body: Child, opts: { status?: 200 | 404 | 409 | 422 | 429 | 500; q?: string; private?: boolean } = {}) {
  const [site, categories, promos] = await Promise.all([getSite(c.env.DB), listCategories(c.env.DB), runningPromotions(c.env.DB)]);
  if (promos.length && !['/thanh-toan', '/khuyen-mai'].includes(seo.canonical) && !seo.canonical.startsWith('/dat-truoc/')) body = <><PromoStrip promos={promos} />{body}</>;
  const origin = new URL(c.req.url).origin;
  if (c.env.APP_ENV !== 'production') seo = { ...seo, noindex: true };
  c.header('Cache-Control', opts.status === 404 || opts.status === 500 || opts.private ? 'no-store' : HTML_CACHE);
  if (seo.noindex) c.header('X-Robots-Tag', 'noindex');
  // Thiếu doctype thì trình duyệt chạy chế độ cũ (quirks), dư khoảng trống dưới ô tìm kiếm.
  return c.html(
    <>{raw('<!DOCTYPE html>')}<Layout seo={seo} site={site} categories={categories} origin={origin} q={opts.q}>{body}</Layout></>,
    opts.status ?? 200,
  );
}

function listingUrl(path: string, current: Record<string, string | number | undefined>) {
  return (over: Record<string, string | number>) => {
    const p = new URLSearchParams();
    const merged = { ...current, ...over };
    for (const [k, v] of Object.entries(merged)) {
      if (v === undefined || v === '' || (k === 'page' && Number(v) === 1) || (k === 'sort' && v === 'newest')) continue;
      p.set(k, String(v));
    }
    const s = p.toString();
    return s ? `${path}?${s}` : path;
  };
}

export const web = new Hono<AppEnv>();

// Chuyển hướng URL website cũ (giữ thứ hạng Google)
web.use('*', async (c, next) => {
  const path = new URL(c.req.url).pathname;
  if (LEGACY[path]) {
    const slug = c.req.query('slug');
    return c.redirect(path === '/product.html' && slug ? `/san-pham/${slug}` : LEGACY[path]!, 301);
  }
  if (path.startsWith('/product/')) {
    const r = await findRedirect(c.env.DB, path.replace(/\/+$/, ''));
    if (r) return c.redirect(r.to_path, r.status_code);
  }
  await next();
});

web.get('/', async (c) => {
  const [site, { data: newest, total }, categories, covers] = await Promise.all([
    getSite(c.env.DB),
    listProducts(c.env.DB, productListQuerySchema.parse({ limit: 10 })),
    listCategories(c.env.DB),
    listCategoryCovers(c.env.DB),
  ]);
  const rows = await homeRows(c.env.DB, categories, newest);
  const origin = new URL(c.req.url).origin;
  return render(c, {
    title: 'Toyoko Quang Phú – Máy khoan, máy mài, máy cầm tay chính hãng',
    description: site.hero?.description || 'Máy khoan pin, máy bắt vít, máy mài, máy cắt Toyoko chính hãng. Giao hàng toàn quốc, bảo hành điện tử.',
    canonical: '/', image: legacyImage(site.hero?.image),
    jsonLd: [websiteJsonLd(origin)],
  }, <HomePage site={site} categories={categories} covers={covers} newest={newest} rows={rows} total={total} />);
});

/** Các hàng theo danh mục trên trang chủ: ba danh mục nhiều sản phẩm nhất, bỏ món đã có ở "Sản phẩm mới". */
async function homeRows(db: D1Database, categories: Category[], shown: ProductCard[]) {
  const seen = new Set(shown.map((p) => p.id));
  const top = categories.filter((c) => (c.product_count ?? 0) >= 5)
    .sort((a, b) => (b.product_count ?? 0) - (a.product_count ?? 0)).slice(0, 3)
    .sort((a, b) => a.sort_order - b.sort_order);
  const rows = await Promise.all(top.map(async (category) => {
    const { data } = await listProducts(db, productListQuerySchema.parse({ category: category.slug, limit: 15 }));
    return { category, products: data.filter((p) => !seen.has(p.id)).slice(0, 5) };
  }));
  return rows.filter((r) => r.products.length === 5);
}

/** Gợi ý khi tìm không ra: danh mục lớn nhất và sản phẩm bán chạy (chưa bán đơn nào thì lấy hàng mới). */
async function noResultData(db: D1Database, q: string) {
  const [site, categories, popular] = await Promise.all([getSite(db), listCategories(db), popularProducts(db, 4)]);
  return {
    q, phone: site.footer?.phone || DEFAULT_PHONE, ...popular,
    categories: categories.filter((x) => (x.product_count ?? 0) > 0).sort((a, b) => (b.product_count ?? 0) - (a.product_count ?? 0)).slice(0, 6),
  };
}

async function listing(c: Context<AppEnv>, opts: { path: string; title: string; intro?: string; image?: string; category?: string; q?: string; crumbs: { name: string; href?: string }[]; seoTitle: string; description: string; noindex?: boolean; onSale?: boolean }) {
  const parsed = productListQuerySchema.safeParse({ ...c.req.query(), category: opts.category, q: opts.q, limit: 24 });
  const q = parsed.success ? parsed.data : productListQuerySchema.parse({ category: opts.category, q: opts.q, limit: 24 });
  const { data, total } = await listProducts(c.env.DB, q, { onSale: opts.onSale });
  const pages = Math.max(1, Math.ceil(total / q.limit));
  const base = listingUrl(opts.path, { q: opts.q, sort: q.sort, page: q.page });
  const filtered = q.sort !== 'newest' || q.minPrice != null || q.maxPrice != null || !!q.brand;
  const noindex = Boolean(opts.noindex || filtered);
  const canonical = filtered ? opts.path : base({ sort: 'newest' });
  const prev = !noindex && q.page > 1 ? base({ page: q.page - 1 }) : undefined;
  const next = !noindex && q.page < pages ? base({ page: q.page + 1 }) : undefined;
  const origin = new URL(c.req.url).origin;
  return render(c, {
    title: q.page > 1 ? `${opts.seoTitle} – Trang ${q.page}` : opts.seoTitle,
    description: opts.description,
    canonical,
    prev,
    next,
    image: opts.image || (data[0]?.image_key ? mediaUrl(data[0].image_key) : undefined),
    noindex,
    jsonLd: [
      breadcrumbLd(origin, opts.crumbs),
      ...(!noindex && data.length ? [itemListJsonLd(origin, opts.title, origin + canonical, data)] : []),
    ],
  }, <ListingPage noResult={opts.path === '/tim-kiem' && opts.q && !total ? await noResultData(c.env.DB, opts.q) : undefined} title={opts.title} intro={opts.intro} crumbs={opts.crumbs} products={data} page={q.page} pages={pages} total={total} sort={q.sort} base={base} />, { q: opts.q });
}

web.get('/san-pham', (c) => listing(c, {
  path: '/san-pham', title: 'Tất cả sản phẩm', crumbs: [{ name: 'Trang chủ', href: '/' }, { name: 'Sản phẩm' }],
  seoTitle: 'Sản phẩm Toyoko chính hãng | Toyoko Quang Phú', description: 'Danh sách máy cầm tay Toyoko: máy khoan, máy bắt vít, máy siết bu lông, máy mài, máy cắt, pin sạc.',
}));

web.get('/khuyen-mai', async (c) => {
  const promos = await runningPromotions(c.env.DB);
  return listing(c, {
    path: '/khuyen-mai', title: 'Khuyến mãi', onSale: true, noindex: !promos.length,
    intro: promos.length ? promos.map((p) => p.name + (p.ends_at ? ` (đến hết ${dayMonth(p.ends_at)})` : '')).join(', ') : 'Hiện chưa có chương trình khuyến mãi',
    crumbs: [{ name: 'Trang chủ', href: '/' }, { name: 'Khuyến mãi' }],
    seoTitle: 'Khuyến mãi máy cầm tay Toyoko | Toyoko Quang Phú', description: 'Sản phẩm Toyoko chính hãng đang giảm giá tại Toyoko Quang Phú, giao hàng toàn quốc.',
  });
});

web.get('/danh-muc/:slug', async (c) => {
  const slug = c.req.param('slug');
  const cat = (await listCategories(c.env.DB)).find((x) => x.slug === slug);
  if (!cat) return notFoundPage(c);
  return listing(c, {
    path: `/danh-muc/${slug}`, title: cat.name, intro: cat.description ?? undefined,
    image: cat.image_key ? mediaUrl(cat.image_key) : undefined, category: slug,
    crumbs: [{ name: 'Trang chủ', href: '/' }, { name: 'Sản phẩm', href: '/san-pham' }, { name: cat.name }],
    seoTitle: cat.meta_title || `${cat.name} Toyoko chính hãng, giá tốt | Toyoko Quang Phú`,
    description: cat.meta_description || (cat.description ? truncateSeo(cleanText(cat.description), 160) : `${cat.name} Toyoko chính hãng (${cat.product_count ?? 0} sản phẩm): giá niêm yết, thông số kỹ thuật, giao hàng toàn quốc, bảo hành điện tử.`),
  });
});

web.get('/tim-kiem', (c) => {
  const q = (c.req.query('q') ?? '').trim().slice(0, 100);
  return listing(c, {
    path: '/tim-kiem', title: q ? `Kết quả cho “${q}”` : 'Tìm kiếm', q: q || undefined,
    crumbs: [{ name: 'Trang chủ', href: '/' }, { name: 'Tìm kiếm' }],
    seoTitle: q ? `Tìm “${q}” | Toyoko Quang Phú` : 'Tìm kiếm | Toyoko Quang Phú', description: 'Tìm sản phẩm Toyoko', noindex: true,
  });
});

web.get('/san-pham/:slug', async (c) => {
  const slug = c.req.param('slug');
  const p = await getProduct(c.env.DB, slug);
  if (!p) {
    const r = await findRedirect(c.env.DB, `/san-pham/${slug}`);
    if (r) {
      const sku = c.req.query('sku');
      return c.redirect(sku ? `${r.to_path}?sku=${encodeURIComponent(sku)}` : r.to_path, r.status_code);
    }
    return notFoundPage(c);
  }
  const [site, { data: rel }] = await Promise.all([
    getSite(c.env.DB),
    p.category_slug ? listProducts(c.env.DB, productListQuerySchema.parse({ category: p.category_slug, limit: 9 })) : Promise.resolve({ data: [] }),
  ]);
  const { shipping } = await getShopSettings(c.env.DB);
  const origin = new URL(c.req.url).origin;
  const crumbs = [
    { name: 'Trang chủ', href: '/' },
    { name: 'Sản phẩm', href: '/san-pham' },
    ...(p.category_slug ? [{ name: p.category_name ?? '', href: `/danh-muc/${p.category_slug}` }] : []),
    { name: p.name },
  ];
  const sku = c.req.query('sku');
  const v = (sku ? p.variants.find((x) => x.sku === sku) : undefined) ?? p.variants[0];
  const inStock = v ? (v.available > 0 || v.allow_backorder === 1) : false;
  return render(c, {
    title: buildProductTitle(p),
    description: buildProductDescription(p),
    canonical: `/san-pham/${p.slug}`,
    ogType: 'product',
    image: p.images[0] ? mediaUrl(p.images[0].r2_key) : undefined,
    imageAlt: p.images[0]?.alt || p.name,
    productMeta: {
      brand: p.brand,
      sku: v?.sku,
      price: v && v.price_retail > 0 ? v.price_retail : undefined,
      currency: 'VND',
      availability: inStock ? 'in stock' : 'out of stock',
    },
    jsonLd: [productJsonLd(origin, p, undefined, sku, shipping), breadcrumbLd(origin, crumbs), faqJsonLd(p.faqs)].filter(Boolean) as object[],
  }, <ProductPage p={p} related={rel.filter((r) => r.id !== p.id).slice(0, 8)} site={site} sku={sku} />);
});

// ── Đặt trước: sản phẩm hết hàng nhưng còn nhận đặt, khách để lại số điện thoại ──
type PreorderView = Omit<Parameters<typeof PreorderPage>[0], 'p' | 'v'>;
const preorderPage = (c: Context<AppEnv>, p: Parameters<typeof PreorderPage>[0]['p'], v: Parameters<typeof PreorderPage>[0]['v'], view: PreorderView, status: 200 | 422 | 429 = 200) =>
  render(c, { title: `Đặt trước ${p.name} | Toyoko Quang Phú`, canonical: `/dat-truoc/${p.slug}`, noindex: true }, <PreorderPage p={p} v={v} {...view} />, { private: true, status });
const productPath = (slug: string, sku?: string) => `/san-pham/${slug}${sku ? `?sku=${encodeURIComponent(sku)}` : ''}`;

web.get('/dat-truoc/da-nhan/:id', async (c) => {
  const r = await getPreorderSummary(c.env.DB, c.req.param('id'));
  return r ? render(c, { title: 'Đã nhận yêu cầu đặt trước | Toyoko Quang Phú', canonical: '/dat-truoc/da-nhan', noindex: true }, <PreorderDonePage r={r} />, { private: true }) : notFoundPage(c);
});
web.get('/dat-truoc/:slug', async (c) => {
  const sku = c.req.query('sku');
  const t = await preorderTarget(c.env.DB, c.req.param('slug'), sku);
  if (!t) return notFoundPage(c);
  // Hàng đã về hoặc mã ngừng nhận đặt: về trang sản phẩm để mua bình thường.
  if (!t.variant) return c.redirect(productPath(t.product.slug, sku), 302);
  return preorderPage(c, t.product, t.variant, { quantity: preorderQty(c.req.query('sl')) });
});
web.post('/dat-truoc/:slug', async (c) => {
  const f = await c.req.parseBody();
  const sku = typeof f.sku === 'string' ? f.sku : undefined;
  const t = await preorderTarget(c.env.DB, c.req.param('slug'), sku);
  if (!t) return notFoundPage(c);
  if (!t.variant) return c.redirect(productPath(t.product.slug, sku), 303);
  const quantity = preorderQty(f.sl);
  const who = checkContact(f);
  const form = { name: who.name, phone: who.rawPhone };
  if (who.errors.name || who.errors.phone) return preorderPage(c, t.product, t.variant, { quantity, form, errors: who.errors }, 422);
  try {
    await rateLimit(c.env.DB, 'preorder', clientIp(c.req.raw), 10, 3600);
  } catch (e) {
    if (e instanceof ApiError) return preorderPage(c, t.product, t.variant, { quantity, form, error: 'Bạn đã gửi nhiều yêu cầu, vui lòng thử lại sau hoặc gọi hotline để được hỗ trợ ngay.' }, 429);
    throw e;
  }
  return c.redirect(`/dat-truoc/da-nhan/${await submitPreorder(c.env.DB, c.env, t.product, t.variant, quantity, who)}`, 303);
});

web.get('/gio-hang', (c) => render(c, { title: 'Giỏ hàng | Toyoko Quang Phú', canonical: '/gio-hang', noindex: true }, <CartPage />));

web.get('/thanh-toan', async (c) => render(c, { title: 'Thanh toán | Toyoko Quang Phú', canonical: '/thanh-toan', noindex: true }, <CheckoutPage provinces={PROVINCES.map((p) => ({ code: p.code, name: p.name }))} settings={await getShopSettings(c.env.DB)} />, { private: true }));
web.get('/tra-cuu-don', (c) => render(c, { title: 'Tra cứu đơn hàng | Toyoko Quang Phú', canonical: '/tra-cuu-don', noindex: true }, <TrackPage code={(c.req.query('code') ?? '').slice(0, 20)} />, { private: true }));
// Dữ liệu do account.js tải bằng phiên đăng nhập của khách, trang chỉ có khung.
for (const v of ACCOUNT_VIEWS) web.get(v.path, (c) => render(c, { title: `${v.label} | Tài khoản Toyoko Quang Phú`, canonical: v.path, noindex: true }, <AccountPage view={v.key} provinces={PROVINCES} />, { private: true }));
web.get('/tai-khoan/don-hang/:code', (c) => render(c, { title: 'Chi tiết đơn hàng | Tài khoản Toyoko Quang Phú', canonical: '/tai-khoan', noindex: true }, <AccountPage view="orders" code={c.req.param('code').slice(0, 20)} provinces={PROVINCES} />, { private: true }));
web.get('/bao-hanh', (c) => render(c, { title: 'Bảo hành điện tử | Toyoko Quang Phú', canonical: '/bao-hanh', description: 'Tra cứu thời hạn bảo hành và gửi yêu cầu bảo hành sản phẩm Toyoko.' }, <WarrantyPage />, { private: true }));
const activatePage = async (c: Context<AppEnv>, p: { form?: Record<string, unknown>; error?: string; sent?: boolean }, status: 200 | 409 | 422 | 429 = 200) => render(c,
  { title: 'Kích hoạt bảo hành | Toyoko Quang Phú', canonical: '/bao-hanh/kich-hoat', description: 'Quét mã QR hoặc mã vạch trên sản phẩm Toyoko để kích hoạt bảo hành điện tử.' },
  <WarrantyActivatePage skus={p.sent ? [] : await listWarrantySkus(c.env.DB)} {...p} />, { private: true, status });
// ?serial=&sku= điền sẵn form, dùng cho tem QR in đường dẫn này: khách quét bằng camera thường là mở đúng trang.
web.get('/bao-hanh/kich-hoat', (c) => activatePage(c, c.req.query('ok') ? { sent: true } : { form: { serial: (c.req.query('serial') ?? '').slice(0, 40), sku: (c.req.query('sku') ?? '').slice(0, 60) } }));
web.post('/bao-hanh/kich-hoat', async (c) => {
  await rateLimit(c.env.DB, 'wrequest-all', clientIp(c.req.raw), 60, 3600);
  const form = await c.req.parseBody();
  // app.js điền mã phiên khi khách đã đăng nhập, để sản phẩm vào mục Bảo hành của tài khoản.
  const account = typeof form.account_token === 'string' ? await accountFromToken(c.env.DB, form.account_token) : null;
  try {
    await submitWarrantyRequest(c.env.DB, { bucket: c.env.MEDIA, images: c.env.IMAGES }, form, Date.now(), () => rateLimit(c.env.DB, 'wrequest', clientIp(c.req.raw), 10, 3600), account?.id);
  } catch (e) {
    if (e instanceof ApiError) return activatePage(c, { form, error: e.message }, e.status === 409 || e.status === 429 ? e.status : 422);
    throw e;
  }
  return c.redirect('/bao-hanh/kich-hoat?ok=1', 303);
});
web.get('/don-hang/:code', (c) => c.redirect(`/tra-cuu-don?code=${encodeURIComponent(c.req.param('code').slice(0, 20))}`, 302));

web.get('/lien-he', async (c) => {
  const site = await getSite(c.env.DB);
  const phone = site.footer?.phone || DEFAULT_PHONE;
  return render(c, { title: 'Liên hệ | Toyoko Quang Phú', canonical: '/lien-he', description: 'Liên hệ Toyoko Quang Phú: hotline, Zalo, email, địa chỉ trụ sở và kho, giờ làm việc.' },
    <SimplePage title="Liên hệ" lead="Cần tư vấn sản phẩm, đặt hàng hoặc hỗ trợ bảo hành, anh chị liên hệ Toyoko Quang Phú theo thông tin dưới đây.">
      <dl class="box contact">
        <div><dt>Hotline</dt><dd><a href={telHref(phone)}>{phone}</a></dd></div>
        <div><dt>Zalo</dt><dd><a href={zaloHref(phone)} target="_blank" rel="noopener">Nhắn Zalo {phone}</a></dd></div>
        {site.footer?.email && <div><dt>Email</dt><dd><a href={`mailto:${site.footer.email}`}>{site.footer.email}</a></dd></div>}
        {site.footer?.address && <div><dt>Địa chỉ</dt><dd>{raw(site.footer.address)}</dd></div>}
        {site.footer?.hours && <div><dt>Giờ làm việc</dt><dd>{site.footer.hours}</dd></div>}
      </dl>
      <div class="acts"><a class="btn btn-ghost" href="/tra-cuu-don">Tra cứu đơn hàng</a><a class="btn btn-ghost" href="/bao-hanh">Bảo hành điện tử</a></div>
    </SimplePage>);
});

web.get('/dai-ly', (c) => render(c, { title: 'Đăng ký đại lý | Toyoko Quang Phú', canonical: '/dai-ly', description: 'Đăng ký trở thành đại lý Toyoko Quang Phú để được tư vấn chính sách giá và hỗ trợ bán hàng.' },
  <SimplePage title="Đăng ký đại lý" lead="Toyoko Quang Phú mời hợp tác với cửa hàng và đơn vị phân phối dụng cụ cầm tay, máy pin trên toàn quốc. Đăng ký để đội ngũ liên hệ tư vấn chính sách đại lý phù hợp với quy mô của anh chị. Bảng giá đại lý không công khai trên website.">
    <ul class="ticks">
      <li>Sản phẩm chính hãng Toyoko, bảo hành điện tử tra cứu bằng số điện thoại.</li>
      <li>Tư vấn kỹ thuật và hỗ trợ chọn mã hàng theo nhu cầu khách tại địa phương.</li>
      <li>Chính sách giá và điều kiện hợp tác được trao đổi trực tiếp sau khi đăng ký.</li>
    </ul>
    {c.req.query('ok') && <p class="ok" role="status">Đã nhận đăng ký. Toyoko Quang Phú sẽ liên hệ lại theo số điện thoại anh chị đã để lại.</p>}
    {c.req.query('err') && <p class="error" role="alert">{c.req.query('err') === 'nhieu' ? 'Anh chị gửi quá nhiều lần, vui lòng thử lại sau ít phút.' : 'Anh chị điền họ tên và số điện thoại hợp lệ giúp nhé.'}</p>}
    <form method="post" action="/dai-ly" class="track-form box two-col">
      <label>Họ tên *<input name="name" required maxlength={100} autocomplete="name" /></label>
      <label>Số điện thoại *<input name="phone" required maxlength={20} inputmode="tel" autocomplete="tel" /></label>
      <label>Email<input name="email" type="email" maxlength={120} autocomplete="email" /></label>
      <label>Tên cửa hàng hoặc công ty<input name="company" maxlength={150} autocomplete="organization" /></label>
      <label>Tỉnh/thành<input name="province" maxlength={80} /></label>
      <label class="full">Ghi chú<textarea name="note" maxlength={500} rows={3}></textarea></label>
      <button class="btn btn-primary" type="submit">Gửi đăng ký đại lý</button>
    </form>
  </SimplePage>));

web.post('/dai-ly', async (c) => {
  try {
    await rateLimit(c.env.DB, 'dealer-apply', clientIp(c.req.raw), 5, 3600);
    await submitDealerApplication(c.env.DB, c.env, await c.req.parseBody());
  } catch (e) {
    if (e instanceof ApiError) return c.redirect(`/dai-ly?err=${e.status === 429 ? 'nhieu' : '1'}`, 303);
    throw e;
  }
  return c.redirect('/dai-ly?ok=1', 303);
});

const COMING: Record<string, string> = {
  '/tin-tuc': 'Tin tức', '/chinh-sach/doi-tra': 'Chính sách đổi trả', '/chinh-sach/van-chuyen': 'Chính sách vận chuyển',
};
for (const [path, title] of Object.entries(COMING)) {
  web.get(path, (c) => render(c, { title: `${title} | Toyoko Quang Phú`, canonical: path, noindex: true },
    <SimplePage title={title}><p class="empty">Trang này đang được hoàn thiện. Vui lòng gọi hotline hoặc nhắn Zalo để được hỗ trợ ngay.</p></SimplePage>));
}

web.get('/robots.txt', (c) => {
  const origin = new URL(c.req.url).origin;
  const body = c.env.APP_ENV === 'production'
    ? `User-agent: *\nDisallow: /quan-tri\nDisallow: /gio-hang\nDisallow: /thanh-toan\nDisallow: /dat-truoc\nDisallow: /tai-khoan\nDisallow: /tim-kiem\nDisallow: /api/\nSitemap: ${origin}/sitemap.xml\n`
    : 'User-agent: *\nDisallow: /\n';
  return c.text(body, 200, { 'Cache-Control': 'public, max-age=3600' });
});

web.get('/sitemap.xml', async (c) => {
  const origin = new URL(c.req.url).origin;
  const [{ results: prods }, { results: imgs }, { results: catUpdated }, cats] = await Promise.all([
    c.env.DB.prepare("SELECT id, slug, name, updated_at FROM products WHERE status = 'active' ORDER BY updated_at DESC").all<{ id: string; slug: string; name: string; updated_at: number }>(),
    c.env.DB.prepare("SELECT im.product_id, im.r2_key, im.alt FROM product_images im JOIN products p ON p.id = im.product_id WHERE p.status = 'active' ORDER BY im.product_id, im.sort_order, im.id").all<{ product_id: string; r2_key: string; alt: string | null }>(),
    c.env.DB.prepare("SELECT category_id, MAX(updated_at) AS updated_at FROM products WHERE status = 'active' AND category_id IS NOT NULL GROUP BY category_id").all<{ category_id: string; updated_at: number }>(),
    listCategories(c.env.DB),
  ]);
  const imgsByProd = new Map<string, { r2_key: string; alt: string | null }[]>();
  for (const im of imgs) {
    const arr = imgsByProd.get(im.product_id) ?? [];
    if (arr.length < 5) arr.push({ r2_key: im.r2_key, alt: im.alt });
    imgsByProd.set(im.product_id, arr);
  }
  const catMod = new Map(catUpdated.map((x) => [x.category_id, x.updated_at]));
  const latestMod = prods[0]?.updated_at;
  const urls: { loc: string; lastmod?: number; images?: { loc: string; title: string }[] }[] = [
    { loc: '/', lastmod: latestMod },
    { loc: '/san-pham', lastmod: latestMod },
    { loc: '/bao-hanh' },
    { loc: '/bao-hanh/kich-hoat' },
    { loc: '/lien-he' },
    { loc: '/dai-ly' },
    ...cats.filter((x) => (x.product_count ?? 0) > 0).map((x) => ({ loc: `/danh-muc/${x.slug}`, lastmod: catMod.get(x.id) })),
    ...prods.map((p) => ({
      loc: `/san-pham/${p.slug}`,
      lastmod: p.updated_at,
      images: (imgsByProd.get(p.id) ?? []).map((im) => ({ loc: `${origin}${mediaUrl(im.r2_key)}`, title: im.alt || p.name })),
    })),
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls
    .map((u) => {
      const mod = u.lastmod ? `<lastmod>${new Date(u.lastmod).toISOString().slice(0, 10)}</lastmod>` : '';
      const imXml = (u.images ?? []).map((im) => `<image:image><image:loc>${xmlEsc(im.loc)}</image:loc><image:title>${xmlEsc(im.title)}</image:title></image:image>`).join('');
      return `  <url><loc>${xmlEsc(origin + u.loc)}</loc>${mod}${imXml}</url>`;
    })
    .join('\n')}\n</urlset>\n`;
  return c.body(xml, 200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
});

/** Tệp gợi ý cho trợ lý AI (AEO): mô tả cửa hàng và các trang chính, không chứa dữ liệu riêng tư. */
web.get('/llms.txt', async (c) => {
  const origin = new URL(c.req.url).origin;
  const { results } = await c.env.DB.prepare("SELECT slug, name FROM products WHERE status = 'active' ORDER BY is_featured DESC, updated_at DESC LIMIT 50").all<{ slug: string; name: string }>();
  const body = `# Toyoko Quang Phú\n\n> Cửa hàng dụng cụ và máy công cụ Toyoko tại Việt Nam: bán lẻ, giao hàng toàn quốc, thanh toán khi nhận hàng hoặc chuyển khoản, bảo hành điện tử.\n\n## Trang chính\n- [Sản phẩm](${origin}/san-pham)\n- [Tra cứu đơn hàng](${origin}/tra-cuu-don)\n\n## Sản phẩm nổi bật\n${results.map((p) => `- [${p.name}](${origin}/san-pham/${p.slug})`).join('\n')}\n`;
  return c.body(c.env.APP_ENV === 'production' ? body : '', 200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
});

web.get('/manifest.webmanifest', (c) => c.json({
  name: 'Toyoko Quang Phú', short_name: 'Toyoko', start_url: '/', display: 'standalone', background_color: '#ffffff', theme_color: '#c9131c', lang: 'vi',
  id: '/', scope: '/', description: 'Dụng cụ và máy công cụ Toyoko chính hãng, giao hàng toàn quốc',
  icons: [{ src: '/assets/logo.png', sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: '/assets/logo-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }],
}, 200, { 'Cache-Control': 'public, max-age=86400' }));

export function notFoundPage(c: Context<AppEnv>) {
  return render(c, { title: 'Không tìm thấy trang | Toyoko Quang Phú', canonical: new URL(c.req.url).pathname, noindex: true },
    <SimplePage title="Không tìm thấy trang"><div class="empty"><p>Trang bạn tìm không tồn tại hoặc đã được chuyển.</p><a class="btn btn-primary" href="/san-pham">Xem tất cả sản phẩm</a></div></SimplePage>, { status: 404 });
}

/** Trang lỗi hệ thống. Nếu cả đầu trang cũng không dựng được (mất cơ sở dữ liệu) thì trả trang tối giản. */
export async function faultPage(c: Context<AppEnv>, code: string) {
  const url = new URL(c.req.url);
  const body = (phone: string) => (
    <div class="wrap sec page">
      <div class="fault">
        <span class="fault-mark" aria-hidden="true">!</span>
        <h1>Trang đang gặp sự cố</h1>
        <p>Lỗi từ phía chúng tôi, không phải do anh chị. Giỏ hàng vẫn được giữ nguyên. Vui lòng thử lại sau giây lát.</p>
        <div class="acts"><a class="btn btn-primary" href={url.pathname + url.search}>Thử lại</a><a class="btn btn-ghost" href="/">Về trang chủ</a></div>
        <small>Cần gấp? Gọi <a href={telHref(phone)}>{phone}</a> · Mã lỗi <b>{code}</b></small>
      </div>
    </div>
  );
  try {
    const phone = (await getSite(c.env.DB)).footer?.phone || DEFAULT_PHONE;
    return await render(c, { title: 'Trang đang gặp sự cố | Toyoko Quang Phú', canonical: url.pathname, noindex: true }, body(phone), { status: 500 });
  } catch (e) {
    console.error('Error page fallback', code, e);
    c.header('Cache-Control', 'no-store');
    return c.html(<>{raw('<!DOCTYPE html>')}<html lang="vi"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>Trang đang gặp sự cố</title><link rel="stylesheet" href="/assets/app.css?v=30" /></head><body>{body(DEFAULT_PHONE)}</body></html></>, 500);
  }
}
