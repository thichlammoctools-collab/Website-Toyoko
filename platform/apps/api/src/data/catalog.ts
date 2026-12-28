import type { ProductListQuery } from '@toyoko/shared';
import { productListQuerySchema } from '@toyoko/shared';
import { type ProductVideo, videosQuery } from './product-videos';
import { promotionsByIds, saleSql } from './promotions';
import { specsQuery } from './product-specs';
import { availableSql, backorderSql, stockStateSql, type StockState } from './stock-status';

export interface Category { id: string; slug: string; name: string; parent_id: string | null; sort_order: number; description?: string | null; meta_title?: string | null; meta_description?: string | null; image_key: string | null; product_count?: number }
export interface ProductCard {
  id: string; slug: string; name: string; brand: string; category_slug: string | null; category_name: string | null;
  short_description: string | null; price_min: number; price_compare: number | null; image_key: string | null;
  available: number; in_stock: boolean; allow_backorder: number; created_at: number;
  /** Phiên bản rẻ nhất còn bán, để nút thêm giỏ nhanh trên thẻ sản phẩm dùng đúng giá price_min. */
  variant_id: string | null; variant_sku: string | null;
}
export interface Variant { id: string; sku: string; barcode: string | null; name: string | null; unit: string; price_retail: number; price_compare: number | null; weight_g: number; available: number;
  /** 1: nhận đơn không giới hạn theo tồn kho (backorderSql), không phải cột cùng tên trong bảng. */
  allow_backorder: number; stock_state: StockState;
  /** Chương trình khuyến mãi đang áp dụng: price_retail đã là giá sau giảm, price_compare là giá trước giảm. */
  promotion: { name: string; ends_at: number | null } | null }
export interface ProductDetail extends Record<string, unknown> {
  id: string; slug: string; name: string; brand: string; category_slug: string | null; category_name: string | null;
  short_description: string | null; description_html: string | null; warranty_months: number;
  meta_title: string | null; meta_description: string | null; updated_at: number;
  variants: Variant[]; specs: { name: string; value: string }[]; images: { r2_key: string; alt: string | null }[]; faqs: { question: string; answer: string }[]; videos: ProductVideo[];
}

export async function listCategories(db: D1Database): Promise<Category[]> {
  const { results } = await db.prepare(
    `SELECT c.id, c.slug, c.name, c.parent_id, c.sort_order, c.description, c.meta_title, c.meta_description, c.image_key,
            (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.status = 'active') AS product_count
     FROM categories c WHERE c.is_visible = 1 ORDER BY c.sort_order, c.name`,
  ).all<Category>();
  return results;
}

export interface CategoryCover { r2_key: string; name: string }

/** Ảnh đại diện danh mục khi admin chưa đặt ảnh riêng: ảnh chính của sản phẩm mới nhất còn bán, kèm tên sản phẩm đó để làm alt. */
export async function listCategoryCovers(db: D1Database): Promise<Record<string, CategoryCover>> {
  const { results } = await db.prepare(
    `SELECT category_id, r2_key, name FROM (
       SELECT p.category_id, p.name, im.r2_key, ROW_NUMBER() OVER (PARTITION BY p.category_id ORDER BY p.created_at DESC, im.sort_order) AS rn
       FROM products p JOIN product_images im ON im.product_id = p.id
       WHERE p.status = 'active' AND p.category_id IS NOT NULL
     ) WHERE rn = 1`,
  ).all<CategoryCover & { category_id: string }>();
  return Object.fromEntries(results.map((r) => [r.category_id, { r2_key: r.r2_key, name: r.name }]));
}

/** Giá gạch: ưu tiên giá gạch đã nhập, nếu không có thì dùng giá trước khuyến mãi. */
const compareAt = (compare: number | null, before: number, now: number) => (now < before ? Math.max(compare ?? 0, before) : compare);

/** Giá trên website là giá khách lẻ, đã trừ chương trình khuyến mãi đang chạy. */
const retailSale = (v: string, productId: string, categoryId: string, now: number) => saleSql({ price: `${v}.price_retail`, productId, categoryId, now, type: 'retail' });

