export interface Env {
  DB: D1Database;
  MEDIA: R2Bucket;
  /** Cloudflare Images: tự nén ảnh sang WebP khi tải lên. Không có thì lưu nguyên bản. */
  IMAGES?: ImagesBinding;
  APP_ENV: 'local' | 'staging' | 'production';
  /** Danh sách origin được gọi API từ trình duyệt, cách nhau bởi dấu phẩy. */
  ALLOWED_ORIGINS: string;
  /** Tên miền riêng cho trang quản trị (vd admin.quangphugroup.com). Trống thì /quan-tri chạy chung tên miền bán hàng. */
  ADMIN_HOST?: string;
  /** Khoá chính để mã hoá khoá GHN và PayOS chủ cửa hàng nhập ở trang quản trị (Worker secret, ngẫu nhiên từ 32 ký tự). Đổi khoá này thì phải nhập lại các khoá kết nối. */
  SETTINGS_KEY?: string;
  /** Khoá PayOS (Worker secrets), chỉ dùng khi trang quản trị chưa nhập khoá. Thiếu một trong ba thì ẩn hình thức thanh toán PayOS. */
  PAYOS_CLIENT_ID?: string;
  PAYOS_API_KEY?: string;
  PAYOS_CHECKSUM_KEY?: string;
  /** Mã dùng một lần để tạo tài khoản chủ cửa hàng đầu tiên (chỉ có tác dụng khi chưa có nhân viên nào). */
  ADMIN_SETUP_TOKEN?: string;
  /** GHN (Worker secrets), chỉ dùng khi trang quản trị chưa nhập khoá. Thiếu một trong ba thì không dùng được hãng GHN. */
  GHN_TOKEN?: string;
  GHN_SHOP_ID?: string;
  GHN_WEBHOOK_KEY?: string;
  /** Thông báo đơn hàng: email qua Cloudflare Email Sending (khách + quản trị) và Telegram (quản trị). Thiếu thì không gửi. */
  EMAIL?: import('./lib/notify').EmailBinding;
  MAIL_FROM?: string;
  MAIL_FROM_NAME?: string;
  ADMIN_NOTIFY_EMAIL?: string;
  /** Client ID Google (web, Android, iOS), cách nhau bởi dấu phẩy. Thiếu thì ẩn đăng nhập Google. Không phải bí mật. */
  GOOGLE_CLIENT_IDS?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

export type AppEnv = { Bindings: Env };
