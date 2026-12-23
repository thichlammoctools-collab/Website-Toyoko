import { Hono, type Context } from 'hono';
import type { AppEnv } from '../env';
import { ApiError } from '../lib/errors';
import { buildXlsx } from '../lib/xlsx';
import { getVapid, subscribe, unsubscribe } from '../data/sale-push';
import { bonusBoard, bonusSheet, monthLabel, monthOf, mySales, savePlan } from '../data/sales-bonus';
import { requireStaff } from './auth';
import { BONUS_PATH, BonusPage, MySalesPage, type PlanForm } from './sales-bonus-views';
import type { Flash } from './views';

/** Lương thưởng sale (chủ cửa hàng) và Doanh thu của tôi (từng sale chỉ xem số của mình). */
export const salesBonus = new Hono<AppEnv>();
const board = '/luong-thuong-sale'; const mine = '/doanh-thu-cua-toi';

const page = async (c: Context<AppEnv>, month: string, flash?: Flash, form?: PlanForm, status: 200 | 422 = 200) =>
  c.html(<BonusPage staff={c.get('staff')} b={await bonusBoard(c.env.DB, month)} flash={flash} form={form} />, status);

salesBonus.get(board, requireStaff('payroll.write'), (c) => { const ok = c.req.query('ok'); return page(c, monthOf(c.req.query('thang')), ok ? { ok } : undefined); });
salesBonus.get(`${board}/xuat`, requireStaff('payroll.write'), async (c) => {
  const month = monthOf(c.req.query('thang')); const now = Date.now();
  const file = await buildXlsx([bonusSheet(await bonusBoard(c.env.DB, month))], ['Toyoko – Lương thưởng sale', `Tháng ${monthLabel(month)}, doanh thu theo ngày ghi nhận tiền, không gồm phí ship`]);
  await c.env.DB.prepare("INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, created_at) VALUES (?, ?, 'export.bonus', 'export', ?, ?)").bind(crypto.randomUUID(), c.get('staff').id, month, now).run();
  return c.body(file as Uint8Array<ArrayBuffer>, 200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="luong-thuong-sale-${month}.xlsx"`, 'Cache-Control': 'private, no-store' });
});
salesBonus.get(`${board}/:id`, requireStaff('payroll.write'), async (c) => {
  const s = await c.env.DB.prepare('SELECT id, name FROM staff WHERE id = ?').bind(c.req.param('id')).first<{ id: string; name: string }>();
  if (!s) throw new ApiError(404, 'not_found', 'Không tìm thấy nhân viên');
  return c.html(<MySalesPage staff={c.get('staff')} of={s} d={await mySales(c.env.DB, s.id, monthOf(c.req.query('thang')))} all={!!c.req.query('tat-ca')} />);
});
salesBonus.post(`${board}/:id`, requireStaff('payroll.write'), async (c) => {
  const f = (await c.req.parseBody()) as Record<string, unknown>; const id = c.req.param('id'); const month = monthOf(String(f.xem ?? ''));
  try {
    const r = await savePlan(c.env.DB, c.get('staff').id, id, f);
    return c.redirect(`${BONUS_PATH}?${new URLSearchParams({ thang: month, ok: `Đã lưu lương thưởng của ${r.name}, áp dụng từ tháng ${monthLabel(r.month)}` })}`, 303);
  } catch (e) {
    if (e instanceof ApiError && e.status === 422) return page(c, month, { err: e.message }, { id, values: f }, 422);
    throw e;
  }
});

salesBonus.get(mine, requireStaff(), async (c) => c.html(<MySalesPage staff={c.get('staff')} d={await mySales(c.env.DB, c.get('staff').id, monthOf(c.req.query('thang')))} all={!!c.req.query('tat-ca')} />));
salesBonus.get(`${mine}/khoa-thong-bao`, requireStaff(), async (c) => c.json({ key: (await getVapid(c.env.DB)).publicKey }));
salesBonus.post(`${mine}/bat-thong-bao`, requireStaff(), async (c) => {
  try { await subscribe(c.env.DB, c.get('staff'), await c.req.parseBody()); return c.json({ ok: true }); } catch (e) { if (e instanceof ApiError) return c.json({ error: e.message }, 422); throw e; }
});
salesBonus.post(`${mine}/tat-thong-bao`, requireStaff(), async (c) => { await unsubscribe(c.env.DB, c.get('staff').id, String((await c.req.parseBody()).endpoint ?? '')); return c.json({ ok: true }); });
