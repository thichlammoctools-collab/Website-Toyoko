import { Hono, type Context } from 'hono';
import { PROVINCES } from '@toyoko/shared';
import type { AppEnv } from '../env';
import { ApiError } from '../lib/errors';
import { can, requireStaff, type Staff } from './auth';
import { AdminLayout, ORDER_LIST } from './views';
import { createOrder, getShopSettings, quoteCart } from '../data/orders';
import { creditOf, dealerBuyer, dealerPrefill, parseAdjust, parseItems, parseOrderForm, parseShippingFee, pickDealers, pickVariants, type PickVariant } from '../data/admin-order-new';

const CREATE = 'orders.write';

/** JSON nhúng trong thẻ script: chặn "</script>" trong tên sản phẩm. */
const embed = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');

function OrderNewPage({ staff, dealer, variants, dealers, hasBank }: { staff: Staff; dealer: boolean; variants: PickVariant[]; dealers: { id: string; label: string; email: string }[]; hasBank: boolean }) {
  const list = ORDER_LIST[dealer ? 'dealer' : 'retail'];
  return (
    <AdminLayout title={dealer ? 'Tạo đơn đại lý' : 'Tạo đơn lẻ'} staff={staff} nav={list.nav}>
      <link rel="stylesheet" href="/assets/order-new.css?v=2" />
      <link rel="stylesheet" href="/assets/scan.css?v=1" />
      <p><a href={list.path}>← {list.title}</a></p>
      <h1>{dealer ? 'Tạo đơn đại lý' : 'Tạo đơn lẻ'}</h1>
      {dealer && dealers.length === 0 ? (
        <p class="alert">Chưa có đại lý nào. <a href="/quan-tri/dai-ly">Thêm đại lý</a> trước khi tạo đơn.</p>
      ) : (
        <form id="on-form" class="on-grid" autocomplete="off" novalidate>
          <input type="hidden" name="_csrf" value={staff.csrf} />
          <input type="hidden" name="key" value={crypto.randomUUID()} />
          <input type="hidden" name="loai" value={dealer ? 'dai-ly' : 'le'} />
          <input type="hidden" name="items" value="[]" />
          <div>
            <section class="ad-card">
              <h2>Sản phẩm</h2>
              <div class="on-find">
                <input id="on-search" type="search" placeholder="Tên, SKU hoặc mã vạch" aria-label="Tìm sản phẩm" />
                <button type="button" class="btn" id="on-scan">Quét mã</button>
              </div>
              <div id="on-results" class="on-results" hidden></div>
              <div id="on-lines"></div>
              <p id="on-empty" class="muted">Chưa chọn sản phẩm nào.</p>
            </section>
            <section class="ad-card">
              <h2>{dealer ? 'Đại lý' : 'Khách hàng'}</h2>
              {dealer && (
                <>
                  <label>Đại lý<select name="dealer_id"><option value="">Chọn đại lý</option>{dealers.map((d) => <option value={d.id}>{d.label === d.email ? d.email : `${d.label} (${d.email})`}</option>)}</select></label>
                  <p id="on-terms" class="muted"></p>
                </>
              )}
              <div class="on-two">
                <label>{dealer ? 'Người liên hệ' : 'Tên khách hàng'}<input name="name" maxlength={100} /></label>
                <label>Số điện thoại<input name="phone" type="tel" inputmode="tel" maxlength={20} /></label>
              </div>
              {!dealer && <label>Email (không bắt buộc, để gửi thông báo đơn)<input name="email" type="email" maxlength={255} /></label>}
            </section>
            <section class="ad-card">
              <h2>Giao hàng</h2>
              <div class="on-delivery">
                {dealer && <label class="radio"><input type="radio" name="delivery" value="dealer" checked />Địa chỉ đại lý</label>}
                <label class="radio"><input type="radio" name="delivery" value="ship" checked={!dealer} />{dealer ? 'Địa chỉ khác' : 'Giao tận nơi'}</label>
                <label class="radio"><input type="radio" name="delivery" value="pickup" />{dealer ? 'Nhận tại cửa hàng' : 'Khách nhận tại cửa hàng'}</label>
              </div>
              <div id="on-address">
                {dealer && <p id="on-registered" class="on-registered">Chọn đại lý để lấy địa chỉ đã đăng ký.</p>}
                <div id="on-address-fields" hidden={dealer}>
                  <div class="on-two">
                    <label>Tỉnh/thành<select name="provinceCode"><option value="">Chọn tỉnh/thành</option>{PROVINCES.map((p) => <option value={p.code}>{p.name}</option>)}</select></label>
                    <label>Phường/xã<input name="ward" maxlength={100} /></label>
                  </div>
                  <label>Số nhà, tên đường<input name="street" maxlength={255} /></label>
                </div>
                <label>Phí giao hàng (bỏ trống để tính tự động)<input name="shipping_fee" data-money inputmode="numeric" maxlength={12} placeholder="Tự động" /></label>
              </div>
              <label>Ghi chú đơn hàng (khách xem được)<textarea name="note" rows={2} maxlength={500}></textarea></label>
            </section>
          </div>
          <div>
            <section class="ad-card on-side">
              <h2>Thanh toán</h2>
              <label class="radio"><input type="radio" name="payment" value="cod" checked />Tiền mặt / thu khi giao (COD)</label>
              {hasBank && <label class="radio"><input type="radio" name="payment" value="bank_transfer" />Chuyển khoản (giữ hàng 24 giờ)</label>}
              {dealer && <label class="radio" id="on-credit" hidden><input type="radio" name="payment" value="credit" /><span></span></label>}
              {!hasBank && <p class="muted">Chưa nhập tài khoản ngân hàng của cửa hàng nên chưa chọn được chuyển khoản.</p>}
              <label>Mã giảm giá<input name="couponCode" maxlength={50} autocapitalize="characters" /></label>
              <label class="radio"><input type="checkbox" name="invoice" value="1" />Xuất hoá đơn công ty</label>
              <div id="on-invoice" hidden>
                <label>Tên công ty<input name="inv_company" maxlength={255} /></label>
                <label>Mã số thuế<input name="inv_tax" maxlength={14} /></label>
                <label>Địa chỉ công ty<input name="inv_address" maxlength={255} /></label>
              </div>
              <div id="on-totals" class="on-totals" aria-live="polite"></div>
              <p id="on-error" class="err" role="alert"></p>
              <button class="btn primary block" id="on-submit">Tạo đơn</button>
            </section>
          </div>
        </form>
      )}
      <script type="application/json" id="on-data" dangerouslySetInnerHTML={{ __html: embed({ dealer, variants, canEditDealer: can(staff, 'customers.write') }) }} />
      <script src="/assets/scan.js?v=1" defer></script>
      <script src="/assets/order-new.js?v=3" defer></script>
    </AdminLayout>
  );
}

