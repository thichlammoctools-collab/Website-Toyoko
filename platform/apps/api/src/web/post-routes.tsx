/** Mục Bài viết: danh sách, danh mục bài và trang đọc. */
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../env';
import { findRedirect } from '../data/catalog';
import { getPost, listPosts, livePostCategories } from '../data/posts';
import { getStorefront } from '../data/storefront-config';
import { breadcrumbLd } from './components';
import { notFoundPage } from './error-pages';
import { mediaUrl } from './format';
import { articleJsonLd, PostListPage, PostPage, postCategoryPath, postCrumbs, postDescription, postModified, postPath, postTitle, POSTS_TITLE } from './post-pages';
import { render } from './render';

export const postRoutes = new Hono<AppEnv>();

const listPage = async (c: Context<AppEnv>, slug?: string) => {
  const categories = await livePostCategories(c.env.DB);
  const current = slug ? categories.find((x) => x.slug === slug) : undefined;
  if (slug && !current) return moved(c);
  const wanted = Math.max(1, Math.min(1000, Math.floor(Number(c.req.query('page'))) || 1));
  const { posts, total, page, pages } = await listPosts(c.env.DB, { category: slug, page: wanted });
  const path = slug ? postCategoryPath(slug) : '/tin-tuc';
  const at = (n: number) => (n > 1 ? `${path}?page=${n}` : path);
  const title = current?.name ?? 'Bài viết, kinh nghiệm dùng máy cầm tay';
  const cover = posts.find((p) => p.cover_r2_key)?.cover_r2_key;
  return render(c, {
    title: `${title}${page > 1 ? ` – Trang ${page}` : ''} | Toyoko Quang Phú`,
    description: current ? current.description || `Các bài viết về ${current.name.toLowerCase()} của Toyoko Quang Phú.` : 'Kinh nghiệm chọn mua, hướng dẫn sử dụng và bảo quản máy khoan, máy bắt vít, máy mài, máy cắt cầm tay từ Toyoko Quang Phú.',
    canonical: at(page), prev: page > 1 ? at(page - 1) : undefined, next: page < pages ? at(page + 1) : undefined,
    image: cover ? mediaUrl(cover) : undefined, noindex: total === 0,
    jsonLd: [breadcrumbLd(new URL(c.req.url).origin, [{ name: 'Trang chủ', href: '/' }, { name: POSTS_TITLE, href: '/tin-tuc' }, ...(current ? [{ name: current.name }] : [])])],
  }, <PostListPage posts={posts} categories={categories} current={current} page={page} pages={pages} />);
};
/** Đường dẫn đã đổi thì chuyển sang link mới, còn lại là 404. */
const moved = async (c: Context<AppEnv>) => {
  const r = await findRedirect(c.env.DB, c.req.path);
  return r ? c.redirect(r.to_path, r.status_code) : notFoundPage(c);
};

/** Dùng chung cho trang thật và bản xem trước trong quản trị. */
export async function renderPost(c: Context<AppEnv>, found: NonNullable<Awaited<ReturnType<typeof getPost>>>, origin: string, preview?: string) {
  const { post } = found;
  const { company } = await getStorefront(c.env.DB);
  return render(c, {
    title: postTitle(post), description: postDescription(post), canonical: postPath(post.slug), ogType: 'article',
    image: post.cover_r2_key ? mediaUrl(post.cover_r2_key) : undefined, imageAlt: post.cover_alt || post.title, noindex: !!preview,
    article: post.published_at ? { published: post.published_at, modified: postModified(post), section: post.category_name ?? undefined } : undefined,
    jsonLd: preview ? [] : [articleJsonLd(origin, post, company.name), breadcrumbLd(origin, postCrumbs(post))],
  }, <PostPage {...found} origin={origin} preview={preview} />, { private: !!preview });
}

postRoutes.get('/tin-tuc', (c) => listPage(c));
postRoutes.get('/kien-thuc', (c) => c.redirect('/tin-tuc', 301));
postRoutes.get('/tin-tuc/danh-muc/:slug', (c) => listPage(c, c.req.param('slug')));
postRoutes.get('/tin-tuc/:slug', async (c) => {
  const found = await getPost(c.env.DB, { slug: c.req.param('slug') });
  return found ? renderPost(c, found, new URL(c.req.url).origin) : moved(c);
});