export async function listProducts(db: D1Database, q: ProductListQuery, opts: { onSale?: boolean; ids?: string[] } = {}, now = Date.now()): Promise<{ data: ProductCard[]; total: number }> {
  const where: string[] = ["p.status = 'active'"];
  const params: unknown[] = [];
  if (opts.ids) { where.push(`p.id IN (${opts.ids.map(() => '?').join(',')})`); params.push(...opts.ids); }
  if (q.category) { where.push('cat.slug = ?'); params.push(q.category); }
  if (q.brand) { where.push('p.brand = ?'); params.push(q.brand); }
  if (q.q) {
    // Tìm không dấu: slug sản phẩm đã bỏ dấu, nên khớp từng từ đã chuẩn hoá vào slug
    // (khách gõ "may khoan" vẫn ra "Máy khoan"), đồng thời giữ khớp tên gốc và SKU.
    const plain = q.q.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
    const tokens = plain.split(/[^a-z0-9]+/).filter(Boolean).slice(0, 6);
    const like = `%${q.q.replace(/[\u0300-\u036f]/g, '')}%`;
    const slugConds = tokens.map(() => 'p.slug LIKE ?').join(' AND ');
    where.push(`(p.name LIKE ? OR EXISTS (SELECT 1 FROM product_variants sv WHERE sv.product_id = p.id AND sv.sku LIKE ?)${slugConds ? ` OR (${slugConds})` : ''})`);
    params.push(like, like, ...tokens.map((t) => `%${t}%`));
  }
  const having: string[] = [];
  const sale = `(v.price_retail - ${retailSale('v', 'p.id', 'p.category_id', now).off})`;
  const cheapest = `ORDER BY v2.price_retail - ${retailSale('v2', 'p.id', 'p.category_id', now).off} ASC, v2.is_default DESC, v2.sort_order LIMIT 1`;
  if (opts.onSale) having.push('price_min < price_before');
  if (q.minPrice != null) { having.push('price_min >= ?'); params.push(q.minPrice); }
  if (q.maxPrice != null) { having.push('price_min <= ?'); params.push(q.maxPrice); }
  const order = { newest: 'p.created_at DESC', price_asc: '(price_min = 0) ASC, price_min ASC', price_desc: 'price_min DESC', name: 'p.name ASC' }[q.sort];
  const base = `
    FROM products p
    LEFT JOIN categories cat ON cat.id = p.category_id
    JOIN product_variants v ON v.product_id = p.id AND v.is_active = 1
    WHERE ${where.join(' AND ')}
    GROUP BY p.id
    ${having.length ? 'HAVING ' + having.join(' AND ') : ''}`;
  const sql = `
    SELECT p.id, p.slug, p.name, p.brand, cat.slug AS category_slug, cat.name AS category_name, p.short_description, p.created_at,
           MIN(${sale}) AS price_min, MIN(v.price_retail) AS price_before, MAX(v.price_compare) AS price_compare,
           COALESCE(SUM(${availableSql}), 0) AS available, MAX(${backorderSql}) AS allow_backorder, MAX(${stockStateSql} = 'in stock') AS in_stock,
           (SELECT v2.id FROM product_variants v2 WHERE v2.product_id = p.id AND v2.is_active = 1 AND v2.price_retail > 0 ${cheapest}) AS variant_id,
           (SELECT v2.sku FROM product_variants v2 WHERE v2.product_id = p.id AND v2.is_active = 1 AND v2.price_retail > 0 ${cheapest}) AS variant_sku,
           (SELECT r2_key FROM product_images im WHERE im.product_id = p.id ORDER BY sort_order LIMIT 1) AS image_key
    ${base} ORDER BY ${order} LIMIT ? OFFSET ?`;
  const countSql = `SELECT COUNT(*) AS n FROM (SELECT p.id, MIN(${sale}) AS price_min, MIN(v.price_retail) AS price_before ${base})`;
  const [list, count] = await db.batch([
    db.prepare(sql).bind(...params, q.limit, (q.page - 1) * q.limit),
    db.prepare(countSql).bind(...params),
  ]);
  const rows = (list?.results ?? []) as (Omit<ProductCard, 'in_stock'> & { price_before: number; in_stock: number })[];
  return {
    data: rows.map(({ price_before, ...r }) => ({ ...r, price_compare: compareAt(r.price_compare, price_before, r.price_min), in_stock: r.in_stock === 1 })),
    total: (count?.results[0] as { n: number } | undefined)?.n ?? 0,
  };
}

