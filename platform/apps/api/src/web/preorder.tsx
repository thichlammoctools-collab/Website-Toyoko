import type { ProductDetail } from '../data/catalog';
import { Logo } from './brand';
import type { getPreorderSummary, PreorderErrors } from '../data/preorders';
import { splitName } from './components';
import { mediaUrl, vnd } from './format';

type Variant = ProductDetail['variants'][number];

/** Đầu trang gọn của luồng đặt trước, chỉ hiện trên điện thoại; máy tính dùng đầu trang chung. */
const Top = ({ back }: { back?: string }) => (
  <div class="po-head m-only">
    {back ? <a href={back} class="po-back"><span aria-hidden="true">←</span>Quay lại</a> : <span class="po-step">Đặt trước</span>}
    <a href="/" class="logo" aria-label="Trang chủ Toyoko Quang Phú"><Logo sub="Quang Phú" /></a>
  </div>
);

const Item = (p: { name: string; image?: string | null; price: number; quantity: number; tag?: boolean }) => (
  <div class="po-card">
    <div class="po-item">
      <img src={mediaUrl(p.image)} alt="" width="77" height="76" />
      <div><strong>{splitName(p.name).title}</strong>{p.tag && <span class="po-tag">Nhận đặt trước</span>}</div>
    </div>
    <dl>
      <div><dt>Đơn giá</dt><dd>{vnd(p.price)}</dd></div>
      <div><dt>Số lượng</dt><dd>{p.quantity}</dd></div>
    </dl>
  </div>
);

export function PreorderPage({ p, v, quantity, form = {}, errors = {}, error }: { p: ProductDetail; v: Variant; quantity: number; form?: { name?: string; phone?: string }; errors?: PreorderErrors; error?: string }) {
  const field = (key: 'name' | 'phone', label: string, attrs: Record<string, unknown>, focus: boolean) => (
    <div class="po-field">
      <label for={`po-${key}`}>{label} <b aria-hidden="true">*</b></label>
      <input id={`po-${key}`} name={key} value={form[key] ?? ''} required autofocus={focus} aria-invalid={errors[key] ? 'true' : undefined} aria-describedby={errors[key] ? `po-${key}-err` : undefined} {...attrs} />
      {errors[key] && <p id={`po-${key}-err`} class="po-err" role="alert">{errors[key]}</p>}
    </div>
  );
  return (
    <div class="po">
      <Top back={`/san-pham/${p.slug}?sku=${encodeURIComponent(v.sku)}`} />
      {/* novalidate: máy chủ kiểm tra và báo lỗi bằng tiếng Việt ngay dưới từng ô, như thiết kế */}
      <form method="post" action={`/dat-truoc/${p.slug}`} class="po-form" novalidate>
        <div class="po-body">
          <h1>Yêu cầu đặt trước</h1>
          <p class="po-lead">Kiểm tra sản phẩm và để lại thông tin liên hệ.</p>
          {error && <p class="error" role="alert">{error}</p>}
          <Item name={p.name} image={p.images[0]?.r2_key} price={v.price_retail} quantity={quantity} tag />
          <div class="po-card">
            <h2>Thông tin liên hệ</h2>
            <p>Quang Phú dùng thông tin này để liên hệ về yêu cầu đặt trước.</p>
            <input type="hidden" name="sku" value={v.sku} />
            <input type="hidden" name="sl" value={quantity} />
            {field('name', 'Họ và tên', { placeholder: 'Nhập họ và tên', maxlength: 100, autocomplete: 'name' }, !!errors.name)}
            {field('phone', 'Số điện thoại', { placeholder: 'Nhập số điện thoại', type: 'tel', inputmode: 'tel', maxlength: 20, autocomplete: 'tel' }, !errors.name && !!errors.phone)}
          </div>
        </div>
        <div class="po-foot">
          <p><span>Tiền sản phẩm</span><strong>{vnd(v.price_retail * quantity)}</strong></p>
          <button type="submit" class="btn btn-primary btn-block">Gửi yêu cầu đặt trước</button>
        </div>
      </form>
    </div>
  );
}

export function PreorderDonePage({ r }: { r: NonNullable<Awaited<ReturnType<typeof getPreorderSummary>>> }) {
  return (
    <div class="po">
      <Top />
      <div class="po-form">
        <div class="po-body po-done">
          <div class="po-ok">
            <span class="po-check"><svg width="30" height="30" viewBox="0 0 30 30" fill="none" aria-hidden="true"><path d="M6.5 15.5L12 21L23.5 9.5" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" /></svg></span>
            <h1>Đã nhận yêu cầu<br />đặt trước</h1>
            <p>Quang Phú sẽ liên hệ qua số điện thoại bạn cung cấp để trao đổi về yêu cầu.</p>
          </div>
          <h2>Chi tiết yêu cầu</h2>
          <Item name={r.product_name} image={r.image_key} price={r.unit_price} quantity={r.quantity} />
          <p class="po-note">Đây là xác nhận đã nhận yêu cầu, chưa phải xác nhận đơn hàng.</p>
        </div>
        <div class="po-foot"><a href={`/san-pham/${r.product_slug}?sku=${encodeURIComponent(r.sku)}`} class="btn btn-primary btn-block">Về chi tiết sản phẩm</a></div>
      </div>
    </div>
  );
}
