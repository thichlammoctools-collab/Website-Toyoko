import { Hono, type Context } from 'hono';
import type { Child } from 'hono/jsx';
import { productListQuerySchema } from '@toyoko/shared';
import type { AppEnv } from '../env';
import { findRedirect, getProduct, getSite, listCategories, listProducts } from '../data/catalog';
import { Layout, type Seo } from './layout';
import { PROVINCES } from '@toyoko/shared';
import { CartPage, CheckoutPage, TrackPage, AccountPage, WarrantyPage, faqJsonLd, HomePage, ListingPage, ProductPage, productJsonLd, SimplePage } from './pages';
import { breadcrumbLd } from './components';
import { legacyImage, mediaUrl } from './format';

const HTML_CACHE = 'public, max-age=0, s-maxage=60, stale-while-revalidate=300';

const LEGACY: Record<string, string> = {
  '/index.html': '/', '/products.html': '/san-pham', '/product.html': '/san-pham', '/contact.html': '/lien-he',
  '/blog.html': '/tin-tuc', '/post.html': '/tin-tuc',
};

async function render(c: Context<AppEnv>, seo: Seo, body: Child, opts: { status?: 200 | 404; q?: string; private?: boolean } = {}) {
  const [site, categories] = await Promise.all([getSite(c.env.DB), listCategories(c.env.DB)]);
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
  return render(c, {
    title: 'Toyoko Quang Phú – Máy khoan, máy mài, máy cầm tay chính hãng',
    description: site.hero?.description || 'Máy khoan pin, máy bắt vít, máy mài, máy cắt Toyoko chính hãng. Giao hàng toàn quốc, bảo hành điện tử.',
    canonical: '/', image: legacyImage(site.hero?.image),
  }, <HomePage site={site} categories={categories} newest={newest} />);
});

async function listing(c: Context<AppEnv>, opts: { path: string; title: string; category?: string; q?: string; crumbs: { name: string; href?: string }[]; seoTitle: string; description: string; noindex?: boolean }) {
  const parsed = productListQuerySchema.safeParse({ ...c.req.query(), category: opts.category, q: opts.q, limit: 24 });
  const q = parsed.success ? parsed.data : productListQuerySchema.parse({ category: opts.category, q: opts.q, limit: 24 });
  const { data, total } = await listProducts(c.env.DB, q);
  const pages = Math.max(1, Math.ceil(total / q.limit));
  const base = listingUrl(opts.path, { q: opts.q, sort: q.sort, page: q.page });
  return render(c, {
    title: q.page > 1 ? `${opts.seoTitle} – Trang ${q.page}` : opts.seoTitle,
    description: opts.description, canonical: base({}), noindex: opts.noindex || q.sort !== 'newest',
    jsonLd: [breadcrumbLd(new URL(c.req.url).origin, opts.crumbs)],
  }, <ListingPage title={opts.title} crumbs={opts.crumbs} products={data} page={q.page} pages={pages} total={total} sort={q.sort} base={base} />, { q: opts.q });
}

web.get('/san-pham', (c) => listing(c, {
  path: '/san-pham', title: 'Tất cả sản phẩm', crumbs: [{ name: 'Trang chủ', href: '/' }, { name: 'Sản phẩm' }],
  seoTitle: 'Sản phẩm Toyoko chính hãng | Toyoko Quang Phú', description: 'Danh sách máy cầm tay Toyoko: máy khoan, máy bắt vít, máy siết bu lông, máy mài, máy cắt, pin sạc.',
}));

