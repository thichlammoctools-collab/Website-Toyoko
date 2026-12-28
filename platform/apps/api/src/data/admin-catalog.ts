import { ApiError, notFound } from '../lib/errors';
import { audit, intIn, likeOf, PAGE } from './admin-form';
import { defaultWarehouse } from './admin-stock';
import { type ProductVideo, videosQuery } from './product-videos';
import { parseSpecs, type ProductSpec, replaceSpecs, specsQuery } from './product-specs';
import { parseStockStatus, type StockStatus } from './stock-status';
import { parseSlug } from './slug';
import { sanitizeDescriptionHtml } from './description-html';

// ───────────── Sản phẩm ─────────────
export interface AdminImage { id: string; r2_key: string; alt: string | null; sort_order: number }
export interface AdminProduct { specs: ProductSpec[]; images: AdminImage[]; videos: ProductVideo[]; id: string; name: string; slug: string; brand: string; category_id: string | null; status: string; is_featured: number; warranty_months: number; short_description: string | null; description_html: string | null; meta_title: string | null; meta_description: string | null; variants: AdminVariant[] }
export interface AdminVariant { id: string; sku: string; barcode: string | null; name: string | null; price_retail: number; price_dealer: number | null; price_compare: number | null; allow_backorder: number; stock_status: StockStatus; is_active: number }

export const PRODUCT_TABS = ['dang-ban', 'nhap', 'an', 'het-hang'] as const;
export type ProductTab = (typeof PRODUCT_TABS)[number];
export const PRODUCT_SORTS = { '': 'p.updated_at DESC', ten: 'p.name, p.id', 'gia-tang': 'price IS NULL, price, p.name', 'gia-giam': 'price DESC, p.name' } as const;
export type ProductSort = keyof typeof PRODUCT_SORTS;
/** Số còn bán được của một sản phẩm, cộng mọi mã ở kho đang dùng; null khi chưa mã nào được nhập tồn. */
const PRODUCT_AVAILABLE = '(SELECT SUM(i.on_hand - i.reserved) FROM product_variants v JOIN inventory i ON i.variant_id = v.id WHERE v.product_id = p.id AND i.warehouse_id = ?1)';
const PRODUCT_TAB_COND: Record<ProductTab, string> = {
  'dang-ban': "p.status = 'active'",
  nhap: "p.status = 'draft'",
  an: "p.status IN ('hidden','discontinued')",
  'het-hang': `COALESCE(${PRODUCT_AVAILABLE} <= 0, 0)`,
};
interface ProductRow { id: string; name: string; slug: string; status: string; category_name: string | null; price: number | null; skus: string | null; image_key: string | null; available: number | null }

export async function listProducts(db: D1Database, f: { q?: string; page: number; tab?: ProductTab; category?: string; sort?: ProductSort }) {
  const like = likeOf(f.q);
  const wh = (await defaultWarehouse(db))?.id ?? '';
  // ?1 là kho, ?2 là từ khoá, ?3 là danh mục; câu nào cũng nhắc đủ ba tham số để số tham số luôn khớp.
  const where = `?1 IS NOT NULL AND (?2 IS NULL OR p.name LIKE ?2 OR p.slug LIKE ?2 OR EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.sku LIKE ?2)) AND (?3 IS NULL OR p.category_id = ?3)`;
  const args = [wh, like, f.category ?? null];
  const counts = (await db.prepare(`SELECT COUNT(*) AS "all", ${PRODUCT_TABS.map((k) => `COALESCE(SUM(${PRODUCT_TAB_COND[k]}), 0) AS "${k}"`).join(', ')} FROM products p WHERE ${where}`).bind(...args).first<Record<ProductTab | 'all', number>>())!;
  const total = counts[f.tab ?? 'all'];
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const page = Math.min(f.page, pages);
  const rows = await db.prepare(`SELECT p.id, p.name, p.slug, p.status, c.name AS category_name, (SELECT MIN(price_retail) FROM product_variants v WHERE v.product_id = p.id) AS price, (SELECT GROUP_CONCAT(sku, ', ') FROM product_variants v WHERE v.product_id = p.id) AS skus,
    (SELECT r2_key FROM product_images im WHERE im.product_id = p.id ORDER BY sort_order, id LIMIT 1) AS image_key, ${PRODUCT_AVAILABLE} AS available
    FROM products p LEFT JOIN categories c ON c.id = p.category_id WHERE ${where} AND ${f.tab ? PRODUCT_TAB_COND[f.tab] : '1'} ORDER BY ${PRODUCT_SORTS[f.sort ?? '']} LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`).bind(...args).all<ProductRow>();
  return { rows: rows.results, counts, total, page, pages };
}

