import type { Context } from 'hono';
import { ZodError } from 'zod';
import { InvalidTransitionError } from '@toyoko/shared';

export class ApiError extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 409 | 422 | 429 | 500 | 502 | 503, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

export const notFound = (what = 'Không tìm thấy') => new ApiError(404, 'not_found', what);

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
