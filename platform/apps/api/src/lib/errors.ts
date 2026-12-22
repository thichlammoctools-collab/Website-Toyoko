import type { Context } from 'hono';
import { ZodError } from 'zod';
import { InvalidTransitionError } from '@toyoko/shared';

export class ApiError extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 409 | 422 | 429 | 500 | 502 | 503, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

export const notFound = (what = 'Không tìm thấy') => new ApiError(404, 'not_found', what);

const isExpected = (err: Error) => err instanceof ApiError || err instanceof ZodError || err instanceof InvalidTransitionError;

/** Lỗi hệ thống khi người dùng đang mở trang bằng trình duyệt: hiện trang lỗi thay vì JSON. Lời gọi fetch vẫn nhận JSON. */
export const isPageFault = (err: Error, c: Context) => !isExpected(err) && !c.req.path.startsWith('/api/') && (c.req.header('accept') ?? '').includes('text/html');

/** Mã ngắn để khách đọc khi gọi cửa hàng; ghi cùng lỗi trong nhật ký máy chủ. */
export function logFault(err: Error) {
  const code = [...crypto.getRandomValues(new Uint8Array(3))].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  console.error('Unhandled error', code, err);
  return code;
}

export function errorResponse(err: Error, c: Context) {
  if (err instanceof ApiError) {
    return c.json({ error: { code: err.code, message: err.message, details: err.details } }, err.status);
  }
  if (err instanceof ZodError) {
    return c.json({ error: { code: 'validation_error', message: 'Dữ liệu không hợp lệ', details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) } }, 422);
  }
  if (err instanceof InvalidTransitionError) {
    return c.json({ error: { code: 'invalid_transition', message: err.message } }, 409);
  }
  console.error('Unhandled error', err);
  return c.json({ error: { code: 'internal_error', message: 'Lỗi hệ thống, vui lòng thử lại' } }, 500);
}
