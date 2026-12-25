import { Hono, type Context } from 'hono';
import { productListQuerySchema } from '@toyoko/shared';
import type { AppEnv } from '../env';
import { submitDealerApplication } from '../data/dealer-applications';
import { listWarrantySkus } from '../data/admin-extra';
import { submitWarrantyRequest } from '../data/warranty-requests';
import { accountFromToken } from '../data/accounts';
import { ApiError } from '../lib/errors';
import { clientIp, rateLimit } from '../lib/ratelimit';
import { findRedirect, getProduct, getSite, listCategories, listCategoryCovers, listProducts, popularProducts, type Category, type ProductCard } from '../data/catalog';
import { runningPromotions } from '../data/promotions';
import { dayMonth } from './promo';
import { PROVINCES } from '@toyoko/shared';
import { getShopSettings } from '../data/shop-config';
import { CartPage, CheckoutPage, TrackPage } from './checkout-pages';
import { ACCOUNT_VIEWS, AccountPage } from './account-page';
import { WarrantyActivatePage, WarrantyPage } from './warranty-pages';
import { faqJsonLd, SimplePage } from './pages';
import { HomePage } from './home-page';
import { ListingPage, ProductPage } from './product-pages';
import { POLICIES, PolicyPage, policyPath, WarrantyPolicy, type PolicyData } from './policy-pages';
import { getStorefront } from '../data/storefront-config';
import { breadcrumbLd } from './components';
import { preorderRoutes } from './preorder-routes';
import { feeds } from './feeds';
import { legacyImage, mediaUrl, telHref, zaloHref, DEFAULT_PHONE } from './format';
import { raw } from 'hono/html';
import { buildProductDescription, buildProductTitle, cleanText, itemListJsonLd, productJsonLd, truncateSeo, websiteJsonLd } from './seo';
import { render } from './render';
import { notFoundPage } from './error-pages';

const LEGACY: Record<string, string> = {
  '/index.html': '/', '/products.html': '/san-pham', '/product.html': '/san-pham', '/contact.html': '/lien-he',
  '/blog.html': '/tin-tuc', '/post.html': '/tin-tuc',
};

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
  }, <ProductPage p={p} related={rel.filter((r) => r.id !== p.id).slice(0, 4)} site={site} sku={sku} />);
});

web.route('/', preorderRoutes);

const policyData = async (c: Context<AppEnv>): Promise<PolicyData> => {
  const [site, settings, { company }] = await Promise.all([getSite(c.env.DB), getShopSettings(c.env.DB), getStorefront(c.env.DB)]);
  return { site, settings, company };
};
const phoneFor = async (c: Context<AppEnv>) => (await getSite(c.env.DB)).footer?.phone || DEFAULT_PHONE;

web.get('/gio-hang', async (c) => render(c, { title: 'Giỏ hàng | Toyoko Quang Phú', canonical: '/gio-hang', noindex: true }, <CartPage phone={await phoneFor(c)} />));

web.get('/thanh-toan', async (c) => render(c, { title: 'Thanh toán | Toyoko Quang Phú', canonical: '/thanh-toan', noindex: true }, <CheckoutPage phone={await phoneFor(c)} provinces={PROVINCES.map((p) => ({ code: p.code, name: p.name }))} settings={await getShopSettings(c.env.DB)} />, { private: true }));
web.get('/tra-cuu-don', (c) => render(c, { title: 'Tra cứu đơn hàng | Toyoko Quang Phú', canonical: '/tra-cuu-don', noindex: true }, <TrackPage code={(c.req.query('code') ?? '').slice(0, 20)} />, { private: true }));
// Dữ liệu do account.js tải bằng phiên đăng nhập của khách, trang chỉ có khung.
for (const v of ACCOUNT_VIEWS) web.get(v.path, (c) => render(c, { title: `${v.label} | Tài khoản Toyoko Quang Phú`, canonical: v.path, noindex: true }, <AccountPage view={v.key} provinces={PROVINCES} />, { private: true }));
web.get('/tai-khoan/don-hang/:code', (c) => render(c, { title: 'Chi tiết đơn hàng | Tài khoản Toyoko Quang Phú', canonical: '/tai-khoan', noindex: true }, <AccountPage view="orders" code={c.req.param('code').slice(0, 20)} provinces={PROVINCES} />, { private: true }));
web.get('/bao-hanh', async (c) => render(c, { title: 'Bảo hành điện tử | Toyoko Quang Phú', canonical: '/bao-hanh', description: 'Tra cứu thời hạn, gửi yêu cầu và xem chính sách bảo hành sản phẩm Toyoko: điều kiện, thời gian xử lý, nơi tiếp nhận.' }, <WarrantyPage policy={<WarrantyPolicy d={await policyData(c)} />} />, { private: true }));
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

/** Hồ sơ Google Maps của công ty (kho 234 Bình Thới), nhận diện bằng mã địa điểm nên không lệ thuộc tên tìm kiếm. */
const MAP_LINK = 'https://www.google.com/maps?cid=7720636317936490038&hl=vi';
const MAP_EMBED = `${MAP_LINK}&z=16&output=embed`;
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
      <section class="box map">
        <h2>Bản đồ tới kho Quang Phú</h2>
        <iframe src={MAP_EMBED} title="Bản đồ Google tới Công ty TNHH Phát triển Quang Phú, 234 Bình Thới, TP.HCM" loading="lazy" allowfullscreen referrerpolicy="no-referrer-when-downgrade"></iframe>
        <a class="btn btn-ghost" href={MAP_LINK} target="_blank" rel="noopener">Chỉ đường bằng Google Maps</a>
      </section>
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

for (const p of POLICIES) {
  web.get(policyPath(p.slug), async (c) => render(c, {
    title: `${p.title} | Toyoko Quang Phú`, canonical: policyPath(p.slug), description: p.description,
    jsonLd: [breadcrumbLd(new URL(c.req.url).origin, [{ name: 'Trang chủ', href: '/' }, { name: p.title }])],
  }, <PolicyPage p={p} d={await policyData(c)} />));
}

web.get('/tin-tuc', (c) => render(c, { title: 'Tin tức | Toyoko Quang Phú', canonical: '/tin-tuc', noindex: true },
  <SimplePage title="Tin tức"><p class="empty">Trang này đang được hoàn thiện. Vui lòng gọi hotline hoặc nhắn Zalo để được hỗ trợ ngay.</p></SimplePage>));

web.route('/', feeds);
