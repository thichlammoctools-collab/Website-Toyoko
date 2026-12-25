/** Khách lẻ. */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../env';
import type { Flash } from './views';
import { flashOf, pageNo, qOf } from './request';
import { createAccount, deleteAccount, listAccounts, parseAccountFilter, setAccountType } from '../data/dealers';
import { CustomersPage } from './customer-views';
import { filterText, sendList, urlOf } from './list-tools';
import { requireStaff } from './auth';
import { ApiError } from '../lib/errors';

export const customers = new Hono<AppEnv>();

const customersPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200, form?: Record<string, unknown>, editId?: string) => {
  const q = qOf(c); const page = pageNo(c); const filter = parseAccountFilter((k) => c.req.query(k));
  return c.html(<CustomersPage staff={c.get('staff')} {...(await listAccounts(c.env.DB, { q, type: 'retail', page, ...filter }))} page={page} q={q} filter={filter} flash={flash} form={form} editId={editId} />, status);
};
customers.get('/khach-hang', requireStaff('customers.read'), (c) => {
  // Liên kết cũ tới tab Đại lý: chuyển sang trang Đại lý.
  if (c.req.query('type') === 'dealer') return c.redirect(`/quan-tri/dai-ly${c.req.query('q') ? `?q=${encodeURIComponent(c.req.query('q')!)}` : ''}`, 302);
  return customersPage(c, flashOf(c));
});
customers.get('/khach-hang/xuat', requireStaff('customers.read'), requireStaff('exports.write'), (c) => sendList(c, async () => {
  const q = qOf(c); const filter = parseAccountFilter((k) => c.req.query(k)); const params = { q, don: filter.orders, 'tham-gia': filter.joined };
  const { rows } = await listAccounts(c.env.DB, { q, type: 'retail', page: 1, all: true, ...filter });
  return {
    key: 'khach-hang', title: 'Danh sách khách hàng', filter: [filterText({ q }), filter.orders && (filter.orders === 'co' ? 'đã có đơn' : 'chưa có đơn'), filter.joined && `tham gia trong ${filter.joined} ngày`].filter(Boolean).join(', '),
    back: urlOf('/quan-tri/khach-hang', params), excel: urlOf('/quan-tri/khach-hang/xuat', { ...params, dang: 'excel' }),
    sheet: { name: 'Khách hàng', tables: [{
      cols: [{ label: 'Họ tên', kind: 'text', width: 26 }, { label: 'Điện thoại', kind: 'text', width: 14 }, { label: 'Email', kind: 'text', width: 30 }, { label: 'Số đơn', kind: 'num', sum: true, width: 10 }, { label: 'Ngày tham gia', kind: 'date' }, { label: 'Đăng nhập gần nhất', kind: 'date', width: 18 }],
      rows: rows.map((r) => [r.name, r.contact_phone || r.zalo_phone || null, r.email, r.orders, r.created_at, r.last_login_at]),
    }] },
  };
}));
customers.post('/khach-hang', requireStaff('customers.write'), async (c) => {
  const f = await c.req.parseBody();
  try {
    await createAccount(c.env.DB, c.get('staff').id, { ...f, type: 'retail' });
    return c.redirect(`/quan-tri/khach-hang?ok=${encodeURIComponent('Đã tạo khách hàng')}`, 303);
  } catch (e) {
    if (e instanceof ApiError) return customersPage(c, { err: e.message }, e.status === 409 ? 409 : 422, f);
    throw e;
  }
});
const accountOf = (db: D1Database, id: string) => db.prepare('SELECT email, type FROM customer_accounts WHERE id = ?').bind(id).first<{ email: string; type: string }>();
customers.post('/khach-hang/:id', requireStaff('customers.write'), async (c) => {
  const f = await c.req.parseBody(); const id = c.req.param('id')!;
  // Đại lý chỉ sửa ở trang Đại lý, để form cũ còn mở không vô tình hạ đại lý thành khách lẻ.
  if ((await accountOf(c.env.DB, id))?.type === 'dealer') return customersPage(c, { err: 'Tài khoản này là đại lý, vui lòng sửa ở trang Đại lý' }, 422);
  try { await setAccountType(c.env.DB, c.get('staff').id, id, { ...f, type: 'retail' }); return c.redirect(`/quan-tri/khach-hang?ok=${encodeURIComponent('Đã cập nhật khách hàng')}`, 303); }
  catch (e) { if (e instanceof ApiError) return customersPage(c, { err: e.message }, e.status === 409 ? 409 : 422, f, id); throw e; }
});
customers.post('/khach-hang/:id/thanh-dai-ly', requireStaff('customers.write'), async (c) => {
  const id = c.req.param('id')!;
  try {
    await setAccountType(c.env.DB, c.get('staff').id, id, { type: 'dealer' });
    const q = encodeURIComponent((await accountOf(c.env.DB, id))!.email);
    return c.redirect(`/quan-tri/dai-ly?q=${q}&ok=${encodeURIComponent('Đã chuyển thành đại lý')}`, 303);
  } catch (e) { if (e instanceof ApiError) return customersPage(c, { err: e.message }, 422); throw e; }
});
customers.post('/khach-hang/:id/xoa', requireStaff('customers.write'), async (c) => {
  try { await deleteAccount(c.env.DB, c.get('staff').id, c.req.param('id')!, 'retail'); return c.redirect(`/quan-tri/khach-hang?ok=${encodeURIComponent('Đã xoá khách hàng')}`, 303); }
  catch (e) { if (e instanceof ApiError) return customersPage(c, { err: e.message }, e.status === 409 ? 409 : 422); throw e; }
});
