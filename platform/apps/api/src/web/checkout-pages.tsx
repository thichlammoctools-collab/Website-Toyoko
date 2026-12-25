import { PageTop, Skeleton } from './pages';
import { BuyingPaused, useSelling } from './selling';
import { Icon } from './icons';
import type { ShopSettings } from '../data/shop-config';

export function CartPage({ phone }: { phone?: string }) {
  const paused = !useSelling().cart;
  return (
    <div class="wrap sec page cart-page">
      <PageTop title="Giỏ hàng" />
      <BuyingPaused phone={phone} />
      <p class="cart-warn" data-cart-warn role="status" hidden></p>
      <div class="cart-cols">
        <div data-cart-list><Skeleton kind="cart" label="Đang tải giỏ hàng…" /></div>
        <aside class="cart-summary" data-cart-skel aria-hidden="true"><i class="sk sk-t"></i><i class="sk"></i><i class="sk sk-btn"></i></aside>
        <aside class="cart-summary" data-cart-summary hidden>
          <h2>Tóm tắt giỏ hàng</h2>
          <div class="row"><span>Số lượng</span><b data-cart-qty-sum>0 sản phẩm</b></div>
          <div class="row total"><span>Tạm tính</span><strong data-cart-subtotal>0đ</strong></div>
          <p class="muted">Phí vận chuyển và mã giảm giá tính ở bước thanh toán.</p>
          <a href="/thanh-toan" class="btn btn-primary btn-block" data-cart-checkout hidden={paused} data-dealer-only={paused}>Tiến hành đặt hàng<Icon name="arrow" /></a>
          <a href="/san-pham" class="btn btn-ghost btn-block">Chọn thêm sản phẩm</a>
          <p class="muted" data-cart-note hidden>Bỏ hàng ngừng bán khỏi giỏ để đặt tiếp. Hàng ngừng bán không tính vào tạm tính.</p>
        </aside>
      </div>
    </div>
  );
}

export function CheckoutPage({ provinces, settings, phone }: { phone?: string; provinces: { code: string; name: string }[]; settings: ShopSettings }) {
  const { shipping, payment } = settings;
  const paused = !useSelling().cart;
  return (
    <div class="wrap sec page checkout-page">
      <PageTop title="Thanh toán" parent={{ name: 'Giỏ hàng', href: '/gio-hang' }} />
      <BuyingPaused phone={phone} />
      <div data-checkout-empty hidden class="empty">Giỏ hàng đang trống. <a href="/san-pham">Xem sản phẩm</a></div>
      <form class="checkout" data-checkout novalidate>
        <div class="checkout-main">
          <p class="co-account" data-checkout-login hidden><a href="/tai-khoan?next=/thanh-toan">Đăng nhập hoặc tạo tài khoản</a> để tự điền địa chỉ và theo dõi đơn hàng. Không có tài khoản vẫn đặt được.</p>
          <p class="co-account" data-checkout-account hidden></p>
          <fieldset><legend><i>01</i>Thông tin nhận hàng</legend>
            <label class="half">Họ tên người nhận<input name="recipientName" autocomplete="name" required /></label>
            <label class="half">Số điện thoại<input name="phone" type="tel" inputmode="tel" autocomplete="tel" required /></label>
            <label>Email (không bắt buộc)<input name="email" type="email" autocomplete="email" /></label>
            {shipping.pickup && (
              <div class="ship-ways" role="radiogroup" aria-label="Cách nhận hàng">
                <label class="radio"><input type="radio" name="delivery" value="ship" checked /> Giao tận nơi</label>
                <label class="radio"><input type="radio" name="delivery" value="pickup" /> <span>Nhận tại cửa hàng, miễn phí<small>{shipping.pickupAddress}{shipping.pickupHours && <><br />{shipping.pickupHours}</>}</small></span></label>
              </div>
            )}
            <label class="half" data-ship>Tỉnh/Thành phố
              <select name="provinceCode" required>
                <option value="">Chọn tỉnh/thành</option>
                {provinces.map((x) => <option value={x.code}>{x.name}</option>)}
              </select>
            </label>
            <label class="half" data-ship>Phường/Xã<input name="ward" autocomplete="address-level3" required /></label>
            <label data-ship>Số nhà, tên đường<input name="street" autocomplete="street-address" required /></label>
            <label>Ghi chú<textarea name="note" rows={2} maxlength={500}></textarea></label>
            <label class="radio" data-save-address hidden><input type="checkbox" name="saveAddress" /> Lưu thông tin này cho lần mua sau</label>
          </fieldset>
          <fieldset class="pay-ways"><legend><i>02</i>Phương thức thanh toán</legend>
            <label class="radio" data-pay-cod hidden={!payment.cod}><input type="radio" name="paymentMethod" value="cod" checked={payment.cod} /> Thanh toán khi nhận hàng (COD)</label>
            <label class="radio" data-pay-payos hidden><input type="radio" name="paymentMethod" value="payos" /> Thanh toán online (QR ngân hàng, thẻ, ví) qua PayOS</label>
            <label class="radio" data-pay-debt hidden><input type="radio" name="paymentMethod" value="debt" /> <span data-pay-debt-text>Ghi công nợ</span></label>
            <label class="radio" data-pay-bank hidden><input type="radio" name="paymentMethod" value="bank_transfer" /> Chuyển khoản ngân hàng (quét mã QR)</label>
          </fieldset>
        </div>
        <aside class="cart-summary">
          <h2>Tóm tắt đơn hàng</h2>
          <div data-checkout-lines></div>
          <div data-checkout-stock role="status"></div>
          <div class="coupon"><input name="couponCode" placeholder="Mã giảm giá" autocomplete="off" /><button type="button" class="btn btn-ghost" data-apply-coupon>Áp dụng</button></div>
          <p class="coupon-msg" data-coupon-msg role="alert" hidden></p>
          <div class="row"><span>Tạm tính</span><span data-q-subtotal>0đ</span></div>
          <div class="row"><span>Giảm giá</span><span data-q-discount>0đ</span></div>
          <div class="row"><span>Vận chuyển</span><span data-q-shipping>Chọn tỉnh/thành</span></div>
          <div class="row total"><span>Tổng cộng</span><strong data-q-total>0đ</strong></div>
          <p class="error" data-checkout-error role="alert" hidden></p>
          <button type="submit" class="btn btn-primary btn-block" data-checkout-submit hidden={paused} data-dealer-only={paused}>Đặt hàng</button>
        </aside>
      </form>
    </div>
  );
}

export function TrackPage({ code }: { code?: string }) {
  return (
    <div class="wrap sec page narrow track-page">
      <PageTop title="Tra cứu đơn hàng" lead="Nhập mã đơn và số điện thoại lúc đặt để xem tình trạng giao hàng và thanh toán." />
      <form class="track-form box two-col" data-track-form>
        <label>Mã đơn hàng<input name="code" value={code ?? ''} placeholder="QP2612xxxxxx" required autocomplete="off" /></label>
        <label>Số điện thoại đặt hàng<input name="phone" type="tel" inputmode="tel" required /></label>
        <button class="btn btn-primary" type="submit">Tra cứu</button>
      </form>
      <p class="error" data-track-error role="alert" hidden></p>
      <div data-track-result></div>
    </div>
  );
}
