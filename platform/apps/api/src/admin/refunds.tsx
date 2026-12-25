/** Yêu cầu hoàn tiền. */
import { Hono } from 'hono';
import type { Context, MiddlewareHandler } from 'hono';
import type { AppEnv } from '../env';
import { REFUND_TABS, RefundsPage } from './refund-list-view';
import { searchRefunds, type RefundStatus } from '../data/refund-list';
import { filterOf, filterText, sendList, urlOf } from './list-tools';
import { pageNo } from './request';
import { METHOD_LABEL } from './payment-views';
import { can, requireStaff } from './auth';
import { REFUND_VIEW } from './permissions';
import { completeRefund } from '../data/payments';
import { returnGoods } from '../data/goods-return';
import { ApiError } from '../lib/errors';
import { cancelRefundRequest, canRequestRefund, createRefundRequest, getRefundable, searchRefundable } from '../data/refunds';
import { RefundFormPage, RefundPickPage } from './refund-views';

export const refundRoutes = new Hono<AppEnv>();

const tabOf = (c: Context<AppEnv>): RefundStatus => { const t = c.req.query('tab') ?? ''; return t in REFUND_TABS ? t as RefundStatus : 'pending'; };
const refunds = async (c: Context<AppEnv>, flash?: { ok?: string; err?: string }, status: 200 | 409 | 422 = 200) => {
  const tab = tabOf(c); const f = filterOf(c); const page = pageNo(c);
  return c.html(<RefundsPage staff={c.get('staff')} tab={tab} f={f} page={page} {...await searchRefunds(c.env.DB, tab, f, { page })} flash={flash} />, status);
};
refundRoutes.get('/hoan-tien/xuat', requireStaff(REFUND_VIEW), requireStaff('exports.write'), (c) => sendList(c, async () => {
  const tab = tabOf(c); const f = filterOf(c); const params = { tab, ...f };
  const { rows } = await searchRefunds(c.env.DB, tab, f, { page: 1, all: true });
  return {
    key: 'hoan-tien', title: `Hoàn tiền: ${REFUND_TABS[tab].toLowerCase()}`, filter: filterText(f), notes: ['Tiền tính bằng đồng.'], back: urlOf('/quan-tri/hoan-tien', params), excel: urlOf('/quan-tri/hoan-tien/xuat', { ...params, dang: 'excel' }),
    sheet: { name: 'Hoàn tiền', tables: [{
      cols: [{ label: 'Mã đơn', kind: 'text', width: 16 }, { label: 'Khách hàng', kind: 'text', width: 24 }, { label: 'Điện thoại', kind: 'text', width: 14 }, { label: 'Số tiền', kind: 'num', sum: true }, { label: 'Lý do', kind: 'text', width: 32 },
        { label: 'Ngày tạo', kind: 'date' }, { label: 'Người tạo', kind: 'text' }, { label: 'Ngày xử lý', kind: 'date' }, { label: 'Người xử lý', kind: 'text' }, { label: 'Hình thức', kind: 'text', width: 14 }, { label: 'Ghi chú', kind: 'text', width: 24 }],
      rows: rows.map((r) => [r.code, r.customer_name, r.customer_phone, r.amount, r.reason, r.created_at, r.created_by_name ?? 'Hệ thống', r.resolved_at, r.resolved_by_name, r.method && (r.method === 'payos' ? 'PayOS' : METHOD_LABEL[r.method] ?? r.method), r.note]),
    }] },
  };
}));
refundRoutes.get('/hoan-tien', requireStaff(REFUND_VIEW), (c) => refunds(c, c.req.query('ok') ? { ok: c.req.query('ok')! } : undefined));
refundRoutes.post('/hoan-tien/:id/hoan-xong', requireStaff('refunds.write'), async (c) => {
  const f = await c.req.parseBody();
  const method = ['bank_transfer', 'cash', 'payos'].includes(String(f.method)) ? String(f.method) : 'bank_transfer';
  try {
    await completeRefund(c.env.DB, c.req.param('id')!, { staffId: c.get('staff').id, method, note: String(f.note ?? '').slice(0, 300) || undefined });
    let msg = 'Đã ghi nhận hoàn tiền';
    if (f.restock && can(c.get('staff'), 'inventory.write')) {
      // Tiền đã ghi nhận xong; không nhập được kho thì vẫn giữ và chỉ chỗ làm tiếp.
      const req = await c.env.DB.prepare('SELECT order_id FROM refund_requests WHERE id = ?').bind(c.req.param('id')!).first<{ order_id: string }>();
      try { msg += `, đã nhập lại ${await returnGoods(c.env.DB, c.get('staff').id, req!.order_id)} sản phẩm vào kho`; }
      catch (e) { if (!(e instanceof ApiError)) throw e; msg += `. Chưa nhập kho: ${e.message}`; }
    }
    return c.redirect('/quan-tri/hoan-tien?ok=' + encodeURIComponent(msg), 303);
  } catch (e) {
    if (e instanceof ApiError) return refunds(c, { err: e.message }, 409);
    throw e;
  }
});

