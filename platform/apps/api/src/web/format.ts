export const vnd = (n: number) => (n > 0 ? new Intl.NumberFormat('vi-VN').format(n) + 'đ' : 'Liên hệ');
export const mediaUrl = (key: string | null | undefined, fallback = '/assets/placeholder.svg') =>
  key ? `/media/${key.split('/').map(encodeURIComponent).join('/')}` : fallback;
/** Ảnh trong cấu hình cũ có dạng /images/products/x.jpg → ảnh trên R2. */
export const legacyImage = (path?: string) =>
  !path ? undefined : path.startsWith('/images/products/') ? mediaUrl('products/' + (path.split('/').pop() ?? '').replace(/\.[^.]+$/, '') + '.webp') : path.startsWith('/images/') ? mediaUrl('site/' + path.split('/').pop()) : path;
export const SITE_NAME = 'Toyoko Quang Phú';
export const DEFAULT_PHONE = '0938 895 934';
export const telHref = (phone: string) => 'tel:' + phone.replace(/\D/g, '');
export const zaloHref = (phone: string) => 'https://zalo.me/' + phone.replace(/\D/g, '');
