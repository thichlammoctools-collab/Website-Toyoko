import { STOCK_IN_TRANSIT } from '@toyoko/shared';
import { ApiError, notFound } from '../lib/errors';

export async function audit(db: D1Database, actor: string, action: string, type: string, id: string, before: unknown, after: unknown, now: number) {
  await db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), actor, action, type, id, before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after), now).run();
}
const PAGE = 30;
const likeOf = (q?: string) => (q ? `%${q.replace(/[%_]/g, '')}%` : null);

// ───────────── Danh mục ─────────────
export interface AdminCategory { id: string; slug: string; name: string; sort_order: number; description: string | null; is_visible: number; product_count: number; image_key: string | null; cover_key: string | null }
/** Nơi lưu ảnh danh mục: R2 và (nếu có) Cloudflare Images để thu nhỏ. */
export interface CategoryMedia { bucket: R2Bucket; images?: ImagesBinding }

/** Ảnh người dùng chọn, hoặc null khi để trống. Kiểm tra trước khi ghi danh mục để ảnh sai không lưu dở dang. */
async function pickedImage(file: unknown) {
  return file && typeof file !== 'string' && (file as File).size > 0 ? readImageFile(file) : null;
}
async function putCategoryImage(media: CategoryMedia, img: { bytes: Uint8Array; kind: { ext: string; type: string } }) {
  const out = await toWebp(media.images, img.bytes, img.kind, 800);
  const key = `categories/${crypto.randomUUID()}.${out.ext}`;
  await media.bucket.put(key, out.bytes, { httpMetadata: { contentType: out.type } });
  return key;
}

export function slugify(s: string) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100);
}

function parseSlug(raw: unknown, fallbackName: string, label: string) {
  const s = String(raw ?? '').trim().toLowerCase() || slugify(fallbackName);
  if (s.length < 2 || s.length > 100 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s)) throw new ApiError(422, 'bad_slug', `${label} chỉ gồm chữ thường, số và dấu gạch ngang (2–100 ký tự)`);
  return s;
}

export async function listCategoriesAdmin(db: D1Database) {
  const { results } = await db.prepare('SELECT c.id, c.slug, c.name, c.sort_order, c.description, c.is_visible, c.image_key, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id) AS product_count, (SELECT im.r2_key FROM products p JOIN product_images im ON im.product_id = p.id WHERE p.category_id = c.id AND p.status = \'active\' ORDER BY p.created_at DESC, im.sort_order LIMIT 1) AS cover_key FROM categories c ORDER BY c.sort_order, c.name').all<AdminCategory>();
  return results;
}

