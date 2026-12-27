/** Soạn, hẹn giờ, xoá bài viết và danh mục bài trong quản trị. */
import { ApiError, notFound } from '../lib/errors';
import { postImageKeys, postText, sanitizePostHtml } from '../lib/post-html';
import { audit, intIn, likeOf, PAGE } from './admin-form';
import { readImageFile, toWebp } from './images';
import { parseSlug } from './slug';

export const MAX_POST_PRODUCTS = 8;
const MAX_CONTENT = 200_000;
export const POST_TABS = ['da-dang', 'hen-gio', 'nhap'] as const;
export type PostTab = (typeof POST_TABS)[number];
export type PostState = 'live' | 'scheduled' | 'draft';
export const postState = (p: { status: string; published_at: number | null }, now: number): PostState => (p.status !== 'published' ? 'draft' : (p.published_at ?? 0) > now ? 'scheduled' : 'live');
const TAB_COND: Record<PostTab, string> = {
  'da-dang': "p.status = 'published' AND p.published_at <= ?1",
  'hen-gio': "p.status = 'published' AND p.published_at > ?1",
  nhap: "p.status <> 'published'",
};

export interface AdminPostRow { id: string; slug: string; title: string; status: string; published_at: number | null; updated_at: number; cover_r2_key: string | null; category_name: string | null }
export interface AdminPost extends Omit<AdminPostRow, 'category_name'> { excerpt: string | null; content_html: string; cover_alt: string | null; category_id: string | null; meta_title: string | null; meta_description: string | null; products: string[] }
export interface AdminPostCategory { id: string; slug: string; name: string; description: string | null; sort_order: number; n: number }

export async function listPostsAdmin(db: D1Database, f: { q?: string; tab?: PostTab; category?: string; page: number }, now = Date.now()) {
  const where = '?1 IS NOT NULL AND (?2 IS NULL OR p.title LIKE ?2 OR p.slug LIKE ?2) AND (?3 IS NULL OR p.category_id = ?3)';
  const args = [now, likeOf(f.q), f.category ?? null];
  const counts = (await db.prepare(`SELECT COUNT(*) AS "all", ${POST_TABS.map((k) => `COALESCE(SUM(${TAB_COND[k]}), 0) AS "${k}"`).join(', ')} FROM posts p WHERE ${where}`).bind(...args).first<Record<PostTab | 'all', number>>())!;
  const total = counts[f.tab ?? 'all'];
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const page = Math.min(f.page, pages);
  const { results } = await db.prepare(`SELECT p.id, p.slug, p.title, p.status, p.published_at, p.updated_at, p.cover_r2_key, c.name AS category_name FROM posts p LEFT JOIN post_categories c ON c.id = p.category_id
    WHERE ${where} AND ${f.tab ? TAB_COND[f.tab] : '1'} ORDER BY ${f.tab === 'hen-gio' ? 'p.published_at' : 'COALESCE(p.published_at, p.updated_at) DESC'}, p.id LIMIT ${PAGE} OFFSET ${(page - 1) * PAGE}`).bind(...args).all<AdminPostRow>();
  return { rows: results, counts, total, page, pages };
}

export async function getPostForEdit(db: D1Database, id: string): Promise<AdminPost> {
  const p = await db.prepare('SELECT id, slug, title, excerpt, content_html, cover_r2_key, cover_alt, category_id, status, meta_title, meta_description, published_at, updated_at FROM posts WHERE id = ?').bind(id).first<Omit<AdminPost, 'products'>>();
  if (!p) throw notFound('Không tìm thấy bài viết');
  const { results } = await db.prepare('SELECT product_id FROM post_products WHERE post_id = ? ORDER BY sort_order').bind(id).all<{ product_id: string }>();
  return { ...p, products: results.map((r) => r.product_id) };
}

/** Giờ hẹn nhập theo giờ Việt Nam, dạng yyyy-mm-ddThh:mm của ô datetime-local. */
const parseVnTime = (v: unknown) => { const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})/.exec(String(v ?? '')); const t = m ? Date.parse(`${m[1]}:00+07:00`) : NaN; return Number.isFinite(t) ? t : null; };

function publishing(f: Record<string, unknown>, before: AdminPost | null, now: number): { status: string; publishedAt: number | null } {
  const past = before?.published_at != null && before.published_at <= now ? before.published_at : null;
  if (f.mode === 'now') return { status: 'published', publishedAt: past ?? now }; // sửa bài đã đăng thì giữ ngày đăng đầu tiên
  if (f.mode === 'later') {
    const at = parseVnTime(f.publish_at);
    if (at == null) throw new ApiError(422, 'bad_time', 'Bạn chọn ngày và giờ hẹn đăng');
    if (at <= now) throw new ApiError(422, 'past_time', 'Giờ hẹn đăng phải sau thời điểm hiện tại');
    if (at > now + 366 * 86_400_000) throw new ApiError(422, 'far_time', 'Chỉ hẹn đăng trong vòng 1 năm');
    return { status: 'published', publishedAt: at };
  }
  return { status: 'draft', publishedAt: past };
}

