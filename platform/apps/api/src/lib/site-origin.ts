import type { Env } from '../env';

/** Trang quản trị chạy trên tên miền riêng (admin.*) nên link về trang bán hàng và địa chỉ webhook phải trỏ về tên miền bán hàng. */
export function siteOrigin(url: string, env: Env): string {
  const u = new URL(url);
  if (u.hostname.startsWith('admin.')) return `${u.protocol}//${u.hostname.slice('admin.'.length)}${u.port ? ':' + u.port : ''}`;
  return env.ADMIN_HOST && u.hostname === env.ADMIN_HOST && env.APP_ENV === 'production' ? 'https://quangphugroup.com' : u.origin;
}
