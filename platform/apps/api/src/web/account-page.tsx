import { Breadcrumbs } from './components';
import { Skeleton } from './pages';

const icon = (d: string) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
export const ACCOUNT_VIEWS = [
  { key: 'dealer', path: '/tai-khoan/dat-hang', label: 'Đặt hàng', icon: 'M3 4h2.5l2.2 11h10.6L20.5 7H6.3M9 20.2a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4zM17 20.2a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4z' },
  { key: 'orders', path: '/tai-khoan', label: 'Đơn hàng', icon: 'M12 3l8 4.3v9.4L12 21l-8-4.3V7.3zM4 7.3l8 4.4 8-4.4M12 11.7V21' },
  { key: 'delivery', path: '/tai-khoan/giao-hang', label: 'Giao hàng', icon: 'M3 6h11v10H3zM14 9.5h4l3 3.5v3h-7zM7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z' },
  { key: 'payments', path: '/tai-khoan/thanh-toan', label: 'Thanh toán', icon: 'M3 6h18v12.5H3zM3 10.5h18M7 15h4' },
  { key: 'warranty', path: '/tai-khoan/bao-hanh', label: 'Bảo hành', icon: 'M12 3l7.5 2.8v5.7c0 4.6-3.1 7.8-7.5 9.5-4.4-1.7-7.5-4.9-7.5-9.5V5.8zM8.5 12l2.5 2.5 4.5-5' },
  { key: 'profile', path: '/tai-khoan/thong-tin', label: 'Thông tin', icon: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20c.6-3.6 3.6-5.5 7.5-5.5s6.9 1.9 7.5 5.5z' },
] as const;

export function AccountPage({ view, code, provinces }: { view: (typeof ACCOUNT_VIEWS)[number]['key']; code?: string; provinces: readonly { code: string; name: string }[] }) {
  return (
    <div class="wrap sec page acc" data-account={view} data-code={code}>
      <link rel="stylesheet" href="/assets/account.css?v=5" />
      <Breadcrumbs items={[{ name: 'Trang chủ', href: '/' }, ...(code || view !== 'orders' ? [{ name: 'Tài khoản', href: '/tai-khoan' }] : []), { name: code ? `Đơn ${code}` : view === 'orders' ? 'Tài khoản' : ACCOUNT_VIEWS.find((v) => v.key === view)!.label }]} />
      <nav class="acc-nav" aria-label="Tài khoản" data-account-nav hidden>
        <p class="acc-who" data-account-who></p>
        {ACCOUNT_VIEWS.map((v) => <a href={v.path} aria-current={v.key === view ? 'page' : undefined} data-dealer-only={v.key === 'dealer'} hidden={v.key === 'dealer'}>{icon(v.icon)}{v.label}</a>)}
        <button type="button" data-nav-logout>{icon('M14 4H5v16h9M10 12h11M17.5 8.5L21 12l-3.5 3.5')}Đăng xuất</button>
      </nav>
      <div class="acc-main">
        <p class="error" data-account-error role="alert" hidden></p>
        <div data-account-body><Skeleton label="Đang tải…" /></div>
      </div>
      <template data-provinces>{provinces.map((p) => <option value={p.code}>{p.name}</option>)}</template>
    </div>
  );
}
