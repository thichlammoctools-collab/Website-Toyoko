import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { notFound } from '../lib/errors';

const PUBLIC_CACHE = 'public, max-age=60, s-maxage=300, stale-while-revalidate=600';

export const content = new Hono<AppEnv>()
  .get('/posts', async (c) => {
    const { results } = await c.env.DB.prepare(
      "SELECT slug, title, excerpt, kind, cover_r2_key, published_at FROM posts WHERE status = 'published' ORDER BY published_at DESC LIMIT 100",
    ).all();
    c.header('Cache-Control', PUBLIC_CACHE);
    return c.json({ data: results });
  })
  .get('/posts/:slug', async (c) => {
    const post = await c.env.DB.prepare("SELECT * FROM posts WHERE slug = ? AND status = 'published'").bind(c.req.param('slug')).first();
    if (!post) throw notFound('Không tìm thấy bài viết');
    c.header('Cache-Control', PUBLIC_CACHE);
    return c.json({ data: post });
  })
  .get('/site', async (c) => {
    const row = await c.env.DB.prepare("SELECT value FROM settings WHERE key = 'site'").first<{ value: string }>();
    c.header('Cache-Control', PUBLIC_CACHE);
    return c.json({ data: row ? JSON.parse(row.value) : {} });
  })
  .get('/redirect', async (c) => {
    const path = c.req.query('path') ?? '';
    const row = await c.env.DB.prepare('SELECT to_path, status_code FROM redirects WHERE from_path = ?').bind(path).first();
    if (!row) throw notFound();
    c.header('Cache-Control', PUBLIC_CACHE);
    return c.json({ data: row });
  });
