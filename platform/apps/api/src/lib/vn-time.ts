/** Ngày giờ Việt Nam. Mọi phép tính theo ngày, tháng của cửa hàng dùng chung tệp này. */
export const DAY = 86_400_000;
export const VN_OFFSET = 7 * 3_600_000;

/** 00:00 giờ Việt Nam của ngày chứa mốc thời gian ts. */
export const vnDayStart = (ts: number) => Math.floor((ts + VN_OFFSET) / DAY) * DAY - VN_OFFSET;
/** Ngày yyyy-mm-dd và tháng yyyy-mm theo giờ Việt Nam. */
export const vnDay = (ts: number) => new Date(ts + VN_OFFSET).toISOString().slice(0, 10);
export const vnMonth = (ts: number) => new Date(ts + VN_OFFSET).toISOString().slice(0, 7);
/** Ngày dd/mm/yyyy theo giờ Việt Nam. */
export const fmtVnDate = (ts: number) => vnDay(ts).split('-').reverse().join('/');
/** 00:00 giờ VN ngày đầu tháng chứa ts, cộng offset tháng (0 = tháng này, -1 = tháng trước, 1 = tháng sau). */
export function vnMonthStart(ts: number, offset = 0): number {
  const d = new Date(ts + VN_OFFSET);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1) - VN_OFFSET;
}
/** 00:00 giờ VN của ngày yyyy-mm-dd; null nếu sai định dạng. */
export const vnDateStart = (s: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); return m ? Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!) - VN_OFFSET : null; };
/** Trọn ngày yyyy-mm-dd, đến 23:59:59.999 giờ VN; null nếu sai định dạng. */
export function dayRange(d: string): { start: number; end: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const t = Date.parse(d + 'T00:00:00Z');
  if (!Number.isFinite(t)) return null;
  return { start: t - VN_OFFSET, end: t - VN_OFFSET + DAY - 1 };
}
