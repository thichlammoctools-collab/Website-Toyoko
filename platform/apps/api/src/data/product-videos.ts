import { ApiError, notFound } from '../lib/errors';
import { resolveVideoLink, videoInfo, type VideoProvider } from '../lib/video-link';
import { audit } from './admin-form';

export const MAX_VIDEOS = 12;
export const VIDEO_SOURCES = { customer: 'Khách hàng', partner: 'Đối tác', shop: 'Toyoko' } as const;
export type VideoSource = keyof typeof VIDEO_SOURCES;
export interface ProductVideo { id: string; provider: VideoProvider; video_id: string; url: string; title: string | null; author: string | null; source: VideoSource; is_vertical: number }

export const videosQuery = (db: D1Database, productId: string) =>
  db.prepare('SELECT id, provider, video_id, url, title, author, source, is_vertical FROM product_videos WHERE product_id = ? ORDER BY sort_order, created_at, id').bind(productId);

const parseSource = (v: unknown): VideoSource => {
  const s = String(v ?? 'customer');
  if (!Object.hasOwn(VIDEO_SOURCES, s)) throw new ApiError(422, 'bad_source', 'Nguồn video không hợp lệ');
  return s as VideoSource;
};

/** Thêm một hoặc nhiều link, mỗi link một dòng. Một link sai thì không thêm link nào; video đã có thì bỏ qua. */
export async function addProductVideos(db: D1Database, actor: string, productId: string, f: Record<string, unknown>, now = Date.now()) {
  const source = parseSource(f.source);
  const lines = [...new Set(String(f.links ?? '').split(/\s+/).filter(Boolean))];
  if (!lines.length) throw new ApiError(422, 'no_link', 'Chưa dán link video');
  if (!(await db.prepare('SELECT 1 AS x FROM products WHERE id = ?').bind(productId).first())) throw notFound('Không tìm thấy sản phẩm');
  const old = (await videosQuery(db, productId).all<ProductVideo>()).results;
  const room = MAX_VIDEOS - old.length;
  if (lines.length > MAX_VIDEOS) throw new ApiError(422, 'too_many', `Mỗi sản phẩm tối đa ${MAX_VIDEOS} video`);

  const found = await Promise.all(lines.map(async (line) => {
    const short = line.length > 80 ? `${line.slice(0, 80)}…` : line;
    const link = await resolveVideoLink(line);
    if (!link) throw new ApiError(422, 'bad_link', `Không đọc được link "${short}". Hãy dán link của một video YouTube hoặc TikTok.`);
    const info = await videoInfo(link);
    if (info.state === 'missing') throw new ApiError(422, 'video_missing', `Video "${short}" không còn hoặc đang để riêng tư`);
    if (info.state === 'blocked') throw new ApiError(422, 'video_blocked', `Chủ video "${short}" không cho phát trên website khác`);
    return info.state === 'ok' ? { ...link, title: info.title, author: info.author ?? link.author, vertical: info.vertical ?? link.vertical } : { ...link, title: null };
  }));
  const seen = new Set(old.map((v) => `${v.provider}:${v.video_id}`));
  const fresh = found.filter((v) => { const k = `${v.provider}:${v.videoId}`; return !seen.has(k) && !!seen.add(k); });
  if (!fresh.length) throw new ApiError(409, 'video_taken', 'Video này đã có trong sản phẩm');
  if (fresh.length > room) throw new ApiError(422, 'too_many', `Mỗi sản phẩm tối đa ${MAX_VIDEOS} video, hiện còn thêm được ${Math.max(0, room)}`);
  const m = await db.prepare('SELECT COALESCE(MAX(sort_order), -1) AS m FROM product_videos WHERE product_id = ?').bind(productId).first<{ m: number }>();
  await db.batch(fresh.map((v, i) =>
    db.prepare('INSERT OR IGNORE INTO product_videos (id, product_id, provider, video_id, url, title, author, source, is_vertical, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), productId, v.provider, v.videoId, v.url, v.title?.slice(0, 200) ?? null, v.author?.slice(0, 100) ?? null, source, v.vertical ? 1 : 0, (m?.m ?? -1) + 1 + i, now)));
  await audit(db, actor, 'product.video_add', 'product', productId, null, { links: fresh.map((v) => v.url), video_source: source }, now);
}

async function videoOf(db: D1Database, productId: string, id: string) {
  const v = (await videosQuery(db, productId).all<ProductVideo>()).results.find((x) => x.id === id);
  if (!v) throw notFound('Không tìm thấy video');
  return v;
}

export async function updateProductVideo(db: D1Database, actor: string, productId: string, id: string, f: Record<string, unknown>, now = Date.now()) {
  const v = await videoOf(db, productId, id);
  const title = String(f.title ?? '').trim().slice(0, 200) || null;
  const source = parseSource(f.source);
  await db.prepare('UPDATE product_videos SET title = ?, source = ? WHERE id = ?').bind(title, source, id).run();
  await audit(db, actor, 'product.video_update', 'product', productId, { title: v.title, video_source: v.source }, { title, video_source: source }, now);
}

export async function makeFirstVideo(db: D1Database, actor: string, productId: string, id: string, now = Date.now()) {
  const v = await videoOf(db, productId, id);
  await db.prepare('UPDATE product_videos SET sort_order = (SELECT MIN(sort_order) FROM product_videos WHERE product_id = ?1) - 1 WHERE id = ?2').bind(productId, id).run();
  await audit(db, actor, 'product.video_first', 'product', productId, null, { links: [v.url] }, now);
}

export async function deleteProductVideo(db: D1Database, actor: string, productId: string, id: string, now = Date.now()) {
  const v = await videoOf(db, productId, id);
  await db.prepare('DELETE FROM product_videos WHERE id = ?').bind(id).run();
  await audit(db, actor, 'product.video_delete', 'product', productId, { links: [v.url], title: v.title }, null, now);
}
