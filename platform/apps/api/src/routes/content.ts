import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { LIVE } from '../data/posts';
import { notFound } from '../lib/errors';

const PUBLIC_CACHE = 'public, max-age=60, s-maxage=300, stale-while-revalidate=600';

export const content = new Hono<AppEnv>()
  .get('/posts', async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT p.slug, p.title, p.excerpt, p.cover_r2_key, p.published_at FROM posts p WHERE ${LIVE} ORDER BY p.published_at DESC LIMIT 100`,
    ).bind(Date.now()).all();
    c.header('Cache-Control', PUBLIC_CACHE);
    return c.json({ data: results });
  })
  .get('/posts/:slug', async (c) => {
    const post = await c.env.DB.prepare(`SELECT p.slug, p.title, p.excerpt, p.content_html, p.cover_r2_key, p.cover_alt, p.published_at, p.updated_at FROM posts p WHERE ${LIVE} AND p.slug = ?2`).bind(Date.now(), c.req.param('slug')).first();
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