web.get('/danh-muc/:slug', async (c) => {
  const slug = c.req.param('slug');
  const cat = (await listCategories(c.env.DB)).find((x) => x.slug === slug);
  if (!cat) return notFoundPage(c);
  return listing(c, {
    path: `/danh-muc/${slug}`, title: cat.name, category: slug,
    crumbs: [{ name: 'Trang chủ', href: '/' }, { name: 'Sản phẩm', href: '/san-pham' }, { name: cat.name }],
    seoTitle: `${cat.name} Toyoko chính hãng, giá tốt | Toyoko Quang Phú`,
    description: `${cat.name} Toyoko chính hãng: giá niêm yết, thông số kỹ thuật, giao hàng toàn quốc, bảo hành điện tử.`,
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
  const p = await getProduct(c.env.DB, c.req.param('slug'));
  if (!p) return notFoundPage(c);
  const [site, { data: rel }] = await Promise.all([
    getSite(c.env.DB),
    p.category_slug ? listProducts(c.env.DB, productListQuerySchema.parse({ category: p.category_slug, limit: 9 })) : Promise.resolve({ data: [] }),
  ]);
  const origin = new URL(c.req.url).origin;
  const crumbs = [{ name: 'Trang chủ', href: '/' }, ...(p.category_slug ? [{ name: p.category_name ?? '', href: `/danh-muc/${p.category_slug}` }] : []), { name: p.name }];
  const specsText = p.specs.slice(0, 4).map((s) => `${s.name} ${s.value}`).join(', ');
  const sku = c.req.query('sku');
  return render(c, {
    title: p.meta_title || `${p.name} | Toyoko Quang Phú`,
    description: p.meta_description || p.short_description || `${p.name} chính hãng. ${specsText}. Giao hàng toàn quốc, bảo hành ${p.warranty_months} tháng.`.slice(0, 300),
    canonical: `/san-pham/${p.slug}`, image: p.images[0] ? mediaUrl(p.images[0].r2_key) : undefined,
    jsonLd: [productJsonLd(origin, p, sku), breadcrumbLd(origin, crumbs), faqJsonLd(p.faqs)].filter(Boolean) as object[],
  }, <ProductPage p={p} related={rel.filter((r) => r.id !== p.id).slice(0, 8)} site={site} sku={sku} />);
});

web.get('/gio-hang', (c) => render(c, { title: 'Giỏ hàng | Toyoko Quang Phú', canonical: '/gio-hang', noindex: true }, <CartPage />));

web.get('/thanh-toan', (c) => render(c, { title: 'Thanh toán | Toyoko Quang Phú', canonical: '/thanh-toan', noindex: true }, <CheckoutPage provinces={PROVINCES.map((p) => ({ code: p.code, name: p.name }))} />, { private: true }));
web.get('/tra-cuu-don', (c) => render(c, { title: 'Tra cứu đơn hàng | Toyoko Quang Phú', canonical: '/tra-cuu-don', noindex: true }, <TrackPage code={(c.req.query('code') ?? '').slice(0, 20)} />, { private: true }));
web.get('/tai-khoan', (c) => render(c, { title: 'Tài khoản | Toyoko Quang Phú', canonical: '/tai-khoan', noindex: true }, <AccountPage />, { private: true }));
web.get('/bao-hanh', (c) => render(c, { title: 'Bảo hành điện tử | Toyoko Quang Phú', canonical: '/bao-hanh', description: 'Tra cứu thời hạn bảo hành và gửi yêu cầu bảo hành sản phẩm Toyoko.' }, <WarrantyPage />, { private: true }));
web.get('/don-hang/:code', (c) => c.redirect(`/tra-cuu-don?code=${encodeURIComponent(c.req.param('code').slice(0, 20))}`, 302));

const COMING: Record<string, string> = {
  '/tin-tuc': 'Tin tức', '/lien-he': 'Liên hệ', '/chinh-sach/doi-tra': 'Chính sách đổi trả', '/chinh-sach/van-chuyen': 'Chính sách vận chuyển',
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
  const [{ results: prods }, cats] = await Promise.all([
    c.env.DB.prepare("SELECT slug, updated_at FROM products WHERE status = 'active' ORDER BY updated_at DESC").all<{ slug: string; updated_at: number }>(),
    listCategories(c.env.DB),
  ]);
  const urls = [
    { loc: '/', lastmod: undefined as number | undefined }, { loc: '/san-pham', lastmod: undefined },
    ...cats.filter((x) => (x.product_count ?? 0) > 0).map((x) => ({ loc: `/danh-muc/${x.slug}`, lastmod: undefined })),
    ...prods.map((p) => ({ loc: `/san-pham/${p.slug}`, lastmod: p.updated_at })),
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${origin}${u.loc}</loc>${u.lastmod ? `<lastmod>${new Date(u.lastmod).toISOString().slice(0, 10)}</lastmod>` : ''}</url>`)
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
