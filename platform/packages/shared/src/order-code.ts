/**
 * Mã đơn dạng QP + yyMMdd + 4 ký tự (bỏ các ký tự dễ nhầm: 0 O 1 I L).
 * Ví dụ: QP261220K7MX. Giờ theo Việt Nam (UTC+7).
 */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export function generateOrderCode(now: Date = new Date(), random: () => number = Math.random): string {
  const vn = new Date(now.getTime() + 7 * 3600_000);
  const yy = String(vn.getUTCFullYear() % 100).padStart(2, '0');
  const mm = String(vn.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(vn.getUTCDate()).padStart(2, '0');
  let suffix = '';
  for (let i = 0; i < 4; i++) suffix += ALPHABET[Math.floor(random() * ALPHABET.length)];
  return `QP${yy}${mm}${dd}${suffix}`;
}
