import { Hono, type Context } from 'hono';
import type { AppEnv } from '../env';
import { checkKeys, deleteKeys, providerStatus, PROVIDER_LABEL, saveKeys, type Provider } from '../data/integrations';
import { getShopSettings, paymentFormOf, readPaymentForm, readShippingForm, savePayment, saveShipping, shippingFormOf, type PaymentForm, type ShippingForm } from '../data/shop-config';
import { ApiError } from '../lib/errors';
import { siteOrigin } from '../lib/site-origin';
import { requireStaff } from './auth';
import { PAYMENT_PATH, PaymentConfigPage, SHIPPING_PATH, ShippingConfigPage } from './shop-config-views';
import type { Flash } from './views';

/** Cấu hình vận chuyển và thanh toán: đụng tới tiền nên chỉ chủ cửa hàng mở được. */
export const shopConfig = new Hono<AppEnv>();
const owner = requireStaff('*');
type Ctx = Context<AppEnv>;
const flashOf = (c: Ctx): Flash | undefined => (c.req.query('ok') ? { ok: c.req.query('ok')! } : c.req.query('err') ? { err: c.req.query('err')! } : undefined);
const statusFor = (c: Ctx, p: Provider) => providerStatus(c.env, p, siteOrigin(c.req.url, c.env));

const shippingPage = async (c: Ctx, flash?: Flash, draft?: ShippingForm) =>
  c.html(<ShippingConfigPage staff={c.get('staff')} f={draft ?? shippingFormOf((await getShopSettings(c.env.DB)).shipping)} ghn={await statusFor(c, 'ghn')} flash={flash} />, flash?.err && draft ? 422 : 200);
const paymentPage = async (c: Ctx, flash?: Flash, draft?: PaymentForm) =>
  c.html(<PaymentConfigPage staff={c.get('staff')} f={draft ?? paymentFormOf(await getShopSettings(c.env.DB))} payos={await statusFor(c, 'payos')} flash={flash} />, flash?.err && draft ? 422 : 200);

const SHIPPING = SHIPPING_PATH.replace('/quan-tri', ''); const PAYMENT = PAYMENT_PATH.replace('/quan-tri', '');
const SAVED = `?ok=${encodeURIComponent('Đã lưu thay đổi')}`;

shopConfig.get(SHIPPING, owner, (c) => shippingPage(c, flashOf(c)));
shopConfig.post(SHIPPING, owner, async (c) => {
  const f = readShippingForm(await c.req.parseBody());
  try { await saveShipping(c.env.DB, c.get('staff').id, f, (await statusFor(c, 'ghn')).state === 'ok'); }
  catch (e) { if (e instanceof ApiError) return shippingPage(c, { err: e.message }, f); throw e; }
  return c.redirect(SHIPPING_PATH + SAVED, 303);
});

shopConfig.get(PAYMENT, owner, (c) => paymentPage(c, flashOf(c)));
shopConfig.post(PAYMENT, owner, async (c) => {
  const f = readPaymentForm(await c.req.parseBody());
  try { await savePayment(c.env.DB, c.get('staff').id, f, (await statusFor(c, 'payos')).state === 'ok'); }
  catch (e) { if (e instanceof ApiError) return paymentPage(c, { err: e.message }, f); throw e; }
  return c.redirect(PAYMENT_PATH + SAVED, 303);
});

/** Ba nút của thẻ khoá. Lỗi chỉ báo bằng lời, không bao giờ đưa khoá vừa nhập trở lại trang. */
for (const [path, full, p] of [[SHIPPING, SHIPPING_PATH, 'ghn'], [PAYMENT, PAYMENT_PATH, 'payos']] as const) {
  const run = async (c: Ctx, fn: () => Promise<Flash>) => {
    let flash: Flash;
    try { flash = await fn(); } catch (e) { if (!(e instanceof ApiError)) throw e; flash = { err: e.message }; }
    return c.redirect(`${full}?${flash.ok ? 'ok' : 'err'}=${encodeURIComponent(flash.ok ?? flash.err!)}`, 303);
  };
  const check = async (c: Ctx, saved: string): Promise<Flash> => {
    const r = await checkKeys(c.env, p, siteOrigin(c.req.url, c.env));
    return r.ok ? { ok: `${saved}Đã kết nối ${PROVIDER_LABEL[p]}. ${r.message}` } : { err: `${saved}${r.message}` };
  };
  shopConfig.post(`${path}/khoa`, owner, (c) => run(c, async () => {
    await saveKeys(c.env, c.get('staff').id, p, await c.req.parseBody());
    return check(c, 'Đã lưu khoá. ');
  }));
  shopConfig.post(`${path}/kiem-tra`, owner, (c) => run(c, () => check(c, '')));
  shopConfig.post(`${path}/khoa/xoa`, owner, (c) => run(c, async () => { await deleteKeys(c.env, c.get('staff').id, p); return { ok: `Đã xoá khoá ${PROVIDER_LABEL[p]}` }; }));
}