export async function getProduct(db: D1Database, slug: string, now = Date.now()): Promise<ProductDetail | null> {
  const product = await db.prepare(
    `SELECT p.*, cat.slug AS category_slug, cat.name AS category_name
     FROM products p LEFT JOIN categories cat ON cat.id = p.category_id
     WHERE p.slug = ? AND p.status = 'active'`,
  ).bind(slug).first<ProductDetail>();
  if (!product) return null;
  const sale = retailSale('v', 'v.product_id', '(SELECT category_id FROM products WHERE id = v.product_id)', now);
  const [variants, specs, images, faqs, videos] = await db.batch([
    db.prepare(
      `SELECT v.id, v.sku, v.barcode, v.name, v.unit, v.price_retail, v.price_compare, v.weight_g, ${backorderSql} AS allow_backorder, ${stockStateSql} AS stock_state,
              COALESCE(${availableSql}, 0) AS available, ${sale.off} AS sale_off, ${sale.id} AS promotion_id
       FROM product_variants v
       WHERE v.product_id = ? AND v.is_active = 1 ORDER BY v.is_default DESC, v.sort_order`,
    ).bind(product.id),
    specsQuery(db, product.id),
    db.prepare('SELECT r2_key, alt FROM product_images WHERE product_id = ? ORDER BY sort_order').bind(product.id),
    db.prepare('SELECT question, answer FROM product_faqs WHERE product_id = ? ORDER BY sort_order').bind(product.id),
    videosQuery(db, product.id),
  ]);
  delete (product as Record<string, unknown>).legacy_id;
  const rows = (variants?.results ?? []) as (Omit<Variant, 'promotion'> & { sale_off: number; promotion_id: string | null })[];
  const promos = await promotionsByIds(db, rows.map((r) => r.promotion_id));
  return {
    ...product,
    variants: rows.map(({ sale_off, promotion_id, ...v }) => {
      const pr = promotion_id ? promos.get(promotion_id) : undefined;
      const price = v.price_retail - sale_off;
      return { ...v, price_retail: price, price_compare: compareAt(v.price_compare, v.price_retail, price), promotion: pr ? { name: pr.name, ends_at: pr.ends_at } : null };
    }),
    specs: (specs?.results ?? []) as ProductDetail['specs'],
    images: (images?.results ?? []) as ProductDetail['images'],
    faqs: (faqs?.results ?? []) as ProductDetail['faqs'],
    videos: (videos?.results ?? []) as ProductDetail['videos'],
  };
}

export async function getSite(db: D1Database): Promise<SiteConfig> {
  const row = await db.prepare("SELECT value FROM settings WHERE key = 'site'").first<{ value: string }>();
  return row ? (JSON.parse(row.value) as SiteConfig) : {};
}

export async function findRedirect(db: D1Database, path: string) {
  return db.prepare('SELECT to_path, status_code FROM redirects WHERE from_path = ?').bind(path).first<{ to_path: string; status_code: 301 | 302 }>();
}

export interface SiteConfig {
  hero?: { badge?: string; titlePrefix?: string; titleRest?: string; description?: string; image?: string; imageAlt?: string };
  about?: { title?: string; description1?: string; description2?: string; image?: string; imageAlt?: string };
  why?: { title?: string; cards?: { icon: string; title: string; description: string }[] };
  footer?: { desc?: string; phone?: string; email?: string; address?: string; hours?: string; copyright?: string };
}

/** Sản phẩm bán nhiều nhất (không tính đơn huỷ, hoàn). Thiếu thì bù bằng hàng mới. */
export async function popularProducts(db: D1Database, limit: number): Promise<{ popular: ProductCard[]; sold: boolean }> {
  const { results } = await db.prepare(`SELECT v.product_id AS id FROM order_items i
      JOIN orders o ON o.id = i.order_id JOIN product_variants v ON v.id = i.variant_id JOIN products p ON p.id = v.product_id
    WHERE p.status = 'active' AND o.status NOT IN ('cancelled','returning','returned')
    GROUP BY v.product_id ORDER BY SUM(i.quantity) DESC LIMIT ?`).bind(limit).all<{ id: string }>();
  const q = productListQuerySchema.parse({ limit });
  const ids = results.map((r) => r.id);
  const best = ids.length ? (await listProducts(db, q, { ids })).data.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id)) : [];
  if (best.length >= limit) return { popular: best, sold: true };
  const rest = (await listProducts(db, q)).data.filter((p) => !best.some((x) => x.id === p.id));
  return { popular: [...best, ...rest].slice(0, limit), sold: best.length > 0 };
}
