/** Tệp cho máy tìm kiếm, trợ lý AI và trình duyệt: robots.txt, sitemap.xml, llms.txt, manifest. */
import { LOGO_192, LOGO_512 } from './brand';
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { listCategories } from '../data/catalog';
import { LIVE, livePostCategories } from '../data/posts';
import { mediaUrl } from './format';
import { postCategoryPath, postPath } from './post-pages';
import { POLICIES, policyPath } from './policy-pages';
import { xmlEsc } from './seo';

export const feeds = new Hono<AppEnv>();

feeds.get('/robots.txt', (c) => {
  const origin = new URL(c.req.url).origin;
  const body = c.env.APP_ENV === 'production'
    ? `User-agent: *\nDisallow: /quan-tri\nDisallow: /gio-hang\nDisallow: /thanh-toan\nDisallow: /dat-truoc\nDisallow: /tai-khoan\nDisallow: /tim-kiem\nDisallow: /api/\nSitemap: ${origin}/sitemap.xml\n`
    : 'User-agent: *\nDisallow: /\n';
  return c.text(body, 200, { 'Cache-Control': 'public, max-age=3600' });
});

feeds.get('/sitemap.xml', async (c) => {
  const origin = new URL(c.req.url).origin;
  const [{ results: prods }, { results: imgs }, { results: catUpdated }, cats, { results: posts }, postCats] = await Promise.all([
    c.env.DB.prepare("SELECT id, slug, name, updated_at FROM products WHERE status = 'active' ORDER BY updated_at DESC").all<{ id: string; slug: string; name: string; updated_at: number }>(),
    c.env.DB.prepare("SELECT im.product_id, im.r2_key, im.alt FROM product_images im JOIN products p ON p.id = im.product_id WHERE p.status = 'active' ORDER BY im.product_id, im.sort_order, im.id").all<{ product_id: string; r2_key: string; alt: string | null }>(),
    c.env.DB.prepare("SELECT category_id, MAX(updated_at) AS updated_at FROM products WHERE status = 'active' AND category_id IS NOT NULL GROUP BY category_id").all<{ category_id: string; updated_at: number }>(),
    listCategories(c.env.DB),
    c.env.DB.prepare(`SELECT p.slug, p.title, p.cover_r2_key, p.cover_alt, MAX(p.updated_at, p.published_at) AS updated_at FROM posts p WHERE ${LIVE} ORDER BY p.published_at DESC`).bind(Date.now()).all<{ slug: string; title: string; cover_r2_key: string | null; cover_alt: string | null; updated_at: number }>(),
    livePostCategories(c.env.DB),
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
    ...POLICIES.map((p) => ({ loc: policyPath(p.slug) })),
    ...cats.filter((x) => (x.product_count ?? 0) > 0).map((x) => ({ loc: `/danh-muc/${x.slug}`, lastmod: catMod.get(x.id) })),
    ...prods.map((p) => ({
      loc: `/san-pham/${p.slug}`,
      lastmod: p.updated_at,
      images: (imgsByProd.get(p.id) ?? []).map((im) => ({ loc: `${origin}${mediaUrl(im.r2_key)}`, title: im.alt || p.name })),
    })),
    ...(posts.length ? [{ loc: '/tin-tuc', lastmod: Math.max(...posts.map((p) => p.updated_at)) }] : []),
    ...postCats.map((x) => ({ loc: postCategoryPath(x.slug), lastmod: x.updated_at })),
    ...posts.map((p) => ({ loc: postPath(p.slug), lastmod: p.updated_at, images: p.cover_r2_key ? [{ loc: `${origin}${mediaUrl(p.cover_r2_key)}`, title: p.cover_alt || p.title }] : [] })),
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
feeds.get('/llms.txt', async (c) => {
  const origin = new URL(c.req.url).origin;
  const { results } = await c.env.DB.prepare("SELECT slug, name FROM products WHERE status = 'active' ORDER BY is_featured DESC, updated_at DESC LIMIT 50").all<{ slug: string; name: string }>();
  const { results: posts } = await c.env.DB.prepare(`SELECT p.slug, p.title FROM posts p WHERE ${LIVE} ORDER BY p.published_at DESC LIMIT 50`).bind(Date.now()).all<{ slug: string; title: string }>();
  const body = `# Toyoko Quang Phú\n\n> Cửa hàng dụng cụ và máy công cụ Toyoko tại Việt Nam: bán lẻ, giao hàng toàn quốc, thanh toán khi nhận hàng hoặc chuyển khoản, bảo hành điện tử.\n\n## Trang chính\n- [Sản phẩm](${origin}/san-pham)\n- [Tra cứu đơn hàng](${origin}/tra-cuu-don)\n- [Bảo hành](${origin}/bao-hanh)\n- [Liên hệ](${origin}/lien-he)\n${POLICIES.map((p) => `- [${p.title}](${origin}${policyPath(p.slug)})`).join('\n')}\n\n## Sản phẩm nổi bật\n${results.map((p) => `- [${p.name}](${origin}/san-pham/${p.slug})`).join('\n')}\n${posts.length ? `\n## Bài viết\n${posts.map((p) => `- [${p.title}](${origin}${postPath(p.slug)})`).join('\n')}\n` : ''}`;
  return c.body(c.env.APP_ENV === 'production' ? body : '', 200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
});

feeds.get('/manifest.webmanifest', (c) => c.json({
  name: 'Toyoko Quang Phú', short_name: 'Toyoko', start_url: '/', display: 'standalone', background_color: '#ffffff', theme_color: '#c9131c', lang: 'vi',
  id: '/', scope: '/', description: 'Dụng cụ và máy công cụ Toyoko chính hãng, giao hàng toàn quốc',
  icons: [{ src: LOGO_192, sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: LOGO_512, sizes: '512x512', type: 'image/png', purpose: 'any' }],
}, 200, { 'Cache-Control': 'public, max-age=86400' }));
