import { Hono, type Context } from 'hono';
import type { Child } from 'hono/jsx';
import { PROVINCES } from '@toyoko/shared';
import type { AppEnv } from '../env';
import { ApiError } from '../lib/errors';
import { can, requireStaff, type Staff } from './auth';
import { Ic } from './icons';
import { ORDER_LIST } from './order-views';
import { OWNER } from './request';
import { AdminLayout } from './views';
import { findCustomers } from '../data/customer-find';
import { createOrder } from '../data/orders';
import { checkCoupon, quoteCart } from '../data/cart-quote';
import { getShopSettings } from '../data/shop-config';
import { creditOf, dealerBuyer, dealerPrefill, parseAdjust, parseItems, parseOrderForm, parseShippingFee, pickDealers, pickVariants, type PickVariant } from '../data/admin-order-new';

const CREATE = 'orders.write';

/** JSON nhúng trong thẻ script: chặn "</script>" trong tên sản phẩm. */
const embed = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c');

/** Một bước của biểu mẫu: số thứ tự, tên bước và câu hướng dẫn. */
const Step = ({ n, title, sub, children }: { n: number; title: string; sub: string; children: Child }) => (
  <section class="ad-card step"><div class="step-h"><i>{String(n).padStart(2, '0')}</i><div><h2>{title}</h2><p>{sub}</p></div></div>{children}</section>
);

