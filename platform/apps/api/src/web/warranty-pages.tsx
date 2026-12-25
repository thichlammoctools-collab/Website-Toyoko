import { PageTop } from './pages';
import { Icon } from './icons';
import type { Child } from 'hono/jsx';
import type { SkuOption } from '../data/admin-extra';

export function WarrantyPage({ policy }: { policy?: Child }) {
  return (
    <div class="wrap sec page narrow" data-warranty>
      <PageTop title="Bảo hành điện tử" lead="Kích hoạt sản phẩm mới mua, tra cứu thời hạn và gửi yêu cầu bảo hành." />
      <div class="cta-dark">
        <div><strong>Mới mua sản phẩm?</strong><span>Quét mã trên máy để bắt đầu tính bảo hành.</span></div>
        <a href="/bao-hanh/kich-hoat" class="btn">Kích hoạt bảo hành<Icon name="arrow" /></a>
      </div>
      <form class="track-form box two-col" data-warranty-form>
        <h2>Tra cứu bảo hành</h2>
        <label>Số serial trên sản phẩm<input name="serial" required autocomplete="off" /></label>
        <label>Số điện thoại đã đăng ký bảo hành<input name="phone" type="tel" inputmode="tel" required /></label>
        <button class="btn btn-primary" type="submit">Tra cứu bảo hành</button>
      </form>
      <p class="error" data-warranty-error role="alert" hidden></p>
      <div data-warranty-result></div>
      {policy}
    </div>
  );
}

/** Khách tự kích hoạt: quét mã trên sản phẩm rồi gửi, cửa hàng duyệt. */
export function WarrantyActivatePage({ skus, form = {}, error, sent }: { skus: SkuOption[]; form?: Record<string, unknown>; error?: string; sent?: boolean }) {
  const v = (k: string) => (typeof form[k] === 'string' ? form[k] : '');
  if (sent) return (
    <div class="wrap sec page narrow">
      <div class="po-ok">
        <span class="po-check"><Icon name="check" size={28} /></span>
        <h1>Đã nhận yêu cầu kích hoạt</h1>
        <p role="status">Toyoko Quang Phú sẽ kiểm tra và duyệt. Thời hạn bảo hành vẫn tính từ lúc anh chị gửi yêu cầu.</p>
        <p>Để xem kết quả, anh chị tra cứu bằng số serial và số điện thoại đã đăng ký.</p>
        <div class="acts"><a href="/bao-hanh" class="btn btn-primary">Tra cứu bảo hành</a><a href="/bao-hanh/kich-hoat" class="btn btn-ghost">Kích hoạt sản phẩm khác</a></div>
      </div>
    </div>
  );
  return (
    <div class="wrap sec page narrow">
      <link rel="stylesheet" href="/assets/scan.css?v=2" />
      <script src="/assets/scan.js?v=1" defer></script>
      <script src="/assets/warranty-scan.js?v=1" defer></script>
      <script src="/assets/webp.js?v=1" defer></script>
      <PageTop title="Kích hoạt bảo hành" parent={{ name: 'Bảo hành', href: '/bao-hanh' }} lead="Quét mã QR hoặc mã vạch trên sản phẩm để điền nhanh, hoặc nhập tay số serial." />
      <form method="post" action="/bao-hanh/kich-hoat" enctype="multipart/form-data" class="track-form box warranty-form" data-webp="1280">
        {error && <p class="error" role="alert">{error}{typeof form.phone === 'string' ? ' Nếu đã chọn ảnh, vui lòng chọn lại.' : ''}</p>}
        <button type="button" class="btn btn-primary btn-scan" data-warranty-scan="/api/v1/warranty/scan">Quét mã trên sản phẩm</button>
        <p data-scan-note role="status" hidden></p>
        <label>Số serial *<input name="serial" value={v('serial')} required maxlength={40} autocomplete="off" autocapitalize="characters" /></label>
        <label>Sản phẩm (mã SKU) *<input name="sku" value={v('sku')} list="warranty-skus" required autocomplete="off" placeholder="Gõ mã hoặc tên sản phẩm rồi chọn" /></label>
        <datalist id="warranty-skus">{skus.map((s) => <option value={s.sku}>{s.name}</option>)}</datalist>
        <label>Số điện thoại *<input name="phone" type="tel" inputmode="tel" autocomplete="tel" value={v('phone')} required maxlength={20} /></label>
        <label>Nơi mua<select name="source">{[['store', 'Cửa hàng Toyoko Quang Phú'], ['dealer', 'Đại lý, cửa hàng khác'], ['online', 'Mua online']].map(([value, label]) => <option value={value} selected={v('source') === value}>{label}</option>)}</select></label>
        <label class="warranty-dealer">Tên đại lý, cửa hàng đã mua *<input name="shop_name" value={v('shop_name')} maxlength={150} /></label>
        <label>Ảnh sản phẩm 1 (không bắt buộc)<input type="file" name="image1" accept="image/png,image/jpeg,image/webp" /></label>
        <label>Ảnh sản phẩm 2 (không bắt buộc)<input type="file" name="image2" accept="image/png,image/jpeg,image/webp" /></label>
        <p class="muted">Có ảnh sản phẩm hoặc hoá đơn thì cửa hàng duyệt nhanh hơn.</p>
        <button class="btn btn-primary" type="submit">Gửi kích hoạt</button>
      </form>
    </div>
  );
}
