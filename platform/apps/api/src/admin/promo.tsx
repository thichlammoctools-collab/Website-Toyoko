import { pageParam } from './pager';
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../env';
import { createCoupon, deleteCoupon, getCoupon, listCoupons, setCouponActive, updateCoupon } from '../data/coupons';
import { listCategoriesAdmin } from '../data/admin-categories';
import { deletePromotion, getPromotion, listPromotions, promotionProducts, savePromotion, setPromotionActive } from '../data/promotions';
import { ApiError } from '../lib/errors';
import { requireStaff } from './auth';
import { CouponFormPage, couponValues, CouponsPage, PromotionFormPage, PromotionsPage, promotionValues, type FormValues } from './promo-views';
import type { Flash } from './views';

/** Khuyến mãi: mã giảm giá (khách nhập mã) và chương trình (tự giảm giá). Cùng một quyền coupons.write. */
export const promo = new Hono<AppEnv>();
const guard = requireStaff('coupons.write');
type Ctx = Context<AppEnv>;
type Status = 200 | 404 | 409 | 422;
const okOf = (c: Ctx): Flash | undefined => (c.req.query('ok') ? { ok: c.req.query('ok')! } : undefined);
const statusOf = (e: ApiError): Status => (e.status === 409 || e.status === 404 ? e.status : 422);
const body = (c: Ctx) => c.req.parseBody({ all: true }) as Promise<FormValues>;

/** Chạy thao tác: xong thì về danh sách kèm thông báo, lỗi nhập liệu thì hiện lại trang với lời nhắc. */
async function attempt(c: Ctx, base: string, ok: string, fn: () => Promise<unknown>, onError: (flash: Flash, status: Status) => Response | Promise<Response>) {
  try { await fn(); return c.redirect(`${base}?ok=${encodeURIComponent(ok)}`, 303); }
  catch (e) { if (e instanceof ApiError) return onError({ err: e.message }, statusOf(e)); throw e; }
}

// ── Mã giảm giá ──
const COUPONS = '/quan-tri/ma-giam-gia';
const couponsPage = async (c: Ctx, flash?: Flash, status: Status = 200) => c.html(<CouponsPage page={pageParam(c.req.query('page'))} staff={c.get('staff')} rows={await listCoupons(c.env.DB)} now={Date.now()} flash={flash} />, status);
promo.get('/ma-giam-gia', guard, (c) => couponsPage(c, okOf(c)));
promo.get('/ma-giam-gia/moi', guard, (c) => c.html(<CouponFormPage staff={c.get('staff')} v={{ kind: 'percent' }} />));
promo.post('/ma-giam-gia', guard, async (c) => {
  const f = await body(c);
  return attempt(c, COUPONS, 'Đã tạo mã giảm giá', () => createCoupon(c.env.DB, c.get('staff').id, f), (flash, s) => c.html(<CouponFormPage staff={c.get('staff')} v={f} flash={flash} />, s));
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
const promosPage = async (c: Ctx, flash?: Flash, status: Status = 200) => c.html(<PromotionsPage page={pageParam(c.req.query('page'))} staff={c.get('staff')} rows={await listPromotions(c.env.DB)} now={Date.now()} flash={flash} />, status);
const promoForm = async (c: Ctx, v: FormValues, id?: string, flash?: Flash, status: Status = 200) => {
  const [categories, products] = await Promise.all([listCategoriesAdmin(c.env.DB), promotionProducts(c.env.DB)]);
  return c.html(<PromotionFormPage staff={c.get('staff')} v={v} id={id} categories={categories} products={products} flash={flash} />, status);
};
promo.get('/khuyen-mai', guard, (c) => promosPage(c, okOf(c)));
promo.get('/khuyen-mai/moi', guard, (c) => promoForm(c, { kind: 'percent', scope: 'all', customer_type: 'retail', allow_coupon: '1' }));
promo.post('/khuyen-mai', guard, async (c) => {
  const f = await body(c);
  return attempt(c, PROMOS, 'Đã tạo chương trình khuyến mãi', () => savePromotion(c.env.DB, c.get('staff').id, f), (flash, s) => promoForm(c, f, undefined, flash, s));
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
