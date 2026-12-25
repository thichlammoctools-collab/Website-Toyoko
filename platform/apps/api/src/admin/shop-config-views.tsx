import type { Child } from 'hono/jsx';
import type { ProviderStatus, Provider } from '../data/integrations';
import type { PaymentForm, ShippingForm } from '../data/shop-config';
import { BANK_BINS, BANKS } from '../lib/banks';
import type { Staff } from './auth';
import { AdminLayout, FlashMsg, PageHead, fmtTime, type Flash } from './views';

const FULL = new Map(BANKS.map(([name, full]) => [name, full]));
const Assets = () => <script src="/assets/shop-config.js?v=1" defer></script>;
export const Csrf = ({ staff }: { staff: Staff }) => <input type="hidden" name="_csrf" value={staff.csrf} />;

const STATE: Record<ProviderStatus['state'], [cls: string, label: string]> = {
  none: ['st sc-warn', 'Chưa kết nối'], unreadable: ['st st-cancelled', 'Cần nhập lại khoá'], unchecked: ['st sc-warn', 'Chưa kiểm tra'], failed: ['st st-cancelled', 'Khoá không đúng'], ok: ['st st-completed', 'Đã kết nối'],
};
const StateBadge = ({ s }: { s: ProviderStatus }) => <span class={STATE[s.state][0]}>{STATE[s.state][1]}</span>;

/** Một dòng bật/tắt. `locked`: chưa đủ điều kiện để bật; đang bật thì vẫn cho tắt. */
export const Toggle = ({ name, title, text, on, locked, badge, children }: { name: string; title: string; text: string; on: boolean; locked?: boolean; badge?: Child; children?: Child }) => (
  <div class="sc-row">
    <label class="sc-sw"><span><strong>{title}{badge}</strong><small>{text}</small></span><input type="checkbox" role="switch" name={name} value="1" checked={on} disabled={locked && !on} data-toggle={children ? name : undefined} /></label>
    {children && <div class="sc-more" data-when={name}>{children}</div>}
  </div>
);
const Unit = ({ label, name, value, unit, money }: { label: string; name: string; value: string; unit: string; money?: boolean }) => (
  <label>{label}<span class="sc-unit"><input name={name} value={value} inputmode="numeric" maxlength={money ? 13 : 4} data-money={money ? '' : undefined} required /><i>{unit}</i></span></label>
);

const STEPS: Record<Provider, string[]> = {
  ghn: ['Vào trang quản lý GHN, mục Chủ cửa hàng, chép Token API và mã shop.', 'Dán vào các ô bên trên rồi bấm Lưu khoá.', 'Gửi địa chỉ webhook cho GHN để đơn tự cập nhật trạng thái.'],
  payos: ['Tạo tài khoản và kênh thanh toán trên payos.vn.', 'Chép ba khoá của kênh đó vào các ô bên trên.', 'Bấm Lưu khoá. Hệ thống tự đăng ký địa chỉ webhook với PayOS.'],
};

