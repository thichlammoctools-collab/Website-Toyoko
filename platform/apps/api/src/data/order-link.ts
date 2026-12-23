/** Địa chỉ trang đơn trong quản trị; cũng là nội dung mã QR trên phiếu in. */
export const orderPath = (code: string) => `/quan-tri/don-hang/${code}`;

/** Lấy mã đơn từ nội dung mã QR trên phiếu in; không phải mã của đơn hàng thì trả về null. */
export const orderCodeFromQr = (text: string) => /\/quan-tri\/don-hang\/([a-z0-9]{6,20})\/?$/i.exec(text.trim())?.[1]?.toUpperCase() ?? null;

/** Chỉ cho quay lại trang đơn hoặc trang doanh thu của sale (mở từ thông báo) sau khi đăng nhập, để liên kết lạ không lái nhân viên sang nơi khác. */
export const safeReturnPath = (path: string | undefined) => (path && /^\/quan-tri\/(don-hang\/[A-Za-z0-9]{6,20}(\/in)?|doanh-thu-cua-toi)$/.test(path) ? path : null);
