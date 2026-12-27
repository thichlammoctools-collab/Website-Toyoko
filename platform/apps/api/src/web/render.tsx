import type { Context } from 'hono';
import type { AppEnv } from '../env';
import { Layout, type Seo } from './layout';
import type { Child } from 'hono/jsx';
import { getSite, listCategories } from '../data/catalog';
import { runningPromotions } from '../data/promotions';
import { PromoStrip } from './promo';
import { SellingContext } from './selling';
import { hasPosts } from '../data/posts';
import { getStorefront } from '../data/storefront-config';
import { raw } from 'hono/html';

const HTML_CACHE = 'public, max-age=0, s-maxage=60, stale-while-revalidate=300';

/** Dựng một trang khách: khung trang, thanh khuyến mãi, bộ nhớ đệm và lệnh cho máy tìm kiếm. */
export async function render(c: Context<AppEnv>, seo: Seo, body: Child, opts: { status?: 200 | 404 | 409 | 422 | 429 | 500; q?: string; private?: boolean } = {}) {
  const [site, categories, promos, { selling, company, google }, posts] = await Promise.all([getSite(c.env.DB), listCategories(c.env.DB), runningPromotions(c.env.DB), getStorefront(c.env.DB), hasPosts(c.env.DB)]);
  if (promos.length && !['/thanh-toan', '/khuyen-mai'].includes(seo.canonical) && !seo.canonical.startsWith('/dat-truoc/')) body = <><PromoStrip promos={promos} />{body}</>;
  const origin = new URL(c.req.url).origin;
  if (c.env.APP_ENV !== 'production') seo = { ...seo, noindex: true };
  c.header('Cache-Control', opts.status === 404 || opts.status === 500 || opts.private ? 'no-store' : HTML_CACHE);
  if (seo.noindex) c.header('X-Robots-Tag', 'noindex');
  // Thiếu doctype thì trình duyệt chạy chế độ cũ (quirks), dư khoảng trống dưới ô tìm kiếm.
  return c.html(
    <>{raw('<!DOCTYPE html>')}<SellingContext.Provider value={selling}><Layout seo={seo} site={site} company={company} google={google} categories={categories} origin={origin} posts={posts} q={opts.q}>{body}</Layout></SellingContext.Provider></>,
    opts.status ?? 200,
  );
}
