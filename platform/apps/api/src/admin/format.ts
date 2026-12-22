export const num = (n: number) => new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(n);
/** Số gọn cho trục biểu đồ: 500 nghìn, 12,5 tr, 1,2 tỷ. */
export const shortVnd = (n: number) => (n >= 1e9 ? `${num(n / 1e9)} tỷ` : n >= 1e6 ? `${num(n / 1e6)} tr` : n >= 1e3 ? `${num(n / 1e3)} nghìn` : num(n));
