import type { AvatarStaff } from '../data/staff-avatar';
import { levelLabel } from '../data/staff-level';
import type { Staff } from './auth';
import { TwoFactorCard } from './two-factor-views';
import { AdminLayout, Avatar, FlashMsg, PageHead, type Flash } from './views';

const PEOPLE = { path: '/quan-tri/nhan-vien', title: 'Nhân viên' };

/** Tài khoản của tôi (ảnh và mật khẩu); chủ cửa hàng cũng dùng trang này để đổi ảnh giúp nhân viên. */
export function AvatarPage({ staff, who, flash, twoFactor }: { staff: Staff; who: AvatarStaff; flash?: Flash; twoFactor?: number | null }) {
  const self = who.id === staff.id;
  const action = self ? '/quan-tri/tai-khoan/anh' : `/quan-tri/nhan-vien/${who.id}/anh`;
  const title = self ? 'Tài khoản của tôi' : 'Ảnh đại diện nhân viên';
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  return (
    <AdminLayout title={title} staff={staff} nav={self ? 'account' : 'staff'} parent={self ? undefined : PEOPLE}>
      <div class="ad-mid">
      <PageHead title={title} back={self ? undefined : PEOPLE} />
      <FlashMsg f={flash} />
      <section class="ad-card av-card">
        <Avatar name={who.name} avatar={who.avatar} />
        <div class="av-who"><strong>{who.name}</strong><span>{who.email}</span><span>{levelLabel(who.level)}, vai trò {who.role}</span>{who.manager && <span>Quản lý trực tiếp: {who.manager}</span>}</div>
        <form method="post" action={action} enctype="multipart/form-data" data-avatar>{csrf}
          <label class="btn primary av-pick"><span data-avatar-state aria-live="polite">{who.avatar ? 'Đổi ảnh' : 'Chọn ảnh'}</span><input type="file" name="image" accept="image/png,image/jpeg,image/webp" required /></label>
          <button class="btn av-send">Lưu ảnh</button>
        </form>
        {who.avatar && <form method="post" action={`${action}/xoa`} data-confirm="Xoá ảnh đại diện này?">{csrf}<button class="btn danger">Xoá ảnh</button></form>}
        <p class="hint">Ảnh PNG, JPG hoặc WebP, tối đa 5 MB. Ảnh được cắt vuông ở giữa. Chỉ người đăng nhập trang quản trị mới xem được.</p>
      </section>
      {self && (
        <section class="ad-card">
          <h2>Đổi mật khẩu</h2>
          <form method="post" action="/quan-tri/tai-khoan/mat-khau" class="stack">{csrf}
            <label>Mật khẩu hiện tại<input name="current" type="password" autocomplete="current-password" required /></label>
            <label>Mật khẩu mới (tối thiểu 12 ký tự)<input name="password" type="password" minlength={12} autocomplete="new-password" required /></label>
            <label>Nhập lại mật khẩu mới<input name="again" type="password" minlength={12} autocomplete="new-password" required /></label>
            <p class="hint">Đổi xong, các thiết bị khác đang đăng nhập tài khoản này sẽ phải đăng nhập lại.</p>
            <div class="right"><button class="btn primary">Đổi mật khẩu</button></div>
          </form>
        </section>
      )}
      {self && <TwoFactorCard csrf={staff.csrf} on={twoFactor ?? null} />}
      </div>
    </AdminLayout>
  );
}
