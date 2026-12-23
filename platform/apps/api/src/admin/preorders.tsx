/** Yêu cầu đặt trước. */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../env';
import type { Flash } from './views';
import { PreordersPage } from './preorder-views';
import { flashOf, pageNo } from './request';
import { listPreorders, updatePreorder } from '../data/preorders';
import { requireStaff } from './auth';
import { ApiError } from '../lib/errors';

export const preorders = new Hono<AppEnv>();

const preordersPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200) =>
  c.html(<PreordersPage page={pageNo(c)} staff={c.get('staff')} rows={await listPreorders(c.env.DB)} flash={flash} />, status);
preorders.get('/dat-truoc', requireStaff('orders.read'), (c) => preordersPage(c, flashOf(c)));
preorders.post('/dat-truoc/:id', requireStaff('orders.write'), async (c) => {
  const f = await c.req.parseBody();
  try { await updatePreorder(c.env.DB, c.get('staff').id, c.req.param('id')!, String(f.to ?? ''), String(f.note ?? '')); return c.redirect(`/quan-tri/dat-truoc?ok=${encodeURIComponent('Đã cập nhật yêu cầu đặt trước')}`, 303); }
  catch (e) { if (e instanceof ApiError) return preordersPage(c, { err: e.message }, e.status === 409 ? 409 : 422); throw e; }
});