function OrderNewPage({ staff, dealer, variants, dealers, hasBank, holdHours }: { staff: Staff; dealer: boolean; variants: PickVariant[]; dealers: { id: string; label: string; email: string; phone: string }[]; hasBank: boolean; holdHours: number }) {
  const list = ORDER_LIST[dealer ? 'dealer' : 'retail'];
  const kind = dealer ? 'đơn đại lý' : 'đơn khách lẻ';
  const findable = !dealer && can(staff, 'customers.read');
  return (
    <AdminLayout title="Tạo đơn" staff={staff} nav={list.nav} parent={list}>
      <link rel="stylesheet" href="/assets/order-new.css?v=7" />
      <link rel="stylesheet" href="/assets/scan.css?v=2" />
      <div class="ad-head">
        <h1>Tạo {kind}</h1>
        <div class="actions"><a class="btn" href={list.path}>← Về danh sách</a></div>
        <p class="sub">{dealer ? 'Chọn đại lý, thêm sản phẩm và kiểm tra thanh toán trước khi tạo đơn.' : 'Nhập thông tin khách, thêm sản phẩm và kiểm tra thanh toán trước khi tạo đơn.'}</p>
      </div>
      {dealer && dealers.length === 0 ? (
        <p class="alert">Chưa có đại lý nào. <a href="/quan-tri/dai-ly">Thêm đại lý</a> trước khi tạo đơn.</p>
      ) : (
        <form id="on-form" class="cols on-grid" autocomplete="off" novalidate>
          <input type="hidden" name="_csrf" value={staff.csrf} />
          <input type="hidden" name="key" value={crypto.randomUUID()} />
          <input type="hidden" name="loai" value={dealer ? 'dai-ly' : 'le'} />
          <input type="hidden" name="items" value="[]" />
          <div class="stackv">
            <Step n={1} title={dealer ? 'Chọn đại lý' : 'Thông tin khách hàng'} sub={dealer ? 'Tìm và chọn đại lý, thông tin liên hệ và địa chỉ sẽ tự điền.' : findable ? 'Gõ tên hoặc số điện thoại, khách đã mua sẽ hiện ra để chọn.' : 'Nhập họ tên và số điện thoại để liên hệ về đơn hàng.'}>
              {dealer && (
                <>
                  <input type="hidden" name="dealer_id" value="" />
                  <div class="on-sug" id="on-dealer-box">
                    <label id="on-dealer-find">Đại lý *<span class="find"><Ic name="search" /><input id="on-dealer" type="search" placeholder="Gõ tên, email hoặc số điện thoại" /></span></label>
                    <div id="on-dealers" class="on-results" role="group" aria-label="Danh sách đại lý" hidden></div>
                    <div id="on-chosen" class="on-chosen" hidden><span></span><button type="button" class="btn" id="on-change">Đổi đại lý</button></div>
                  </div>
                  <p id="on-terms" class="muted"></p>
                </>
              )}
              <div class="on-two">
                <div class="on-sug"><label>{dealer ? 'Người liên hệ' : 'Họ và tên'} *<input name="name" maxlength={100} /></label></div>
                <div class="on-sug"><label>Số điện thoại *<input name="phone" type="tel" inputmode="tel" maxlength={20} /></label></div>
              </div>
              {findable && <div id="on-customers" class="on-results" role="group" aria-label="Khách đã có" hidden></div>}
              {!dealer && <label>Email (không bắt buộc, để gửi thông báo đơn)<input name="email" type="email" maxlength={255} /></label>}
              {findable && <p id="on-picked" class="on-registered" role="status" hidden></p>}
            </Step>
            <Step n={2} title="Sản phẩm và số lượng" sub="Tìm sản phẩm, rồi kiểm tra số lượng và đơn giá.">
              <div class="on-find">
                <label class="find"><Ic name="search" /><input id="on-search" type="search" placeholder="Tên, SKU hoặc mã vạch" aria-label="Tìm sản phẩm" /></label>
                <button type="button" class="btn" id="on-scan"><Ic name="scan" />Quét mã</button>
                <button type="button" class="btn" id="on-add">+ Thêm sản phẩm</button>
              </div>
              <p id="on-add-note" class="on-note" role="status"></p>
              <div id="on-results" class="on-results" hidden></div>
              <div class="on-cols" id="on-cols" hidden aria-hidden="true"><span>Sản phẩm</span><span>Số lượng</span><span>Đơn giá</span><span>Thành tiền</span><span></span></div>
              <div id="on-lines"></div>
              <p id="on-empty" class="empty-row">Chưa có sản phẩm nào. Tìm theo tên, mã hoặc quét mã vạch ở ô phía trên.</p>
            </Step>
            <Step n={3} title="Giao hàng" sub={dealer ? 'Mặc định giao tới địa chỉ đã đăng ký của đại lý.' : 'Chọn cách nhận hàng và nhập địa chỉ giao.'}>
              <div class="on-pick">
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
            </Step>
            <Step n={4} title="Phương thức thanh toán" sub={`Chọn cách thu tiền cho ${kind}.`}>
              <div class="on-pick">
                <label class="radio"><input type="radio" name="payment" value="cod" checked /><span>Thu hộ khi giao (COD)</span></label>
                {hasBank && <label class="radio"><input type="radio" name="payment" value="bank_transfer" /><span>Chuyển khoản</span><small>Giữ hàng {holdHours} giờ</small></label>}
                {dealer && <label class="radio" id="on-credit" hidden><input type="radio" name="payment" value="credit" /><span></span></label>}
              </div>
              {!hasBank && <p class="muted">Chưa nhập tài khoản ngân hàng của cửa hàng nên chưa chọn được chuyển khoản.{can(staff, OWNER) ? <> <a href="/quan-tri/cau-hinh-thanh-toan">Nhập tài khoản ngân hàng</a></> : ' Nhờ chủ cửa hàng nhập ở Cấu hình thanh toán.'}</p>}
              <label class="radio"><input type="checkbox" name="invoice" value="1" />Xuất hoá đơn công ty</label>
              <div id="on-invoice" hidden>
                <div class="on-two">
                  <label>Tên công ty<input name="inv_company" maxlength={255} /></label>
                  <label>Mã số thuế<input name="inv_tax" maxlength={14} /></label>
                </div>
                <label>Địa chỉ công ty<input name="inv_address" maxlength={255} /></label>
              </div>
            </Step>
          </div>
          <section class="ad-card side">
            <div class="list-h"><h2>Tóm tắt đơn</h2><span class="st">Chưa tạo</span></div>
            <dl class="lines sum-rows">
              <div><dt>{dealer ? 'Đại lý' : 'Khách hàng'}</dt><dd id="on-who">Chưa chọn</dd></div>
              <div><dt>Tổng số lượng</dt><dd id="on-count">0 sản phẩm</dd></div>
              <div><dt>Thanh toán</dt><dd id="on-pay">COD</dd></div>
            </dl>
            <label class="on-coupon">Mã giảm giá<span><input name="couponCode" maxlength={50} autocapitalize="characters" /><button type="button" class="btn" id="on-coupon">Áp dụng</button></span></label>
            <p id="on-coupon-note" class="on-note" role="status"></p>
            <div id="on-totals" class="on-totals" aria-live="polite"></div>
            <p id="on-error" class="err" role="alert"></p>
            <button class="btn primary block" id="on-submit">Tạo {kind}</button>
          </section>
        </form>
      )}
      <script type="application/json" id="on-data" dangerouslySetInnerHTML={{ __html: embed({ dealer, variants, dealers, canEditDealer: can(staff, 'customers.write') }) }} />
      <script src="/assets/scan.js?v=1" defer></script>
      <script src="/assets/order-new.js?v=9" defer></script>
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
  return c.html(<OrderNewPage staff={staff} dealer={dealer} variants={variants} dealers={dealers} hasBank={!!settings.bank} holdHours={settings.payment.holdStaffHours} />);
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

orderNew.get('/khach', requireStaff(CREATE), requireStaff('customers.read'), json(async (c) => findCustomers(c.env.DB, c.req.query('q') ?? '')));

orderNew.post('/tinh-gia', requireStaff(CREATE), json(async (c, f) => {
  const buyer = await buyerOf(c, f);
  const str = (v: unknown) => String(v ?? '').trim();
  const q = await quoteCart(c.env.DB, {
    items: parseItems(f), provinceCode: str(f.provinceCode) || undefined, couponCode: str(f.couponCode).toUpperCase() || undefined, phone: str(f.phone) || undefined,
    dealer: !!buyer, terms: buyer?.terms, shippingFee: parseShippingFee(f), adjust: parseAdjust(f),
    reportStock: true, // thiếu hàng thì vẫn báo giá, trang tạo đơn tự cảnh báo và khoá nút tạo
  });
  return { ...q.quote, groupDiscount: q.groupDiscount, coupon: q.coupon, lines: q.lines.map((l) => ({ id: l.variantId, unitPrice: l.unitPrice, unitDiscount: l.unitDiscount })) };
}));

// Kiểm tra mã giảm giá khi đơn chưa có sản phẩm nên chưa tính giá được
orderNew.post('/kiem-ma', requireStaff(CREATE), json(async (c, f) => {
  const code = String(f.couponCode ?? '').trim().toUpperCase();
  if (!code) throw new ApiError(422, 'empty', 'Nhập mã giảm giá');
  return checkCoupon(c.env.DB, code, String(f.phone ?? '').trim() || undefined, f.loai === 'dai-ly');
}));

orderNew.post('/', requireStaff(CREATE), json(async (c, f) => {
  const buyer = await buyerOf(c, f);
  const staff = c.get('staff');
  const input = parseOrderForm(f, !!buyer);
  try {
    const o = await createOrder(c.env.DB, input, 'admin', Date.now(), undefined, buyer, { staffId: staff.id, shippingFee: parseShippingFee(f), adjust: parseAdjust(f) });
    const ok = o.status === 'pending_payment'
      ? `Đã tạo đơn ${o.code}, giữ hàng ${(await getShopSettings(c.env.DB)).payment.holdStaffHours} giờ chờ chuyển khoản. Khách xem mã QR ở trang Tra cứu đơn bằng mã đơn và số điện thoại.`
      : `Đã tạo đơn ${o.code}. In phiếu hoặc quay về danh sách ${buyer ? 'đơn đại lý' : 'đơn lẻ'}.`;
    return { code: o.code, url: `/quan-tri/don-hang/${o.code}?ok=${encodeURIComponent(ok)}` };
  } catch (e) {
    if (e instanceof ApiError && e.code === 'credit_limit' && !can(staff, 'debts.read')) throw new ApiError(422, 'credit_limit', 'Đơn này vượt hạn mức công nợ của đại lý');
    if (e instanceof ApiError && e.code === 'credit_unavailable') throw new ApiError(422, e.code, 'Đại lý này chưa được ghi công nợ');
    throw e;
  }
}));
