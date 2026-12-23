import { Hono, type Context } from 'hono';
import type { AppEnv } from '../env';
import { ApiError } from '../lib/errors';
import { dealerBoard, filterDealers } from '../data/dealer-stats';
import { debtSummary } from '../data/groups';
import { assignDealers, getRetailSale, listSaleOptions, loadBySale, needsSale, retailRevenue30, setRetailSale } from '../data/sales-assign';
import { can, requireStaff } from './auth';
import { pageParam } from './pager';
import { SalesAssignPage, type AssignQuery } from './sales-assign-views';
import type { Flash } from './views';

/** Trang Phân công sale (/quan-tri/phan-cong-sale). */
export const salesAssign = new Hono<AppEnv>();
const PATH = '/quan-tri/phan-cong-sale';

const queryOf = (get: (k: string) => string | undefined | null): AssignQuery => ({
  q: (get('q') ?? '').trim().slice(0, 60) || undefined,
  sale: get('sale')?.slice(0, 64) || undefined,
  page: pageParam(get('page') ?? undefined),
});

const page = async (c: Context<AppEnv>, f: AssignQuery, flash?: Flash, status: 200 | 422 = 200) => {
  const staff = c.get('staff');
  const [all, debts, options, retail, revenue] = await Promise.all([
    dealerBoard(c.env.DB), can(staff, 'debts.read') ? debtSummary(c.env.DB) : undefined, listSaleOptions(c.env.DB), getRetailSale(c.env.DB),
    can(staff, 'reports.read') ? retailRevenue30(c.env.DB) : undefined,
  ]);
  const rows = filterDealers(all, { q: f.q, sale: f.sale });
  const loads = loadBySale(all, new Map(debts?.map((d) => [d.id, d.overdue])));
  return c.html(<SalesAssignPage staff={staff} rows={rows} total={all.length} waiting={all.filter(needsSale).length} debts={debts} loads={loads} options={options} retail={retail} revenue={revenue} f={f} flash={flash} />, status);
};

salesAssign.get('/', requireStaff('customers.read'), (c) => {
  const ok = c.req.query('ok');
  return page(c, queryOf((k) => c.req.query(k)), ok ? { ok } : undefined);
});

/** Làm xong thì quay lại đúng bộ lọc và trang đang xem; lỗi thì hiện ngay trên trang đó. */
const act = (run: (c: Context<AppEnv>, f: Record<string, unknown>) => Promise<string>) => async (c: Context<AppEnv>) => {
  const form = await c.req.parseBody({ all: true });
  const back = new URLSearchParams(typeof form.ve === 'string' ? form.ve : '');
  const f = queryOf((k) => back.get(k));
  try {
    const ok = await run(c, form);
    const to = new URLSearchParams({ ...(f.sale ? { sale: f.sale } : {}), ...(f.q ? { q: f.q } : {}), ...(f.page > 1 ? { page: String(f.page) } : {}), ok });
    return c.redirect(`${PATH}?${to}`, 303);
  } catch (e) {
    if (e instanceof ApiError) return page(c, f, { err: e.message }, 422);
    throw e;
  }
};
const text = (v: unknown) => (typeof v === 'string' ? v : '');

salesAssign.post('/', requireStaff('sales.assign'), act(async (c, f) => {
  const ids = [f.id].flat().map(text);
  const { sale, changed } = await assignDealers(c.env.DB, c.get('staff').id, ids, text(f.staff));
  if (!changed) return sale ? `Các đại lý này đã do ${sale} chăm sóc` : 'Không có gì thay đổi';
  return sale ? `Đã giao ${changed} đại lý cho ${sale}` : `Đã bỏ phân công ${changed} đại lý`;
}));
salesAssign.post('/ban-le', requireStaff('sales.assign'), act(async (c, f) => {
  const sale = await setRetailSale(c.env.DB, c.get('staff').id, text(f.staff));
  return sale ? `${sale} phụ trách kênh bán lẻ` : 'Kênh bán lẻ chưa có sale phụ trách';
}));
