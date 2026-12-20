import { ApiError } from './errors';

/** Đếm số lần gọi trong một cửa sổ cố định; vượt `limit` thì trả 429. */
export async function rateLimit(db: D1Database, name: string, ip: string, limit: number, windowSec: number, now = Date.now()): Promise<void> {
  const bucket = Math.floor(now / (windowSec * 1000));
  const row = await db
    .prepare(
      'INSERT INTO rate_limits (key, count, expires_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = count + 1 RETURNING count',
    )
    .bind(`${name}:${ip}:${bucket}`, (bucket + 1) * windowSec * 1000)
    .first<{ count: number }>();
  if ((row?.count ?? 0) > limit) throw new ApiError(429, 'rate_limited', 'Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút');
}

export const clientIp = (req: Request): string => req.headers.get('cf-connecting-ip') ?? 'local';

/** Chỉ kiểm tra (không tăng bộ đếm): dùng để khoá sau N lần thất bại. */
export async function rateLimitCheck(db: D1Database, name: string, ip: string, limit: number, windowSec: number, now = Date.now()): Promise<void> {
  const bucket = Math.floor(now / (windowSec * 1000));
  const row = await db.prepare('SELECT count FROM rate_limits WHERE key = ?').bind(`${name}:${ip}:${bucket}`).first<{ count: number }>();
  if ((row?.count ?? 0) >= limit) throw new ApiError(429, 'rate_limited', 'Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút');
}
