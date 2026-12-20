export interface Env {
  DB: D1Database;
  MEDIA: R2Bucket;
  APP_ENV: 'local' | 'staging' | 'production';
  /** Danh sách origin được gọi API từ trình duyệt, cách nhau bởi dấu phẩy. */
  ALLOWED_ORIGINS: string;
}

export type AppEnv = { Bindings: Env };
