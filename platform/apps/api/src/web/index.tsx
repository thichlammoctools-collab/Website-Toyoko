import { Hono, type Context } from 'hono';
import type { Child } from 'hono/jsx';
import { productListQuerySchema } from '@toyoko/shared';
import type { AppEnv } from '../env';
import { findRedirect, getProduct, getSite, listCategories, listProducts } from '../data/catalog';
import { runningPromotions } from '../data/promotions';
import { dayMonth, PromoStrip } from './promo';
import { Layout, type Seo } from './layout';
import { PROVINCES } from '@toyoko/shared';
import { CartPage, CheckoutPage, TrackPage, AccountPage, WarrantyPage, faqJsonLd, HomePage, ListingPage, ProductPage, SimplePage } from './pages';
import { breadcrumbLd } from './components';
import { legacyImage, mediaUrl, telHref, zaloHref, DEFAULT_PHONE } from './format';
import { raw } from 'hono/html';
import { buildProductDescription, buildProductTitle, cleanText, itemListJsonLd, productJsonLd, truncateSeo, websiteJsonLd, xmlEsc } from './seo';

const HTML_CACHE = 'public, max-age=0, s-maxage=60, stale-while-revalidate=300';

const LEGACY: Record<string, string> = {
  '/index.html': '/', '/products.html': '/san-pham', '/product.html': '/san-pham', '/contact.html': '/lien-he',
  '/blog.html': '/tin-tuc', '/post.html': '/tin-tuc',
};

async function render(c: Context<AppEnv>, seo: Seo, body: Child, opts: { status?: 200 | 404; q?: string; private?: boolean } = {}) {
  const [site, categories, promos] = await Promise.all([getSite(c.env.DB), listCategories(c.env.DB), runningPromotions(c.env.DB)]);
  if (promos.length && !['/thanh-toan', '/khuyen-mai'].includes(seo.canonical)) body = <><PromoStrip promos={promos} />{body}</>;
  const origin = new URL(c.req.url).origin;
  if (c.env.APP_ENV !== 'production') seo = { ...seo, noindex: true };
  c.header('Cache-Control', opts.status === 404 || opts.private ? 'no-store' : HTML_CACHE);
  if (seo.noindex) c.header('X-Robots-Tag', 'noindex');
  return c.html(
    <Layout seo={seo} site={site} categories={categories} origin={origin} q={opts.q}>{body}</Layout>,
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
  const [site, { data: newest }] = await Promise.all([
    getSite(c.env.DB),
    listProducts(c.env.DB, productListQuerySchema.parse({ limit: 12 })),
  ]);
  const categories = await listCategories(c.env.DB);
  const origin = new URL(c.req.url).origin;
  return render(c, {
    title: 'Toyoko Quang Phú – Máy khoan, máy mài, máy cầm tay chính hãng',
    description: site.hero?.description || 'Máy khoan pin, máy bắt vít, máy mài, máy cắt Toyoko chính hãng. Giao hàng toàn quốc, bảo hành điện tử.',
    canonical: '/', image: legacyImage(site.hero?.image),
    jsonLd: [websiteJsonLd(origin)],
  }, <HomePage site={site} categories={categories} newest={newest} />);
});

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
  }, <ListingPage title={opts.title} intro={opts.intro} crumbs={opts.crumbs} products={data} page={q.page} pages={pages} total={total} sort={q.sort} base={base} />, { q: opts.q });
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
    jsonLd: [productJsonLd(origin, p, undefined, sku), breadcrumbLd(origin, crumbs), faqJsonLd(p.faqs)].filter(Boolean) as object[],
  }, <ProductPage p={p} related={rel.filter((r) => r.id !== p.id).slice(0, 8)} site={site} sku={sku} />);
});

web.get('/gio-hang', (c) => render(c, { title: 'Giỏ hàng | Toyoko Quang Phú', canonical: '/gio-hang', noindex: true }, <CartPage />));