/** Đổi đường dẫn: link cũ tự chuyển sang link mới, kể cả các link cũ hơn đang trỏ tới nó. */
const redirectStmts = (db: D1Database, from: string, to: string, now: number) => [
  db.prepare('DELETE FROM redirects WHERE from_path = ?').bind(to),
  db.prepare('UPDATE redirects SET to_path = ? WHERE to_path = ?').bind(to, from),
  db.prepare('INSERT OR REPLACE INTO redirects (from_path, to_path, status_code, created_at) VALUES (?, ?, 301, ?)').bind(from, to, now),
];

/** Xoá ảnh đã tải cho bài khi không còn bài nào dùng. */
async function dropUnused(db: D1Database, bucket: R2Bucket, keys: string[]) {
  for (const key of keys) {
    const used = await db.prepare('SELECT 1 AS x FROM posts WHERE cover_r2_key = ?1 OR instr(content_html, ?1) > 0 LIMIT 1').bind(key).first();
    if (!used) await bucket.delete(key);
  }
}
const keysOf = (p: Pick<AdminPost, 'content_html' | 'cover_r2_key'>) => [...postImageKeys(p.content_html), ...(p.cover_r2_key?.startsWith('posts/') ? [p.cover_r2_key] : [])];
/** Nhật ký chỉ ghi số từ của nội dung, không chép cả bài. */
const words = (html: string) => { const t = postText(html); return `${t ? t.split(' ').length : 0} từ`; };
const forAudit = (p: Omit<AdminPost, 'id' | 'updated_at'>) => ({ title: p.title, slug: p.slug, status: p.status, published_at: p.published_at, post_category_id: p.category_id, excerpt: p.excerpt, content: words(p.content_html), image_key: p.cover_r2_key, post_products: p.products, meta_title: p.meta_title, meta_description: p.meta_description });

const line = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max) || null;

