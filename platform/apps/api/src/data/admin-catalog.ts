import { ApiError, notFound } from '../lib/errors';

async function audit(db: D1Database, actor: string, action: string, type: string, id: string, before: unknown, after: unknown, now: number) {
  await db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), actor, action, type, id, before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after), now).run();
}
const PAGE = 30;
const likeOf = (q?: string) => (q ? `%${q.replace(/[%_]/g, '')}%` : null);

// ───────────── Sản phẩm ─────────────
export interface AdminImage { id: string; r2_key: string; alt: string | null; sort_order: number }
export interface AdminProduct { images: AdminImage[]; id: string; name: string; slug: string; status: string; is_featured: number; warranty_months: number; short_description: string | null; meta_title: string | null; meta_description: string | null; variants: AdminVariant[] }
export interface AdminVariant { id: string; sku: string; price_retail: number; price_dealer: number | null; price_compare: number | null; allow_backorder: number; is_active: number }

export async function listProducts(db: D1Database, f: { q?: string; page: number }) {
  const like = likeOf(f.q);
  const where = like ? 'WHERE p.name LIKE ?1 OR p.slug LIKE ?1 OR EXISTS (SELECT 1 FROM product_variants v WHERE v.product_id = p.id AND v.sku LIKE ?1)' : '';
  const args = like ? [like] : [];
  const [rows, total] = await Promise.all([
    db.prepare(`SELECT p.id, p.name, p.slug, p.status, (SELECT MIN(price_retail) FROM product_variants v WHERE v.product_id = p.id) AS price, (SELECT GROUP_CONCAT(sku, ', ') FROM product_variants v WHERE v.product_id = p.id) AS skus FROM products p ${where} ORDER BY p.updated_at DESC LIMIT ${PAGE} OFFSET ${(f.page - 1) * PAGE}`).bind(...args).all<{ id: string; name: string; slug: string; status: string; price: number | null; skus: string | null }>(),
    db.prepare(`SELECT COUNT(*) AS n FROM products p ${where}`).bind(...args).first<{ n: number }>(),
  ]);
  return { rows: rows.results, total: total?.n ?? 0, pages: Math.max(1, Math.ceil((total?.n ?? 0) / PAGE)) };
}