export async function createCategory(db: D1Database, actor: string, f: Record<string, unknown>, media?: CategoryMedia, now = Date.now()) {
  const name = String(f.name ?? '').trim();
  if (name.length < 2 || name.length > 100) throw new ApiError(422, 'bad_name', 'Tên danh mục từ 2 đến 100 ký tự');
  const slug = parseSlug(f.slug, name, 'Slug danh mục');
  const sortOrder = intIn(f.sort_order, -9999, 9999, 'Thứ tự hiển thị', true) ?? 0;
  const description = String(f.description ?? '').trim().slice(0, 500) || null;
  const isVisible = f.is_visible ? 1 : 0;
  const id = crypto.randomUUID();
  const img = await pickedImage(f.image);
  const key = img && media ? await putCategoryImage(media, img) : null;
  try {
    await db.prepare('INSERT INTO categories (id, slug, name, sort_order, description, is_visible, image_key, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, slug, name, sortOrder, description, isVisible, key, now, now).run();
  } catch (e) { if (key) await media!.bucket.delete(key); if (String(e).includes('categories.slug')) throw new ApiError(409, 'slug_taken', 'Slug danh mục đã tồn tại'); throw e; }
  await audit(db, actor, 'category.create', 'category', id, null, { name, slug, sort_order: sortOrder, is_visible: isVisible, image_key: key }, now);
  return { id };
}

export async function updateCategory(db: D1Database, actor: string, id: string, f: Record<string, unknown>, media?: CategoryMedia, now = Date.now()) {
  const before = await db.prepare('SELECT id, slug, name, sort_order, description, is_visible, image_key FROM categories WHERE id = ?').bind(id).first<Omit<AdminCategory, 'product_count' | 'cover_key'>>();
  if (!before) throw notFound('Không tìm thấy danh mục');
  const name = String(f.name ?? '').trim();
  if (name.length < 2 || name.length > 100) throw new ApiError(422, 'bad_name', 'Tên danh mục từ 2 đến 100 ký tự');
  const slug = parseSlug(f.slug, name, 'Slug danh mục');
  const sortOrder = intIn(f.sort_order, -9999, 9999, 'Thứ tự hiển thị', true) ?? 0;
  const description = String(f.description ?? '').trim().slice(0, 500) || null;
  const isVisible = f.is_visible ? 1 : 0;
  const img = await pickedImage(f.image);
  const added = img && media ? await putCategoryImage(media, img) : null;
  const key = added ?? (f.remove_image ? null : before.image_key);
  try {
    await db.prepare('UPDATE categories SET slug = ?, name = ?, sort_order = ?, description = ?, is_visible = ?, image_key = ?, updated_at = ? WHERE id = ?').bind(slug, name, sortOrder, description, isVisible, key, now, id).run();
  } catch (e) { if (added) await media!.bucket.delete(added); if (String(e).includes('categories.slug')) throw new ApiError(409, 'slug_taken', 'Slug danh mục đã tồn tại'); throw e; }
  await audit(db, actor, 'category.update', 'category', id, before, { name, slug, sort_order: sortOrder, description, is_visible: isVisible, image_key: key }, now);
  if (media && before.image_key && before.image_key !== key) await media.bucket.delete(before.image_key);
}

export async function deleteCategory(db: D1Database, actor: string, id: string, media?: CategoryMedia, now = Date.now()) {
  const before = await db.prepare('SELECT id, slug, name, image_key FROM categories WHERE id = ?').bind(id).first<{ id: string; slug: string; name: string; image_key: string | null }>();
  if (!before) throw notFound('Không tìm thấy danh mục');
  await db.prepare('DELETE FROM categories WHERE id = ?').bind(id).run();
  if (media && before.image_key) await media.bucket.delete(before.image_key);
  await audit(db, actor, 'category.delete', 'category', id, before, null, now);
}

// ───────────── Sản phẩm ─────────────
export interface AdminImage { id: string; r2_key: string; alt: string | null; sort_order: number }
export interface AdminProduct { images: AdminImage[]; id: string; name: string; slug: string; brand: string; category_id: string | null; status: string; is_featured: number; warranty_months: number; short_description: string | null; description_html: string | null; meta_title: string | null; meta_description: string | null; variants: AdminVariant[] }
export interface AdminVariant { id: string; sku: string; barcode: string | null; name: string | null; price_retail: number; price_dealer: number | null; price_compare: number | null; allow_backorder: number; is_active: number }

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
export interface ProductRow { id: string; name: string; slug: string; status: string; category_name: string | null; price: number | null; skus: string | null; image_key: string | null; available: number | null }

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
  const p = await db.prepare('SELECT id, name, slug, brand, category_id, status, is_featured, warranty_months, short_description, description_html, meta_title, meta_description FROM products WHERE id = ?').bind(id).first<Omit<AdminProduct, 'variants' | 'images'>>();
  if (!p) throw notFound('Không tìm thấy sản phẩm');
  const { results } = await db.prepare('SELECT id, sku, barcode, name, price_retail, price_dealer, price_compare, allow_backorder, is_active FROM product_variants WHERE product_id = ? ORDER BY sort_order, sku').bind(id).all<AdminVariant>();
  const imgs = await db.prepare('SELECT id, r2_key, alt, sort_order FROM product_images WHERE product_id = ? ORDER BY sort_order, id').bind(id).all<AdminImage>();
  return { ...p, variants: results, images: imgs.results };
}

// ───────────── Ảnh sản phẩm ─────────────
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_IMAGES = 12;

/** Nhận dạng định dạng ảnh theo nội dung file (không tin tên file hay content-type do client gửi). */
export function sniffImage(b: Uint8Array): { ext: string; type: string } | null {
  const at = (i: number, s: string) => [...s].every((ch, k) => b[i + k] === ch.charCodeAt(0));
  if (b.length > 12 && b[0] === 0x89 && at(1, 'PNG')) return { ext: 'png', type: 'image/png' };
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', type: 'image/jpeg' };
  if (b.length > 12 && at(0, 'RIFF') && at(8, 'WEBP')) return { ext: 'webp', type: 'image/webp' };
  return null;
}

