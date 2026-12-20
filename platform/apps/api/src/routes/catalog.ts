import { Hono } from 'hono';
import { productListQuerySchema } from '@toyoko/shared';
import type { AppEnv } from '../env';
import { notFound } from '../lib/errors';
import { getProduct, listCategories, listProducts } from '../data/catalog';

const PUBLIC_CACHE = 'public, max-age=30, s-maxage=120, stale-while-revalidate=300';

export const catalog = new Hono<AppEnv>()
  .get('/categories', async (c) => {
    c.header('Cache-Control', PUBLIC_CACHE);
    return c.json({ data: await listCategories(c.env.DB) });
  })
  .get('/products', async (c) => {
    const q = productListQuerySchema.parse(c.req.query());
    const { data, total } = await listProducts(c.env.DB, q);
    c.header('Cache-Control', PUBLIC_CACHE);
    return c.json({ data, meta: { page: q.page, limit: q.limit, total, pages: Math.ceil(total / q.limit) } });
  })
  .get('/products/:slug', async (c) => {
    const product = await getProduct(c.env.DB, c.req.param('slug'));
    if (!product) throw notFound('Không tìm thấy sản phẩm');
    c.header('Cache-Control', PUBLIC_CACHE);
    return c.json({ data: product });
  });
