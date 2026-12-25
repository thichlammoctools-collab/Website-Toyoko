/** Yêu cầu đặt trước. */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../env';
import type { Flash } from './views';
import { PREORDER_LABEL, PREORDER_TABS, PreordersPage } from './preorder-views';
import { flashOf, pageNo } from './request';
import { searchPreorders, updatePreorder, type PreorderTab } from '../data/preorders';
import { filterOf, filterText, sendList, urlOf } from './list-tools';
import { requireStaff } from './auth';
import { ApiError } from '../lib/errors';

export const preorders = new Hono<AppEnv>();

const tabOf = (c: Context<AppEnv>): PreorderTab => { const t = c.req.query('tab') ?? ''; return t in PREORDER_TABS ? t as PreorderTab : 'open'; };
const preordersPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200) => {
  const tab = tabOf(c); const f = filterOf(c); const page = pageNo(c);
  return c.html(<PreordersPage staff={c.get('staff')} tab={tab} f={f} page={page} {...await searchPreorders(c.env.DB, tab, f, { page })} flash={flash} />, status);
};
preorders.get('/dat-truoc/xuat', requireStaff('orders.read'), requireStaff('exports.write'), (c) => sendList(c, async () => {
  const tab = tabOf(c); const f = filterOf(c); const params = { tab, ...f };
  const { rows } = await searchPreorders(c.env.DB, tab, f, { page: 1, all: true });
  return {
    key: 'dat-truoc', title: `Yêu cầu đặt trước: ${PREORDER_TABS[tab].toLowerCase()}`, filter: filterText(f), notes: ['Tiền tính bằng đồng.'], back: urlOf('/quan-tri/dat-truoc', params), excel: urlOf('/quan-tri/dat-truoc/xuat', { ...params, dang: 'excel' }),
    sheet: { name: 'Đặt trước', tables: [{
      cols: [{ label: 'Khách hàng', kind: 'text', width: 24 }, { label: 'Điện thoại', kind: 'text', width: 14 }, { label: 'Mã hàng', kind: 'text', width: 16 }, { label: 'Sản phẩm', kind: 'text', width: 36 }, { label: 'Số lượng', kind: 'num', sum: true, width: 11 }, { label: 'Đơn giá', kind: 'num' }, { label: 'Tiền sản phẩm', kind: 'num', sum: true },
        { label: 'Trạng thái', kind: 'text', width: 14 }, { label: 'Ngày gửi', kind: 'date' }, { label: 'Người xử lý', kind: 'text' }, { label: 'Ghi chú', kind: 'text', width: 28 }],
      rows: rows.map((r) => [r.name, r.phone, r.sku, r.product_name, r.quantity, r.unit_price, r.unit_price * r.quantity, PREORDER_LABEL[r.status], r.created_at, r.handled_by_name, r.note]),
    }] },
  };
}));
preorders.get('/dat-truoc', requireStaff('orders.read'), (c) => preordersPage(c, flashOf(c)));
preorders.post('/dat-truoc/:id', requireStaff('orders.write'), async (c) => {
  const f = await c.req.parseBody();
  try { await updatePreorder(c.env.DB, c.get('staff').id, c.req.param('id')!, String(f.to ?? ''), String(f.note ?? '')); return c.redirect(`/quan-tri/dat-truoc?ok=${encodeURIComponent('Đã cập nhật yêu cầu đặt trước')}`, 303); }
  catch (e) { if (e instanceof ApiError) return preordersPage(c, { err: e.message }, e.status === 409 ? 409 : 422); throw e; }
});
