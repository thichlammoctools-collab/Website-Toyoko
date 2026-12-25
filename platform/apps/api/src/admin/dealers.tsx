/** Đại lý: hồ sơ, doanh số và hạng. */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../env';
import type { Flash } from './views';
import { flashOf, pageNo, qOf, str } from './request';
import { chartRange, dealerBoard, dealerCharts, dealerDetail, filterDealers, parseDealerFilter } from '../data/dealer-stats';
import { assignGroup, debtSummary, listGroups } from '../data/groups';
import { filterText, sendList, urlOf } from './list-tools';
import { can, requireStaff } from './auth';
import { DealerDetailPage, DealersPage } from './dealer-views';
import { createAccount, deleteAccount, setAccountType } from '../data/dealers';
import { ApiError } from '../lib/errors';
import { vnDay } from '../lib/vn-time';

export const dealers = new Hono<AppEnv>();

const dealersPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200, form?: Record<string, unknown>, editId?: string) => {
  const q = qOf(c); const filter = parseDealerFilter((k) => c.req.query(k));
  const [all, groups, debts, waiting] = await Promise.all([
    dealerBoard(c.env.DB), listGroups(c.env.DB), can(c.get('staff'), 'debts.read') ? debtSummary(c.env.DB) : undefined,
    c.env.DB.prepare("SELECT COUNT(*) AS n FROM dealer_applications WHERE status = 'new'").first<{ n: number }>(),
  ]);
  return c.html(<DealersPage page={pageNo(c)} staff={c.get('staff')} rows={all} matched={filterDealers(all, { ...filter, q, tab: undefined })} debts={debts} waiting={waiting?.n ?? 0} groups={groups} q={q} filter={filter} flash={flash} form={form} editId={editId} />, status);
};
dealers.get('/dai-ly', requireStaff('customers.read'), (c) => dealersPage(c, flashOf(c)));
dealers.get('/dai-ly/xuat', requireStaff('customers.read'), requireStaff('exports.write'), (c) => sendList(c, async () => {
  const q = qOf(c); const filter = parseDealerFilter((k) => c.req.query(k));
  const params = Object.fromEntries(['q', 'loc', 'don', 'tham-gia', 'nhom', 'sale', 'han'].map((k) => [k, c.req.query(k)]));
  const rows = filterDealers(await dealerBoard(c.env.DB), { ...filter, q });
  const debts = can(c.get('staff'), 'debts.read') ? new Map((await debtSummary(c.env.DB)).map((d) => [d.id, d])) : null;
  return {
    key: 'dai-ly', title: 'Danh sách đại lý', filter: [filterText({ q }), Object.entries(params).some(([k, v]) => k !== 'q' && v) && 'theo các ô lọc đang chọn'].filter(Boolean).join(', '),
    notes: ['Tiền tính bằng đồng. Doanh số tính trong 12 tháng gần nhất.'], back: urlOf('/quan-tri/dai-ly', params), excel: urlOf('/quan-tri/dai-ly/xuat', { ...params, dang: 'excel' }),
    sheet: { name: 'Đại lý', tables: [{
      cols: [{ label: 'Đại lý', kind: 'text', width: 28 }, { label: 'Người liên hệ', kind: 'text' }, { label: 'Điện thoại', kind: 'text', width: 14 }, { label: 'Email', kind: 'text', width: 28 }, { label: 'Mã số thuế', kind: 'text', width: 15 }, { label: 'Nhóm', kind: 'text' }, { label: 'Nhân viên phụ trách', kind: 'text' },
        { label: 'Đơn 12 tháng', kind: 'num', sum: true, width: 13 }, { label: 'Doanh số 12 tháng', kind: 'num', sum: true, width: 18 }, ...(debts ? [{ label: 'Còn nợ', kind: 'num' as const, sum: true }, { label: 'Quá hạn', kind: 'num' as const, sum: true }] : []), { label: 'Ngày tham gia', kind: 'date' }],
      rows: rows.map((r) => [r.company_name || r.name || r.email, r.contact_name, r.contact_phone || r.zalo_phone || null, r.email, r.tax_code, r.group_name, r.sales_name, r.orders, r.sales, ...(debts ? [debts.get(r.id)?.owed ?? 0, debts.get(r.id)?.overdue ?? 0] : []), r.created_at]),
    }] },
  };
}));
dealers.post('/dai-ly', requireStaff('customers.write'), async (c) => {
  const f = await c.req.parseBody();
  try {
    await createAccount(c.env.DB, c.get('staff').id, { ...f, type: 'dealer' });
    return c.redirect(`/quan-tri/dai-ly?ok=${encodeURIComponent('Đã tạo đại lý')}`, 303);
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    const retail = e.code === 'duplicate_email' && await c.env.DB.prepare("SELECT 1 AS x FROM customer_accounts WHERE email = ? AND type = 'retail'").bind(str(f.email).trim().toLowerCase()).first();
    return dealersPage(c, { err: retail ? 'Email này đang là khách lẻ. Vào trang Khách hàng, bấm Sửa rồi chọn Chuyển thành đại lý.' : e.message }, e.status === 409 ? 409 : 422, f);
  }
});
dealers.post('/dai-ly/:id', requireStaff('customers.write'), async (c) => {
  const f = await c.req.parseBody(); const id = c.req.param('id')!;
  try { await setAccountType(c.env.DB, c.get('staff').id, id, { ...f, type: 'dealer' }); return c.redirect(`/quan-tri/dai-ly?ok=${encodeURIComponent('Đã cập nhật đại lý')}`, 303); }
  catch (e) { if (e instanceof ApiError) return dealersPage(c, { err: e.message }, e.status === 409 ? 409 : 422, f, id); throw e; }
});
dealers.post('/dai-ly/:id/thanh-khach-le', requireStaff('customers.write'), async (c) => {
  try { await setAccountType(c.env.DB, c.get('staff').id, c.req.param('id')!, { type: 'retail', group_id: '' }); return c.redirect(`/quan-tri/dai-ly?ok=${encodeURIComponent('Đã chuyển về khách lẻ')}`, 303); }
  catch (e) { if (e instanceof ApiError) return dealersPage(c, { err: e.message }, 422); throw e; }
});
dealers.get('/dai-ly/:id', requireStaff('customers.read'), async (c) => {
  const d = await dealerDetail(c.env.DB, c.req.param('id')!);
  if (!d) return c.notFound();
  const q = { ky: c.req.query('ky'), tu: c.req.query('tu'), den: c.req.query('den') };
  const charts = await dealerCharts(c.env.DB, d.acc.email, chartRange(q), c.req.query('theo') === 'so-luong' ? 'so-luong' : 'tien');
  return c.html(<DealerDetailPage staff={c.get('staff')} d={d} charts={charts} flash={flashOf(c)} />);
});
dealers.post('/dai-ly/:id/ap-dung-hang', requireStaff('customers.write'), async (c) => {
  try { const f = await c.req.parseBody(); await assignGroup(c.env.DB, c.get('staff').id, c.req.param('id')!, { group_id: f.group_id, starts_on: vnDay(Date.now()) }); return c.redirect(`/quan-tri/dai-ly?ok=${encodeURIComponent('Đã áp dụng hạng cho đại lý')}`, 303); }
  catch (e) { if (e instanceof ApiError) return dealersPage(c, { err: e.message }, 422); throw e; }
});
dealers.post('/dai-ly/:id/xoa', requireStaff('customers.write'), async (c) => {
  try { await deleteAccount(c.env.DB, c.get('staff').id, c.req.param('id')!, 'dealer'); return c.redirect(`/quan-tri/dai-ly?ok=${encodeURIComponent('Đã xoá đại lý')}`, 303); }
  catch (e) { if (e instanceof ApiError) return dealersPage(c, { err: e.message }, e.status === 409 ? 409 : 422); throw e; }
});