web.get('/thanh-toan', (c) => render(c, { title: 'Thanh toán | Toyoko Quang Phú', canonical: '/thanh-toan', noindex: true }, <CheckoutPage provinces={PROVINCES.map((p) => ({ code: p.code, name: p.name }))} />, { private: true }));
web.get('/tra-cuu-don', (c) => render(c, { title: 'Tra cứu đơn hàng | Toyoko Quang Phú', canonical: '/tra-cuu-don', noindex: true }, <TrackPage code={(c.req.query('code') ?? '').slice(0, 20)} />, { private: true }));
web.get('/tai-khoan', (c) => render(c, { title: 'Tài khoản | Toyoko Quang Phú', canonical: '/tai-khoan', noindex: true }, <AccountPage />, { private: true }));
web.get('/bao-hanh', (c) => render(c, { title: 'Bảo hành điện tử | Toyoko Quang Phú', canonical: '/bao-hanh', description: 'Tra cứu thời hạn bảo hành và gửi yêu cầu bảo hành sản phẩm Toyoko.' }, <WarrantyPage />, { private: true }));
web.get('/don-hang/:code', (c) => c.redirect(`/tra-cuu-don?code=${encodeURIComponent(c.req.param('code').slice(0, 20))}`, 302));

web.get('/lien-he', async (c) => {
  const site = await getSite(c.env.DB);
  const phone = site.footer?.phone || DEFAULT_PHONE;
  return render(c, { title: 'Liên hệ | Toyoko Quang Phú', canonical: '/lien-he', description: 'Liên hệ Toyoko Quang Phú: hotline, Zalo, email, địa chỉ trụ sở và kho, giờ làm việc.' },
    <SimplePage title="Liên hệ">
      <p class="muted">Cần tư vấn sản phẩm, đặt hàng hoặc hỗ trợ bảo hành, anh chị liên hệ Toyoko Quang Phú theo thông tin dưới đây.</p>
      <ul class="contact">
        <li>Hotline: <a href={telHref(phone)}>{phone}</a></li>
        <li>Zalo: <a href={zaloHref(phone)} target="_blank" rel="noopener">Nhắn Zalo {phone}</a></li>
        {site.footer?.email && <li>Email: <a href={`mailto:${site.footer.email}`}>{site.footer.email}</a></li>}
        {site.footer?.address && <li>Địa chỉ: {raw(site.footer.address)}</li>}
        {site.footer?.hours && <li>Giờ làm việc: {site.footer.hours}</li>}
      </ul>
      <p><a href="/tra-cuu-don">Tra cứu đơn hàng</a> · <a href="/bao-hanh">Bảo hành điện tử</a></p>
    </SimplePage>);
});

const COMING: Record<string, string> = {
  '/tin-tuc': 'Tin tức', '/chinh-sach/doi-tra': 'Chính sách đổi trả', '/chinh-sach/van-chuyen': 'Chính sách vận chuyển',
};
for (const [path, title] of Object.entries(COMING)) {
  web.get(path, (c) => render(c, { title: `${title} | Toyoko Quang Phú`, canonical: path, noindex: true },
    <SimplePage title={title}><p class="muted">Trang này đang được hoàn thiện. Vui lòng gọi hotline hoặc nhắn Zalo để được hỗ trợ ngay.</p></SimplePage>));
}

web.get('/robots.txt', (c) => {
  const origin = new URL(c.req.url).origin;
  const body = c.env.APP_ENV === 'production'
    ? `User-agent: *\nDisallow: /quan-tri\nDisallow: /gio-hang\nDisallow: /thanh-toan\nDisallow: /tai-khoan\nDisallow: /tim-kiem\nDisallow: /api/\nSitemap: ${origin}/sitemap.xml\n`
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
    { loc: '/lien-he' },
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
  name: 'Toyoko Quang Phú', short_name: 'Toyoko', start_url: '/', display: 'standalone', background_color: '#ffffff', theme_color: '#d70000', lang: 'vi',
  id: '/', scope: '/', description: 'Dụng cụ và máy công cụ Toyoko chính hãng, giao hàng toàn quốc',
  icons: [{ src: '/assets/logo.png', sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: '/assets/logo-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }],
}, 200, { 'Cache-Control': 'public, max-age=86400' }));

export function notFoundPage(c: Context<AppEnv>) {
  return render(c, { title: 'Không tìm thấy trang | Toyoko Quang Phú', canonical: new URL(c.req.url).pathname, noindex: true },
    <SimplePage title="Không tìm thấy trang"><p>Trang bạn tìm không tồn tại hoặc đã được chuyển. <a href="/san-pham">Xem tất cả sản phẩm</a>.</p></SimplePage>, { status: 404 });
}
