import type { CompanyInfo, GoogleTags, SellingSettings } from '../data/storefront-config';
import type { Staff } from './auth';
import { Csrf, Toggle } from './shop-config-views';
import { AdminLayout, FlashMsg, PageHead, type Flash } from './views';

export const STOREFRONT_PATH = '/quan-tri/cau-hinh-ban-hang';

export const StorefrontConfigPage = ({ staff, selling, company, google, flash }: { staff: Staff; selling: SellingSettings; company: CompanyInfo; google: GoogleTags; flash?: Flash }) => (
  <AdminLayout title="Bán hàng trên web" staff={staff} nav="cfg-storefront">
    <PageHead title="Bán hàng trên web" sub="Bật tắt nút mua hàng, đặt trước, thông tin doanh nghiệp ở chân trang và mã Google." />
    <FlashMsg f={flash} />
    <form method="post" action={STOREFRONT_PATH}><Csrf staff={staff} />
      <div class="sc-cols sc-even">
        <div>
        <section class="ad-card"><h2>Nút mua hàng</h2>
          <p class="muted">Tắt thì trang sản phẩm vẫn hiện giá, khách thấy nút gọi và nhắn Zalo thay cho nút mua. Đại lý đã đăng nhập vẫn đặt được, nhân viên vẫn tạo đơn được.</p>
          <Toggle name="cart" title="Thêm vào giỏ và Mua ngay" text="Khi tắt, khách lẻ không đặt đơn trên web được, kể cả hàng đã có sẵn trong giỏ." on={selling.cart} />
          <Toggle name="preorder" title="Đặt trước ngay" text="Dùng cho sản phẩm hết hàng nhưng còn nhận đặt. Khi tắt, trang gửi yêu cầu đặt trước cũng đóng." on={selling.preorder} />
        </section>
        <section class="ad-card"><h2>Google</h2>
          <p class="muted">Ô để trống thì trang khách không gắn mã.</p>
          <label>Mã xác minh Search Console<input name="verification" value={google.verification} maxlength={300} autocomplete="off" spellcheck={false} placeholder="Dán thẻ meta google-site-verification" /></label>
          <p class="hint">Trong Search Console, thêm trang web dạng "Tiền tố URL", chọn cách xác minh "Thẻ HTML" rồi dán thẻ vào đây.</p>
          <label>Mã đo lường Google Analytics (GA4)<input name="ga4" value={google.ga4} maxlength={20} autocomplete="off" autocapitalize="characters" spellcheck={false} placeholder="G-XXXXXXXXXX" /></label>
          <p class="hint">Không đo trang giỏ hàng, thanh toán, tài khoản và tra cứu đơn.</p>
        </section>
        </div>
        <section class="ad-card"><h2>Thông tin doanh nghiệp</h2>
          <p class="muted">Hiện ở chân trang và trang Điều khoản. Ô để trống thì không hiện.</p>
          <label>Tên công ty<input name="name" value={company.name} maxlength={150} required /></label>
          <label>Mã số thuế (cũng là mã số doanh nghiệp)<input name="taxCode" value={company.taxCode} inputmode="numeric" maxlength={14} autocomplete="off" /></label>
          <div class="sc-two">
            <label>Ngày cấp đăng ký lần đầu<input type="date" name="regDate" value={company.regDate} /></label>
            <label>Nơi cấp<input name="regPlace" value={company.regPlace} maxlength={150} /></label>
          </div>
          <label>Người đại diện pháp luật<input name="representative" value={company.representative} maxlength={150} /></label>
        </section>
      </div>
      <div class="right"><button class="btn primary">Lưu thay đổi</button></div>
    </form>
  </AdminLayout>
);
