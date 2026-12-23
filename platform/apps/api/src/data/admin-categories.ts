import { readImageFile, toWebp } from './images';
import { ApiError, notFound } from '../lib/errors';
import { parseSlug } from './slug';
import { audit, intIn } from './admin-form';

// ───────────── Danh mục ─────────────
export interface AdminCategory { id: string; slug: string; name: string; sort_order: number; description: string | null; is_visible: number; product_count: number; image_key: string | null; cover_key: string | null }
/** Nơi lưu ảnh danh mục: R2 và (nếu có) Cloudflare Images để thu nhỏ. */
interface CategoryMedia { bucket: R2Bucket; images?: ImagesBinding }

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