export async function getProductForEdit(db: D1Database, id: string): Promise<AdminProduct> {
  const p = await db.prepare('SELECT id, name, slug, brand, category_id, status, is_featured, warranty_months, short_description, description_html, meta_title, meta_description FROM products WHERE id = ?').bind(id).first<Omit<AdminProduct, 'variants' | 'specs' | 'images' | 'videos'>>();
  if (!p) throw notFound('Không tìm thấy sản phẩm');
  const { results } = await db.prepare('SELECT id, sku, barcode, name, price_retail, price_dealer, price_compare, allow_backorder, stock_status, is_active FROM product_variants WHERE product_id = ? ORDER BY sort_order, sku').bind(id).all<AdminVariant>();
  const imgs = await db.prepare('SELECT id, r2_key, alt, sort_order FROM product_images WHERE product_id = ? ORDER BY sort_order, id').bind(id).all<AdminImage>();
  const videos = await videosQuery(db, id).all<ProductVideo>();
  const specs = await specsQuery(db, id).all<ProductSpec>();
  return { ...p, variants: results, specs: specs.results, images: imgs.results, videos: videos.results };
}

function parseSku(raw: unknown) {
  const sku = String(raw ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9._-]{2,60}$/.test(sku)) throw new ApiError(422, 'bad_sku', 'Mã SKU gồm 2–60 ký tự chữ, số, dấu gạch hoặc dấu chấm');
  return sku;
}

async function resolveCategoryId(db: D1Database, raw: unknown): Promise<string | null> {
  const cid = String(raw ?? '').trim();
  if (!cid) return null;
  if (!(await db.prepare('SELECT 1 AS x FROM categories WHERE id = ?').bind(cid).first())) throw new ApiError(422, 'bad_category', 'Danh mục không tồn tại');
  return cid;
}