// Nhân viên bán hàng (orders.write) hoặc người duyệt (refunds.write) đều tạo được yêu cầu; chỉ refunds.write ghi nhận "Đã hoàn".
const refundCreator: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!canRequestRefund(c.get('staff'))) return c.html('<p>Bạn không có quyền thực hiện thao tác này.</p>', 403);
  await next();
};
refundRoutes.get('/hoan-tien/tao', requireStaff('orders.read'), refundCreator, async (c) => {
  const staff = c.get('staff');
  const code = c.req.query('don');
  const q = (c.req.query('q') ?? '').trim().slice(0, 60) || undefined;
  if (!code) return c.html(<RefundPickPage staff={staff} rows={await searchRefundable(c.env.DB, q)} q={q} />);
  const order = await getRefundable(c.env.DB, code);
  return c.html(<RefundFormPage staff={staff} order={order} v={{ requestId: crypto.randomUUID(), amount: order.refundable.toLocaleString('vi-VN'), reason: '', bank: '', accountNo: '', accountName: '' }} />);
});
refundRoutes.post('/hoan-tien/tao', requireStaff('orders.read'), refundCreator, async (c) => {
  const f = await c.req.parseBody();
  const v = { requestId: String(f.requestId ?? ''), amount: String(f.amount ?? ''), reason: String(f.reason ?? ''), bank: String(f.bank ?? ''), accountNo: String(f.accountNo ?? ''), accountName: String(f.accountName ?? '') };
  const code = String(f.code ?? '');
  try {
    await createRefundRequest(c.env.DB, c.get('staff').id, { requestId: v.requestId, amount: v.amount, reason: v.reason, payee: v, code });
    return c.redirect('/quan-tri/hoan-tien?ok=' + encodeURIComponent(`Đã tạo yêu cầu hoàn tiền cho đơn ${code}`), 303);
  } catch (e) {
    if (e instanceof ApiError && e.status !== 404) return c.html(<RefundFormPage staff={c.get('staff')} order={await getRefundable(c.env.DB, code)} v={v} err={e.message} />, e.status === 409 ? 409 : 422);
    throw e;
  }
});
refundRoutes.post('/hoan-tien/:id/huy', requireStaff('orders.read'), refundCreator, async (c) => {
  const st = c.get('staff');
  try {
    await cancelRefundRequest(c.env.DB, c.req.param('id')!, { id: st.id, canApprove: can(st, 'refunds.write') });
    return c.redirect('/quan-tri/hoan-tien?ok=' + encodeURIComponent('Đã huỷ yêu cầu hoàn tiền'), 303);
  } catch (e) {
    if (e instanceof ApiError) return refunds(c, { err: e.message }, 409);
    throw e;
  }
});
