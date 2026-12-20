import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { notFound } from '../lib/errors';

/** Phục vụ ảnh/file công khai từ R2 (products/*, site/*). Cache lâu trên trình duyệt và CDN. */
export const media = new Hono<AppEnv>().get('/:folder{(products|site|categories|posts)}/:name', async (c) => {
  const key = `${c.req.param('folder')}/${c.req.param('name')}`;
  const cache = caches.default;
  const cached = await cache.match(c.req.raw);
  if (cached) return new Response(cached.body, cached);

  const obj = await c.env.MEDIA.get(key);
  if (!obj) throw notFound('Không tìm thấy ảnh');
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  if (!headers.get('content-type')) headers.set('content-type', guessType(key));
  headers.set('etag', obj.httpEtag);
  headers.set('cache-control', 'public, max-age=86400, s-maxage=2592000, immutable');
  const res = new Response(obj.body, { headers });
  c.executionCtx.waitUntil(cache.put(c.req.raw, res.clone()));
  return res;
});

function guessType(key: string): string {
  const ext = key.split('.').pop()?.toLowerCase();
  return ({ webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', svg: 'image/svg+xml', avif: 'image/avif', gif: 'image/gif' } as Record<string, string>)[ext ?? ''] ?? 'application/octet-stream';
}
