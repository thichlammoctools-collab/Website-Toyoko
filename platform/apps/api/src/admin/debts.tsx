/** Công nợ đại lý. */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../env';
import { requireStaff } from './auth';
import { DebtDetailPage, DebtsPage } from './debt-views';
import { flashOf, media, pageNo, qOf } from './request';
import { accountLedger, debtCollections, debtSummary, recordDebtPayment, undeliveredCredit, voidDebtPayment } from '../data/groups';
import type { Flash } from './views';
import { ApiError } from '../lib/errors';

export const debts = new Hono<AppEnv>();

debts.get('/cong-no', requireStaff('debts.read'), async (c) => {
  const [rows, pending, collected] = await Promise.all([debtSummary(c.env.DB), undeliveredCredit(c.env.DB), debtCollections(c.env.DB)]);
  return c.html(<DebtsPage page={pageNo(c)} staff={c.get('staff')} rows={rows} pending={pending} collected={collected} q={qOf(c)} loc={c.req.query('loc')} />);
});
const debtDetail = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200, payForm?: Record<string, unknown>) =>
  c.html(<DebtDetailPage staff={c.get('staff')} d={await accountLedger(c.env.DB, c.req.param('id')!)} flash={flash} prefill={c.req.query('thu') === 'all' ? 'all' : c.req.query('thu') === 'late' ? 'late' : undefined} payForm={payForm} />, status);
debts.get('/cong-no/:id', requireStaff('debts.read'), (c) => debtDetail(c, flashOf(c)));
debts.post('/cong-no/:id/thanh-toan', requireStaff('debts.write'), async (c) => {
  const f = await c.req.parseBody({ all: true });
  try { await recordDebtPayment(c.env.DB, c.get('staff').id, c.req.param('id')!, f, media(c)); return c.redirect(`/quan-tri/cong-no/${c.req.param('id')}?ok=${encodeURIComponent('Đã ghi nhận thanh toán')}`, 303); }
  catch (e) { if (e instanceof ApiError && e.status !== 404) return debtDetail(c, { err: e.message }, e.status === 409 ? 409 : 422, f); throw e; }
});
debts.post('/cong-no/:id/thanh-toan/:pid/huy', requireStaff('debts.write'), async (c) => {
  const id = c.req.param('id');
  try { await voidDebtPayment(c.env.DB, c.get('staff').id, id, c.req.param('pid')); return c.redirect(`/quan-tri/cong-no/${id}?ok=${encodeURIComponent('Đã huỷ ghi nhận, công nợ được cộng lại')}`, 303); }
  catch (e) { if (e instanceof ApiError) return debtDetail(c, { err: e.message }, 409); throw e; }
});
