import { pageParam } from './pager';
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../env';
import { createCoupon, deleteCoupon, getCoupon, listCoupons, setCouponActive, updateCoupon } from '../data/coupons';
import { listCategoriesAdmin } from '../data/admin-categories';
import { deletePromotion, getPromotion, listPromotions, promotionProducts, savePromotion, setPromotionActive } from '../data/promotions';
import { ApiError } from '../lib/errors';
import { requireStaff } from './auth';
import { sendList, urlOf } from './list-tools';
import { CouponFormPage, couponValue, couponValues, CouponsPage, period, pickCoupons, pickPromotions, promoFilterText, PromotionFormPage, promotionScope, PromotionsPage, promotionValue, promotionValues, stateFilter, stateLabel, whoOf, type FormValues } from './promo-views';
import { qOf } from './request';
import type { Flash } from './views';

/** Khuyến mãi: mã giảm giá (khách nhập mã) và chương trình (tự giảm giá). Cùng một quyền coupons.write. */
export const promo = new Hono<AppEnv>();
const guard = requireStaff('coupons.write');
type Ctx = Context<AppEnv>;
type Status = 200 | 404 | 409 | 422;
const okOf = (c: Ctx): Flash | undefined => (c.req.query('ok') ? { ok: c.req.query('ok')! } : undefined);
const statusOf = (e: ApiError): Status => (e.status === 409 || e.status === 404 ? e.status : 422);
const filterOf = (c: Ctx) => ({ q: qOf(c), tt: stateFilter(c.req.query('tt')) });
const body = (c: Ctx) => c.req.parseBody({ all: true }) as Promise<FormValues>;

/** Chạy thao tác: xong thì về danh sách kèm thông báo, lỗi nhập liệu thì hiện lại trang với lời nhắc. */
async function attempt(c: Ctx, base: string, ok: string, fn: () => Promise<unknown>, onError: (flash: Flash, status: Status) => Response | Promise<Response>) {
  try { await fn(); return c.redirect(`${base}?ok=${encodeURIComponent(ok)}`, 303); }
  catch (e) { if (e instanceof ApiError) return onError({ err: e.message }, statusOf(e)); throw e; }
}

// ── Mã giảm giá ──
const COUPONS = '/quan-tri/ma-giam-gia';
const couponsPage = async (c: Ctx, flash?: Flash, status: Status = 200) => c.html(<CouponsPage page={pageParam(c.req.query('page'))} staff={c.get('staff')} rows={await listCoupons(c.env.DB)} f={filterOf(c)} now={Date.now()} flash={flash} />, status);
promo.get('/ma-giam-gia', guard, (c) => couponsPage(c, okOf(c)));
promo.get('/ma-giam-gia/xuat', guard, requireStaff('exports.write'), (c) => sendList(c, async () => {
  const f = filterOf(c); const rows = pickCoupons(await listCoupons(c.env.DB), f, Date.now());
  return {
    key: 'ma-giam-gia', title: 'Danh sách mã giảm giá', filter: promoFilterText(f), back: urlOf(COUPONS, f), excel: urlOf(`${COUPONS}/xuat`, { ...f, dang: 'excel' }),
    sheet: { name: 'Mã giảm giá', tables: [{
      cols: [{ label: 'Mã', kind: 'text', width: 18 }, { label: 'Trạng thái', kind: 'text', width: 14 }, { label: 'Mức giảm', kind: 'text', width: 30 }, { label: 'Đơn tối thiểu', kind: 'num' }, { label: 'Dành cho', kind: 'text', width: 14 }, { label: 'Đã dùng', kind: 'num', width: 11 }, { label: 'Tổng số lượt', kind: 'num', width: 13 }, { label: 'Mỗi khách', kind: 'num', width: 11 }, { label: 'Thời gian', kind: 'text', width: 30 }],
      rows: rows.map(({ r, s }) => [r.code, stateLabel(s), couponValue(r), r.min_subtotal, whoOf(r.customer_type)!, r.used_count, r.usage_limit, r.per_customer_limit, period(r.starts_at, r.ends_at)]),
    }] },
  };
}));
promo.get('/ma-giam-gia/moi', guard, (c) => c.html(<CouponFormPage staff={c.get('staff')} v={{ kind: 'percent' }} />));
promo.post('/ma-giam-gia', guard, async (c) => {
  const f = await body(c);
  return attempt(c, COUPONS, f.active === '1' ? 'Đã tạo và bật mã giảm giá' : 'Đã tạo mã giảm giá, đang tắt. Bấm Bật khi muốn cho khách dùng.', () => createCoupon(c.env.DB, c.get('staff').id, f), (flash, s) => c.html(<CouponFormPage staff={c.get('staff')} v={f} flash={flash} />, s));
});
promo.get('/ma-giam-gia/:id', guard, async (c) => {
  const row = await getCoupon(c.env.DB, c.req.param('id')!);
  return c.html(<CouponFormPage staff={c.get('staff')} v={couponValues(row)} edit={row} />);
});
promo.post('/ma-giam-gia/:id', guard, async (c) => {
  const f = await body(c);
  const row = await getCoupon(c.env.DB, c.req.param('id')!);
  return attempt(c, COUPONS, `Đã lưu mã ${row.code}`, () => updateCoupon(c.env.DB, c.get('staff').id, row.id, f), (flash, s) => c.html(<CouponFormPage staff={c.get('staff')} v={f} edit={row} flash={flash} />, s));
});
for (const [name, active, ok] of [['tat', false, 'Đã tắt mã'], ['bat', true, 'Đã bật mã']] as const) {
  promo.post(`/ma-giam-gia/:id/${name}`, guard, (c) => attempt(c, COUPONS, ok, () => setCouponActive(c.env.DB, c.get('staff').id, c.req.param('id')!, active), (flash, s) => couponsPage(c, flash, s)));
}
promo.post('/ma-giam-gia/:id/xoa', guard, (c) => attempt(c, COUPONS, 'Đã xoá mã', () => deleteCoupon(c.env.DB, c.get('staff').id, c.req.param('id')!), (flash, s) => couponsPage(c, flash, s)));

