export interface Env {
  DB: D1Database;
  MEDIA: R2Bucket;
  APP_ENV: 'local' | 'staging' | 'production';
  /** Danh sách origin được gọi API từ trình duyệt, cách nhau bởi dấu phẩy. */
  ALLOWED_ORIGINS: string;
  /** Khoá PayOS (Worker secrets). Thiếu một trong ba thì ẩn hình thức thanh toán PayOS. */
  PAYOS_CLIENT_ID?: string;
  PAYOS_API_KEY?: string;
  PAYOS_CHECKSUM_KEY?: string;
  /** Mã dùng một lần để tạo tài khoản chủ cửa hàng đầu tiên (chỉ có tác dụng khi chưa có nhân viên nào). */
  ADMIN_SETUP_TOKEN?: string;
}

export type AppEnv = { Bindings: Env };
