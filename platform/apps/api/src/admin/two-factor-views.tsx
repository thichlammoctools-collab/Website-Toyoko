import type { Staff } from './auth';
import { AdminLayout, FlashMsg, fmtDay, PageHead, type Flash } from './views';
import { qrPath } from '../lib/qr';
import { otpauthUrl } from '../lib/totp';

const ME = { path: '/quan-tri/tai-khoan', title: 'Tài khoản của tôi' };
const PATH = `${ME.path}/hai-lop`;

/** Thẻ bật, tắt xác thực hai lớp trên trang Tài khoản của tôi. */
export const TwoFactorCard = ({ csrf, on }: { csrf: string; on: number | null }) => (
  <section class="ad-card">
    <div class="list-h"><h2>Xác thực hai lớp</h2><span class={on ? 'st st-completed' : 'st'}>{on ? `Đang bật từ ${fmtDay(on)}` : 'Đang tắt'}</span></div>
    <p class="muted">Khi bật, đăng nhập cần thêm mã 6 số trên điện thoại của bạn. Người khác biết mật khẩu cũng không vào được.</p>
    <form method="post" action={on ? `${PATH}/tat` : PATH} class="stack"><input type="hidden" name="_csrf" value={csrf} />
      <label>Mật khẩu hiện tại<input name="current" type="password" autocomplete="current-password" required /></label>
      <div class="right"><button class={on ? 'btn danger' : 'btn primary'}>{on ? 'Tắt xác thực hai lớp' : 'Bật xác thực hai lớp'}</button></div>
    </form>
  </section>
);

export function TwoFactorSetupPage({ staff, secret, flash }: { staff: Staff; secret: string; flash?: Flash }) {
  const qr = qrPath(otpauthUrl(secret, staff.email));
  return (
    <AdminLayout title="Bật xác thực hai lớp" staff={staff} nav="account" parent={ME}>
      <div class="ad-mid">
        <PageHead title="Bật xác thực hai lớp" back={ME} />
        <FlashMsg f={flash} />
        <section class="ad-card">
          <h2>1. Quét mã bằng ứng dụng xác thực</h2>
          <p class="muted">Dùng Google Authenticator, Microsoft Authenticator hoặc ứng dụng tương tự.</p>
          <svg viewBox={`0 0 ${qr.size} ${qr.size}`} width="220" height="220" role="img" aria-label="Mã QR để thêm tài khoản vào ứng dụng xác thực" style="display:block;margin:0 auto;background:#fff"><path d={qr.d} /></svg>
          <p>Không quét được thì nhập khoá này vào ứng dụng: <strong style="overflow-wrap:anywhere">{secret.match(/.{4}/g)!.join(' ')}</strong></p>
          <h2>2. Nhập mã 6 số đang hiện</h2>
          <form method="post" action={`${PATH}/bat`} class="stack"><input type="hidden" name="_csrf" value={staff.csrf} />
            <label>Mã 6 số<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength={7} required autofocus /></label>
            <div class="right"><a class="btn" href={ME.path}>Huỷ</a><button class="btn primary">Xác nhận và bật</button></div>
          </form>
        </section>
      </div>
    </AdminLayout>
  );
}

export const TwoFactorCodesPage = ({ staff, codes }: { staff: Staff; codes: string[] }) => (
  <AdminLayout title="Mã dự phòng" staff={staff} nav="account" parent={ME}>
    <div class="ad-mid">
      <PageHead title="Đã bật xác thực hai lớp" />
      <section class="ad-card">
        <h2>Lưu lại các mã dự phòng</h2>
        <p class="alert" role="alert">Các mã này chỉ hiện một lần. Hãy chép ra giấy hoặc cất nơi an toàn, không cất trên chính điện thoại đó.</p>
        <p>Mất điện thoại thì dùng một mã dưới đây thay cho mã 6 số. Mỗi mã dùng được một lần.</p>
        <ul style="columns:2;font:600 16px/2 ui-monospace,monospace;padding-left:20px">{codes.map((c) => <li>{c}</li>)}</ul>
        <div class="right"><a class="btn primary" href={ME.path}>Tôi đã lưu các mã</a></div>
      </section>
    </div>
  </AdminLayout>
);
