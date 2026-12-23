/** Trang Tổng quan và Bán lẻ. */
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { can, requireStaff } from './auth';
import { buildDashboard } from '../data/dashboard';
import { isCourier } from './permissions';
import { DashboardPage, RetailPage } from './dashboard-views';
import { buildRetail } from '../data/retail';

export const dashboard = new Hono<AppEnv>();

dashboard.get('/tong-quan', requireStaff(), async (c) => {
  const st = c.get('staff');
  const d = await buildDashboard(c.env.DB, { orders: can(st, 'orders.read'), reports: can(st, 'reports.read'), inventory: can(st, 'inventory.write'), warranty: can(st, 'warranty.write'), refunds: can(st, 'refunds.write'), debts: can(st, 'debts.read'), customers: can(st, 'customers.read'), courier: isCourier(st) ? st.id : undefined });
  return c.html(<DashboardPage staff={st} d={d} />);
});

dashboard.get('/ban-le', requireStaff('reports.read'), async (c) => c.html(<RetailPage staff={c.get('staff')} r={await buildRetail(c.env.DB, Number(c.req.query('ngay')) || 30)} />));