/** Các đường dẫn này do order-new.js gọi bằng fetch: luôn trả JSON kể cả khi lỗi. */
const json = (fn: (c: Context<AppEnv>, f: Record<string, unknown>) => Promise<unknown>) => async (c: Context<AppEnv>) => {
  try {
    return c.json({ data: await fn(c, c.req.method === 'POST' ? await c.req.parseBody() : {}) });
  } catch (e) {
    if (e instanceof ApiError) return c.json({ error: { code: e.code, message: e.message } }, e.status);
    throw e;
  }
};

async function buyerOf(c: Context<AppEnv>, f: Record<string, unknown>) {
  if (f.loai !== 'dai-ly') return null;
  if (!can(c.get('staff'), 'customers.read')) throw new ApiError(403, 'forbidden', 'Bạn không có quyền tạo đơn đại lý');
  return dealerBuyer(c.env.DB, String(f.dealer_id ?? ''));
}

export const orderNew = new Hono<AppEnv>();

orderNew.get('/', requireStaff(CREATE), async (c) => {
  const staff = c.get('staff');
  const dealer = c.req.query('loai') === 'dai-ly' && can(staff, 'customers.read');
  const [variants, dealers, settings] = await Promise.all([pickVariants(c.env.DB, dealer), dealer ? pickDealers(c.env.DB) : [], getShopSettings(c.env.DB)]);
  return c.html(<OrderNewPage staff={staff} dealer={dealer} variants={variants} dealers={dealers} hasBank={!!settings.bank} />);
});

/** Số tiền công nợ còn lại chỉ cho người được xem công nợ. */
const creditFor = async (c: Context<AppEnv>, d: Awaited<ReturnType<typeof dealerBuyer>>) => {
  const credit = await creditOf(c.env.DB, d.email, d.terms);
  return credit && { ...credit, remaining: can(c.get('staff'), 'debts.read') ? credit.remaining : null };
};

orderNew.get('/dai-ly/:id', requireStaff(CREATE), json(async (c) => {
  const d = (await buyerOf(c, { loai: 'dai-ly', dealer_id: c.req.param('id') }))!;
  return { prefill: await dealerPrefill(c.env.DB, d), group: d.terms && { name: d.terms.name, discount: d.terms.discount_percent }, credit: await creditFor(c, d) };
}));

orderNew.post('/tinh-gia', requireStaff(CREATE), json(async (c, f) => {
  const buyer = await buyerOf(c, f);
  const str = (v: unknown) => String(v ?? '').trim();
  const q = await quoteCart(c.env.DB, {
    items: parseItems(f), provinceCode: str(f.provinceCode) || undefined, couponCode: str(f.couponCode).toUpperCase() || undefined, phone: str(f.phone) || undefined,
    dealer: !!buyer, terms: buyer?.terms, shippingFee: parseShippingFee(f), adjust: parseAdjust(f),
  });
  return { ...q.quote, groupDiscount: q.groupDiscount, coupon: q.coupon, lines: q.lines.map((l) => ({ id: l.variantId, unitPrice: l.unitPrice, unitDiscount: l.unitDiscount })) };
}));

orderNew.post('/', requireStaff(CREATE), json(async (c, f) => {
  const buyer = await buyerOf(c, f);
  const staff = c.get('staff');
  const input = parseOrderForm(f, !!buyer);
  try {
    const o = await createOrder(c.env.DB, input, 'admin', Date.now(), undefined, buyer, { staffId: staff.id, shippingFee: parseShippingFee(f), adjust: parseAdjust(f) });
    const ok = o.status === 'pending_payment'
      ? 'Đã tạo đơn, giữ hàng 24 giờ chờ chuyển khoản. Khách xem mã QR ở trang Tra cứu đơn bằng mã đơn và số điện thoại.'
      : 'Đã tạo đơn';
    return { code: o.code, url: `/quan-tri/don-hang/${o.code}?ok=${encodeURIComponent(ok)}` };
  } catch (e) {
    if (e instanceof ApiError && e.code === 'credit_limit' && !can(staff, 'debts.read')) throw new ApiError(422, 'credit_limit', 'Đơn này vượt hạn mức công nợ của đại lý');
    if (e instanceof ApiError && e.code === 'credit_unavailable') throw new ApiError(422, e.code, 'Đại lý này chưa được ghi công nợ');
    throw e;
  }
}));