// ── Chương trình khuyến mãi ──
const PROMOS = '/quan-tri/khuyen-mai';
const promosPage = async (c: Ctx, flash?: Flash, status: Status = 200) => c.html(<PromotionsPage page={pageParam(c.req.query('page'))} staff={c.get('staff')} rows={await listPromotions(c.env.DB)} f={filterOf(c)} now={Date.now()} flash={flash} />, status);
const promoForm = async (c: Ctx, v: FormValues, id?: string, flash?: Flash, status: Status = 200) => {
  const [categories, products] = await Promise.all([listCategoriesAdmin(c.env.DB), promotionProducts(c.env.DB)]);
  return c.html(<PromotionFormPage staff={c.get('staff')} v={v} id={id} categories={categories} products={products} flash={flash} />, status);
};
promo.get('/khuyen-mai', guard, (c) => promosPage(c, okOf(c)));
promo.get('/khuyen-mai/xuat', guard, requireStaff('exports.write'), (c) => sendList(c, async () => {
  const f = filterOf(c); const rows = pickPromotions(await listPromotions(c.env.DB), f, Date.now());
  return {
    key: 'khuyen-mai', title: 'Danh sách chương trình khuyến mãi', filter: promoFilterText(f), back: urlOf(PROMOS, f), excel: urlOf(`${PROMOS}/xuat`, { ...f, dang: 'excel' }),
    sheet: { name: 'Khuyến mãi', tables: [{
      cols: [{ label: 'Chương trình', kind: 'text', width: 32 }, { label: 'Trạng thái', kind: 'text', width: 14 }, { label: 'Mức giảm', kind: 'text', width: 28 }, { label: 'Áp dụng', kind: 'text', width: 28 }, { label: 'Dành cho', kind: 'text', width: 14 }, { label: 'Đã bán', kind: 'num', sum: true, width: 11 }, { label: 'Tiền hàng', kind: 'num', sum: true }, { label: 'Thời gian', kind: 'text', width: 30 }],
      rows: rows.map(({ r, s }) => [r.name, stateLabel(s), promotionValue(r), promotionScope(r), whoOf(r.customer_type)!, r.sold, r.revenue, period(r.starts_at, r.ends_at)]),
    }] },
  };
}));
promo.get('/khuyen-mai/moi', guard, (c) => promoForm(c, { kind: 'percent', customer_type: 'retail', allow_coupon: '1' }));
promo.post('/khuyen-mai', guard, async (c) => {
  const f = await body(c);
  return attempt(c, PROMOS, f.active === '1' ? 'Đã tạo và bật chương trình khuyến mãi' : 'Đã tạo chương trình, đang tắt. Bấm Bật khi muốn chạy.', () => savePromotion(c.env.DB, c.get('staff').id, f), (flash, s) => promoForm(c, f, undefined, flash, s));
});
promo.get('/khuyen-mai/:id', guard, async (c) => promoForm(c, promotionValues(await getPromotion(c.env.DB, c.req.param('id')!)), c.req.param('id')));
promo.post('/khuyen-mai/:id', guard, async (c) => {
  const f = await body(c); const id = c.req.param('id')!;
  return attempt(c, PROMOS, 'Đã lưu chương trình', () => savePromotion(c.env.DB, c.get('staff').id, f, id), (flash, s) => promoForm(c, f, id, flash, s));
});
for (const [name, active, ok] of [['tat', false, 'Đã tắt chương trình'], ['bat', true, 'Đã bật chương trình']] as const) {
  promo.post(`/khuyen-mai/:id/${name}`, guard, (c) => attempt(c, PROMOS, ok, () => setPromotionActive(c.env.DB, c.get('staff').id, c.req.param('id')!, active), (flash, s) => promosPage(c, flash, s)));
}
promo.post('/khuyen-mai/:id/xoa', guard, (c) => attempt(c, PROMOS, 'Đã xoá chương trình', () => deletePromotion(c.env.DB, c.get('staff').id, c.req.param('id')!), (flash, s) => promosPage(c, flash, s)));