/** Thẻ nhập khoá. Khoá đã lưu không bao giờ được gửi lại ra trang, chỉ hiện vài ký tự cuối. */
function KeysCard({ staff, p, name, path, s }: { staff: Staff; p: Provider; name: string; path: string; s: ProviderStatus }) {
  const saved = s.fields.some((f) => f.saved);
  return (
    <section class="ad-card sc-keys">
      <div class="list-h"><h2>Kết nối {name}</h2><StateBadge s={s} /></div>
      {s.check && <p class={s.check.ok ? 'muted' : 'err'}>{s.check.message}. Kiểm tra lúc {fmtTime(s.check.at)}.</p>}
      {!s.canSave && <p class="alert" role="alert">Máy chủ chưa có khoá mã hoá nên chưa lưu được khoá ở đây.</p>}
      {s.state === 'unreadable' && <p class="alert" role="alert">Khoá đã lưu không đọc được nữa. Hãy nhập lại tất cả các ô.</p>}
      {s.fromEnv && <p class="muted">Đang dùng khoá đặt sẵn trên máy chủ. Nhập khoá mới ở đây thì hệ thống dùng khoá mới.</p>}
      <form method="post" action={`${path}/khoa`} autocomplete="off"><Csrf staff={staff} />
        {s.fields.map((f) => (
          <label>{f.label}<input name={f.name} type={f.name === 'shopId' ? 'text' : 'password'} inputmode={f.name === 'shopId' ? 'numeric' : undefined} autocomplete="new-password" spellcheck={false} maxlength={300} disabled={!s.canSave} required={!f.saved} placeholder={f.saved ? `Đã lưu ••••${f.tail}` : 'Chưa nhập'} /></label>
        ))}
        {saved && <p class="muted">Ô để trống thì giữ khoá cũ.</p>}
        <div class="right"><button class="btn primary" disabled={!s.canSave}>Lưu khoá</button></div>
      </form>
      <p class="muted">Khoá được mã hoá trước khi lưu. Trang này chỉ hiện vài ký tự cuối.</p>
      <ol>{STEPS[p].map((t) => <li>{t}</li>)}</ol>
      {s.webhookUrl && <>
        <span class="sc-lb" id="hook-lb">Địa chỉ nhận báo trạng thái (webhook)</span>
        <div class="sc-copy"><code id="hook" aria-labelledby="hook-lb">{s.webhookUrl}</code><button type="button" class="btn" data-copy="hook">Chép</button></div>
        {p === 'ghn' && <p class="muted">Địa chỉ này có kèm mã bí mật, chỉ gửi cho GHN.</p>}
      </>}
      {(saved || s.fromEnv) && (
        <div class="sc-acts">
          {saved && <form method="post" action={`${path}/khoa/xoa`} data-confirm={`Xoá khoá ${name} đã lưu? Muốn dùng lại phải nhập lại từ đầu.`}><Csrf staff={staff} /><button class="btn danger">Xoá khoá</button></form>}
          <form method="post" action={`${path}/kiem-tra`}><Csrf staff={staff} /><button class="btn">Kiểm tra kết nối</button></form>
        </div>
      )}
      {!saved && s.state === 'unreadable' && <form method="post" action={`${path}/khoa/xoa`} class="right"><Csrf staff={staff} /><button class="btn danger">Xoá khoá cũ</button></form>}
    </section>
  );
}

export const SHIPPING_PATH = '/quan-tri/cau-hinh-van-chuyen';
export const PAYMENT_PATH = '/quan-tri/cau-hinh-thanh-toan';

export const ShippingConfigPage = ({ staff, f, ghn, flash }: { staff: Staff; f: ShippingForm; ghn: ProviderStatus; flash?: Flash }) => (
  <AdminLayout title="Cấu hình vận chuyển" staff={staff} nav="cfg-shipping">
    <PageHead title="Cấu hình vận chuyển" sub="Phí giao, các cách giao hàng và kết nối hãng vận chuyển." />
    <FlashMsg f={flash} />
    <div class="sc-cols">
      <form method="post" action={SHIPPING_PATH}><Csrf staff={staff} />
        <section class="ad-card"><h2>Phí giao hàng</h2>
          <p class="muted">Áp dụng cho đơn khách đặt trên web. Nhân viên tạo đơn vẫn nhập phí riêng được.</p>
          <div class="sc-three">
            <Unit label="Trong TP. Hồ Chí Minh" name="hcmFee" value={f.hcmFee} unit="đ" money />
            <Unit label="Tỉnh thành khác" name="otherFee" value={f.otherFee} unit="đ" money />
            <Unit label="Miễn phí giao từ" name="freeThreshold" value={f.freeThreshold} unit="đ" money />
          </div>
          <p class="muted">Nhập 0 ở ô cuối nếu không miễn phí giao. Nhóm khách có mức miễn phí riêng thì vẫn theo mức của nhóm.</p>
        </section>
        <section class="ad-card"><h2>Cách giao hàng</h2>
          <p class="muted">Tắt một cách giao thì không chọn được cách đó cho đơn mới. Đơn đang giao không đổi.</p>
          <Toggle name="store" title="Tự giao" text="Nhân viên cửa hàng đi giao, hoặc nhập mã vận đơn của hãng khác bằng tay." on={f.store} />
          <Toggle name="ghn" title="Giao Hàng Nhanh (GHN)" text="Tạo vận đơn tự động, GHN tự báo trạng thái về đơn. Cần kết nối GHN trước khi bật." on={f.ghn} locked={ghn.state !== 'ok'} badge={<StateBadge s={ghn} />} />
          <Toggle name="pickup" title="Khách nhận tại cửa hàng" text="Khách chọn được khi đặt hàng trên web, không tính phí giao." on={f.pickup}>
            <label>Địa chỉ nhận hàng<input name="pickupAddress" value={f.pickupAddress} maxlength={200} placeholder="Số nhà, đường, phường, tỉnh thành" /></label>
            <label>Giờ nhận hàng<input name="pickupHours" value={f.pickupHours} maxlength={100} placeholder="8:00 đến 17:00, thứ 2 đến thứ 7" /></label>
          </Toggle>
        </section>
        <div class="right"><button class="btn primary">Lưu thay đổi</button></div>
      </form>
      <KeysCard staff={staff} p="ghn" name="GHN" path={SHIPPING_PATH} s={ghn} />
    </div>
    <Assets />
  </AdminLayout>
);

