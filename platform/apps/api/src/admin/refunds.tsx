/** Yêu cầu hoàn tiền. */
import { Hono } from 'hono';
import type { Context, MiddlewareHandler } from 'hono';
import type { AppEnv } from '../env';
import { RefundsPage } from './refund-list-view';
import { listRefundRequests } from '../data/admin-orders';
import { can, requireStaff } from './auth';
import { REFUND_VIEW } from './permissions';
import { completeRefund } from '../data/payments';
import { ApiError } from '../lib/errors';
import { cancelRefundRequest, canRequestRefund, createRefundRequest, getRefundable, searchRefundable } from '../data/refunds';
import { RefundFormPage, RefundPickPage } from './refund-views';

export const refundRoutes = new Hono<AppEnv>();

const refunds = async (c: Context<AppEnv>, flash?: { ok?: string; err?: string }, status: 200 | 409 | 422 = 200) => {
  const [pending, done] = await Promise.all([listRefundRequests(c.env.DB, 'pending'), listRefundRequests(c.env.DB, 'done')]);
  return c.html(<RefundsPage staff={c.get('staff')} pending={pending} done={done} flash={flash} />, status);
};
refundRoutes.get('/hoan-tien', requireStaff(REFUND_VIEW), (c) => refunds(c, c.req.query('ok') ? { ok: c.req.query('ok')! } : undefined));
refundRoutes.post('/hoan-tien/:id/hoan-xong', requireStaff('refunds.write'), async (c) => {
  const f = await c.req.parseBody();
  const method = ['bank_transfer', 'cash', 'payos'].includes(String(f.method)) ? String(f.method) : 'bank_transfer';
  try {
    await completeRefund(c.env.DB, c.req.param('id')!, { staffId: c.get('staff').id, method, note: String(f.note ?? '').slice(0, 300) || undefined });
    return c.redirect('/quan-tri/hoan-tien?ok=' + encodeURIComponent('Đã ghi nhận hoàn tiền'), 303);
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
