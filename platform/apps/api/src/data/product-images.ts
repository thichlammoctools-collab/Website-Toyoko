import { readImageFile, toWebp } from './images';
import { ApiError, notFound } from '../lib/errors';
import { audit } from './admin-form';

const MAX_IMAGES = 12;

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
  const img = await db.prepare('SELECT im.id, im.alt, p.name FROM product_images im JOIN products p ON p.id = im.product_id WHERE im.id = ? AND im.product_id = ?').bind(imageId, productId).first<{ id: string; alt: string | null; name: string }>();
  if (!img) throw notFound('Không tìm thấy ảnh');
  // Trùng tên sản phẩm thì để trống, web tự lấy theo tên hiện tại kể cả khi đổi tên sau này.
  const text = alt.trim().slice(0, 200);
  const nextAlt = text && text !== img.name ? text : null;
  await db.prepare('UPDATE product_images SET alt = ? WHERE id = ?').bind(nextAlt, imageId).run();
  await audit(db, actor, 'product.image_alt', 'product', productId, { imageId, alt: img.alt }, { imageId, alt: nextAlt }, now);
}