/** Đổi sang WebP, mặc định cạnh dài tối đa 1600px. Lỗi hoặc không có dịch vụ thì giữ nguyên bản. */
export async function toWebp(images: ImagesBinding | undefined, bytes: Uint8Array, kind: { ext: string; type: string }, size: number | ImageTransform = 1600): Promise<{ bytes: Uint8Array; ext: string; type: string }> {
  if (!images || kind.ext === 'webp') return { bytes, ...kind };
  try {
    const out = await images.input(new Blob([bytes]).stream()).transform(typeof size === 'number' ? { width: size, height: size, fit: 'scale-down' } : size).output({ format: 'image/webp', quality: 80 });
    const res = new Uint8Array(await out.response().arrayBuffer());
    return res.length > 0 && res.length < bytes.length ? { bytes: res, ext: 'webp', type: 'image/webp' } : { bytes, ...kind };
  } catch { return { bytes, ...kind }; }
}

/** Đọc file ảnh từ form: kiểm tra dung lượng và nội dung thật của file. */
export async function readImageFile(file: unknown): Promise<{ bytes: Uint8Array; kind: { ext: string; type: string } }> {
  if (!file || typeof file === 'string' || typeof (file as File).arrayBuffer !== 'function' || (file as File).size === 0) throw new ApiError(422, 'no_file', 'Chưa chọn ảnh');
  if ((file as File).size > MAX_IMAGE_BYTES) throw new ApiError(422, 'too_big', 'Ảnh tối đa 5 MB');
  const bytes = new Uint8Array(await (file as File).arrayBuffer());
  const kind = sniffImage(bytes);
  if (!kind) throw new ApiError(422, 'bad_type', 'Chỉ nhận ảnh PNG, JPG hoặc WebP');
  return { bytes, kind };
}

export async function addProductImage(db: D1Database, bucket: R2Bucket, actor: string, productId: string, file: unknown, alt: string, now = Date.now(), images?: ImagesBinding) {
  const { bytes, kind } = await readImageFile(file);
  const prod = await db.prepare('SELECT id FROM products WHERE id = ?').bind(productId).first();
  if (!prod) throw notFound('Không tìm thấy sản phẩm');
  const n = await db.prepare('SELECT COUNT(*) AS n, COALESCE(MAX(sort_order), -1) AS m FROM product_images WHERE product_id = ?').bind(productId).first<{ n: number; m: number }>();
  if ((n?.n ?? 0) >= MAX_IMAGES) throw new ApiError(422, 'too_many', `Mỗi sản phẩm tối đa ${MAX_IMAGES} ảnh`);
  const out = await toWebp(images, bytes, kind);
  const id = crypto.randomUUID();
  const key = `products/${id}.${out.ext}`;
  await bucket.put(key, out.bytes, { httpMetadata: { contentType: out.type } });
  try {
    await db.prepare('INSERT INTO product_images (id, product_id, r2_key, alt, sort_order) VALUES (?, ?, ?, ?, ?)').bind(id, productId, key, alt.trim().slice(0, 200) || null, (n?.m ?? -1) + 1).run();
  } catch (e) { await bucket.delete(key); throw e; }
  await audit(db, actor, 'product.image_add', 'product', productId, null, { key }, now);
}

export async function deleteProductImage(db: D1Database, bucket: R2Bucket, actor: string, productId: string, imageId: string, now = Date.now()) {
  const img = await db.prepare('SELECT r2_key FROM product_images WHERE id = ? AND product_id = ?').bind(imageId, productId).first<{ r2_key: string }>();
  if (!img) throw notFound('Không tìm thấy ảnh');
  await db.prepare('DELETE FROM product_images WHERE id = ?').bind(imageId).run();
  const still = await db.prepare('SELECT 1 AS x FROM product_images WHERE r2_key = ? LIMIT 1').bind(img.r2_key).first();
  if (!still) await bucket.delete(img.r2_key);
  await audit(db, actor, 'product.image_delete', 'product', productId, { key: img.r2_key }, null, now);
}

