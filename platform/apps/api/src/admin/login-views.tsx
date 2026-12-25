import { AdminLayout } from './views';

export const LoginPage = ({ error, action }: { error?: string; action?: string }) => (
  <AdminLayout title="Đăng nhập">
    <form method="post" action={action} class="ad-card narrow">
      <h1>Đăng nhập</h1>
      {error && <p class="err" role="alert">{error}</p>}
      <label>Email<input name="email" type="email" autocomplete="username" required /></label>
      <label>Mật khẩu<input name="password" type="password" autocomplete="current-password" required /></label>
      <button class="btn primary block">Đăng nhập</button>
    </form>
  </AdminLayout>
);

export const CodePage = ({ error }: { error?: string }) => (
  <AdminLayout title="Nhập mã xác thực">
    <form method="post" class="ad-card narrow">
      <h1>Nhập mã xác thực</h1>
      <p class="muted">Mở ứng dụng xác thực trên điện thoại và nhập mã 6 số của Toyoko. Mất điện thoại thì nhập một mã dự phòng.</p>
      {error && <p class="err" role="alert">{error}</p>}
      <label>Mã xác thực<input name="code" autocomplete="one-time-code" autocapitalize="none" spellcheck={false} maxlength={20} required autofocus /></label>
      <button class="btn primary block">Xác nhận</button>
      <p><a href="/quan-tri/dang-nhap">Đăng nhập tài khoản khác</a></p>
    </form>
  </AdminLayout>
);

export const SetupPage = ({ error }: { error?: string }) => (
  <AdminLayout title="Thiết lập">
    <form method="post" class="ad-card narrow">
      <h1>Tạo tài khoản chủ cửa hàng</h1>
      <p class="muted">Chỉ dùng được một lần, khi hệ thống chưa có tài khoản nào.</p>
      {error && <p class="err" role="alert">{error}</p>}
      <label>Mã thiết lập<input name="token" type="password" autocomplete="off" required /></label>
      <label>Họ tên<input name="name" required /></label>
      <label>Email<input name="email" type="email" autocomplete="username" required /></label>
      <label>Mật khẩu (tối thiểu 12 ký tự)<input name="password" type="password" minlength={12} autocomplete="new-password" required /></label>
      <button class="btn primary block">Tạo tài khoản</button>
    </form>
  </AdminLayout>
);