export async function getProductForEdit(db: D1Database, id: string): Promise<AdminProduct> {
  const p = await db.prepare('SELECT id, name, slug, status, is_featured, warranty_months, short_description, meta_title, meta_description FROM products WHERE id = ?').bind(id).first<Omit<AdminProduct, 'variants' | 'images'>>();
  if (!p) throw notFound('Không tìm thấy sản phẩm');
  const { results } = await db.prepare('SELECT id, sku, price_retail, price_dealer, price_compare, allow_backorder, is_active FROM product_variants WHERE product_id = ? ORDER BY sort_order, sku').bind(id).all<AdminVariant>();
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

/** Đổi sang WebP, cạnh dài tối đa 1600px. Lỗi hoặc không có dịch vụ thì giữ nguyên bản. */
export async function toWebp(images: ImagesBinding | undefined, bytes: Uint8Array, kind: { ext: string; type: string }): Promise<{ bytes: Uint8Array; ext: string; type: string }> {
  if (!images || kind.ext === 'webp') return { bytes, ...kind };
  try {
    const out = await images.input(new Blob([bytes]).stream()).transform({ width: 1600, height: 1600, fit: 'scale-down' }).output({ format: 'image/webp', quality: 80 });
    const res = new Uint8Array(await out.response().arrayBuffer());
    return res.length > 0 && res.length < bytes.length ? { bytes: res, ext: 'webp', type: 'image/webp' } : { bytes, ...kind };
  } catch { return { bytes, ...kind }; }
}

export async function addProductImage(db: D1Database, bucket: R2Bucket, actor: string, productId: string, file: unknown, alt: string, now = Date.now(), images?: ImagesBinding) {
  if (!file || typeof file === 'string' || typeof (file as File).arrayBuffer !== 'function' || (file as File).size === 0) throw new ApiError(422, 'no_file', 'Chưa chọn ảnh');
  const f = file as File;
  if (f.size > MAX_IMAGE_BYTES) throw new ApiError(422, 'too_big', 'Ảnh tối đa 5 MB');
  const prod = await db.prepare('SELECT id FROM products WHERE id = ?').bind(productId).first();
  if (!prod) throw notFound('Không tìm thấy sản phẩm');
  const n = await db.prepare('SELECT COUNT(*) AS n, COALESCE(MAX(sort_order), -1) AS m FROM product_images WHERE product_id = ?').bind(productId).first<{ n: number; m: number }>();
  if ((n?.n ?? 0) >= MAX_IMAGES) throw new ApiError(422, 'too_many', `Mỗi sản phẩm tối đa ${MAX_IMAGES} ảnh`);
  const bytes = new Uint8Array(await f.arrayBuffer());
  const sniffed = sniffImage(bytes);
  if (!sniffed) throw new ApiError(422, 'bad_type', 'Chỉ nhận ảnh PNG, JPG hoặc WebP');
  const out = await toWebp(images, bytes, sniffed);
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

const intIn = (v: unknown, min: number, max: number, label: string, optional = false): number | null => {
  const s = String(v ?? '').trim().replace(/[.,\s]/g, '');
  if (s === '' && optional) return null;
  const n = Number(s);
  if (!Number.isInteger(n) || n < min || n > max) throw new ApiError(422, 'bad_number', `${label} không hợp lệ`);
  return n;
};

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export async function updateProduct(db: D1Database, actor: string, id: string, f: Record<string, unknown>, now = Date.now()) {
  const before = await getProductForEdit(db, id);
  const name = String(f.name ?? '').trim();
  if (name.length < 3 || name.length > 200) throw new ApiError(422, 'bad_name', 'Tên sản phẩm từ 3 đến 200 ký tự');
  const status = String(f.status);
  if (!['draft', 'active', 'hidden', 'discontinued'].includes(status)) throw new ApiError(422, 'bad_status', 'Trạng thái không hợp lệ');
  const warranty = intIn(f.warranty_months, 0, 120, 'Thời gian bảo hành')!;
  const short = String(f.short_description ?? '').trim().slice(0, 500) || null;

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
    db.prepare('UPDATE products SET name = ?, slug = ?, status = ?, is_featured = ?, warranty_months = ?, short_description = ?, meta_title = ?, meta_description = ?, updated_at = ? WHERE id = ?')
      .bind(name, slug, status, f.is_featured ? 1 : 0, warranty, short, metaTitle, metaDesc, now, id),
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
  for (const v of before.variants) {
    const price = intIn(f[`price_${v.id}`], 0, 1_000_000_000, `Giá của ${v.sku}`)!;
    const compare = intIn(f[`compare_${v.id}`], 0, 1_000_000_000, `Giá gạch của ${v.sku}`, true);
    const dealer = intIn(f[`dealer_${v.id}`], 0, 1_000_000_000, `Giá đại lý của ${v.sku}`, true);
    stmts.push(db.prepare('UPDATE product_variants SET price_retail = ?, price_dealer = ?, price_compare = ?, allow_backorder = ?, is_active = ?, updated_at = ? WHERE id = ?').bind(price, dealer, compare, f[`backorder_${v.id}`] ? 1 : 0, f[`active_${v.id}`] ? 1 : 0, now, v.id));
  }
  await db.batch(stmts);
  const after = await getProductForEdit(db, id);
  await audit(db, actor, 'product.update', 'product', id, before, after, now);
}

// ───────────── Tồn kho ─────────────
export interface StockRow { variant_id: string; sku: string; name: string; on_hand: number | null; reserved: number | null; allow_backorder: number }

export async function listStock(db: D1Database, f: { q?: string; page: number }) {
  const like = likeOf(f.q);
  const where = like ? 'WHERE p.name LIKE ?1 OR v.sku LIKE ?1' : '';
  const args = like ? [like] : [];
  const wh = await defaultWarehouse(db);
  const [rows, total] = await Promise.all([
    db.prepare(`SELECT v.id AS variant_id, v.sku, p.name, i.on_hand, i.reserved, v.allow_backorder FROM product_variants v JOIN products p ON p.id = v.product_id LEFT JOIN inventory i ON i.variant_id = v.id AND i.warehouse_id = '${wh?.id ?? ''}' ${where} ORDER BY p.name, v.sku LIMIT ${PAGE} OFFSET ${(f.page - 1) * PAGE}`).bind(...args).all<StockRow>(),
    db.prepare(`SELECT COUNT(*) AS n FROM product_variants v JOIN products p ON p.id = v.product_id ${where}`).bind(...args).first<{ n: number }>(),
  ]);
  return { rows: rows.results, warehouse: wh, total: total?.n ?? 0, pages: Math.max(1, Math.ceil((total?.n ?? 0) / PAGE)) };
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

export async function stockHistory(db: D1Database, variantId: string) {
  const { results } = await db.prepare(`SELECT m.delta_on_hand, m.delta_reserved, m.reason, m.created_at, s.name AS staff_name FROM stock_movements m LEFT JOIN staff s ON s.id = m.staff_id WHERE m.variant_id = ? ORDER BY m.created_at DESC, m.rowid DESC LIMIT 30`).bind(variantId).all<{ delta_on_hand: number; delta_reserved: number; reason: string; created_at: number; staff_name: string | null }>();
  const v = await db.prepare('SELECT v.sku, p.name FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = ?').bind(variantId).first<{ sku: string; name: string }>();
  if (!v) throw notFound('Không tìm thấy sản phẩm');
  return { variant: v, rows: results };
}

// ───────────── Mã giảm giá ─────────────
export interface CouponRow { id: string; code: string; kind: string; value: number; max_discount: number | null; min_subtotal: number; usage_limit: number | null; per_customer_limit: number | null; used_count: number; starts_at: number | null; ends_at: number | null; is_active: number }

export async function listCoupons(db: D1Database) {
  const { results } = await db.prepare('SELECT id, code, kind, value, max_discount, min_subtotal, usage_limit, per_customer_limit, used_count, starts_at, ends_at, is_active FROM coupons ORDER BY created_at DESC LIMIT 200').all<CouponRow>();
  return results;
}

const VN_OFFSET = 7 * 3600_000;
const dayStart = (s: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); return m ? Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!) - VN_OFFSET : null; };

export async function createCoupon(db: D1Database, actor: string, f: Record<string, unknown>, now = Date.now()) {
  const code = String(f.code ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,30}$/.test(code)) throw new ApiError(422, 'bad_code', 'Mã gồm 3 đến 30 ký tự chữ, số, gạch');
  const kind = String(f.kind);
  if (!['percent', 'amount', 'free_shipping'].includes(kind)) throw new ApiError(422, 'bad_kind', 'Loại mã không hợp lệ');
  const value = kind === 'free_shipping' ? 0 : intIn(f.value, 1, kind === 'percent' ? 100 : 100_000_000, 'Giá trị giảm')!;
  const max = kind === 'percent' ? intIn(f.max_discount, 1, 100_000_000, 'Giảm tối đa', true) : null;
  const min = intIn(f.min_subtotal, 0, 1_000_000_000, 'Đơn tối thiểu', true) ?? 0;
  const limit = intIn(f.usage_limit, 1, 10_000_000, 'Số lượt dùng', true);
  const per = intIn(f.per_customer_limit, 1, 1000, 'Lượt mỗi khách', true);
  const start = f.starts ? dayStart(String(f.starts)) : null;
  const endDay = f.ends ? dayStart(String(f.ends)) : null;
  if ((f.starts && start == null) || (f.ends && endDay == null)) throw new ApiError(422, 'bad_date', 'Ngày không hợp lệ');
  const ends = endDay == null ? null : endDay + 86_400_000 - 1; // hết ngày cuối cùng
  if (start != null && ends != null && ends < start) throw new ApiError(422, 'bad_date', 'Ngày kết thúc phải sau ngày bắt đầu');
  const id = crypto.randomUUID();
  try {
    await db.prepare('INSERT INTO coupons (id, code, kind, value, max_discount, min_subtotal, usage_limit, per_customer_limit, starts_at, ends_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, code, kind, value, max, min, limit, per, start, ends, now).run();
  } catch (e) { if (String(e).includes('coupons.code')) throw new ApiError(409, 'code_taken', 'Mã này đã tồn tại'); throw e; }
  await audit(db, actor, 'coupon.create', 'coupon', id, null, { code, kind, value, max, min, limit, per, start, ends }, now);
}

export async function setCouponActive(db: D1Database, actor: string, id: string, active: boolean, now = Date.now()) {
  const r = await db.prepare('UPDATE coupons SET is_active = ? WHERE id = ?').bind(active ? 1 : 0, id).run();
  if (r.meta.changes !== 1) throw notFound('Không tìm thấy mã giảm giá');
  await audit(db, actor, active ? 'coupon.enable' : 'coupon.disable', 'coupon', id, null, { is_active: active ? 1 : 0 }, now);
}
