/** Nhóm khách. */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../env';
import type { Flash } from './views';
import { GroupsPage } from './group-views';
import { deleteGroup, listGroups, saveGroup } from '../data/groups';
import { requireStaff } from './auth';
import { flashOf, pageNo } from './request';
import { ApiError } from '../lib/errors';

export const groups = new Hono<AppEnv>();

const groupsPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200, form?: Record<string, unknown>, editId?: string) => {
  const loc = c.req.query('loc');
  return c.html(<GroupsPage staff={c.get('staff')} rows={await listGroups(c.env.DB)} flash={flash} q={c.req.query('q')?.trim() || undefined} state={loc === 'hoat-dong' ? 'on' : loc === 'da-tat' ? 'off' : undefined} form={form} editId={editId} page={pageNo(c)} />, status);
};
groups.get('/nhom-khach', requireStaff('customers.read'), (c) => groupsPage(c, flashOf(c)));
const groupSave = (path: string, idOf: (c: Context<AppEnv>) => string | null, ok: string) =>
  groups.post(path, requireStaff('groups.write'), async (c) => {
    const form = await c.req.parseBody();
    const id = idOf(c);
    try { await saveGroup(c.env.DB, c.get('staff').id, id, form); return c.redirect(`/quan-tri/nhom-khach?ok=${encodeURIComponent(ok)}`, 303); }
    catch (e) { if (e instanceof ApiError) return groupsPage(c, { err: e.message }, e.status === 409 ? 409 : 422, form, id ?? undefined); throw e; }
  });
groupSave('/nhom-khach', () => null, 'Đã tạo nhóm');
groupSave('/nhom-khach/:id', (c) => c.req.param('id')!, 'Đã lưu nhóm');
groups.post('/nhom-khach/:id/xoa', requireStaff('groups.write'), async (c) => {
  try { await deleteGroup(c.env.DB, c.get('staff').id, c.req.param('id')!); return c.redirect(`/quan-tri/nhom-khach?ok=${encodeURIComponent('Đã xoá nhóm')}`, 303); }
  catch (e) { if (e instanceof ApiError) return groupsPage(c, { err: e.message }, e.status === 409 ? 409 : 422); throw e; }
});