export const PaymentConfigPage = ({ staff, f, payos, flash }: { staff: Staff; f: PaymentForm; payos: ProviderStatus; flash?: Flash }) => (
  <AdminLayout title="Cấu hình thanh toán" staff={staff} nav="cfg-payment">
    <PageHead title="Cấu hình thanh toán" sub="Hình thức thanh toán, tài khoản nhận tiền và cổng thanh toán." />
    <FlashMsg f={flash} />
    <div class="sc-cols">
      <form method="post" action={PAYMENT_PATH}><Csrf staff={staff} />
        <section class="ad-card"><h2>Hình thức thanh toán</h2>
          <p class="muted">Khách đặt trên web chỉ thấy các hình thức đang bật. Phải bật ít nhất một hình thức.</p>
          <Toggle name="cod" title="Thanh toán khi nhận hàng (COD)" text="Người giao thu tiền, nhân viên ghi nhận sau." on={f.cod} />
          <Toggle name="bankTransfer" title="Chuyển khoản ngân hàng" text="Khách quét mã VietQR có sẵn số tiền và mã đơn. Nhân viên xác nhận khi thấy tiền về." on={f.bankTransfer} />
          <Toggle name="payos" title="PayOS" text="Khách quét QR, hệ thống tự ghi nhận tiền về. Cần kết nối PayOS trước khi bật." on={f.payos} locked={payos.state !== 'ok'} badge={<StateBadge s={payos} />} />
        </section>
        <section class="ad-card"><h2>Tài khoản nhận chuyển khoản</h2>
          <p class="muted">Dùng để tạo mã VietQR cho mọi đơn chuyển khoản.</p>
          <div class="sc-bank">
            <div>
              <label>Ngân hàng<select name="bankId"><option value="">Chọn ngân hàng</option>
                {f.bankId && !BANK_BINS.some(([bin]) => bin === f.bankId) && <option value={f.bankId} selected>{f.bankId}</option>}
                {BANK_BINS.map(([bin, name]) => <option value={bin} selected={bin === f.bankId}>{name}{FULL.get(name) && FULL.get(name) !== name ? ` (${FULL.get(name)})` : ''}</option>)}
              </select></label>
              <label>Số tài khoản<input name="accountNo" value={f.accountNo} inputmode="numeric" maxlength={25} autocomplete="off" /></label>
              <label>Tên chủ tài khoản (in hoa, không dấu)<input name="accountName" value={f.accountName} maxlength={60} autocomplete="off" autocapitalize="characters" /></label>
            </div>
            <div class="sc-qr" data-qr><img alt="Mã VietQR xem trước" hidden /><p data-qr-empty>Nhập đủ ba ô để xem mã QR.</p><div data-qr-note hidden><strong>Mã xem trước, 10.000đ</strong><small>Quét thử bằng app ngân hàng, đúng tên chủ tài khoản rồi hãy lưu.</small></div></div>
          </div>
        </section>
        <section class="ad-card"><h2>Thời gian giữ đơn chờ tiền</h2>
          <p class="muted">Quá thời gian này mà chưa nhận được tiền thì đơn tự huỷ và hàng được trả lại kho. Đơn đã đặt giữ nguyên hạn cũ.</p>
          <div class="sc-two">
            <Unit label="Đơn khách đặt trên web" name="holdWebMinutes" value={f.holdWebMinutes} unit="phút" />
            <Unit label="Đơn nhân viên tạo" name="holdStaffHours" value={f.holdStaffHours} unit="giờ" />
          </div>
        </section>
        <div class="right"><button class="btn primary">Lưu thay đổi</button></div>
      </form>
      <KeysCard staff={staff} p="payos" name="PayOS" path={PAYMENT_PATH} s={payos} />
    </div>
    <Assets />
  </AdminLayout>
);
