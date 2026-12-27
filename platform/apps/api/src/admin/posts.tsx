/** Bài viết trên website: soạn, hẹn giờ, xem trước, danh mục bài. */
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../env';
import { deletePost, deletePostCategory, getPostForEdit, listPostCategories, listPostsAdmin, POST_TABS, postState, savePost, savePostCategory, uploadPostImage } from '../data/admin-posts';
import { getPost } from '../data/posts';
import { promotionProducts } from '../data/promotions';
import { ApiError, notFound } from '../lib/errors';
import { renderPost } from '../web/post-routes';
import { requireStaff } from './auth';
import { PostCategoriesPage, PostFormPage, PostsPage, postValues, shortTime, type PostValues } from './post-views';
import { flashOf, media, pageNo, qOf, siteOriginOf } from './request';
import type { Flash } from './views';

const BASE = '/quan-tri/bai-viet';
const CATS = `${BASE}/danh-muc`;
export const posts = new Hono<AppEnv>();
posts.use('/bai-viet', requireStaff('posts.write'));
posts.use('/bai-viet/*', requireStaff('posts.write'));

const to = (path: string, ok: string) => `${path}?ok=${encodeURIComponent(ok)}`;
const codeOf = (e: ApiError) => (e.status === 409 ? 409 : e.status === 404 ? 404 : 422);

posts.get('/bai-viet', async (c) => {
  const f = { q: qOf(c), tab: POST_TABS.find((k) => k === c.req.query('loc')), category: c.req.query('dm') || undefined };
  const [list, categories] = await Promise.all([listPostsAdmin(c.env.DB, { ...f, page: pageNo(c) }), listPostCategories(c.env.DB)]);
  return c.html(<PostsPage staff={c.get('staff')} {...list} filter={f} categories={categories} now={Date.now()} flash={flashOf(c)} />);
});

/** Chọn ảnh là tải lên ngay (post-form.js); trả đường dẫn để chèn vào bài. */
posts.post('/bai-viet/anh', async (c) => {
  try { const { key } = await uploadPostImage(media(c), (await c.req.parseBody()).image); return c.json({ key, url: `/media/${key}` }); }
  catch (e) { if (e instanceof ApiError) return c.json({ error: e.message }, 422); throw e; }
});

posts.get('/bai-viet/danh-muc', async (c) => c.html(<PostCategoriesPage staff={c.get('staff')} rows={await listPostCategories(c.env.DB)} siteOrigin={siteOriginOf(c)} flash={flashOf(c)} />));
const catAct = (path: string, ok: string, fn: (c: Context<AppEnv>, f: Record<string, unknown>) => Promise<void>) => posts.post(path, async (c) => {
  const f = await c.req.parseBody();
  try { await fn(c, f); return c.redirect(to(CATS, ok), 303); }
  catch (e) {
    if (!(e instanceof ApiError)) throw e;
    return c.html(<PostCategoriesPage staff={c.get('staff')} rows={await listPostCategories(c.env.DB)} siteOrigin={siteOriginOf(c)} flash={{ err: e.message }} open={path.endsWith('/xoa') ? undefined : { id: c.req.param('id') ?? 'new', values: f }} />, codeOf(e));
  }
});
catAct('/bai-viet/danh-muc', 'Đã tạo danh mục bài', (c, f) => savePostCategory(c.env.DB, c.get('staff').id, f));
catAct('/bai-viet/danh-muc/:id', 'Đã lưu danh mục bài', (c, f) => savePostCategory(c.env.DB, c.get('staff').id, f, c.req.param('id')!));
catAct('/bai-viet/danh-muc/:id/xoa', 'Đã xoá danh mục bài', (c) => deletePostCategory(c.env.DB, c.get('staff').id, c.req.param('id')!));

const formPage = async (c: Context<AppEnv>, id?: string, typed?: PostValues, flash?: Flash, status: 200 | 404 | 409 | 422 = 200) => {
  const post = id ? await getPostForEdit(c.env.DB, id) : undefined;
  const [categories, products] = await Promise.all([listPostCategories(c.env.DB), promotionProducts(c.env.DB)]);
  const now = Date.now();
  return c.html(<PostFormPage staff={c.get('staff')} id={id} v={typed ?? postValues(post, now)} saved={post && { title: post.title, slug: post.slug, state: postState(post, now), at: post.published_at }} categories={categories} products={products} siteOrigin={siteOriginOf(c)} flash={flash} />, status);
};
const save = (path: string) => posts.post(path, async (c) => {
  const id = c.req.param('id');
  const f = await c.req.parseBody({ all: true });
  try {
    const r = await savePost(c.env.DB, c.env.MEDIA, c.get('staff').id, f, id);
    return c.redirect(to(`${BASE}/${r.id}`, r.state === 'live' ? 'Đã đăng bài trên website' : r.state === 'scheduled' ? 'Đã hẹn giờ đăng bài' : 'Đã lưu nháp'), 303);
  } catch (e) {
    if (e instanceof ApiError && e.status !== 404) return formPage(c, id, f, { err: e.message }, codeOf(e));
    throw e;
  }
});
posts.get('/bai-viet/moi', (c) => formPage(c));
save('/bai-viet/moi');
posts.get('/bai-viet/:id', (c) => formPage(c, c.req.param('id'), undefined, flashOf(c)));
save('/bai-viet/:id');
posts.get('/bai-viet/:id/xem', async (c) => {
  const found = await getPost(c.env.DB, { id: c.req.param('id') });
  if (!found) throw notFound('Không tìm thấy bài viết');
  const s = postState(found.post, Date.now());
  return renderPost(c, found, siteOriginOf(c) ?? new URL(c.req.url).origin, `Bản xem trước, lấy theo lần lưu gần nhất. ${s === 'live' ? 'Bài đang hiện trên website.' : s === 'scheduled' ? `Bài sẽ tự đăng lúc ${shortTime(found.post.published_at)}.` : 'Bài chưa đăng, khách chưa xem được.'}`);
});
posts.post('/bai-viet/:id/xoa', async (c) => { await deletePost(c.env.DB, c.env.MEDIA, c.get('staff').id, c.req.param('id')); return c.redirect(to(BASE, 'Đã xoá bài viết'), 303); });
