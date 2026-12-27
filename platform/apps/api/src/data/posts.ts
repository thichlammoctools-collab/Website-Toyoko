/** Bài viết hiện trên website: chỉ bài đã đăng và đã tới giờ hẹn. */
import type { ProductCard } from './catalog';
import { listProducts } from './catalog';
import { productListQuerySchema } from '@toyoko/shared';

export interface PostCard { id: string; slug: string; title: string; excerpt: string | null; content_html: string; cover_r2_key: string | null; cover_alt: string | null; published_at: number | null; updated_at: number; category_slug: string | null; category_name: string | null }
export interface PostDetail extends PostCard { meta_title: string | null; meta_description: string | null; status: string }
export interface PostCategory { id: string; slug: string; name: string; description: string | null; n: number; updated_at: number }

/** Điều kiện hiện trên web; `?1` là giờ hiện tại. */
export const LIVE = "p.status = 'published' AND p.published_at <= ?1";
const COLS = 'p.id, p.slug, p.title, p.excerpt, p.content_html, p.cover_r2_key, p.cover_alt, p.published_at, p.updated_at, c.slug AS category_slug, c.name AS category_name';
const FROM = 'FROM posts p LEFT JOIN post_categories c ON c.id = p.category_id';
export const POSTS_PER_PAGE = 12;

export async function listPosts(db: D1Database, f: { category?: string; page: number }, now = Date.now()) {
  const where = `${LIVE} AND (?2 IS NULL OR c.slug = ?2)`;
  const total = (await db.prepare(`SELECT COUNT(*) AS n ${FROM} WHERE ${where}`).bind(now, f.category ?? null).first<{ n: number }>())!.n;
  const pages = Math.max(1, Math.ceil(total / POSTS_PER_PAGE));
  const page = Math.min(f.page, pages);
  const { results } = await db.prepare(`SELECT ${COLS} ${FROM} WHERE ${where} ORDER BY p.published_at DESC, p.id LIMIT ${POSTS_PER_PAGE} OFFSET ${(page - 1) * POSTS_PER_PAGE}`).bind(now, f.category ?? null).all<PostCard>();
  return { posts: results, total, page, pages };
}

/** Bài mới nhất cho trang chủ. */
export const latestPosts = async (db: D1Database, limit: number, now = Date.now()) => (await db.prepare(`SELECT ${COLS} ${FROM} WHERE ${LIVE} ORDER BY p.published_at DESC, p.id LIMIT ?2`).bind(now, limit).all<PostCard>()).results;

/** Danh mục bài có ít nhất một bài đang hiện. */
export async function livePostCategories(db: D1Database, now = Date.now()) {
  return (await db.prepare(`SELECT c.id, c.slug, c.name, c.description, COUNT(*) AS n, MAX(MAX(p.updated_at, p.published_at)) AS updated_at FROM post_categories c JOIN posts p ON p.category_id = c.id WHERE ${LIVE} GROUP BY c.id ORDER BY c.sort_order, c.name`).bind(now).all<PostCategory>()).results;
}

/** `by` là đường dẫn của bài đang hiện, hoặc mã bài khi xem trước trong quản trị. */
export async function getPost(db: D1Database, by: { slug: string } | { id: string }, now = Date.now()) {
  const where = 'slug' in by ? `${LIVE} AND p.slug = ?2` : '?1 IS NOT NULL AND p.id = ?2';
  const post = await db.prepare(`SELECT ${COLS}, p.meta_title, p.meta_description, p.status ${FROM} WHERE ${where}`).bind(now, 'slug' in by ? by.slug : by.id).first<PostDetail>();
  if (!post) return null;
  const [{ results: ids }, { results: more }, categories] = await Promise.all([
    db.prepare('SELECT product_id AS id FROM post_products WHERE post_id = ? ORDER BY sort_order').bind(post.id).all<{ id: string }>(),
    db.prepare(`SELECT ${COLS} ${FROM} WHERE ${LIVE} AND p.id <> ?2 ORDER BY (c.slug IS ?3) DESC, p.published_at DESC LIMIT 5`).bind(now, post.id, post.category_slug).all<PostCard>(),
    livePostCategories(db, now),
  ]);
  const order = ids.map((x) => x.id);
  const products: ProductCard[] = order.length ? (await listProducts(db, productListQuerySchema.parse({ limit: order.length }), { ids: order }, now)).data.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)) : [];
  return { post, products, more, categories };
}
