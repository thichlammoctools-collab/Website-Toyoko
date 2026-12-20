import { Hono } from 'hono';
import { productListQuerySchema } from '@toyoko/shared';
import type { AppEnv } from '../env';
import { notFound } from '../lib/errors';

interface CategoryRow { id: string; slug: string; name: string; parent_id: string | null; sort_order: number; image_key: string | null }
interface ProductListRow {
  id: string; slug: string; name: string; brand: string; category_slug: string | null; short_description: string | null;
  price_min: number; price_compare: number | null; image_key: string | null; available: number; allow_backorder: number; created_at: number;
}

const PUBLIC_CACHE = 'public, max-age=30, s-maxage=120, stale-while-revalidate=300';

export const catalog = new Hono<AppEnv>()
  .get('/categories', async (c) => {
    const { results } = await c.env.DB.prepare(
      'SELECT id, slug, name, parent_id, sort_order, image_key FROM categories WHERE is_visible = 1 ORDER BY sort_order, name',
    ).all<CategoryRow>();
    c.header('Cache-Control', PUBLIC_CACHE);
    return c.json({ data: results });
  })

  .get('/products', async (c) => {
    const q = productListQuerySchema.parse(c.req.query());
    const where: string[] = ["p.status = 'active'"];
    const params: unknown[] = [];
    if (q.category) { where.push('cat.slug = ?'); params.push(q.category); }
    if (q.brand) { where.push('p.brand = ?'); params.push(q.brand); }
    if (q.q) { where.push('(p.name LIKE ? OR EXISTS (SELECT 1 FROM product_variants sv WHERE sv.product_id = p.id AND sv.sku LIKE ?))'); params.push(`%${q.q}%`, `%${q.q}%`); }
    const having: string[] = [];
    if (q.minPrice != null) { having.push('price_min >= ?'); params.push(q.minPrice); }
    if (q.maxPrice != null) { having.push('price_min <= ?'); params.push(q.maxPrice); }
    const order = { newest: 'p.created_at DESC', price_asc: 'price_min ASC', price_desc: 'price_min DESC', name: 'p.name ASC' }[q.sort];

    const base = `
      FROM products p
      LEFT JOIN categories cat ON cat.id = p.category_id
      JOIN product_variants v ON v.product_id = p.id AND v.is_active = 1
      LEFT JOIN inventory i ON i.variant_id = v.id
      WHERE ${where.join(' AND ')}
      GROUP BY p.id
      ${having.length ? 'HAVING ' + having.join(' AND ') : ''}`;

    const sql = `
      SELECT p.id, p.slug, p.name, p.brand, cat.slug AS category_slug, p.short_description, p.created_at,
             MIN(v.price_retail) AS price_min, MAX(v.price_compare) AS price_compare,
             COALESCE(SUM(i.on_hand - i.reserved), 0) AS available, MAX(v.allow_backorder) AS allow_backorder,
             (SELECT r2_key FROM product_images im WHERE im.product_id = p.id ORDER BY sort_order LIMIT 1) AS image_key
      ${base}
      ORDER BY ${order}
      LIMIT ? OFFSET ?`;
    const countSql = `SELECT COUNT(*) AS n FROM (SELECT p.id, MIN(v.price_retail) AS price_min ${base})`;

    const [list, count] = await c.env.DB.batch([
      c.env.DB.prepare(sql).bind(...params, q.limit, (q.page - 1) * q.limit),
      c.env.DB.prepare(countSql).bind(...params),
    ]);
    const total = (count?.results[0] as { n: number } | undefined)?.n ?? 0;
    c.header('Cache-Control', PUBLIC_CACHE);
    return c.json({
      data: (list?.results as ProductListRow[]).map(({ allow_backorder, ...r }) => ({ ...r, in_stock: r.available > 0 || allow_backorder === 1 })),
      meta: { page: q.page, limit: q.limit, total, pages: Math.ceil(total / q.limit) },
    });
  })

  .get('/products/:slug', async (c) => {
    const slug = c.req.param('slug');
    const product = await c.env.DB.prepare(
      `SELECT p.*, cat.slug AS category_slug, cat.name AS category_name
       FROM products p LEFT JOIN categories cat ON cat.id = p.category_id
       WHERE p.slug = ? AND p.status = 'active'`,
    ).bind(slug).first<Record<string, unknown> & { id: string }>();
    if (!product) throw notFound('Không tìm thấy sản phẩm');

    const [variants, specs, images, faqs] = await c.env.DB.batch([
      c.env.DB.prepare(
        `SELECT v.id, v.sku, v.name, v.unit, v.price_retail, v.price_compare, v.weight_g, v.allow_backorder,
                COALESCE(SUM(i.on_hand - i.reserved), 0) AS available
         FROM product_variants v LEFT JOIN inventory i ON i.variant_id = v.id
         WHERE v.product_id = ? AND v.is_active = 1 GROUP BY v.id ORDER BY v.sort_order`,
      ).bind(product.id),
      c.env.DB.prepare('SELECT name, value FROM product_specs WHERE product_id = ? ORDER BY sort_order').bind(product.id),
      c.env.DB.prepare('SELECT r2_key, alt, width, height FROM product_images WHERE product_id = ? ORDER BY sort_order').bind(product.id),
      c.env.DB.prepare('SELECT question, answer FROM product_faqs WHERE product_id = ? ORDER BY sort_order').bind(product.id),
    ]);
    const { legacy_id: _legacy, ...publicProduct } = product;
    c.header('Cache-Control', PUBLIC_CACHE);
    return c.json({
      data: { ...publicProduct, variants: variants?.results, specs: specs?.results, images: images?.results, faqs: faqs?.results },
    });
  });
