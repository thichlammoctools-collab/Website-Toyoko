import { Hono, type Context } from 'hono';
import type { AppEnv } from '../env';
import { getStorefront, readCompany, readGoogle, readSelling, saveStorefront } from '../data/storefront-config';
import { ApiError } from '../lib/errors';
import { requireStaff } from './auth';
import { flashOf } from './request';
import { STOREFRONT_PATH, StorefrontConfigPage } from './storefront-config-views';

/** Bật tắt nút mua hàng, đặt trước trên web và thông tin doanh nghiệp ở chân trang. Chỉ chủ cửa hàng. */
export const storefrontConfig = new Hono<AppEnv>();
const PATH = STOREFRONT_PATH.replace('/quan-tri', '');
const owner = requireStaff('*');

storefrontConfig.get(PATH, owner, async (c) => c.html(<StorefrontConfigPage staff={c.get('staff')} {...await getStorefront(c.env.DB)} flash={flashOf(c)} />));
storefrontConfig.post(PATH, owner, async (c: Context<AppEnv>) => {
  const f = await c.req.parseBody();
  const selling = readSelling(f); const company = readCompany(f); const google = readGoogle(f);
  try { await saveStorefront(c.env.DB, c.get('staff').id, selling, company, google); }
  catch (e) {
    if (e instanceof ApiError) return c.html(<StorefrontConfigPage staff={c.get('staff')} selling={selling} company={company} google={google} flash={{ err: e.message }} />, 422);
    throw e;
  }
  return c.redirect(`${STOREFRONT_PATH}?ok=${encodeURIComponent('Đã lưu. Trang khách đổi theo sau vài phút')}`, 303);
});