/** Đưa ảnh lên đầu (ảnh đại diện): đánh lại thứ tự cả danh sách. */
export async function makeFirstImage(db: D1Database, actor: string, productId: string, imageId: string, now = Date.now()) {
  const { results } = await db.prepare('SELECT id FROM product_images WHERE product_id = ? ORDER BY sort_order, id').bind(productId).all<{ id: string }>();
  if (!results.some((r) => r.id === imageId)) throw notFound('Không tìm thấy ảnh');
  const order = [imageId, ...results.map((r) => r.id).filter((x) => x !== imageId)];
  await db.batch(order.map((id, i) => db.prepare('UPDATE product_images SET sort_order = ? WHERE id = ?').bind(i, id)));
  await audit(db, actor, 'product.image_first', 'product', productId, null, { imageId }, now);
}

export async function updateProductImageAlt(db: D1Database, actor: string, productId: string, imageId: string, alt: string, now = Date.now()) {
  const img = await db.prepare('SELECT id, alt FROM product_images WHERE id = ? AND product_id = ?').bind(imageId, productId).first<{ id: string; alt: string | null }>();
  if (!img) throw notFound('Không tìm thấy ảnh');
  const nextAlt = alt.trim().slice(0, 200) || null;
  await db.prepare('UPDATE product_images SET alt = ? WHERE id = ?').bind(nextAlt, imageId).run();
  await audit(db, actor, 'product.image_alt', 'product', productId, { imageId, alt: img.alt }, { imageId, alt: nextAlt }, now);
}

export const intIn = (v: unknown, min: number, max: number, label: string, optional = false): number | null => {
  const s = String(v ?? '').trim().replace(/[.,\s]/g, '');
  if (s === '' && optional) return null;
  const n = Number(s);
  if (!Number.isInteger(n) || n < min || n > max) throw new ApiError(422, 'bad_number', `${label} không hợp lệ`);
  return n;
};

const SAFE_HTML_TAGS = new Set(['p', 'br', 'b', 'strong', 'i', 'em', 'u', 'ul', 'ol', 'li', 'h2', 'h3', 'h4', 'blockquote', 'hr']);