/** Có `id` là sửa, không có là tạo mới. `f.product` là danh sách mã sản phẩm liên quan theo thứ tự hiện. */
export async function savePost(db: D1Database, bucket: R2Bucket, actor: string, f: Record<string, unknown>, id?: string, now = Date.now()) {
  const before = id ? await getPostForEdit(db, id) : null;
  const title = line(f.title, 201) ?? '';
  if (title.length < 5 || title.length > 200) throw new ApiError(422, 'bad_title', 'Tiêu đề từ 5 đến 200 ký tự');
  const slug = parseSlug(f.slug, title, 'Đường dẫn bài viết');
  const raw = String(f.content_html ?? '');
  if (raw.length > MAX_CONTENT) throw new ApiError(422, 'too_long', 'Bài viết quá dài, bạn tách thành nhiều bài giúp nhé');
  const content = sanitizePostHtml(raw);
  const { status, publishedAt } = publishing(f, before, now);
  if (status === 'published' && !postText(content)) throw new ApiError(422, 'no_content', 'Bài chưa có nội dung nên chưa đăng được, bạn lưu nháp hoặc viết thêm nhé');
  const cover = String(f.cover_key ?? '') || null;
  if (cover && cover !== before?.cover_r2_key && !(/^posts\/[a-z0-9-]+\.(webp|png|jpg)$/.test(cover) && (await bucket.head(cover)))) throw new ApiError(422, 'bad_cover', 'Ảnh đại diện chưa tải lên được, bạn chọn lại ảnh nhé');
  const category = String(f.category_id ?? '') || null;
  if (category && !(await db.prepare('SELECT 1 AS x FROM post_categories WHERE id = ?').bind(category).first())) throw new ApiError(422, 'bad_category', 'Danh mục bài không tồn tại');
  const wanted = [...new Set([f.product ?? []].flat().map(String).filter(Boolean))];
  if (wanted.length > MAX_POST_PRODUCTS) throw new ApiError(422, 'too_many', `Mỗi bài chọn tối đa ${MAX_POST_PRODUCTS} sản phẩm liên quan`);
  const found = new Set((await db.prepare('SELECT id FROM products WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(wanted)).all<{ id: string }>()).results.map((r) => r.id));
  const next = {
    title, slug, status, published_at: publishedAt, category_id: category, excerpt: line(f.excerpt, 300), content_html: content,
    cover_r2_key: cover, cover_alt: line(f.cover_alt, 200), meta_title: line(f.meta_title, 160), meta_description: line(f.meta_description, 320), products: wanted.filter((x) => found.has(x)),
  };
  const pid = id ?? crypto.randomUUID();
  const values = [next.title, next.slug, next.excerpt, next.content_html, next.cover_r2_key, next.cover_alt, next.category_id, next.status, next.meta_title, next.meta_description, next.published_at, now];
  const stmts = [
    before
      ? db.prepare('UPDATE posts SET title = ?, slug = ?, excerpt = ?, content_html = ?, cover_r2_key = ?, cover_alt = ?, category_id = ?, status = ?, meta_title = ?, meta_description = ?, published_at = ?, updated_at = ? WHERE id = ?').bind(...values, pid)
      : db.prepare("INSERT INTO posts (title, slug, excerpt, content_html, cover_r2_key, cover_alt, category_id, status, meta_title, meta_description, published_at, updated_at, id, created_at, content_md) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '')").bind(...values, pid, now),
    db.prepare('DELETE FROM post_products WHERE post_id = ?').bind(pid),
    ...next.products.map((x, i) => db.prepare('INSERT INTO post_products (post_id, product_id, sort_order) VALUES (?, ?, ?)').bind(pid, x, i)),
    // Bài chưa từng hiện trên web thì không ai giữ link cũ.
    ...(before && before.slug !== slug && before.published_at != null && before.published_at <= now ? redirectStmts(db, `/tin-tuc/${before.slug}`, `/tin-tuc/${slug}`, now) : []),
  ];
  try { await db.batch(stmts); }
  catch (e) { if (String(e).includes('posts.slug')) throw new ApiError(409, 'slug_taken', 'Đường dẫn này đã có bài khác dùng, bạn đổi đường dẫn nhé'); throw e; }
  await audit(db, actor, before ? 'post.update' : 'post.create', 'post', pid, before && forAudit(before), forAudit(next), now);
  if (before) { const kept = new Set(keysOf(next)); await dropUnused(db, bucket, keysOf(before).filter((k) => !kept.has(k))); }
  return { id: pid, state: postState({ status, published_at: publishedAt }, now) };
}

export async function deletePost(db: D1Database, bucket: R2Bucket, actor: string, id: string, now = Date.now()) {
  const before = await getPostForEdit(db, id);
  await db.prepare('DELETE FROM posts WHERE id = ?').bind(id).run();
  await dropUnused(db, bucket, keysOf(before));
  await audit(db, actor, 'post.delete', 'post', id, forAudit(before), null, now);
}

/** Ảnh đại diện và ảnh trong bài tải lên ngay khi chọn; bài chỉ giữ đường dẫn ảnh. */
export async function uploadPostImage(media: { bucket: R2Bucket; images?: ImagesBinding }, file: unknown) {
  const { bytes, kind } = await readImageFile(file);
  const out = await toWebp(media.images, bytes, kind);
  const key = `posts/${crypto.randomUUID()}.${out.ext}`;
  await media.bucket.put(key, out.bytes, { httpMetadata: { contentType: out.type } });
  return { key };
}

// ───────────── Danh mục bài ─────────────
export async function listPostCategories(db: D1Database) {
  return (await db.prepare('SELECT c.id, c.slug, c.name, c.description, c.sort_order, (SELECT COUNT(*) FROM posts p WHERE p.category_id = c.id) AS n FROM post_categories c ORDER BY c.sort_order, c.name').all<AdminPostCategory>()).results;
}
export async function savePostCategory(db: D1Database, actor: string, f: Record<string, unknown>, id?: string, now = Date.now()) {
  const before = id ? await db.prepare('SELECT name, slug, description, sort_order FROM post_categories WHERE id = ?').bind(id).first<{ name: string; slug: string; description: string | null; sort_order: number }>() : null;
  if (id && !before) throw notFound('Không tìm thấy danh mục bài');
  const name = line(f.name, 101) ?? '';
  if (name.length < 2 || name.length > 100) throw new ApiError(422, 'bad_name', 'Tên danh mục từ 2 đến 100 ký tự');
  const slug = parseSlug(f.slug, name, 'Đường dẫn danh mục');
  const next = { name, slug, description: line(f.description, 300), sort_order: intIn(f.sort_order, 0, 9999, 'Thứ tự hiển thị', true) ?? 0 };
  const cid = id ?? crypto.randomUUID();
  try {
    await db.batch([
      before
        ? db.prepare('UPDATE post_categories SET name = ?, slug = ?, description = ?, sort_order = ?, updated_at = ? WHERE id = ?').bind(name, slug, next.description, next.sort_order, now, cid)
        : db.prepare('INSERT INTO post_categories (name, slug, description, sort_order, updated_at, id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(name, slug, next.description, next.sort_order, now, cid, now),
      ...(before && before.slug !== slug ? redirectStmts(db, `/tin-tuc/danh-muc/${before.slug}`, `/tin-tuc/danh-muc/${slug}`, now) : []),
    ]);
  } catch (e) { if (String(e).includes('post_categories.slug')) throw new ApiError(409, 'slug_taken', 'Đường dẫn danh mục đã tồn tại'); throw e; }
  await audit(db, actor, before ? 'post_category.update' : 'post_category.create', 'post_category', cid, before, next, now);
}
export async function deletePostCategory(db: D1Database, actor: string, id: string, now = Date.now()) {
  const before = await db.prepare('SELECT name, slug FROM post_categories WHERE id = ?').bind(id).first();
  if (!before) throw notFound('Không tìm thấy danh mục bài');
  await db.batch([db.prepare('UPDATE posts SET category_id = NULL WHERE category_id = ?').bind(id), db.prepare('DELETE FROM post_categories WHERE id = ?').bind(id)]);
  await audit(db, actor, 'post_category.delete', 'post_category', id, before, null, now);
}