export async function createProduct(db: D1Database, actor: string, f: Record<string, unknown>, now = Date.now()) {
  const name = String(f.name ?? '').trim();
  if (name.length < 3 || name.length > 200) throw new ApiError(422, 'bad_name', 'Tên sản phẩm từ 3 đến 200 ký tự');
  const slug = parseSlug(f.slug, name, 'Slug sản phẩm');
  const brand = String(f.brand ?? '').trim().slice(0, 100) || 'Toyoko';
  const categoryId = await resolveCategoryId(db, f.category_id);
  const status = String(f.status || 'draft');
  if (!['draft', 'active', 'hidden', 'discontinued'].includes(status)) throw new ApiError(422, 'bad_status', 'Trạng thái không hợp lệ');
  const warranty = intIn(f.warranty_months, 0, 120, 'Thời gian bảo hành', true) ?? 6;
  const short = String(f.short_description ?? '').trim().slice(0, 5000) || null;
  const desc = sanitizeDescriptionHtml(String(f.description_html ?? '').trim().slice(0, 20000)) || null;
  const sku = parseSku(f.sku);
  const variantName = String(f.variant_name ?? '').trim().slice(0, 100) || null;
  const price = intIn(f.price_retail, 0, 1_000_000_000, 'Giá bán lẻ')!;
  const dealer = intIn(f.price_dealer, 0, 1_000_000_000, 'Giá đại lý', true);
  const compare = intIn(f.price_compare, 0, 1_000_000_000, 'Giá gạch', true);
  const allowBackorder = f.allow_backorder ? 1 : 0;
  const stockStatus = parseStockStatus(f.stock_status);
  const barcode = await newBarcode(db, f.barcode);
  const id = crypto.randomUUID();
  const vid = crypto.randomUUID();
  try {
    await db.batch([
      db.prepare('INSERT INTO products (id, slug, name, brand, category_id, short_description, description_html, warranty_months, status, is_featured, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, slug, name, brand, categoryId, short, desc, warranty, status, f.is_featured ? 1 : 0, now, now),
      db.prepare('INSERT INTO product_variants (id, product_id, sku, name, price_retail, price_dealer, price_compare, allow_backorder, stock_status, barcode, is_default, is_active, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 0, ?, ?)')
        .bind(vid, id, sku, variantName, price, dealer, compare, allowBackorder, stockStatus, barcode, now, now),
    ]);
  } catch (e) {
    const msg = String(e);
    if (msg.includes('products.slug')) throw new ApiError(409, 'slug_taken', 'Slug sản phẩm đã tồn tại');
    if (msg.includes('product_variants.sku')) throw new ApiError(409, 'sku_taken', 'Mã SKU đã tồn tại');
    throw e;
  }
  await audit(db, actor, 'product.create', 'product', id, null, { name, slug, category_id: categoryId, sku, price_retail: price }, now);
  return { id };
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function parseBarcode(v: unknown): string | null {
  const s = String(v ?? '').trim();
  if (!s) return null;
  if (!/^[\x21-\x7e]{4,64}$/.test(s)) throw new ApiError(422, 'bad_barcode', 'Mã vạch từ 4 đến 64 ký tự, không dấu và không có khoảng trắng');
  return s;
}

/** Mã vạch cho phiên bản mới: không được trùng với phiên bản nào đã có. */
async function newBarcode(db: D1Database, v: unknown): Promise<string | null> {
  const barcode = parseBarcode(v);
  if (!barcode) return null;
  const dup = await db.prepare('SELECT sku FROM product_variants WHERE barcode = ?').bind(barcode).first<{ sku: string }>();
  if (dup) throw new ApiError(409, 'barcode_taken', `Mã vạch ${barcode} đang dùng cho SKU ${dup.sku}`);
  return barcode;
}

export async function updateProduct(db: D1Database, actor: string, id: string, f: Record<string, unknown>, now = Date.now()) {
  const before = await getProductForEdit(db, id);
  const name = String(f.name ?? '').trim();
  if (name.length < 3 || name.length > 200) throw new ApiError(422, 'bad_name', 'Tên sản phẩm từ 3 đến 200 ký tự');
  const brand = 'brand' in f ? (String(f.brand ?? '').trim().slice(0, 100) || 'Toyoko') : before.brand;
  const categoryId = 'category_id' in f ? await resolveCategoryId(db, f.category_id) : before.category_id;
  const status = String(f.status);
  if (!['draft', 'active', 'hidden', 'discontinued'].includes(status)) throw new ApiError(422, 'bad_status', 'Trạng thái không hợp lệ');
  const warranty = intIn(f.warranty_months, 0, 120, 'Thời gian bảo hành')!;
  const short = String(f.short_description ?? '').trim().slice(0, 5000) || null;
  const desc = 'description_html' in f ? (sanitizeDescriptionHtml(String(f.description_html ?? '').trim().slice(0, 20000)) || null) : before.description_html;
  const metaTitle = f.meta_title !== undefined ? (String(f.meta_title ?? '').trim().slice(0, 160) || null) : before.meta_title;
  const metaDesc = f.meta_description !== undefined ? (String(f.meta_description ?? '').replace(/\s+/g, ' ').trim().slice(0, 320) || null) : before.meta_description;
  let slug = before.slug;
  if (f.slug !== undefined) {
    slug = String(f.slug ?? '').trim().toLowerCase();
    if (slug.length < 2 || slug.length > 120 || !SLUG_RE.test(slug)) {
      throw new ApiError(422, 'bad_slug', 'Đường dẫn chỉ gồm chữ thường không dấu, số và dấu gạch ngang');
    }
    if (slug !== before.slug) {
      const dup = await db.prepare('SELECT id FROM products WHERE slug = ? AND id != ?').bind(slug, id).first();
      if (dup) throw new ApiError(409, 'slug_taken', 'Đường dẫn sản phẩm đã tồn tại');
    }
  }
  const stmts: D1PreparedStatement[] = [
    db.prepare('UPDATE products SET name = ?, slug = ?, brand = ?, category_id = ?, status = ?, is_featured = ?, warranty_months = ?, short_description = ?, description_html = ?, meta_title = ?, meta_description = ?, updated_at = ? WHERE id = ?')
      .bind(name, slug, brand, categoryId, status, f.is_featured ? 1 : 0, warranty, short, desc, metaTitle, metaDesc, now, id),
  ];
  if (slug !== before.slug) {
    const oldPath = `/san-pham/${before.slug}`;
    const newPath = `/san-pham/${slug}`;
    stmts.push(
      db.prepare('DELETE FROM redirects WHERE from_path = ?').bind(newPath),
      db.prepare('UPDATE redirects SET to_path = ? WHERE to_path = ?').bind(newPath, oldPath),
      db.prepare('INSERT OR REPLACE INTO redirects (from_path, to_path, status_code, created_at) VALUES (?, ?, 301, ?)').bind(oldPath, newPath, now),
    );
  }
  if ('specs' in f) {
    const specs = parseSpecs(f);
    if (JSON.stringify(specs) !== JSON.stringify(before.specs)) stmts.push(...replaceSpecs(db, id, specs));
  }
  const seen = new Set<string>();
  for (const v of before.variants) {
    if (!(`price_${v.id}` in f)) continue;
    const price = intIn(f[`price_${v.id}`], 0, 1_000_000_000, `Giá của ${v.sku}`)!;
    const compare = intIn(f[`compare_${v.id}`], 0, 1_000_000_000, `Giá gạch của ${v.sku}`, true);
    const dealer = intIn(f[`dealer_${v.id}`], 0, 1_000_000_000, `Giá đại lý của ${v.sku}`, true);
    const barcode = `barcode_${v.id}` in f ? parseBarcode(f[`barcode_${v.id}`]) : v.barcode;
    if (barcode && barcode !== v.barcode) {
      const dup = await db.prepare('SELECT sku FROM product_variants WHERE barcode = ? AND product_id != ?').bind(barcode, id).first<{ sku: string }>();
      if (dup) throw new ApiError(409, 'barcode_taken', `Mã vạch ${barcode} đang dùng cho SKU ${dup.sku}`);
    }
    if (barcode && seen.has(barcode)) throw new ApiError(409, 'barcode_taken', `Mã vạch ${barcode} bị nhập cho hai phiên bản`);
    if (barcode) seen.add(barcode);
    stmts.push(db.prepare('UPDATE product_variants SET barcode = ?, price_retail = ?, price_dealer = ?, price_compare = ?, allow_backorder = ?, stock_status = ?, is_active = ?, updated_at = ? WHERE id = ?').bind(barcode, price, dealer, compare, f[`backorder_${v.id}`] ? 1 : 0, parseStockStatus(f[`stock_${v.id}`] ?? v.stock_status), f[`active_${v.id}`] ? 1 : 0, now, v.id));
  }
  try { await db.batch(stmts); }
  catch (e) { if (String(e).includes('products.slug')) throw new ApiError(409, 'slug_taken', 'Slug sản phẩm đã tồn tại'); throw e; }
  const after = await getProductForEdit(db, id);
  await audit(db, actor, 'product.update', 'product', id, before, after, now);
}

export async function addVariant(db: D1Database, actor: string, productId: string, f: Record<string, unknown>, now = Date.now()) {
  if (!(await db.prepare('SELECT 1 AS x FROM products WHERE id = ?').bind(productId).first())) throw notFound('Không tìm thấy sản phẩm');
  const sku = parseSku(f.sku);
  const variantName = String(f.variant_name ?? '').trim().slice(0, 100) || null;
  const price = intIn(f.price_retail, 0, 1_000_000_000, 'Giá bán lẻ')!;
  const dealer = intIn(f.price_dealer, 0, 1_000_000_000, 'Giá đại lý', true);
  const compare = intIn(f.price_compare, 0, 1_000_000_000, 'Giá gạch', true);
  const allowBackorder = f.allow_backorder ? 1 : 0;
  const stockStatus = parseStockStatus(f.stock_status);
  const barcode = await newBarcode(db, f.barcode);
  const m = await db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM product_variants WHERE product_id = ?').bind(productId).first<{ m: number }>();
  const vid = crypto.randomUUID();
  try {
    await db.prepare('INSERT INTO product_variants (id, product_id, sku, name, price_retail, price_dealer, price_compare, allow_backorder, stock_status, barcode, is_default, is_active, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?)')
      .bind(vid, productId, sku, variantName, price, dealer, compare, allowBackorder, stockStatus, barcode, (m?.m ?? -1) + 1, now, now).run();
  } catch (e) { if (String(e).includes('product_variants.sku')) throw new ApiError(409, 'sku_taken', 'Mã SKU đã tồn tại'); throw e; }
  await audit(db, actor, 'product.variant_add', 'product', productId, null, { id: vid, sku, price_retail: price }, now);
}

export async function deleteVariant(db: D1Database, actor: string, productId: string, variantId: string, now = Date.now()) {
  const v = await db.prepare('SELECT id, sku FROM product_variants WHERE id = ? AND product_id = ?').bind(variantId, productId).first<{ id: string; sku: string }>();
  if (!v) throw notFound('Không tìm thấy phiên bản');
  const cnt = await db.prepare('SELECT COUNT(*) AS n FROM product_variants WHERE product_id = ?').bind(productId).first<{ n: number }>();
  if ((cnt?.n ?? 0) <= 1) throw new ApiError(422, 'last_variant', 'Sản phẩm phải có ít nhất 1 phiên bản');
  try {
    await db.prepare('DELETE FROM product_variants WHERE id = ? AND product_id = ?').bind(variantId, productId).run();
  } catch (e) {
    if (String(e).includes('FOREIGN KEY')) throw new ApiError(409, 'in_use', 'Không thể xoá phiên bản đã phát sinh đơn hàng, tồn kho hoặc bảo hành — hãy tắt Đang bán');
    throw e;
  }
  await audit(db, actor, 'product.variant_delete', 'product', productId, v, null, now);
}

export async function deleteProduct(db: D1Database, bucket: R2Bucket, actor: string, id: string, now = Date.now()) {
  const before = await getProductForEdit(db, id);
  try {
    await db.prepare('DELETE FROM products WHERE id = ?').bind(id).run();
  } catch (e) {
    if (String(e).includes('FOREIGN KEY')) throw new ApiError(409, 'in_use', 'Không thể xoá sản phẩm đã phát sinh đơn hàng, tồn kho hoặc bảo hành — hãy chuyển trạng thái sang Ẩn hoặc Ngừng kinh doanh');
    throw e;
  }
  for (const img of before.images) {
    const still = await db.prepare('SELECT 1 AS x FROM product_images WHERE r2_key = ? LIMIT 1').bind(img.r2_key).first();
    if (!still) await bucket.delete(img.r2_key);
  }
  await audit(db, actor, 'product.delete', 'product', id, { name: before.name, slug: before.slug, skus: before.variants.map((v) => v.sku) }, null, now);
}