export function sanitizeDescriptionHtml(raw: string): string {
  const withoutDangerous = raw
    .replace(/<(script|style|iframe|object|embed|svg|math)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|style|iframe|object|embed|svg|math)\b[\s\S]*$/gi, '');
  let out = '';
  let last = 0;
  const tagRe = /<\/?[a-zA-Z][^>]*>|<!--[\s\S]*?-->/g;
  for (const m of withoutDangerous.matchAll(tagRe)) {
    const idx = m.index!;
    out += withoutDangerous.slice(last, idx).replace(/</g, '&lt;');
    const tagMatch = /^<(\/?)([a-zA-Z][a-zA-Z0-9]*)(?:\s|>|\/|$)/.exec(m[0]);
    if (tagMatch) {
      const closing = tagMatch[1] === '/';
      const tag = tagMatch[2]!.toLowerCase();
      if (SAFE_HTML_TAGS.has(tag)) {
        out += tag === 'br' || tag === 'hr' ? `<${tag}>` : closing ? `</${tag}>` : `<${tag}>`;
      }
    }
    last = idx + m[0].length;
  }
  out += withoutDangerous.slice(last).replace(/</g, '&lt;');
  return out.trim();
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
  const short = String(f.short_description ?? '').trim().slice(0, 500) || null;
  const desc = sanitizeDescriptionHtml(String(f.description_html ?? '').trim().slice(0, 20000)) || null;
  const sku = parseSku(f.sku);
  const variantName = String(f.variant_name ?? '').trim().slice(0, 100) || null;
  const price = intIn(f.price_retail, 0, 1_000_000_000, 'Giá bán lẻ')!;
  const dealer = intIn(f.price_dealer, 0, 1_000_000_000, 'Giá đại lý', true);
  const compare = intIn(f.price_compare, 0, 1_000_000_000, 'Giá gạch', true);
  const allowBackorder = f.allow_backorder ? 1 : 0;
  const barcode = await newBarcode(db, f.barcode);
  const id = crypto.randomUUID();
  const vid = crypto.randomUUID();
  try {
    await db.batch([
      db.prepare('INSERT INTO products (id, slug, name, brand, category_id, short_description, description_html, warranty_months, status, is_featured, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, slug, name, brand, categoryId, short, desc, warranty, status, f.is_featured ? 1 : 0, now, now),
      db.prepare('INSERT INTO product_variants (id, product_id, sku, name, price_retail, price_dealer, price_compare, allow_backorder, barcode, is_default, is_active, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 0, ?, ?)')
        .bind(vid, id, sku, variantName, price, dealer, compare, allowBackorder, barcode, now, now),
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
  const short = String(f.short_description ?? '').trim().slice(0, 500) || null;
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
    stmts.push(db.prepare('UPDATE product_variants SET barcode = ?, price_retail = ?, price_dealer = ?, price_compare = ?, allow_backorder = ?, is_active = ?, updated_at = ? WHERE id = ?').bind(barcode, price, dealer, compare, f[`backorder_${v.id}`] ? 1 : 0, f[`active_${v.id}`] ? 1 : 0, now, v.id));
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
  const barcode = await newBarcode(db, f.barcode);
  const m = await db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM product_variants WHERE product_id = ?').bind(productId).first<{ m: number }>();
  const vid = crypto.randomUUID();
  try {
    await db.prepare('INSERT INTO product_variants (id, product_id, sku, name, price_retail, price_dealer, price_compare, allow_backorder, barcode, is_default, is_active, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?)')
      .bind(vid, productId, sku, variantName, price, dealer, compare, allowBackorder, barcode, (m?.m ?? -1) + 1, now, now).run();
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

// ───────────── Tồn kho ─────────────
export interface StockRow { variant_id: string; sku: string; name: string; variant_name: string | null; image_key: string | null; status: string; on_hand: number | null; reserved: number | null; allow_backorder: number; in_transit: number }

/** Có thể bán từ mức này trở xuống thì coi là cần nhập thêm (khớp số "Sắp hết hàng" ở Tổng quan). */
export const LOW_STOCK = 3;
export const STOCK_FILTERS = ['can-nhap', 'du-hang', 'chua-theo-doi', 'an-sap-het'] as const;
export type StockFilter = (typeof STOCK_FILTERS)[number];
const STOCK_COND: Record<StockFilter, string> = {
  'can-nhap': `(i.on_hand - i.reserved <= ${LOW_STOCK} AND p.status = 'active')`,
  'du-hang': `(i.on_hand - i.reserved > ${LOW_STOCK})`,
  'chua-theo-doi': '(i.on_hand IS NULL)',
  // Bốn mục cộng lại đúng bằng "Tất cả": mã sắp hết nhưng đang không bán thì không cần nhập gấp.
  'an-sap-het': `COALESCE(i.on_hand - i.reserved <= ${LOW_STOCK} AND p.status <> 'active', 0)`,
};
const STOCK_COLS = `v.id AS variant_id, v.sku, p.name, p.status, v.name AS variant_name, i.on_hand, i.reserved, v.allow_backorder,
  (SELECT r2_key FROM product_images im WHERE im.product_id = p.id ORDER BY sort_order, id LIMIT 1) AS image_key`;
const STOCK_FROM = 'FROM product_variants v JOIN products p ON p.id = v.product_id LEFT JOIN inventory i ON i.variant_id = v.id AND i.warehouse_id = ?1';

/** Số hàng đang luân chuyển theo mã, tính từ các đơn đang trên đường. Đã trừ khỏi tồn thực nên không cộng vào "có thể bán"; đếm cả mã chưa theo dõi tồn. */
async function inTransit(db: D1Database, warehouseId = '') {
  const { results } = await db.prepare(`SELECT oi.variant_id, SUM(oi.quantity) AS n FROM orders o JOIN order_items oi ON oi.order_id = o.id
    WHERE o.status IN (${STOCK_IN_TRANSIT.map((s) => `'${s}'`).join(',')}) AND oi.variant_id IS NOT NULL AND (o.warehouse_id = ? OR o.warehouse_id IS NULL) GROUP BY oi.variant_id`).bind(warehouseId).all<{ variant_id: string; n: number }>();
  const map = new Map(results.map((r) => [r.variant_id, r.n]));
  return (r: Omit<StockRow, 'in_transit'>): StockRow => ({ ...r, in_transit: map.get(r.variant_id) ?? 0 });
}

export async function listStock(db: D1Database, f: { q?: string; page: number; loc?: StockFilter }) {
  const like = likeOf(f.q);
  const search = like ? '(p.name LIKE ?2 OR v.sku LIKE ?2)' : '1';
  const wh = await defaultWarehouse(db);
  const args = [wh?.id ?? '', ...(like ? [like] : [])];
  const order = f.loc === 'can-nhap' ? 'i.on_hand - i.reserved, p.name, v.sku' : 'p.name, v.sku';
  const [rows, n, withTransit] = await Promise.all([
    db.prepare(`SELECT ${STOCK_COLS} ${STOCK_FROM} WHERE ${search} AND ${f.loc ? STOCK_COND[f.loc] : '1'} ORDER BY ${order} LIMIT ${PAGE} OFFSET ${(f.page - 1) * PAGE}`).bind(...args).all<Omit<StockRow, 'in_transit'>>(),
    db.prepare(`SELECT COUNT(*) AS "all", ${STOCK_FILTERS.map((k) => `COALESCE(SUM(${STOCK_COND[k]}), 0) AS "${k}"`).join(', ')} ${STOCK_FROM} WHERE ${search}`).bind(...args).first<Record<StockFilter | 'all', number>>(),
    inTransit(db, wh?.id),
  ]);
  const counts = n!;
  const total = counts[f.loc ?? 'all'];
  return { rows: rows.results.map(withTransit), warehouse: wh, counts, total, pages: Math.max(1, Math.ceil(total / PAGE)) };
}

/** Mọi mã hàng kèm tồn kho, không chia trang: dùng cho báo cáo. */
export async function allStock(db: D1Database) {
  const wh = await defaultWarehouse(db);
  const [rows, withTransit] = await Promise.all([
    db.prepare(`SELECT ${STOCK_COLS} ${STOCK_FROM} ORDER BY p.name, v.sku`).bind(wh?.id ?? '').all<Omit<StockRow, 'in_transit'>>(),
    inTransit(db, wh?.id),
  ]);
  return { rows: rows.results.map(withTransit), warehouse: wh };
}

export async function defaultWarehouse(db: D1Database) {
  return db.prepare('SELECT id, name FROM warehouses WHERE is_active = 1 ORDER BY is_default DESC, created_at LIMIT 1').first<{ id: string; name: string }>();
}

const mv = (db: D1Database, variantId: string, wh: string, delta: number, reason: string, staffId: string, now: number) =>
  db.prepare('INSERT INTO stock_movements (id, variant_id, warehouse_id, delta_on_hand, delta_reserved, reason, ref_type, staff_id, created_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)').bind(crypto.randomUUID(), variantId, wh, delta, reason, 'manual', staffId, now);

/** Nhập thêm hàng vào kho (cộng dồn). Tạo dòng tồn kho nếu chưa có. */
export async function receiveStock(db: D1Database, staffId: string, variantId: string, qty: number, now = Date.now()) {
  if (!Number.isInteger(qty) || qty < 1 || qty > 100000) throw new ApiError(422, 'bad_qty', 'Số lượng nhập từ 1 đến 100.000');
  const wh = await defaultWarehouse(db);
  if (!wh) throw new ApiError(422, 'no_warehouse', 'Chưa có kho nào đang hoạt động');
  if (!(await db.prepare('SELECT 1 AS x FROM product_variants WHERE id = ?').bind(variantId).first())) throw notFound('Không tìm thấy sản phẩm');
  await db.batch([
    db.prepare('INSERT INTO inventory (variant_id, warehouse_id, on_hand, reserved, updated_at) VALUES (?, ?, ?, 0, ?) ON CONFLICT(variant_id, warehouse_id) DO UPDATE SET on_hand = on_hand + excluded.on_hand, updated_at = excluded.updated_at').bind(variantId, wh.id, qty, now),
    mv(db, variantId, wh.id, qty, 'receipt', staffId, now),
  ]);
}

/** Kiểm kê: đặt tồn thực bằng số đếm được. Chỉ ghi nếu tồn chưa bị ai đổi trong lúc đó. */
export async function setStock(db: D1Database, staffId: string, variantId: string, counted: number, now = Date.now()) {
  if (!Number.isInteger(counted) || counted < 0 || counted > 1_000_000) throw new ApiError(422, 'bad_qty', 'Số lượng kiểm kê không hợp lệ');
  const wh = await defaultWarehouse(db);
  if (!wh) throw new ApiError(422, 'no_warehouse', 'Chưa có kho nào đang hoạt động');
  const cur = await db.prepare('SELECT on_hand FROM inventory WHERE variant_id = ? AND warehouse_id = ?').bind(variantId, wh.id).first<{ on_hand: number }>();
  if (!cur) {
    if (!(await db.prepare('SELECT 1 AS x FROM product_variants WHERE id = ?').bind(variantId).first())) throw notFound('Không tìm thấy sản phẩm');
    await db.batch([
      db.prepare('INSERT INTO inventory (variant_id, warehouse_id, on_hand, reserved, updated_at) VALUES (?, ?, ?, 0, ?)').bind(variantId, wh.id, counted, now),
      mv(db, variantId, wh.id, counted, 'stocktake', staffId, now),
    ]);
    return;
  }
  const delta = counted - cur.on_hand;
  if (delta === 0) return;
  const r = await db.prepare('UPDATE inventory SET on_hand = ?, updated_at = ? WHERE variant_id = ? AND warehouse_id = ? AND on_hand = ?').bind(counted, now, variantId, wh.id, cur.on_hand).run();
  if (r.meta.changes !== 1) throw new ApiError(409, 'stock_changed', 'Tồn kho vừa thay đổi (có đơn mới), vui lòng tải lại và kiểm kê lại');
  await mv(db, variantId, wh.id, delta, 'stocktake', staffId, now).run();
}

/** Một mã hàng ở kho mặc định, cho trang chi tiết tồn kho. */
export async function stockItem(db: D1Database, variantId: string): Promise<StockRow> {
  const wh = await defaultWarehouse(db);
  const stock = await db.prepare(`SELECT ${STOCK_COLS} ${STOCK_FROM} WHERE v.id = ?2`).bind(wh?.id ?? '', variantId).first<Omit<StockRow, 'in_transit'>>();
  if (!stock) throw notFound('Không tìm thấy sản phẩm');
  return (await inTransit(db, wh?.id))(stock);
}

// ───────────── Mã giảm giá ─────────────
export interface CouponRow { id: string; code: string; kind: string; value: number; max_discount: number | null; min_subtotal: number; usage_limit: number | null; per_customer_limit: number | null; used_count: number; customer_type: 'retail' | 'dealer' | null; starts_at: number | null; ends_at: number | null; is_active: number }
const COUPON_COLS = 'id, code, kind, value, max_discount, min_subtotal, usage_limit, per_customer_limit, used_count, customer_type, starts_at, ends_at, is_active';

export async function listCoupons(db: D1Database) {
  const { results } = await db.prepare(`SELECT ${COUPON_COLS} FROM coupons ORDER BY created_at DESC LIMIT 200`).all<CouponRow>();
  return results;
}
export async function getCoupon(db: D1Database, id: string) {
  const c = await db.prepare(`SELECT ${COUPON_COLS} FROM coupons WHERE id = ?`).bind(id).first<CouponRow>();
  if (!c) throw notFound('Không tìm thấy mã giảm giá');
  return c;
}

const VN_OFFSET = 7 * 3600_000;
const dayStart = (s: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); return m ? Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!) - VN_OFFSET : null; };
/** Từ đầu ngày bắt đầu đến hết ngày kết thúc, giờ Việt Nam. Bỏ trống là không giới hạn. */
export function dayRange(starts: unknown, ends: unknown): { start: number | null; end: number | null } {
  const start = starts ? dayStart(String(starts)) : null;
  const endDay = ends ? dayStart(String(ends)) : null;
  if ((starts && start == null) || (ends && endDay == null)) throw new ApiError(422, 'bad_date', 'Ngày không hợp lệ');
  const end = endDay == null ? null : endDay + 86_400_000 - 1;
  if (start != null && end != null && end < start) throw new ApiError(422, 'bad_date', 'Ngày kết thúc phải sau ngày bắt đầu');
  return { start, end };
}

function parseCoupon(f: Record<string, unknown>) {
  const kind = String(f.kind);
  if (!['percent', 'amount', 'free_shipping'].includes(kind)) throw new ApiError(422, 'bad_kind', 'Loại mã không hợp lệ');
  const value = kind === 'free_shipping' ? 0 : intIn(f.value, 1, kind === 'percent' ? 100 : 100_000_000, 'Giá trị giảm')!;
  const max = kind === 'percent' ? intIn(f.max_discount, 1, 100_000_000, 'Giảm tối đa', true) : null;
  const min = intIn(f.min_subtotal, 0, 1_000_000_000, 'Đơn tối thiểu', true) ?? 0;
  const limit = intIn(f.usage_limit, 1, 10_000_000, 'Số lượt dùng', true);
  const per = intIn(f.per_customer_limit, 1, 1000, 'Lượt mỗi khách', true);
  const type = f.customer_type === 'retail' || f.customer_type === 'dealer' ? f.customer_type : null;
  return { kind, value, max, min, limit, per, type, ...dayRange(f.starts, f.ends) };
}

export async function createCoupon(db: D1Database, actor: string, f: Record<string, unknown>, now = Date.now()) {
  const code = String(f.code ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,30}$/.test(code)) throw new ApiError(422, 'bad_code', 'Mã gồm 3 đến 30 ký tự chữ không dấu, số, gạch');
  const c = parseCoupon(f);
  const id = crypto.randomUUID();
  try {
    await db.prepare('INSERT INTO coupons (id, code, kind, value, max_discount, min_subtotal, usage_limit, per_customer_limit, customer_type, starts_at, ends_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, code, c.kind, c.value, c.max, c.min, c.limit, c.per, c.type, c.start, c.end, now).run();
  } catch (e) { if (String(e).includes('coupons.code')) throw new ApiError(409, 'code_taken', 'Mã này đã tồn tại'); throw e; }
  await audit(db, actor, 'coupon.create', 'coupon', id, null, { code, ...c }, now);
}

/** Sửa điều kiện của mã. Không đổi tên mã vì khách có thể đã nhận mã cũ. */
export async function updateCoupon(db: D1Database, actor: string, id: string, f: Record<string, unknown>, now = Date.now()) {
  const before = await getCoupon(db, id);
  const c = parseCoupon(f);
  await db.prepare('UPDATE coupons SET kind = ?, value = ?, max_discount = ?, min_subtotal = ?, usage_limit = ?, per_customer_limit = ?, customer_type = ?, starts_at = ?, ends_at = ? WHERE id = ?').bind(c.kind, c.value, c.max, c.min, c.limit, c.per, c.type, c.start, c.end, id).run();
  await audit(db, actor, 'coupon.update', 'coupon', id, before, c, now);
}

/** Chỉ xoá mã chưa ai dùng; mã đã dùng thì tắt để giữ lịch sử đơn. */
export async function deleteCoupon(db: D1Database, actor: string, id: string, now = Date.now()) {
  const before = await getCoupon(db, id);
  const r = await db.prepare('DELETE FROM coupons WHERE id = ? AND used_count = 0 AND NOT EXISTS (SELECT 1 FROM coupon_redemptions WHERE coupon_id = coupons.id)').bind(id).run();
  if (r.meta.changes !== 1) throw new ApiError(409, 'in_use', 'Mã đã có khách dùng nên không xoá được. Bạn tắt mã để ngừng áp dụng.');
  await audit(db, actor, 'coupon.delete', 'coupon', id, before, null, now);
}

export async function setCouponActive(db: D1Database, actor: string, id: string, active: boolean, now = Date.now()) {
  const r = await db.prepare('UPDATE coupons SET is_active = ? WHERE id = ?').bind(active ? 1 : 0, id).run();
  if (r.meta.changes !== 1) throw notFound('Không tìm thấy mã giảm giá');
  await audit(db, actor, active ? 'coupon.enable' : 'coupon.disable', 'coupon', id, null, { is_active: active ? 1 : 0 }, now);
}
