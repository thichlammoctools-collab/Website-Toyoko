/** Logo TOYOKO dạng vector, dùng chung cho cửa hàng, trang quản trị và bản in. Đổi tệp ảnh thì tăng số ?v=. */
export const LOGO = '/assets/logo.svg?v=1';
export const LOGO_192 = '/assets/logo.png?v=2';
export const LOGO_512 = '/assets/logo-512.png?v=2';
export const FAVICON = '/assets/favicon.svg?v=2';
export const TOUCH_ICON = '/assets/apple-touch-icon.png?v=2';

export const Logo = ({ sub }: { sub: string }) => <span><img src={LOGO} alt="TOYOKO" width="135" height="40" /><small>{sub}</small></span>;
