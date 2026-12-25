import { ApiError } from '../lib/errors';
import { dayRange } from '../lib/vn-time';
import { PAGE } from './admin-form';

/** Lọc chung của các danh sách trong mục Bán hàng: từ khoá và khoảng ngày yyyy-mm-dd (giờ Việt Nam). */
export interface ListFilter { q?: string; from?: string; to?: string }
/** `all`: lấy hết để xuất tệp, thay vì một trang. */
export interface ListPage { page: number; all?: boolean }

export const EXPORT_MAX = 20_000;
/** Phần LIMIT của danh sách. Khi xuất thì lấy dư một dòng để biết có vượt giới hạn hay không. */
export const limitSql = (p: ListPage, per = PAGE) => (p.all ? `LIMIT ${EXPORT_MAX + 1}` : `LIMIT ${per} OFFSET ${(p.page - 1) * per}`);
export const pagesOf = (total: number, per = PAGE) => Math.max(1, Math.ceil(total / per));
/** Thà báo lọc hẹp lại còn hơn âm thầm cắt bớt dòng. */
export function whole<T>(rows: T[]): T[] {
  if (rows.length > EXPORT_MAX) throw new ApiError(422, 'too_many_rows', `Danh sách này có hơn ${EXPORT_MAX.toLocaleString('vi-VN')} dòng. Lọc hẹp lại rồi xuất lại.`);
  return rows;
}

/** Điều kiện WHERE cho từ khoá (tìm trong các cột `cols`) và khoảng ngày của cột `at`. Ngày sai định dạng thì bỏ qua. */
export function filterSql(f: ListFilter, cols: string[], at: string): { where: string[]; args: unknown[] } {
  const where: string[] = []; const args: unknown[] = [];
  if (f.q) { const like = `%${f.q.replace(/[%_]/g, '')}%`; where.push(`(${cols.map((c) => `${c} LIKE ?`).join(' OR ')})`); args.push(...cols.map(() => like)); }
  const from = f.from ? dayRange(f.from) : null; const to = f.to ? dayRange(f.to) : null;
  if (from) { where.push(`${at} >= ?`); args.push(from.start); }
  if (to) { where.push(`${at} <= ?`); args.push(to.end); }
  return { where, args };
}
