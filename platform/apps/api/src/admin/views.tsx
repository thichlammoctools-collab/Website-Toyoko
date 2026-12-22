import type { Child } from 'hono/jsx';
import { canRequestRefund } from '../data/refunds';
import { DEFAULT_ADMIN_EMAIL } from '../lib/notify';
import { formatVnd, ORDER_STATUS_LABEL, ORDER_STATUSES, type OrderStatus } from '@toyoko/shared';
import type { Staff } from './auth';
import { can } from './auth';
import { shortVnd } from './format';
import { Ic, type AdminIcon } from './icons';
import { PAY_FILTER_LABEL, PAY_FILTERS, PAY_STATE_LABEL, payStateOf, type PayFilter } from '../data/pay-state';
import { avatarUrl } from '../data/staff-avatar';
import type { AdminOrderRow } from '../data/admin-orders';
import type { AdminCategory, AdminProduct } from '../data/admin-catalog';
import type { NotifRow } from '../data/notifications';
import type { AccountFilter, AccountRow } from '../data/dealers';
import type { Dashboard } from '../data/dashboard';
import type { Retail } from '../data/retail';
import type { DealerFilter, DealerRow, RankResult } from '../data/dealer-stats';
import { vnDay, type GroupRow, type Ledger } from '../data/groups';
import type { AuditRow, ClaimRow, DealerOption, SkuOption, WarrantyRow } from '../data/admin-extra';
import type { WarrantyRequestRow } from '../data/warranty-requests';
import { imageKeys } from '../data/admin-extra';
import { INVOICE_EDIT, REFUND_VIEW } from './permissions';
import { METHOD_LABEL, PayDialog, PayList, type PayTarget } from './payment-views';
import { DEBT_METHODS, ORDER_METHODS } from '../data/receipts';

export const fmtTime = (ms: number | null | undefined) => (ms ? new Date(ms).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }) : '');
export const fmtDay = (ms: number) => new Date(ms).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
export const PAY_LABEL: Record<string, string> = { cod: 'COD', bank_transfer: 'Chuyển khoản', payos: 'PayOS', vnpay: 'VNPay', momo: 'MoMo' };
const PAYTX_LABEL: Record<string, string> = { pending: 'đang chờ', succeeded: 'thành công', failed: 'thất bại', cancelled: 'đã huỷ', expired: 'hết hạn' };

const payState = (o: Parameters<typeof payStateOf>[0]) => PAY_STATE_LABEL[payStateOf(o)];
const PayBadge = ({ o }: { o: Parameters<typeof payStateOf>[0] }) => <span class={`st pay-${payStateOf(o)}`}>{payState(o)}</span>;

export function AdminLayout({ title, staff, nav, children }: { title: string; staff?: Staff; nav?: NavKey; children: Child }) {
  return (
    <html lang="vi">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex, nofollow" />
        <title>{title} | Quản trị Toyoko</title>
        <meta name="theme-color" content="#d70000" />
        <link rel="manifest" href="/quan-tri/manifest.webmanifest" />
        <link rel="apple-touch-icon" href="/assets/logo.png" />
        <link rel="preload" href="/assets/inter-latin.woff2" as="font" type="font/woff2" crossorigin="" />
        <link rel="preload" href="/assets/inter-vietnamese.woff2" as="font" type="font/woff2" crossorigin="" />
        <link rel="stylesheet" href="/assets/admin.css?v=23" />
        {nav && SETTINGS_KEYS.includes(nav) && <link rel="stylesheet" href="/assets/admin-settings.css?v=2" />}
        <script src="/assets/pwa.js?v=2" defer></script>
        <script src="/assets/webp.js?v=1" defer></script>
        <script src="/assets/admin.js?v=21" defer></script>
      </head>
      <body>
        {staff ? (
          <div class="ad-shell">
            <input type="checkbox" id="ad-menu" class="ad-menu-toggle" aria-label="Mở menu" />
            <header class="ad-top">
              <label for="ad-menu" class="ad-burger" aria-label="Mở menu">☰</label>
              <strong>Quản trị Toyoko</strong>
            </header>
            <label for="ad-menu" class="ad-scrim"></label>
            <aside class="ad-side">
              <a href="/quan-tri/tong-quan" class="ad-brand"><i aria-hidden="true">T</i><span>TOYOKO<small>Quản trị</small></span></a>
              <nav aria-label="Menu quản trị">
                {navGroups(staff).filter((g) => !g.settings).map((g) => (
                  <div class="ad-group">
                    {g.title && <div class="ad-gt">{g.title}</div>}
                    {g.items.map((i) => <NavLink i={i} nav={nav} />)}
                  </div>
                ))}
              </nav>
              <AccountMenu staff={staff} nav={nav} />
            </aside>
            <div class="ad-content">
              <div class="ad-bar">
                <p><a href="/quan-tri/tong-quan">Quản trị Toyoko</a><Ic name="chev" size={13} /><b>{title}</b></p>
                <span><Ic name="calendar" size={15} />{new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh' })}</span>
              </div>
              <main class="ad-main">{children}</main>
            </div>
          </div>
        ) : (
          <main class="ad-main">{children}</main>
        )}
      </body>
    </html>
  );
}

type NavKey = 'home' | 'account' | 'retail' | 'orders-retail' | 'orders-dealer' | 'preorders' | 'customers' | 'groups' | 'dealers' | 'debts' | 'refunds' | 'products' | 'categories' | 'stock' | 'coupons' | 'warranty' | 'audit' | 'notify' | 'export' | 'report' | 'staff' | 'roles';
const SETTINGS_KEYS: NavKey[] = ['account', 'categories', 'groups', 'notify', 'staff', 'roles', 'audit'];
interface NavItem { key: NavKey; path: string; label: string; icon: AdminIcon; show: boolean }
/** Menu dọc, nhóm theo chức năng. Chỉ hiện mục nhân viên được phép; nhóm rỗng thì ẩn. */
interface NavGroup { title: string; items: NavItem[]; settings?: boolean }
function navGroups(staff: Staff): NavGroup[] {
  const owner = can(staff, '*');
  const groups: NavGroup[] = [
    { title: '', items: [
      { key: 'home', path: 'tong-quan', label: 'Tổng quan', icon: 'grid', show: true },
    ] },
    { title: 'Bán hàng', items: [
      { key: 'orders-retail', path: 'don-le', label: 'Đơn lẻ', icon: 'doc', show: can(staff, 'orders.read') },
      { key: 'orders-dealer', path: 'don-dai-ly', label: 'Đơn đại lý', icon: 'copy', show: can(staff, 'orders.read') },
      { key: 'preorders', path: 'dat-truoc', label: 'Đặt trước', icon: 'clock', show: can(staff, 'orders.read') },
      { key: 'refunds', path: 'hoan-tien', label: 'Hoàn tiền', icon: 'back', show: can(staff, REFUND_VIEW) },
      { key: 'coupons', path: 'ma-giam-gia', label: 'Khuyến mãi', icon: 'tag', show: can(staff, 'coupons.write') },
    ] },
    { title: 'Sản phẩm và kho', items: [
      { key: 'products', path: 'san-pham', label: 'Sản phẩm', icon: 'box', show: can(staff, 'products.read') },
      { key: 'stock', path: 'ton-kho', label: 'Tồn kho', icon: 'stack', show: can(staff, 'inventory.read') },
      { key: 'warranty', path: 'bao-hanh', label: 'Bảo hành', icon: 'shield', show: can(staff, 'warranty.read') },
    ] },
    { title: 'Khách hàng và công nợ', items: [
      { key: 'customers', path: 'khach-hang', label: 'Khách hàng', icon: 'person', show: can(staff, 'customers.read') },
      { key: 'debts', path: 'cong-no', label: 'Công nợ', icon: 'card', show: can(staff, 'debts.read') },
      { key: 'dealers', path: 'dai-ly', label: 'Đại lý', icon: 'store', show: can(staff, 'customers.read') },
    ] },
    { title: 'Báo cáo', items: [
      { key: 'retail', path: 'ban-le', label: 'Bán lẻ', icon: 'bag', show: can(staff, 'reports.read') },
      { key: 'report', path: 'bao-cao', label: 'Báo cáo', icon: 'chart', show: can(staff, 'reports.read') },
      { key: 'export', path: 'xuat-misa', label: 'Xuất MISA', icon: 'out', show: can(staff, 'exports.write') },
    ] },
    // Ít dùng: nằm trong menu tài khoản ở đáy, không lẫn với việc hằng ngày.
    { title: 'Cài đặt', settings: true, items: [
      { key: 'categories', path: 'danh-muc', label: 'Danh mục', icon: 'grid', show: can(staff, 'products.write') },
      { key: 'groups', path: 'nhom-khach', label: 'Nhóm khách', icon: 'person', show: can(staff, 'customers.read') },
      { key: 'notify', path: 'thong-bao', label: 'Thông báo', icon: 'bell', show: owner },
      { key: 'staff', path: 'nhan-vien', label: 'Nhân viên', icon: 'person', show: owner },
      { key: 'roles', path: 'phan-quyen', label: 'Phân quyền', icon: 'lock', show: owner },
      { key: 'audit', path: 'nhat-ky', label: 'Nhật ký', icon: 'doc', show: owner },
    ] },
  ];
  return groups.map((g) => ({ ...g, items: g.items.filter((i) => i.show) })).filter((g) => g.items.length > 0);
}

const NavLink = ({ i, nav }: { i: NavItem; nav?: NavKey }) => <a href={`/quan-tri/${i.path}`} class={nav === i.key ? 'on' : ''} aria-current={nav === i.key ? 'page' : undefined}><Ic name={i.icon} />{i.label}</a>;

/** Ảnh đại diện nhân viên; chưa có ảnh thì hiện chữ cái đầu của tên. */
export const Avatar = ({ name, avatar }: { name: string; avatar: string | null }) => (avatar
  ? <img class="ad-ava" src={avatarUrl(avatar)} alt="" width="34" height="34" />
  : <span class="ad-ava" aria-hidden="true">{[...name.trim()][0]?.toUpperCase() ?? '?'}</span>);

/** Phần dưới của menu: luôn nằm ở đáy, bấm vào tên thì mở bảng cài đặt và đăng xuất. */
const AccountMenu = ({ staff, nav }: { staff: Staff; nav?: NavKey }) => {
  const g = navGroups(staff).find((x) => x.settings);
  return (
    <details class="ad-acct">
      <summary class={nav === 'account' || g?.items.some((i) => i.key === nav) ? 'on' : ''}>
        <Avatar name={staff.name} avatar={staff.avatar} />
        <span class="who">{staff.name}<small>{staff.role}</small></span>
      </summary>
      <div class="ad-pop">
        <nav aria-label="Tài khoản"><NavLink i={{ key: 'account', path: 'tai-khoan', label: 'Tài khoản của tôi', icon: 'person', show: true }} nav={nav} /></nav>
        {g && <nav aria-label="Cài đặt"><div class="ad-gt">{g.title}</div>{g.items.map((i) => <NavLink i={i} nav={nav} />)}</nav>}
        <form method="post" action="/quan-tri/dang-xuat"><input type="hidden" name="_csrf" value={staff.csrf} /><button><Ic name="exit" />Đăng xuất</button></form>
      </div>
    </details>
  );
};

export const MessagePage = ({ staff, title, message }: { staff?: Staff; title: string; message: string }) => (
  <AdminLayout title={title} staff={staff}>
    <section class="ad-card narrow">
      <h1>{title}</h1>
      <p>{message}</p>
      <a class="btn primary" href="/quan-tri/tong-quan">{staff ? 'Về Tổng quan' : 'Đăng nhập'}</a>
    </section>
  </AdminLayout>
);
/** Mã đơn; chỉ là liên kết khi nhân viên mở được trang đơn hàng. */
const OrderCode = ({ staff, code }: { staff: Staff; code: string }) => (can(staff, 'orders.read') ? <a href={`/quan-tri/don-hang/${code}`}><strong>{code}</strong></a> : <strong>{code}</strong>);

export const LoginPage = ({ error }: { error?: string }) => (
  <AdminLayout title="Đăng nhập">
    <form method="post" class="ad-card narrow">
      <h1>Đăng nhập</h1>
      {error && <p class="err" role="alert">{error}</p>}
      <label>Email<input name="email" type="email" autocomplete="username" required /></label>
      <label>Mật khẩu<input name="password" type="password" autocomplete="current-password" required /></label>
      <button class="btn primary block">Đăng nhập</button>
    </form>
  </AdminLayout>
);

export const SetupPage = ({ error }: { error?: string }) => (
  <AdminLayout title="Thiết lập">
    <form method="post" class="ad-card narrow">
      <h1>Tạo tài khoản chủ cửa hàng</h1>
      <p class="muted">Chỉ dùng được một lần, khi hệ thống chưa có tài khoản nào.</p>
      {error && <p class="err" role="alert">{error}</p>}
      <label>Mã thiết lập<input name="token" type="password" autocomplete="off" required /></label>
      <label>Họ tên<input name="name" required /></label>
      <label>Email<input name="email" type="email" autocomplete="username" required /></label>
      <label>Mật khẩu (tối thiểu 12 ký tự)<input name="password" type="password" minlength={12} autocomplete="new-password" required /></label>
      <button class="btn primary block">Tạo tài khoản</button>
    </form>
  </AdminLayout>
);

/** Danh sách, mục menu và tên gọi của từng loại đơn. */
export const ORDER_LIST = {
  retail: { nav: 'orders-retail', path: '/quan-tri/don-le', title: 'Đơn lẻ', create: '/quan-tri/don-hang/tao?loai=le' },
  dealer: { nav: 'orders-dealer', path: '/quan-tri/don-dai-ly', title: 'Đơn đại lý', create: '/quan-tri/don-hang/tao?loai=dai-ly' },
} as const;

/** Ô theo dõi nhanh ở đầu trang đơn hàng, theo thứ tự xử lý. `todo` là việc cửa hàng đang phải làm nên tô đỏ khi có đơn. Mỗi trạng thái nằm trong đúng một ô. */
export const ORDER_BOARD: { label: string; statuses: OrderStatus[]; todo?: boolean }[] = [
  { label: 'Mới đặt', statuses: ['pending_payment'] },
  { label: 'Chờ xác nhận', statuses: ['pending_confirm'], todo: true },
  { label: 'Cần đóng gói', statuses: ['confirmed', 'packing'], todo: true },
  { label: 'Đang giao', statuses: ['handed_over', 'shipping'] },
  { label: 'Đã giao', statuses: ['delivered', 'completed'] },
  { label: 'Hoàn hàng', statuses: ['returning', 'returned'] },
  { label: 'Đã huỷ', statuses: ['cancelled'] },
];

/** Số đơn và tổng tiền theo trạng thái. Bấm vào ô thì bỏ từ khoá và lọc thanh toán, để danh sách khớp đúng số trên ô. */
const OrderBoard = ({ base, status, counts, values }: { base: string; status?: string; counts: Record<string, number>; values: Record<string, number> }) => {
  const sum = (m: Record<string, number>, keys: readonly string[]) => keys.reduce((n, k) => n + (m[k] ?? 0), 0);
  const tiles = [{ label: 'Tất cả đơn', statuses: undefined, todo: false }, ...ORDER_BOARD];
  return (
    <nav class="order-board" aria-label="Theo dõi nhanh trạng thái đơn hàng">
      {tiles.map((t) => {
        const key = t.statuses?.join(','); const n = sum(counts, t.statuses ?? ORDER_STATUSES); const v = sum(values, t.statuses ?? ORDER_STATUSES);
        return <a href={key ? `${base}?status=${key}` : base} class={t.todo && n ? 'hot' : n ? '' : 'zero'} aria-current={(status ?? '') === (key ?? '') ? 'true' : undefined}><span>{t.label}</span><strong>{n}</strong><small title={formatVnd(v)}>{shortVnd(v)}</small></a>;
      })}
    </nav>
  );
};

export function OrdersPage(p: { staff: Staff; rows: AdminOrderRow[]; total: number; page: number; pages: number; counts: Record<string, number>; values: Record<string, number>; pendingRefunds: number; status?: string; q?: string; type?: 'retail' | 'dealer'; pay?: PayFilter }) {
  const list = p.type && ORDER_LIST[p.type];
  const canCreate = (t: 'retail' | 'dealer') => can(p.staff, 'orders.write') && (t === 'retail' || can(p.staff, 'customers.read')) && (!p.type || p.type === t);
  const href = (o: Record<string, string | number | undefined>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ status: p.status, q: p.q, pay: p.pay, ...o })) if (v !== undefined && v !== '' && !(k === 'page' && Number(v) === 1)) u.set(k, String(v));
    const s = u.toString();
    return (list ? list.path : '/quan-tri/don-hang') + (s ? '?' + s : '');
  };
  const picked = (p.status ?? '').split(',');
  const allCount = Object.values(p.counts).reduce((a, b) => a + b, 0);
  return (
    <AdminLayout title={list ? list.title : 'Tất cả đơn hàng'} staff={p.staff} nav={list?.nav}>
      {p.pendingRefunds > 0 && can(p.staff, REFUND_VIEW) && <a class="alert" href="/quan-tri/hoan-tien">Có {p.pendingRefunds} yêu cầu hoàn tiền đang chờ xử lý →</a>}
      <div class="ad-head">
        <h1>{list ? list.title : 'Tất cả đơn hàng'} <small>({p.total})</small></h1>
        {(canCreate('retail') || canCreate('dealer')) && (
          <div class="actions">
            {canCreate('retail') && <a class="btn primary" href={ORDER_LIST.retail.create}>+ Tạo đơn lẻ</a>}
            {canCreate('dealer') && <a class="btn primary" href={ORDER_LIST.dealer.create}>+ Tạo đơn đại lý</a>}
          </div>
        )}
      </div>
      <OrderBoard base={list ? list.path : '/quan-tri/don-hang'} status={p.status} counts={p.counts} values={p.values} />
      <form class="ad-search order-search" method="get">
        {p.status && <input type="hidden" name="status" value={p.status} />}
        <select name="pay" aria-label="Trạng thái thanh toán"><option value="">Mọi thanh toán</option>{PAY_FILTERS.map((k) => <option value={k} selected={p.pay === k}>{PAY_FILTER_LABEL[k]}</option>)}</select>
        <input name="q" value={p.q ?? ''} placeholder={p.type === 'dealer' ? 'Mã đơn, SĐT, tên đại lý, số hóa đơn' : 'Mã đơn, SĐT, tên khách, số hóa đơn'} aria-label="Tìm đơn" />
        <button class="btn">Tìm</button>
        <button type="button" class="btn" data-order-scan>Quét mã đơn</button>
      </form>
      <link rel="stylesheet" href="/assets/scan.css?v=1" />
      <script src="/assets/scan.js?v=1" defer></script>
      <script src="/assets/order-scan.js?v=1" defer></script>
      <div class="tabs">
        <a href={href({ status: undefined, page: 1 })} class={!p.status ? 'on' : ''}>Tất cả ({allCount})</a>
        {ORDER_STATUSES.filter((s) => p.counts[s]).map((s) => <a href={href({ status: s, page: 1 })} class={picked.includes(s) ? 'on' : ''}>{ORDER_STATUS_LABEL[s]} ({p.counts[s]})</a>)}
      </div>
      <div class="table-wrap cards order-cards">
        <table>
          <thead><tr><th>Mã đơn</th><th>Thời gian</th><th>Khách hàng</th><th>Thanh toán</th><th class="num">Tổng tiền</th><th>Giao hàng</th></tr></thead>
          <tbody>
            {p.rows.length === 0 && <tr><td colspan={6} class="muted">Không có đơn hàng.</td></tr>}
            {p.rows.map((o) => (
              <tr>
                <td><a href={`/quan-tri/don-hang/${o.code}`}><strong>{o.code}</strong></a></td>
                <td>{fmtTime(o.created_at)}</td>
                <td>{o.company_name || o.customer_name} {!p.type && o.customer_type === 'dealer' && <span class="st st-confirmed">Đại lý</span>}<br /><span class="muted">{o.company_name ? `${o.customer_name} · ` : ''}{o.customer_phone}</span></td>
                <td>{o.on_credit ? 'Công nợ' : PAY_LABEL[o.payment_method] ?? o.payment_method}<br /><PayBadge o={o} /></td>
                <td class="num">{formatVnd(o.total)}</td>
                <td><span class={`st st-${o.status}`}>{ORDER_STATUS_LABEL[o.status]}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {p.pages > 1 && (
        <div class="pager">
          {p.page > 1 && <a href={href({ page: p.page - 1 })}>← Trước</a>}
          <span>Trang {p.page}/{p.pages}</span>
          {p.page < p.pages && <a href={href({ page: p.page + 1 })}>Sau →</a>}
        </div>
      )}
    </AdminLayout>
  );
}

type Detail = Awaited<ReturnType<typeof import('../data/admin-orders').getOrderDetail>>;

type Shipment = Awaited<ReturnType<typeof import('../data/shipments').getShipments>>;
export const CARRIER: Record<string, string> = { store: 'Tự giao / thủ công', ghn: 'GHN' };

type CreditState = Awaited<ReturnType<typeof import('../data/groups').creditOrderState>>;

export function OrderDetailPage({ staff, d, shipments, ghnEnabled, flash, credit, payForm }: { staff: Staff; d: Detail; shipments: Shipment; ghnEnabled: boolean; flash?: { ok?: string; err?: string }; credit?: CreditState; payForm?: Record<string, unknown> }) {
  const o = d.order; const status = o.status as OrderStatus; const a = d.address;
  const list = ORDER_LIST[o.customer_type === 'dealer' ? 'dealer' : 'retail'];
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const act = (name: string) => `/quan-tri/don-hang/${o.code}/${name}`;
  const pickup = a.ward === ''; // khách nhận tại cửa hàng: không có gì để giao
  const w = can(staff, 'orders.write');
  const sw = can(staff, 'shipments.write');
  const money = can(staff, REFUND_VIEW);
  const inv = o.invoice_info ? JSON.parse(o.invoice_info) as { companyName: string; taxCode: string; address: string; email?: string } : null;
  // Đơn thường thu theo bảng payments; đơn công nợ thu theo sổ công nợ của đại lý
  const received = d.payments.filter((p) => p.status === 'succeeded').reduce((s, p) => s + p.amount, 0);
  const paid = o.on_credit ? credit?.paid ?? 0 : received;
  const closed = ['cancelled', 'returning', 'returned'].includes(status);
  const due = closed ? 0 : o.on_credit ? credit?.remaining ?? 0 : o.payment_status === 'unpaid' ? Math.max(0, o.total - received) : 0;
  const canPay = due > 0 && (o.on_credit ? can(staff, 'debts.write') && !!credit : w);
  const showMoney = o.on_credit ? !!credit : money;
  const ghnCod = shipments.find((s) => s.carrier === 'ghn' && s.status !== 'cancelled' && s.cod_amount > 0 && ['handed_over', 'shipping'].includes(status))?.cod_amount;
  return (
    <AdminLayout title={`Đơn ${o.code}`} staff={staff} nav={list.nav}>
      <p><a href={list.path}>← {list.title}</a></p>
      {flash?.ok && <p class="ok" role="status">{flash.ok}</p>}
      {flash?.err && !(payForm && canPay) && <p class="err" role="alert">{flash.err}</p>}
      <div class="ad-head">
        <h1>Đơn {o.code}</h1>
        <div class="actions">
          <a class="btn" href={act('in?mau=don')} target="_blank">In đơn hàng</a>
          {!pickup && <a class="btn" href={act('in?mau=giao')} target="_blank">In đơn vận chuyển</a>}
        </div>
      </div>
      <p class="two-states"><span>Giao hàng <span class={`st st-${status}`}>{ORDER_STATUS_LABEL[status]}</span></span><span>Thanh toán <PayBadge o={{ on_credit: o.on_credit, payment_status: o.payment_status, paid: d.payments.filter((p) => p.status === 'succeeded').reduce((n, p) => n + p.amount, 0) }} /></span></p>
      <div class="grid2">
        <section class="ad-card">
          <h2>Khách hàng</h2>
          <p><strong>{o.customer_name}</strong> <span class={`st ${o.customer_type === 'dealer' ? 'st-confirmed' : ''}`}>{o.customer_type === 'dealer' ? 'Đại lý' : 'Khách lẻ'}</span><br />{o.customer_phone}{o.customer_email ? <><br />{o.customer_email}</> : null}</p>
          <p>{[a.recipientName, a.street, a.ward, a.provinceName].filter(Boolean).join(', ')}</p>
          {o.customer_note && <p><em>Khách ghi chú: {o.customer_note}</em></p>}
          <p class="muted">Đặt lúc {fmtTime(o.created_at)}</p>
        </section>
        <section class="ad-card">
          <h2>Thanh toán</h2>
          <p>{o.on_credit ? `Công nợ ${o.debt_days} ngày (${o.debt_mode === 'monthly' ? 'chốt tháng' : 'theo đơn'})` : PAY_LABEL[o.payment_method] ?? o.payment_method} · <strong>{payState({ on_credit: o.on_credit, payment_status: o.payment_status, paid: received })}</strong>{o.group_name ? ` · Nhóm ${o.group_name}` : ''}{o.group_discount ? ` · Chiết khấu nhóm ${formatVnd(o.group_discount)}` : ''}</p>
          {showMoney && (
            <div class="pay-kpis">
              <div><span>Tổng đơn</span><strong>{formatVnd(o.total)}</strong></div>
              <div><span>Đã thu</span><strong>{formatVnd(paid)}</strong></div>
              <div class={due > 0 ? 'left' : ''}><span>{o.on_credit ? 'Còn nợ' : 'Còn phải thu'}</span><strong>{formatVnd(due)}</strong></div>
            </div>
          )}
          {!o.on_credit && money && <PayList csrf={staff.csrf} rows={d.payments.filter((p) => p.status === 'succeeded' || p.voided_at).map((p) => ({
            id: p.id, label: p.method ? METHOD_LABEL[p.method] ?? p.method : PAY_LABEL[p.provider] ?? p.provider, amount: p.amount, when: fmtTime(p.paid_at), staff: p.staff_name, reference: p.reference ?? p.provider_ref, note: p.note, receipt: !!p.has_receipt, voided: !!p.voided_at,
            voidAction: w && p.provider !== 'payos' && !closed && ['unpaid', 'paid'].includes(o.payment_status) && (can(staff, 'refunds.write') || p.staff_id === staff.id) ? act(`thanh-toan/${p.id}/huy`) : undefined,
          }))} />}
          {!!o.on_credit && credit && <PayList csrf={staff.csrf} rows={credit.payments.map((p) => ({ id: p.id, label: METHOD_LABEL[p.method] ?? p.method, amount: p.amount, when: fmtDay(p.paid_at), staff: p.staff_name, reference: p.reference, note: p.note, receipt: !!p.has_receipt, voided: !!p.voided_at }))} />}
          {!!o.on_credit && credit && <p class="muted">Đã thu gồm cả phần trừ từ công nợ tổng. <a href={`/quan-tri/cong-no/${credit.accountId}`}>Xem công nợ của đại lý</a></p>}
          {!o.on_credit && due > 0 && ['delivered', 'completed'].includes(status) && <p class="warn">Đã giao hàng nhưng chưa ghi nhận đủ tiền.</p>}
          {canPay && <p class="right"><button type="button" class="btn primary" data-dialog="pay">Ghi nhận thanh toán</button></p>}
          {canPay && (
            <PayDialog id="pay" action={act('thanh-toan')} csrf={staff.csrf} due={due} prefill={due} methods={o.on_credit ? DEBT_METHODS : ORDER_METHODS} form={payForm} err={flash?.err}>
              <p class="muted">Đơn {o.code}. Thu một phần cũng được, phần còn lại {o.on_credit ? 'vẫn tính vào công nợ' : 'thu khi giao hàng rồi ghi nhận tiếp'}.</p>
              {ghnCod && <p class="warn">GHN đang thu hộ {formatVnd(ghnCod)}. Nếu khách đã trả trước, hãy sửa tiền thu hộ trên GHN.</p>}
            </PayDialog>
          )}
          {money && d.refundRequests.map((r) => <p class={r.status === 'pending' ? 'err' : 'muted'}>Hoàn tiền {formatVnd(r.amount)} ({r.status === 'pending' ? 'chờ xử lý' : 'đã hoàn'}): {r.reason}</p>)}
        </section>
        <section class="ad-card">
          <h2>Hóa đơn</h2>
          <p>Số hóa đơn: <InvoiceNo staff={staff} o={{ code: o.code, invoice_no: o.invoice_no, invoice_date: o.invoice_date }} /></p>
          {inv && <p>{inv.companyName}<br />MST {inv.taxCode}<br />{inv.address}{inv.email && <><br />{inv.email}</>}</p>}
        </section>
      </div>
      <section class="ad-card">
        <h2>Sản phẩm</h2>
        <div class="table-wrap cards"><table>
          <thead><tr><th>SKU</th><th>Tên</th><th class="num">Đơn giá</th><th class="num">SL</th><th class="num">Thành tiền</th></tr></thead>
          <tbody>{d.items.map((i) => <tr><td><strong>{i.sku}</strong></td><td>{i.name}{i.unit_discount > 0 && <div class="muted">Đã giảm {formatVnd(i.unit_discount)} mỗi sản phẩm, từ {formatVnd(i.unit_price + i.unit_discount)}</div>}{i.note && <div><em>Ghi chú: {i.note}</em></div>}</td><td class="num" data-l="Đơn giá">{formatVnd(i.unit_price)}</td><td class="num" data-l="Số lượng"><strong>{i.quantity}</strong></td><td class="num" data-l="Thành tiền">{formatVnd(i.unit_price * i.quantity)}</td></tr>)}</tbody>
        </table></div>
        <p class="sum">Tạm tính {formatVnd(o.subtotal)} · Giảm giá {formatVnd(o.discount)}{o.coupon_code ? ` (${o.coupon_code})` : ''} · Vận chuyển {formatVnd(o.shipping_fee)}<br /><strong>Tổng cộng {formatVnd(o.total)}</strong></p>
      </section>
      {w && (
        <section class="ad-card">
          <h2>Xử lý đơn</h2>
          <div class="actions">
            {status === 'pending_confirm' && <form method="post" action={act('xac-nhan')} class="inline">{csrf}<button class="btn primary">Xác nhận đơn</button></form>}
            {['pending_payment', 'pending_confirm', 'confirmed', 'packing'].includes(status) && (
              <form method="post" action={act('huy')} class="inline">{csrf}<input name="reason" placeholder="Lý do huỷ đơn" required minlength={3} /><button class="btn danger">Huỷ đơn</button></form>
            )}
            {['handed_over', 'shipping', 'delivered', 'completed', 'returning', 'returned', 'cancelled'].includes(status) && <span class="muted">Không còn thao tác thủ công ở trạng thái này.</span>}
          </div>
          {!o.on_credit && received > 0 && !closed && <p class="muted">Huỷ đơn đã nhận tiền sẽ tự tạo yêu cầu hoàn tiền.</p>}
          {!o.on_credit && received > 0 && o.payment_status !== 'refunded' && <p class="right"><a class="btn" href={`/quan-tri/hoan-tien/tao?don=${o.code}`}>Tạo yêu cầu hoàn tiền</a></p>}
        </section>
      )}
      {(shipments.length > 0 || (sw && ['confirmed', 'packing', 'handed_over', 'shipping', 'delivered', 'returning'].includes(status))) && (
        <section class="ad-card">
          <h2>Giao hàng</h2>
          {shipments.map((s) => <p>{CARRIER[s.carrier] ?? s.carrier}{s.tracking_code ? ` · mã ${s.tracking_code}` : ''} · {s.status}{s.fee ? ` · phí ${formatVnd(s.fee)}` : ''}{s.cod_amount ? ` · thu hộ ${formatVnd(s.cod_amount)}` : ''}</p>)}
          {sw && status === 'confirmed' && <form method="post" action={act('dong-goi')} class="inline">{csrf}<button class="btn primary">Bắt đầu đóng gói</button></form>}
          {sw && status === 'packing' && (
            <form method="post" action={act('van-chuyen')} class="stack">{csrf}
              <label>Bên giao hàng<select name="carrier"><option value="store">Tự giao / nhập mã vận đơn tay</option>{ghnEnabled && <option value="ghn">GHN (tạo vận đơn tự động)</option>}</select></label>
              <label>Mã vận đơn (nếu có, bỏ trống với GHN)<input name="trackingCode" maxlength={60} /></label>
              <label>Khối lượng (gram)<input name="weightG" type="number" min="100" max="50000" value="1000" /></label>
              {ghnEnabled && <><label>Mã quận/huyện GHN (chỉ cần khi hệ thống không tự nhận ra)<input name="ghnDistrictId" type="number" /></label><label>Mã phường/xã GHN (như trên)<input name="ghnWardCode" /></label></>}
              <button class="btn primary">Giao cho hãng vận chuyển (trừ kho)</button>
            </form>
          )}
          {sw && (
            <div class="actions">
              {status === 'handed_over' && <form method="post" action={act('dang-giao')} class="inline">{csrf}<button class="btn">Đang giao</button></form>}
              {(status === 'handed_over' || status === 'shipping') && <form method="post" action={act('da-giao')} class="inline">{csrf}<button class="btn primary">Giao thành công</button></form>}
              {(status === 'handed_over' || status === 'shipping') && <form method="post" action={act('hoan-hang')} class="inline">{csrf}<button class="btn danger">Giao thất bại / hoàn hàng</button></form>}
              {status === 'returning' && <form method="post" action={act('da-nhan-hoan')} class="inline">{csrf}<button class="btn primary">Đã nhận lại hàng hoàn (nhập kho)</button></form>}
              {status === 'delivered' && <form method="post" action={act('hoan-tat')} class="inline">{csrf}<button class="btn primary">Hoàn tất đơn</button></form>}
            </div>
          )}
        </section>
      )}
      <div class="grid2">
        <section class="ad-card">
          <h2>Lịch sử</h2>
          <ol class="timeline">{d.events.map((e) => <li><strong>{ORDER_STATUS_LABEL[e.to_status]}</strong> · {fmtTime(e.created_at)}<br /><span class="muted">{e.staff_name ?? (e.actor_type === 'customer' ? 'Khách' : e.actor_type === 'webhook' ? 'Cổng thanh toán' : 'Hệ thống')}{e.reason ? ` · ${e.reason}` : ''}</span></li>)}</ol>
        </section>
        <section class="ad-card">
          <h2>Ghi chú nội bộ</h2>
          {d.notes.length === 0 && <p class="muted">Chưa có ghi chú.</p>}
          {d.notes.map((n) => <p><span class="muted">{n.staff_name} · {fmtTime(n.created_at)}</span><br />{n.body}</p>)}
          {w && <form method="post" action={act('ghi-chu')}>{csrf}<textarea name="body" rows={2} maxlength={1000} required></textarea><button class="btn">Thêm ghi chú</button></form>}
        </section>
      </div>
    </AdminLayout>
  );
}

export function RefundsPage({ staff, pending, done, flash }: { staff: Staff; pending: Awaited<ReturnType<typeof import('../data/admin-orders').listRefundRequests>>; done: Awaited<ReturnType<typeof import('../data/admin-orders').listRefundRequests>>; flash?: { ok?: string; err?: string } }) {
  const canDo = can(staff, 'refunds.write');
  return (
    <AdminLayout title="Hoàn tiền" staff={staff} nav="refunds">
      {flash?.ok && <p class="ok" role="status">{flash.ok}</p>}
      {flash?.err && <p class="err" role="alert">{flash.err}</p>}
      <h1>Yêu cầu hoàn tiền chờ xử lý <small>({pending.length})</small></h1>
      <p class="muted">Chuyển tiền lại cho khách bằng ngân hàng của công ty, sau đó bấm "Đã hoàn" để ghi nhận. Mỗi yêu cầu chỉ ghi nhận một lần.</p>
      {canRequestRefund(staff) && <p class="right"><a class="btn primary" href="/quan-tri/hoan-tien/tao">+ Tạo yêu cầu hoàn tiền</a></p>}
      {pending.length === 0 && <p class="ad-card">Không có yêu cầu nào.</p>}
      {pending.map((r) => (
        <section class="ad-card">
          <p><OrderCode staff={staff} code={r.code} /> · {r.customer_name} · {r.customer_phone}<br />Cần hoàn <strong>{formatVnd(r.amount)}</strong> · {fmtTime(r.created_at)}<br /><span class="muted">{r.reason}</span></p>
          {canDo ? (
            <form method="post" action={`/quan-tri/hoan-tien/${r.id}/hoan-xong`} class="inline refund-done">
              <input type="hidden" name="_csrf" value={staff.csrf} />
              <select name="method"><option value="bank_transfer">Chuyển khoản</option><option value="cash">Tiền mặt</option><option value="payos">Qua PayOS</option></select>
              <input name="note" placeholder="Ghi chú (mã giao dịch hoàn…)" maxlength={300} />
              <button class="btn primary">Đã hoàn</button>
            </form>
          ) : <p class="muted">Bạn không có quyền duyệt hoàn tiền.</p>}
          {r.created_by && (
            <div class="right muted"><span class="grow">Người tạo: {r.created_by_name}</span>{(canDo || r.created_by === staff.id) && <form method="post" action={`/quan-tri/hoan-tien/${r.id}/huy`} class="inline"><input type="hidden" name="_csrf" value={staff.csrf} /><button class="btn sm danger">Huỷ yêu cầu</button></form>}</div>
          )}
        </section>
      ))}
      <h2>Đã hoàn gần đây</h2>
      <div class="table-wrap"><table>
        <thead><tr><th>Đơn</th><th>Khách</th><th class="num">Số tiền</th><th>Lúc hoàn</th></tr></thead>
        <tbody>{done.map((r) => <tr><td><OrderCode staff={staff} code={r.code} /></td><td>{r.customer_name}</td><td class="num">{formatVnd(r.amount)}</td><td>{fmtTime(r.resolved_at)}</td></tr>)}</tbody>
      </table></div>
    </AdminLayout>
  );
}

export type Flash = { ok?: string; err?: string };
export const FlashMsg = ({ f }: { f?: Flash }) => <>{f?.ok && <p class="ok" role="status">{f.ok}</p>}{f?.err && <p class="err" role="alert">{f.err}</p>}</>;

const Search = ({ action, q, placeholder }: { action: string; q?: string; placeholder: string }) => (
  <form class="ad-search" method="get" action={action}><input name="q" value={q ?? ''} placeholder={placeholder} /><button class="btn">Tìm</button></form>
);
const Pager = ({ base, q, extra, page, pages }: { base: string; q?: string; extra?: Record<string, string>; page: number; pages: number }) => {
  if (pages <= 1) return <></>;
  const href = (p: number) => `${base}?${new URLSearchParams({ ...extra, ...(q ? { q } : {}), ...(p > 1 ? { page: String(p) } : {}) }).toString()}`;
  return <div class="pager">{page > 1 && <a href={href(page - 1)}>← Trước</a>}<span>Trang {page}/{pages}</span>{page < pages && <a href={href(page + 1)}>Sau →</a>}</div>;
};
export const STATUS_VI: Record<string, string> = { draft: 'Nháp', active: 'Đang bán', hidden: 'Ẩn', discontinued: 'Ngừng kinh doanh' };

export function CategoriesPage({ staff, rows, flash, siteOrigin }: { staff: Staff; rows: AdminCategory[]; flash?: Flash; siteOrigin?: string }) {
  const w = can(staff, 'products.write');
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  return (
    <AdminLayout title="Danh mục" staff={staff} nav="categories">
      <h1>Danh mục sản phẩm <small>({rows.length})</small></h1>
      <FlashMsg f={flash} />
      <div class={w ? 'st-split' : ''}>
        <div class="cat-list">
          <div class="cat-row cat-head" aria-hidden="true"><span>Tên danh mục</span><span>Đường dẫn</span><span class="num">Thứ tự</span><span class="num">Sản phẩm</span><span>Hiển thị</span></div>
          {rows.map((r) => (
            <div class="cat-row">
              <div class="cat-name"><strong>{r.name}</strong>{r.description && <div class="muted">{r.description}</div>}</div>
              <a class="cat-slug" href={`${siteOrigin ?? ''}/danh-muc/${r.slug}`} target="_blank" rel="noopener">{r.slug}</a>
              <span class="num" data-l="Thứ tự">{r.sort_order}</span>
              <span class="num" data-l="Sản phẩm">{r.product_count}</span>
              <span>{r.is_visible ? <span class="st st-completed">Đang hiện</span> : <span class="st">Đang ẩn</span>}</span>
              {w && (
                <>
                  <div class="cat-act">
                    <details class="cat-edit"><summary class="btn sm">Sửa</summary></details>
                    <form method="post" action={`/quan-tri/danh-muc/${r.id}/xoa`} class="cat-del" data-confirm={`Xoá danh mục "${r.name}"? Hành động này không hoàn tác được.`}>{csrf}<button class="btn sm danger">Xoá</button></form>
                  </div>
                  <form method="post" action={`/quan-tri/danh-muc/${r.id}`} class="st-fields cat-form">{csrf}
                    <label>Tên danh mục<input name="name" value={r.name} required minlength={2} maxlength={100} /></label>
                    <label>Slug<input name="slug" value={r.slug} required maxlength={100} /></label>
                    <label>Thứ tự hiển thị<input name="sort_order" type="number" value={r.sort_order} /></label>
                    <label class="wide">Mô tả<textarea name="description" rows={2} maxlength={500}>{r.description ?? ''}</textarea></label>
                    <label class="radio"><input type="checkbox" name="is_visible" value="1" checked={!!r.is_visible} /> Hiển thị trên website</label>
                    <div class="right wide"><button class="btn primary">Lưu</button></div>
                  </form>
                </>
              )}
            </div>
          ))}
          {rows.length === 0 && <p class="muted cat-none">Chưa có danh mục nào.</p>}
        </div>
        {w && (
          <section class="ad-card st-side">
            <h2>Tạo danh mục mới</h2>
            <form method="post" action="/quan-tri/danh-muc">{csrf}
              <label>Tên danh mục<input name="name" required minlength={2} maxlength={100} placeholder="Ví dụ: Máy khoan pin" /></label>
              <label>Slug (để trống sẽ tự tạo theo tên)<input name="slug" maxlength={100} placeholder="may-khoan-pin" /></label>
              <label>Thứ tự hiển thị<input name="sort_order" type="number" value="0" /></label>
              <label>Mô tả ngắn (tuỳ chọn)<textarea name="description" rows={2} maxlength={500}></textarea></label>
              <label class="radio"><input type="checkbox" name="is_visible" value="1" checked /> Hiển thị trên website</label>
              <button class="btn primary block">Tạo danh mục</button>
            </form>
          </section>
        )}
      </div>
    </AdminLayout>
  );
}

export function ProductsPage({ staff, rows, total, page, pages, q, flash }: { staff: Staff; rows: { id: string; name: string; slug: string; status: string; category_name: string | null; price: number | null; skus: string | null }[]; total: number; page: number; pages: number; q?: string; flash?: Flash }) {
  const canEdit = can(staff, 'products.write');
  return (
    <AdminLayout title="Sản phẩm" staff={staff} nav="products">
      <div class="inline" style="justify-content:space-between">
        <h1>Sản phẩm <small>({total})</small></h1>
        {canEdit && <a href="/quan-tri/san-pham/moi" class="btn primary">+ Thêm sản phẩm</a>}
      </div>
      <FlashMsg f={flash} />
      <Search action="/quan-tri/san-pham" q={q} placeholder="Tìm tên, mã SKU" />
      <div class="table-wrap"><table>
        <thead><tr><th>Sản phẩm</th><th>Danh mục</th><th>SKU</th><th class="num">Giá</th><th>Trạng thái</th></tr></thead>
        <tbody>{rows.map((r) => <tr><td><a href={`/quan-tri/san-pham/${r.id}`}>{r.name}</a></td><td class="muted">{r.category_name ?? '—'}</td><td class="muted">{r.skus}</td><td class="num">{r.price ? formatVnd(r.price) : 'Liên hệ'}</td><td>{STATUS_VI[r.status] ?? r.status}</td></tr>)}</tbody>
      </table></div>
      <Pager base="/quan-tri/san-pham" q={q} page={page} pages={pages} />
    </AdminLayout>
  );
}

/** Ba ô giá dùng chung cho thêm sản phẩm, thêm phiên bản và sửa từng phiên bản. */
function PriceFields({ names, retail, dealer, compare, form }: { names: [string, string, string]; retail: string; dealer: string; compare: string; form?: string }) {
  return (
    <div data-prices>
      <div class="f3">
        <label>Giá bán lẻ (đ)<input name={names[0]} form={form} data-money="retail" inputmode="numeric" autocomplete="off" value={retail} placeholder="0 = Liên hệ" required /></label>
        <label>Giá đại lý (đ)<input name={names[1]} form={form} data-money="dealer" inputmode="numeric" autocomplete="off" value={dealer} placeholder="= giá lẻ" /></label>
        <label>Giá gạch (đ)<input name={names[2]} form={form} data-money="compare" inputmode="numeric" autocomplete="off" value={compare} placeholder="Không có" /></label>
      </div>
      <p class="hint" data-price-hint></p>
    </div>
  );
}

const CategoryOptions = ({ categories, value }: { categories: AdminCategory[]; value?: string | null }) => (
  <><option value="">— Chưa phân loại —</option>{categories.map((c) => <option value={c.id} selected={c.id === value}>{c.name}</option>)}</>
);
const StatusOptions = ({ value }: { value: string }) => <>{Object.entries(STATUS_VI).map(([k, label]) => <option value={k} selected={k === value}>{label}</option>)}</>;
const ProductScript = () => <script src="/assets/product-form.js?v=2" defer></script>;

export function ProductNewPage({ staff, categories, values, flash }: { staff: Staff; categories: AdminCategory[]; values?: Record<string, unknown>; flash?: Flash }) {
  const vals = values ?? {};
  const v = (k: string, def = '') => (typeof vals[k] === 'string' ? vals[k] as string : def);
  return (
    <AdminLayout title="Thêm sản phẩm" staff={staff} nav="products">
      <p><a href="/quan-tri/san-pham">← Danh sách sản phẩm</a></p>
      <h1>Thêm sản phẩm mới</h1>
      <FlashMsg f={flash} />
      <form method="post" action="/quan-tri/san-pham/moi" id="pf" data-new>
        <input type="hidden" name="_csrf" value={staff.csrf} />
        <section class="ad-card">
          <h2>Thông tin chính</h2>
          <label>Tên sản phẩm<input name="name" value={v('name')} required minlength={3} maxlength={200} placeholder="Máy khoan pin Toyoko T21100G – 21V" /></label>
          <p class="hint">Gõ tên có mã máy, hệ thống tự điền danh mục, mã SKU và đường dẫn. Bạn vẫn sửa lại được.</p>
          <div class="f2">
            <label>Danh mục<select name="category_id"><CategoryOptions categories={categories} value={v('category_id')} /></select></label>
            <label>Trạng thái<select name="status"><StatusOptions value={v('status', 'draft')} /></select></label>
          </div>
        </section>
        <section class="ad-card">
          <h2>Mã SKU và giá</h2>
          <div class="f2">
            <label>Mã SKU<input name="sku" value={v('sku')} required maxlength={60} placeholder="T21100G" autocapitalize="characters" autocomplete="off" /></label>
            <label>Tên phiên bản<input name="variant_name" value={v('variant_name')} maxlength={100} placeholder="Không bắt buộc" /></label>
          </div>
          <PriceFields names={['price_retail', 'price_dealer', 'price_compare']} retail={v('price_retail')} dealer={v('price_dealer')} compare={v('price_compare')} />
          <label class="radio"><input type="checkbox" name="allow_backorder" value="1" checked={values ? !!vals.allow_backorder : true} /> Cho đặt khi hết hàng</label>
        </section>
        <details class="ad-card fold" open={!!(v('short_description') || v('description_html'))}>
          <summary><h2>Mô tả và chi tiết khác</h2><span class="muted">Không bắt buộc</span></summary>
          <label>Mô tả ngắn<textarea name="short_description" rows={2} maxlength={500}>{v('short_description')}</textarea></label>
          <label>Mô tả chi tiết (HTML hoặc văn bản)<textarea name="description_html" rows={5} maxlength={20000}>{v('description_html')}</textarea></label>
          <div class="f2">
            <label>Thương hiệu<input name="brand" value={v('brand', 'Toyoko')} maxlength={100} /></label>
            <label>Bảo hành (tháng)<input name="warranty_months" type="number" inputmode="numeric" min="0" max="120" value={v('warranty_months', '6')} /></label>
          </div>
          <label>Đường dẫn (để trống sẽ tự tạo theo tên)<input name="slug" value={v('slug')} maxlength={100} placeholder="may-khoan-toyoko-12v" autocapitalize="none" /></label>
          <label class="radio"><input type="checkbox" name="is_featured" value="1" checked={!!vals.is_featured} /> Sản phẩm nổi bật</label>
        </details>
      </form>
      <div class="savebar" data-savebar><span>Tạo xong sẽ thêm ảnh ở bước sau</span><button class="btn primary" form="pf">Tạo sản phẩm</button></div>
      <ProductScript />
    </AdminLayout>
  );
}

/** Bản chỉ xem cho nhân viên không có quyền sửa: đủ để tư vấn và lấy hàng, không có ô nhập. Giá đại lý chỉ hiện với người được xem khách hàng. */
function ProductViewPage({ staff, p, category, siteOrigin }: { staff: Staff; p: AdminProduct; category?: string; siteOrigin?: string }) {
  const dealer = can(staff, 'customers.read');
  return (
    <AdminLayout title={p.name} staff={staff} nav="products">
      <p><a href="/quan-tri/san-pham">← Danh sách sản phẩm</a> · <a href={`${siteOrigin ?? ''}/san-pham/${p.slug}`} target="_blank" rel="noopener">Xem trên website</a></p>
      <h1>{p.name}</h1>
      <p class="muted">{[category, p.brand, STATUS_VI[p.status] ?? p.status, `Bảo hành ${p.warranty_months} tháng`].filter(Boolean).join(' · ')}</p>
      {p.images.length > 0 && <div class="imgs">{p.images.map((im) => <div class="img-item"><img src={`/media/${im.r2_key}`} alt={im.alt ?? ''} loading="lazy" width="120" height="120" /></div>)}</div>}
      {p.short_description && <p>{p.short_description}</p>}
      <div class="table-wrap cards"><table>
        <thead><tr><th>SKU</th><th class="num">Giá bán lẻ</th>{dealer && <th class="num">Giá đại lý</th>}<th>Khi hết hàng</th><th>Trạng thái</th></tr></thead>
        <tbody>{p.variants.map((v) => (
          <tr class={v.is_active ? '' : 'off'}>
            <td><strong>{v.sku}</strong>{v.name && <div class="muted">{v.name}</div>}</td>
            <td class="num" data-l="Giá bán lẻ">{v.price_retail ? formatVnd(v.price_retail) : 'Liên hệ'}</td>
            {dealer && <td class="num" data-l="Giá đại lý">{v.price_dealer == null ? 'Như giá lẻ' : formatVnd(v.price_dealer)}</td>}
            <td data-l="Khi hết hàng">{v.allow_backorder ? 'Vẫn nhận đặt' : 'Ngừng nhận đơn'}</td>
            <td data-l="Trạng thái">{v.is_active ? 'Đang bán' : 'Ngừng bán'}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </AdminLayout>
  );
}

export function ProductEditPage({ staff, p, categories, flash, siteOrigin }: { staff: Staff; p: AdminProduct; categories: AdminCategory[]; flash?: Flash; siteOrigin?: string }) {
  if (!can(staff, 'products.write')) return <ProductViewPage staff={staff} p={p} category={categories.find((c) => c.id === p.category_id)?.name} siteOrigin={siteOrigin} />;
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const base = `/quan-tri/san-pham/${p.id}`;
  const money = (n: number | null) => (n == null ? '' : String(n));
  const first = p.variants[0];
  return (
    <AdminLayout title={p.name} staff={staff} nav="products">
      <p><a href="/quan-tri/san-pham">← Danh sách sản phẩm</a> · <a href={`${siteOrigin ?? ''}/san-pham/${p.slug}`} target="_blank" rel="noopener">Xem trên website</a></p>
      <h1>Sửa sản phẩm</h1>
      <FlashMsg f={flash} />

      <section class="ad-card" id="anh">
        <h2>Ảnh sản phẩm <small>({p.images.length}/12)</small></h2>
        <div class="pics">
          {p.images.map((im, i) => (
            <details class="pic">
              <summary aria-label={`Ảnh ${i + 1}: sửa mô tả, đặt đại diện hoặc xoá`}>
                <img src={`/media/${im.r2_key}`} alt={im.alt ?? ''} loading="lazy" width="120" height="120" />
                {i === 0 && <span class="badge">Ảnh đại diện</span>}
              </summary>
              <div class="pic-edit">
                <form method="post" action={`${base}/anh/${im.id}/alt`} data-partial="Đã lưu mô tả ảnh">{csrf}
                  <label>Mô tả ảnh cho Google<input name="alt" value={im.alt ?? ''} maxlength={200} /></label>
                  <button class="btn">Lưu mô tả</button>
                </form>
                {i > 0 && <form method="post" action={`${base}/anh/${im.id}/dau`} data-partial="Đã đặt làm ảnh đại diện">{csrf}<button class="btn">Làm đại diện</button></form>}
                <form method="post" action={`${base}/anh/${im.id}/xoa`} data-partial="Đã xoá ảnh" data-confirm="Xoá ảnh này? Hành động này không hoàn tác được.">{csrf}<button class="btn danger">Xoá ảnh</button></form>
              </div>
            </details>
          ))}
          {p.images.length < 12 && (
            <form method="post" action={`${base}/anh`} enctype="multipart/form-data" class="pic-add">{csrf}
              <label><span aria-hidden="true">+</span><span data-upload-state>Thêm ảnh</span><input type="file" name="image" accept="image/png,image/jpeg,image/webp" multiple data-upload={12 - p.images.length} required /></label>
              <button class="btn primary no-js">Tải lên</button>
            </form>
          )}
        </div>
        <p class="hint">{p.images.length ? 'Chạm vào ảnh để sửa mô tả, đặt làm đại diện hoặc xoá.' : 'Chưa có ảnh. Chọn được nhiều ảnh một lần, ảnh tự nén khi tải lên.'}</p>
      </section>

      <form method="post" action={base} id="pf">
        {csrf}
        <section class="ad-card">
          <h2>Thông tin chính</h2>
          <label>Tên sản phẩm<textarea name="name" rows={2} required minlength={3} maxlength={200} class="oneline">{p.name}</textarea></label>
          <div class="f2">
            <label>Danh mục<select name="category_id"><CategoryOptions categories={categories} value={p.category_id} /></select></label>
            <label>Trạng thái<select name="status"><StatusOptions value={p.status} /></select></label>
            <label>Thương hiệu<input name="brand" value={p.brand} maxlength={100} /></label>
            <label>Bảo hành (tháng)<input name="warranty_months" type="number" inputmode="numeric" min="0" max="120" value={p.warranty_months} /></label>
          </div>
          <label class="radio"><input type="checkbox" name="is_featured" checked={!!p.is_featured} /> Sản phẩm nổi bật</label>
        </section>

        <section class="ad-card">
          <h2>Phiên bản và giá</h2>
          <link rel="stylesheet" href="/assets/scan.css?v=1" />
          <script src="/assets/scan.js?v=1" defer></script>
          <div class={p.variants.length > 1 ? 'many' : ''} data-variants>
            {p.variants.map((v) => (
              <div class={v.is_active ? 'variant' : 'variant off'} id={`v-${v.id}`} data-variant>
                <div class="variant-head">
                  <div><strong>{v.sku}</strong>{v.name && <div class="muted">{v.name}</div>}</div>
                  <label class="radio"><input type="checkbox" name={`active_${v.id}`} checked={!!v.is_active} /> Đang bán</label>
                </div>
                <label for={`barcode_${v.id}`}>Mã vạch (để quét khi tạo đơn)</label>
                <div class="scan-field"><input id={`barcode_${v.id}`} name={`barcode_${v.id}`} value={v.barcode ?? ''} maxlength={64} autocomplete="off" /><button type="button" class="btn" data-scan-into={`barcode_${v.id}`}>Quét</button></div>
                <PriceFields names={[`price_${v.id}`, `dealer_${v.id}`, `compare_${v.id}`]} retail={money(v.price_retail)} dealer={money(v.price_dealer)} compare={money(v.price_compare)} />
                <div class="variant-foot">
                  <label class="radio"><input type="checkbox" name={`backorder_${v.id}`} checked={!!v.allow_backorder} /> Cho đặt khi hết hàng</label>
                  <button class="btn sm danger" form={`xoa-${v.id}`} aria-label={`Xoá phiên bản ${v.sku}`}>Xoá</button>
                </div>
              </div>
            ))}
          </div>
          <details class="variant-new" id="them-phien-ban">
            <summary class="btn block">+ Thêm phiên bản</summary>
            <div class="f2">
              <label>Mã SKU mới<input name="sku" form="vf" required maxlength={60} placeholder={first ? `${first.sku}-2` : 'TYK-002'} autocapitalize="characters" autocomplete="off" /></label>
              <label>Tên phiên bản<input name="variant_name" form="vf" maxlength={100} placeholder="Ví dụ: Kèm 2 pin" /></label>
            </div>
            <PriceFields form="vf" names={['price_retail', 'price_dealer', 'price_compare']} retail={money(first?.price_retail ?? null)} dealer={money(first?.price_dealer ?? null)} compare={money(first?.price_compare ?? null)} />
            <label class="radio"><input type="checkbox" name="allow_backorder" value="1" form="vf" checked={first ? !!first.allow_backorder : true} /> Cho đặt khi hết hàng</label>
            <button class="btn primary" form="vf">Thêm phiên bản này</button>
          </details>
          <p class="hint">Đã nhập tồn kho thì nên bỏ tích "Cho đặt khi hết hàng" để không bán quá số lượng có.</p>
        </section>

        <details class="ad-card fold" open={!p.short_description && !p.description_html}>
          <summary><h2>Mô tả</h2><span class="muted">{p.short_description || p.description_html ? 'Đã có' : 'Chưa có'}</span></summary>
          <label>Mô tả ngắn<textarea name="short_description" rows={2} maxlength={500}>{p.short_description ?? ''}</textarea></label>
          <label>Mô tả chi tiết (HTML hoặc văn bản)<textarea name="description_html" rows={6} maxlength={20000}>{p.description_html ?? ''}</textarea></label>
        </details>

        <details class="ad-card fold" data-seo>
          <summary><h2>Hiển thị trên Google</h2><span class="muted">{p.meta_title || p.meta_description ? 'Tự đặt' : 'Tự động'}</span></summary>
          <div class="g-prev"><small data-g-url>{`/san-pham/${p.slug}`}</small><strong data-g-title>{p.meta_title || p.name}</strong><span data-g-desc>{p.meta_description || p.short_description}</span></div>
          <label>Tiêu đề<input name="meta_title" value={p.meta_title ?? ''} maxlength={160} placeholder={`${p.name} | Toyoko Quang Phú`} /></label>
          <p class="hint" data-count="meta_title" data-max="60">Nên 50–60 ký tự; để trống sẽ tự tạo.</p>
          <label>Mô tả<textarea name="meta_description" rows={3} maxlength={320}>{p.meta_description ?? ''}</textarea></label>
          <p class="hint" data-count="meta_description" data-max="160">Nên 120–160 ký tự; để trống sẽ tự tạo.</p>
          <label>Đường dẫn<input name="slug" value={p.slug} required minlength={2} maxlength={120} pattern="[a-z0-9]+(-[a-z0-9]+)*" autocapitalize="none" title="Chữ thường không dấu, số và dấu gạch ngang" /></label>
          <p class="hint">Chữ thường không dấu, số và dấu gạch ngang. Đổi đường dẫn thì link cũ tự chuyển sang link mới.</p>
        </details>
      </form>

      <form method="post" action={`${base}/phien-ban`} id="vf" data-partial="Đã thêm phiên bản">{csrf}</form>
      <div id="xoa-phien-ban">
        {p.variants.map((v) => <form method="post" action={`${base}/phien-ban/${v.id}/xoa`} class="inline" data-confirm={`Xoá phiên bản ${v.sku}? Hành động này không hoàn tác được.`} data-partial="Đã xoá phiên bản" id={`xoa-${v.id}`}>{csrf}</form>)}
      </div>

      <details class="ad-card fold">
        <summary><h2>Xoá sản phẩm</h2></summary>
        <p class="muted">Chỉ xoá được sản phẩm chưa có đơn hàng, tồn kho hoặc bảo hành. Nếu sản phẩm đã phát sinh dữ liệu, hãy đổi trạng thái sang Ẩn hoặc Ngừng kinh doanh.</p>
        <form method="post" action={`${base}/xoa`} data-confirm={`Xoá sản phẩm "${p.name}"? Hành động này không hoàn tác được.`}>{csrf}<button class="btn danger">Xoá sản phẩm</button></form>
      </details>
      <div class="savebar" data-savebar><span data-save-state></span><button class="btn primary" form="pf">Lưu thay đổi</button></div>
      <ProductScript />
    </AdminLayout>
  );
}

export function AuditPage({ staff, rows, total, page, pages, q }: { staff: Staff; rows: AuditRow[]; total: number; page: number; pages: number; q?: string }) {
  return (
    <AdminLayout title="Nhật ký thao tác" staff={staff} nav="audit">
      <h1>Nhật ký thao tác <small>({total})</small></h1>
      <Search action="/quan-tri/nhat-ky" q={q} placeholder="Tìm theo thao tác, người làm, mã..." />
      <div class="table-wrap log"><table>
        <thead><tr><th>Lúc</th><th>Người làm</th><th>Thao tác</th><th>Đối tượng</th><th>Chi tiết</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr><td>{fmtTime(r.created_at)}</td><td>{r.staff_name ?? '—'}</td><td>{r.action}</td><td>{r.entity_type} {r.entity_id ? String(r.entity_id).slice(0, 12) : ''}</td>
            <td><details><summary>Xem</summary><pre>{(r.before_json ? 'Trước: ' + r.before_json + '\n' : '') + (r.after_json ? 'Sau: ' + r.after_json : '')}</pre></details></td></tr>
        ))}</tbody>
      </table></div>
      <Pager base="/quan-tri/nhat-ky" page={page} pages={pages} q={q} />
    </AdminLayout>
  );
}

/** Ảnh sản phẩm khi mua, bấm để xem lớn. */
const WarrantyPhotos = ({ base = '/quan-tri/bao-hanh', id, images }: { base?: string; id: string; images: string | null }) => (
  <span class="warranty-photos">{imageKeys(images).map((_, i) => (
    <a href={`${base}/${id}/anh/${i}`} target="_blank" rel="noopener"><img src={`${base}/${id}/anh/${i}`} alt={`Ảnh khi mua ${i + 1}`} loading="lazy" width="48" height="48" /></a>
  ))}</span>
);
const WARRANTY_SOURCE: Record<string, string> = { store: 'Mua tại cửa hàng', dealer: 'Đại lý', online: 'Online' };
export function WarrantyPage({ staff, rows, total, page, pages, q, waiting, dealers, skus, form, flash }: { staff: Staff; rows: WarrantyRow[]; total: number; page: number; pages: number; q?: string; waiting: number; dealers: DealerOption[]; skus: SkuOption[]; form?: Record<string, unknown>; flash?: Flash }) {
  const v = (k: string) => (typeof form?.[k] === 'string' ? form[k] : '');
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const now = Date.now();
  return (
    <AdminLayout title="Bảo hành" staff={staff} nav="warranty">
      <div class="ad-head"><h1>Bảo hành điện tử <small>({total})</small></h1>{can(staff, 'warranty.write') && <button type="button" class="btn primary" data-dialog="warranty-new">+ Kích hoạt bảo hành</button>}</div>
      {!form && <FlashMsg f={flash} />}
      <p class="warranty-links"><a href="/quan-tri/bao-hanh/cho-duyet">{waiting ? <strong>Khách kích hoạt chờ duyệt ({waiting}) →</strong> : 'Khách kích hoạt chờ duyệt →'}</a> <a href="/quan-tri/bao-hanh/yeu-cau">Xem yêu cầu bảo hành của khách →</a></p>
      <link rel="stylesheet" href="/assets/scan.css?v=1" />
      <script src="/assets/scan.js?v=1" defer></script>
      <script src="/assets/warranty-scan.js?v=1" defer></script>
      {can(staff, 'warranty.write') && (
        <dialog id="warranty-new" class="ad-dialog" aria-labelledby="warranty-new-title" open={!!form}>
          <div class="ad-dialog-head"><h2 id="warranty-new-title">Kích hoạt bảo hành</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
          {form && <FlashMsg f={flash} />}
          <form method="post" action="/quan-tri/bao-hanh" class="stack warranty-form" enctype="multipart/form-data" data-webp="1280">{csrf}
            <button type="button" class="btn block" data-warranty-scan="/quan-tri/bao-hanh/doc-ma">Quét mã QR, mã vạch</button>
            <p data-scan-note role="status" hidden></p>
            <label>Số serial<input name="serial" value={v('serial')} required /></label>
            <label>Mã SKU sản phẩm<input name="sku" value={v('sku')} list="warranty-skus" autocomplete="off" placeholder="Gõ mã hoặc tên sản phẩm rồi chọn" required /></label>
            <datalist id="warranty-skus">{skus.map((s) => <option value={s.sku}>{s.name}</option>)}</datalist>
            <label>Số điện thoại khách<input name="phone" inputmode="tel" value={v('phone')} required /></label>
            <label>Nguồn<select name="source">{Object.entries(WARRANTY_SOURCE).map(([value, label]) => <option value={value} selected={v('source') === value}>{label}</option>)}</select></label>
            <div class="warranty-dealer">
              <label>Đại lý đã bán<select name="dealer_id"><option value="">Chọn đại lý</option>{dealers.map((d) => <option value={d.id} selected={v('dealer_id') === d.id}>{d.name}</option>)}</select></label>
              <p class="muted">{dealers.length === 0 ? 'Chưa có đại lý nào. ' : 'Không thấy đại lý cần tìm? '}{can(staff, 'customers.write') ? <a href="/quan-tri/dai-ly">Thêm ở trang Đại lý</a> : 'Nhờ quản lý thêm ở trang Đại lý.'}</p>
            </div>
            <label>Ảnh sản phẩm khi mua 1 (không bắt buộc)<input type="file" name="image1" accept="image/png,image/jpeg,image/webp" /></label>
            <label>Ảnh sản phẩm khi mua 2 (không bắt buộc)<input type="file" name="image2" accept="image/png,image/jpeg,image/webp" /></label>
            <p class="muted">Tối đa 2 ảnh, tự nén trước khi tải lên.{form ? ' Nếu đã chọn ảnh, vui lòng chọn lại.' : ''}</p>
            <div class="ad-dialog-foot"><button class="btn primary">Kích hoạt</button></div>
          </form>
        </dialog>
      )}
      <Search action="/quan-tri/bao-hanh" q={q} placeholder="Tìm theo mã BH, serial, số điện thoại, đại lý" />
      <div class="table-wrap"><table>
        <thead><tr><th>Mã BH</th><th>Sản phẩm</th><th>Serial</th><th>Điện thoại</th><th>Nơi bán</th><th>Ảnh khi mua</th><th>Kích hoạt</th><th>Hết hạn</th></tr></thead>
        <tbody>{rows.map((w) => (
          <tr class={w.expires_at < now ? 'off' : ''}><td><strong>{w.code}</strong></td><td>{w.product_name} ({w.sku})</td><td>{w.serial}</td><td>{w.phone}</td><td>{w.dealer_name ? `Đại lý: ${w.dealer_name}` : WARRANTY_SOURCE[w.source]}</td><td><WarrantyPhotos id={w.id} images={w.images} /></td><td>{fmtTime(w.activated_at)}</td><td>{fmtTime(w.expires_at)}{w.expires_at < now ? ' (hết hạn)' : ''}</td></tr>
        ))}</tbody>
      </table></div>
      <Pager base="/quan-tri/bao-hanh" page={page} pages={pages} q={q} />
    </AdminLayout>
  );
}

export function NotifyPage({ staff, emails, rows, channels, flash, envRecipient }: { staff: Staff; emails: string[]; rows: NotifRow[]; channels: { email: boolean; telegram: boolean }; flash?: Flash; envRecipient?: boolean }) {
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const ST: Record<string, string> = { pending: 'Đang chờ', sent: 'Đã gửi', failed: 'Lỗi' };
  return (
    <AdminLayout title="Thông báo" staff={staff} nav="notify">
      <h1>Thông báo đơn hàng</h1>
      <FlashMsg f={flash} />
      <p>Email gửi cho khách: {channels.email ? 'đang bật' : 'chưa bật (chưa cấu hình Cloudflare Email Sending)'}. Telegram cho admin: {channels.telegram ? 'đang bật' : 'chưa bật'}.</p>
      {emails.length === 0 && !envRecipient && <p class="alert" role="alert">Chưa cài email nhận thông báo đơn mới. Hệ thống đang gửi về địa chỉ mặc định {DEFAULT_ADMIN_EMAIL} cho tới khi anh chị thêm email ở ô bên dưới.</p>}
      <div class="st-split rev">
      <section class="ad-card st-side">
        <h2>Email nhận thông báo đơn mới và thay đổi đơn</h2>
        <form method="post" action="/quan-tri/thong-bao">{csrf}
          <label>Các email (cách nhau bằng dấu phẩy hoặc xuống dòng)<textarea name="emails" rows={3}>{emails.join(', ')}</textarea></label>
          <div class="right"><button class="btn primary">Lưu</button></div>
        </form>
      </section>
      <div>
      <h2>30 thông báo gần nhất</h2>
      <div class="table-wrap"><table>
        <thead><tr><th>Lúc</th><th>Gửi cho</th><th>Kênh</th><th>Nội dung</th><th>Trạng thái</th></tr></thead>
        <tbody>{rows.map((r) => (
          <tr class={r.status === 'failed' ? 'off' : ''}><td>{fmtTime(r.created_at)}</td><td>{r.audience === 'customer' ? 'Khách' : 'Admin'}: {r.recipient}</td><td>{r.channel}</td><td>{r.subject}</td><td>{ST[r.status]}{r.last_error ? ` (${r.last_error})` : ''}</td></tr>
        ))}{rows.length === 0 && <tr><td colspan={5} class="muted">Chưa có thông báo nào được gửi.</td></tr>}</tbody>
      </table></div>
      </div>
      </div>
    </AdminLayout>
  );
}

export function ExportPage({ staff, flash }: { staff: Staff; flash?: Flash }) {
  const day = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);
  const today = day(Date.now()); const first = today.slice(0, 8) + '01';
  return (
    <AdminLayout title="Xuất MISA" staff={staff} nav="export">
      <h1>Xuất file cho MISA</h1>
      <FlashMsg f={flash} />
      <p>File CSV (mở được bằng Excel). Chỉ tính đơn đã giao hoặc hoàn tất theo ngày giao hàng.</p>
      <section class="ad-card">
        <form method="get" action="/quan-tri/xuat-misa/tai" class="stack">
          <label>Loại file<select name="type"><option value="ban-hang">Bán hàng (từng dòng hàng)</option><option value="khach-hang">Khách hàng</option><option value="hang-hoa">Danh mục hàng hoá</option></select></label>
          <label>Từ ngày<input name="from" type="date" value={first} required /></label>
          <label>Đến ngày<input name="to" type="date" value={today} required /></label>
          <button class="btn primary">Tải file</button>
        </form>
      </section>
    </AdminLayout>
  );
}

/** Khách tự quét mã và gửi: nhân viên xem ảnh, chọn đại lý rồi duyệt hoặc từ chối. */
export function WarrantyRequestsPage({ staff, rows, dealers, skus, flash }: { staff: Staff; rows: WarrantyRequestRow[]; dealers: DealerOption[]; skus: SkuOption[]; flash?: Flash }) {
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const w = can(staff, 'warranty.write');
  return (
    <AdminLayout title="Kích hoạt chờ duyệt" staff={staff} nav="warranty">
      <p><a href="/quan-tri/bao-hanh">← Bảo hành</a></p>
      <h1>Khách kích hoạt chờ duyệt <small>({rows.length})</small></h1>
      <FlashMsg f={flash} />
      {rows.length === 0 && <p class="muted">Không có yêu cầu nào chờ duyệt.</p>}
      <datalist id="warranty-skus">{skus.map((s) => <option value={s.sku}>{s.name}</option>)}</datalist>
      {rows.map((r) => (
        <section class="ad-card">
          <strong>{r.product_name} ({r.sku})</strong> · serial {r.serial} · {r.phone}
          <p class="muted">Gửi lúc {fmtTime(r.created_at)} · {WARRANTY_SOURCE[r.source]}{r.shop_name ? `: ${r.shop_name}` : ''}</p>
          {r.images ? <p>Ảnh: <WarrantyPhotos base="/quan-tri/bao-hanh/cho-duyet" id={r.id} images={r.images} /></p> : <p class="muted">Khách không gửi ảnh.</p>}
          {w && <>
            <form method="post" action={`/quan-tri/bao-hanh/cho-duyet/${r.id}`} class="stack warranty-form">{csrf}
              <label>Mã SKU sản phẩm<input name="sku" value={r.sku} list="warranty-skus" autocomplete="off" required /></label>
              <label>Nguồn<select name="source">{Object.entries(WARRANTY_SOURCE).map(([value, label]) => <option value={value} selected={r.source === value}>{label}</option>)}</select></label>
              <label class="warranty-dealer">Đại lý đã bán<select name="dealer_id"><option value="">Chọn đại lý</option>{dealers.map((d) => <option value={d.id}>{d.name}</option>)}</select></label>
              <button class="btn primary" name="to" value="approve">Duyệt</button>
            </form>
            <details class="reject"><summary>Từ chối</summary>
              <form method="post" action={`/quan-tri/bao-hanh/cho-duyet/${r.id}`} class="stack">{csrf}
                <label>Lý do (khách sẽ thấy)<input name="reason" maxlength={300} required /></label>
                <button class="btn danger" name="to" value="reject">Từ chối yêu cầu</button>
              </form>
            </details>
          </>}
        </section>
      ))}
    </AdminLayout>
  );
}

const CLAIM_LABEL: Record<string, string> = { received: 'Mới nhận', repairing: 'Đang sửa', done: 'Đã xong', rejected: 'Từ chối' };
export function ClaimsPage({ staff, rows, flash }: { staff: Staff; rows: ClaimRow[]; flash?: Flash }) {
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const w = can(staff, 'warranty.write');
  return (
    <AdminLayout title="Yêu cầu bảo hành" staff={staff} nav="warranty">
      <p><a href="/quan-tri/bao-hanh">← Bảo hành</a></p>
      <h1>Yêu cầu bảo hành</h1>
      <FlashMsg f={flash} />
      {rows.length === 0 ? <p class="muted">Chưa có yêu cầu nào.</p> : null}
      {rows.map((c) => (
        <section class="ad-card">
          <strong>{c.product_name} ({c.sku})</strong> · {c.code} · serial {c.serial} · {c.phone}
          <p>{c.description}</p>
          {c.images && <p>Ảnh khi mua: <WarrantyPhotos id={c.warranty_id} images={c.images} /></p>}
          <p class="muted">{fmtTime(c.created_at)} · {CLAIM_LABEL[c.status]}{c.resolution ? ` · ${c.resolution}` : ''}</p>
          {w && (c.status === 'received' || c.status === 'repairing') && (
            <form method="post" action={`/quan-tri/bao-hanh/yeu-cau/${c.id}`} class="stack">{csrf}
              <label>Kết quả xử lý hoặc lý do từ chối<input name="resolution" maxlength={500} /></label>
              {c.status === 'received' ? <button class="btn" name="to" value="repairing">Nhận sửa</button> : <button class="btn" name="to" value="done">Đã xong</button>}
              <button class="btn danger" name="to" value="rejected">Từ chối</button>
            </form>
          )}
        </section>
      ))}
    </AdminLayout>
  );
}

/** Ô người liên hệ của đại lý; dùng chung cho mọi pop up tạo, sửa đại lý. */
export const DealerContactFields = ({ v }: { v: (k: string) => string }) => (
  <div class="two">
    <label>Người liên hệ<input name="contact_name" value={v('contact_name')} maxlength={120} autocomplete="off" /></label>
    <label>Số điện thoại<input name="contact_phone" type="tel" value={v('contact_phone')} maxlength={20} autocomplete="off" /></label>
  </div>
);
export const AddressField = ({ v }: { v: (k: string) => string }) => (
  <label>Địa chỉ<input name="address" value={v('address')} placeholder="Số nhà, đường, phường/xã, tỉnh/thành" maxlength={300} autocomplete="off" /></label>
);

/** Các ô chung của pop up tạo và sửa khách lẻ. */
const CustomerFields = ({ v }: { v: (k: string) => string }) => (
  <>
    <AddressField v={v} />
    <label>Tên công ty (không bắt buộc)<input name="company_name" value={v('company_name')} maxlength={200} /></label>
    <label>Mã số thuế (không bắt buộc)<input name="tax_code" value={v('tax_code')} inputmode="numeric" placeholder="10 hoặc 13 chữ số" maxlength={20} /></label>
  </>
);

/** Ô chọn của thanh bộ lọc, tô đỏ khi đang lọc. */
const FilterSelect = ({ name, label, value, options }: { name: string; label: string; value?: string; options: [string, string][] }) => (
  <select name={name} aria-label={label} class={value ? 'on' : ''}><option value="">{label}: tất cả</option>{options.map(([v, l]) => <option value={v} selected={value === v}>{l}</option>)}</select>
);
const ORDER_FILTER: [string, string][] = [['co', 'Đã có đơn'], ['chua', 'Chưa có đơn']];
const JOINED_FILTER: [string, string][] = [['30', '30 ngày qua'], ['90', '90 ngày qua'], ['365', '1 năm qua']];
const activeParams = (o: Record<string, string | undefined>) => Object.fromEntries(Object.entries(o).filter((e): e is [string, string] => !!e[1]));

export function CustomersPage({ staff, rows, total, page, pages, q, filter, flash, form, editId }: { staff: Staff; rows: AccountRow[]; total: number; page: number; pages: number; q?: string; filter: AccountFilter; flash?: Flash; form?: Record<string, unknown>; editId?: string }) {
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const canEdit = can(staff, 'customers.write');
  const typed = (k: string) => (typeof form?.[k] === 'string' ? form[k] : '');
  const newOpen = !!form && !editId;
  // Lỗi hiện ngay trong pop up đang mở; khách đang sửa không nằm ở trang này thì hiện đầu trang.
  const inDialog = newOpen || rows.some((a) => a.id === editId);
  const active = activeParams({ don: filter.orders, 'tham-gia': filter.joined });
  return (
    <AdminLayout title="Khách hàng" staff={staff} nav="customers">
      <div class="ad-head"><h1>Khách hàng <small>({total})</small></h1>{canEdit && <button type="button" class="btn primary" data-dialog="customer-new">+ Tạo khách hàng</button>}</div>
      {!inDialog && <FlashMsg f={flash} />}
      {canEdit && (
        <dialog id="customer-new" class="ad-dialog" aria-labelledby="customer-new-title" open={newOpen}>
          <div class="ad-dialog-head"><h2 id="customer-new-title">Tạo khách hàng mới</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
          {newOpen && <FlashMsg f={flash} />}
          <form method="post" action="/quan-tri/khach-hang" class="stack customer-form">{csrf}
            <label>Email<input name="email" type="email" value={typed('email')} required placeholder="khach@congty.vn" maxlength={255} autocomplete="off" /></label>
            <label>Họ tên<input name="name" value={typed('name')} maxlength={120} autocomplete="off" /></label>
            <CustomerFields v={typed} />
            <div class="ad-dialog-foot"><button class="btn primary">Tạo khách hàng</button></div>
          </form>
        </dialog>
      )}
      <form method="get" action="/quan-tri/khach-hang" class="customer-filter" data-autosubmit>
        <div class="ad-search"><input name="q" type="search" value={q ?? ''} placeholder="Tìm tên, email, SĐT, công ty" aria-label="Tìm khách hàng" /><button class="btn">Tìm</button></div>
        <div class="filters">
          <FilterSelect name="don" label="Đơn hàng" value={filter.orders} options={ORDER_FILTER} />
          <FilterSelect name="tham-gia" label="Tham gia" value={filter.joined} options={JOINED_FILTER} />
          {Object.keys(active).length > 0 && <a href={q ? `/quan-tri/khach-hang?q=${encodeURIComponent(q)}` : '/quan-tri/khach-hang'}>Xoá bộ lọc</a>}
        </div>
      </form>
      <div class="table-wrap cards customer-cards"><table>
        <thead><tr><th>Khách</th><th>Công ty / MST</th><th>Địa chỉ</th><th class="num">Số đơn</th><th>Tham gia</th>{canEdit && <th></th>}</tr></thead>
        <tbody>
          {rows.length === 0 && <tr><td colspan={canEdit ? 6 : 5} class="muted">{q || Object.keys(active).length > 0 ? 'Không tìm thấy khách hàng phù hợp.' : 'Chưa có khách hàng.'}</td></tr>}
          {rows.map((a) => {
            const editing = a.id === editId;
            const saved: Record<string, string> = { company_name: a.company_name ?? '', tax_code: a.tax_code ?? '', address: a.address ?? '' };
            const title = a.name || a.email;
            return (
              <tr>
                <td class="c-who"><strong>{title}</strong>{title !== a.email && <span class="muted c-mail">{a.email}</span>}</td>
                <td class="c-info c-company">{a.company_name}{a.tax_code && <div class="muted">MST {a.tax_code}</div>}</td>
                <td class="c-info c-contact">{a.address && <p class="muted c-addr">{a.address}</p>}</td>
                <td class="c-orders num">{a.orders}<span class="m-only"> đơn</span></td>
                <td class="c-date"><span class="m-only">Tham gia </span>{fmtDay(a.created_at)}</td>
                {canEdit && (
                  <td class="c-act">
                    <button type="button" class="btn sm" data-dialog={`customer-${a.id}`} aria-label={`Sửa ${a.name || a.email}`}>Sửa</button>
                    <dialog id={`customer-${a.id}`} class="ad-dialog" aria-label={`Sửa ${a.name || a.email}`} open={editing}>
                      <div class="ad-dialog-head"><h2>{a.name || a.email}</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
                      {editing && <FlashMsg f={flash} />}
                      <form method="post" action={`/quan-tri/khach-hang/${a.id}`} class="stack customer-form">{csrf}
                        <CustomerFields v={(k) => (editing ? typed(k) : saved[k] ?? '')} />
                        <div class="ad-dialog-foot"><button class="btn primary">Lưu</button></div>
                      </form>
                      <form method="post" action={`/quan-tri/khach-hang/${a.id}/thanh-dai-ly`} class="switch-type" data-confirm={`Chuyển ${title} thành đại lý? Khách sẽ thấy giá đại lý khi đăng nhập.`}>{csrf}<button class="btn">Chuyển thành đại lý</button></form>
                    </dialog>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table></div>
      <Pager base="/quan-tri/khach-hang" q={q} extra={active} page={page} pages={pages} />
    </AdminLayout>
  );
}

export function GroupsPage({ staff, rows, flash }: { staff: Staff; rows: GroupRow[]; flash?: Flash }) {
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const canEdit = can(staff, 'customers.write');
  const form = (g?: GroupRow) => (
    <form method="post" action={g ? `/quan-tri/nhom-khach/${g.id}` : '/quan-tri/nhom-khach'} class="st-fields">{csrf}
      <label>Tên nhóm<input name="name" value={g?.name ?? ''} required minlength={2} maxlength={60} /></label>
      <label>Chiết khấu (%) trên giá đang áp dụng<input name="discount_percent" type="number" min="0" max="50" value={String(g?.discount_percent ?? 0)} /></label>
      <label>Số ngày công nợ (0 = không cho ghi nợ)<input name="debt_days" type="number" min="0" max="365" value={String(g?.debt_days ?? 0)} /></label>
      <label>Cách tính công nợ<select name="debt_mode"><option value="per_order" selected={g?.debt_mode !== 'monthly'}>Theo từng đơn: hạn = ngày giao + số ngày</option><option value="monthly" selected={g?.debt_mode === 'monthly'}>Theo tháng: chốt cuối tháng, hạn = ngày chốt + số ngày</option></select></label>
      <label>Hạn mức công nợ (đ, 0 = không giới hạn)<input name="credit_limit" data-money inputmode="numeric" value={String(g?.credit_limit ?? 0)} /></label>
      <label>Miễn phí ship từ (đ, để trống = theo cài đặt chung)<input name="free_ship_threshold" data-money inputmode="numeric" value={g?.free_ship_threshold == null ? '' : String(g.free_ship_threshold)} /></label>
      <label>Hạng: doanh số 12 tháng tối thiểu để đạt nhóm này (đ, để trống = không xét hạng)<input name="rank_min_sales" data-money inputmode="numeric" value={g?.rank_min_sales == null ? '' : String(g.rank_min_sales)} /></label>
      <label>Ghi chú<input name="note" value={g?.note ?? ''} maxlength={300} /></label>
      <label class="radio"><input type="checkbox" name="is_active" checked={g ? !!g.is_active : true} /> Đang hoạt động</label>
      <div class="right wide"><button class="btn primary">{g ? 'Lưu nhóm' : 'Tạo nhóm'}</button></div>
    </form>
  );
  return (
    <AdminLayout title="Nhóm khách" staff={staff} nav="groups">
      <h1>Nhóm khách hàng</h1>
      <FlashMsg f={flash} />
      <p class="muted">Khách trong nhóm được hưởng chiết khấu, công nợ và ưu đãi của nhóm trong khoảng ngày được gán (tính theo giờ Việt Nam, gồm cả ngày bắt đầu và ngày kết thúc). Điều khoản được chốt vào từng đơn lúc đặt hàng.</p>
      {canEdit && <details class="ad-card fold" open={rows.length === 0 || !!flash?.err}><summary><h2>Tạo nhóm mới</h2></summary>{form()}</details>}
      <div class="st-cards">
        {rows.map((g) => (
          <section class="ad-card">
            <h2>{g.name} <small>({g.members} khách{g.is_active ? '' : ', đã tắt'})</small></h2>
            <p class="muted">Chiết khấu {g.discount_percent}% · {g.debt_days ? `Công nợ ${g.debt_days} ngày, ${g.debt_mode === 'monthly' ? 'chốt cuối tháng' : 'theo từng đơn'}` : 'Không ghi nợ'} · {g.credit_limit ? `Hạn mức ${formatVnd(g.credit_limit)}` : 'Không giới hạn hạn mức'}{g.free_ship_threshold != null ? ` · Miễn ship từ ${formatVnd(g.free_ship_threshold)}` : ''}{g.rank_min_sales != null ? ` · Đạt hạng từ doanh số ${formatVnd(g.rank_min_sales)}/12 tháng` : ''}</p>
            {canEdit && <details class="st-more"><summary>Sửa nhóm</summary>{form(g)}</details>}
          </section>
        ))}
      </div>
    </AdminLayout>
  );
}

type DebtRow = { id: string; email: string; name: string | null; company_name: string | null; owed: number; overdue: number; nextDue: number | null; overdueSince: number | null };
const daysPast = (due: number) => Math.max(1, Math.ceil((Date.now() - due) / 86_400_000));

export function DebtsPage({ staff, rows, pending, q, overdueOnly }: { staff: Staff; rows: DebtRow[]; pending: { orders: number; total: number }; q?: string; overdueOnly?: boolean }) {
  const total = rows.reduce((s, r) => s + r.owed, 0); const over = rows.reduce((s, r) => s + r.overdue, 0);
  const late = rows.filter((r) => r.overdue > 0).length;
  const needle = q?.toLocaleLowerCase('vi');
  const shown = rows.filter((r) => (!overdueOnly || r.overdue > 0) && (!needle || [r.company_name, r.name, r.email].some((x) => x?.toLocaleLowerCase('vi').includes(needle))));
  const href = (onlyLate: boolean) => { const u = new URLSearchParams({ ...(onlyLate ? { loc: 'qua-han' } : {}), ...(q ? { q } : {}) }).toString(); return `/quan-tri/cong-no${u ? '?' + u : ''}`; };
  return (
    <AdminLayout title="Công nợ" staff={staff} nav="debts">
      <h1>Công nợ khách hàng</h1>
      <div class="kpis two">
        <div class="kpi"><span>Phải thu</span><strong>{formatVnd(total)}</strong><small>{rows.length} khách đang nợ</small></div>
        <div class={over ? 'kpi bad' : 'kpi'}><span>Quá hạn</span><strong>{formatVnd(over)}</strong><small>{late ? `${late} khách cần nhắc` : 'Không có khoản trễ'}</small></div>
      </div>
      {pending.orders > 0 && <p class="muted">Còn {pending.orders} đơn ghi nợ chưa giao ({formatVnd(pending.total)}), giao xong mới tính vào công nợ.</p>}
      {rows.length > 0 ? (
        <>
          <form class="ad-search" method="get">
            {overdueOnly && <input type="hidden" name="loc" value="qua-han" />}
            <input name="q" value={q ?? ''} placeholder="Tìm tên, công ty, email" />
            <button class="btn">Tìm</button>
          </form>
          <div class="tabs">
            <a href={href(false)} class={overdueOnly ? '' : 'on'}>Tất cả ({rows.length})</a>
            <a href={href(true)} class={overdueOnly ? 'on' : ''}>Quá hạn ({late})</a>
          </div>
          {shown.length === 0 && <p class="ad-card muted">Không có khách phù hợp.</p>}
          <div class="debt-list">
            {shown.map((r) => (
              <a class={r.overdue ? 'debt late' : 'debt'} href={`/quan-tri/cong-no/${r.id}`}>
                <span class="who-name"><strong>{r.company_name || r.name || r.email}</strong><span class="muted">{r.email}</span></span>
                <span class="money"><strong>{formatVnd(r.owed)}</strong>
                  {r.overdue > 0
                    ? <span class="st st-cancelled">Trễ {daysPast(r.overdueSince!)} ngày</span>
                    : r.nextDue ? <span class="st">Hạn {fmtDay(r.nextDue)}</span> : null}
                </span>
                {r.overdue > 0 && r.overdue < r.owed && <span class="err note">Trong đó quá hạn {formatVnd(r.overdue)}</span>}
              </a>
            ))}
          </div>
        </>
      ) : (
        <section class="ad-card">
          <h2>Chưa có khách nào đang nợ</h2>
          <p>Công nợ tự xuất hiện ở đây khi:</p>
          <ol>
            <li>Đại lý được gán vào nhóm khách có số ngày công nợ lớn hơn 0.</li>
            <li>Đơn của đại lý được đặt theo hình thức ghi nợ.</li>
            <li>Đơn đã giao thành công.</li>
          </ol>
          {can(staff, 'customers.read') && <p class="actions"><a class="btn primary" href="/quan-tri/nhom-khach">Xem nhóm khách</a><a class="btn" href="/quan-tri/dai-ly">Xem đại lý</a></p>}
        </section>
      )}
    </AdminLayout>
  );
}

export function DebtDetailPage({ staff, d, flash, prefill, payForm }: { staff: Staff; d: Awaited<ReturnType<typeof import('../data/groups').accountLedger>>; flash?: Flash; prefill?: 'all' | 'late'; payForm?: Record<string, unknown> }) {
  const write = can(staff, 'debts.write');
  const targets: PayTarget[] = [
    ...(d.ledger.owed > 0 ? [{ code: '', label: `Công nợ tổng, còn ${formatVnd(d.ledger.owed)}`, due: d.ledger.owed }] : []),
    ...d.ledger.lines.filter((l) => l.remaining > 0).map((l) => ({ code: l.code, label: `Đơn ${l.code}, còn ${formatVnd(l.remaining)}`, due: l.remaining })),
    ...d.waiting.filter((l) => l.remaining > 0).map((l) => ({ code: l.code, label: `Đơn ${l.code} (chưa giao), còn ${formatVnd(l.remaining)}`, due: l.remaining })),
  ];
  const canPay = write && targets.length > 0;
  const day = fmtDay;
  const { owed, overdue, lines } = d.ledger;
  const open = lines.filter((l) => l.remaining > 0); const settled = lines.filter((l) => l.remaining <= 0);
  const amount = prefill === 'all' ? owed : prefill === 'late' ? overdue : 0;
  const line = (l: Ledger['lines'][number]) => (
    <tr>
      <td><OrderCode staff={staff} code={l.code} /> {l.overdue ? <span class="st st-cancelled">Trễ {daysPast(l.due)} ngày</span> : l.remaining <= 0 ? <span class="st st-delivered">Đã trả đủ</span> : null}</td>
      <td data-l="Ngày giao">{day(l.delivered_at)}{l.statement ? ` · kỳ ${l.statement}` : ''}</td>
      <td data-l="Hạn trả">{day(l.due)}</td>
      <td class="num" data-l="Giá trị">{formatVnd(l.total)}</td>
      <td class="num" data-l="Đã trả">{formatVnd(l.paid)}</td>
      <td class="num" data-l="Còn nợ"><strong>{formatVnd(l.remaining)}</strong></td>
      <td data-l="Hóa đơn"><InvoiceNo staff={staff} o={l} ve={`cong-no/${d.account.id}`} /></td>
    </tr>
  );
  const table = (rows: Ledger['lines']) => (
    <div class="table-wrap cards"><table>
      <thead><tr><th>Đơn</th><th>Ngày giao</th><th>Hạn trả</th><th class="num">Giá trị</th><th class="num">Đã trả</th><th class="num">Còn nợ</th><th>Số hóa đơn</th></tr></thead>
      <tbody>{rows.map(line)}</tbody>
    </table></div>
  );
  return (
    <AdminLayout title="Công nợ khách" staff={staff} nav="debts">
      <p><a href="/quan-tri/cong-no">← Công nợ</a></p>
      <h1>{d.account.company_name || d.account.name || d.account.email}</h1>
      <p class="muted">{d.account.email}</p>
      {!(payForm && canPay) && <FlashMsg f={flash} />}
      <div class="kpis two">
        <div class="kpi"><span>Đang nợ</span><strong>{formatVnd(owed)}</strong><small>{d.committed > owed ? `Thêm ${formatVnd(d.committed - owed)} đơn chưa giao` : `${open.length} đơn chưa trả đủ`}</small></div>
        <div class={overdue ? 'kpi bad' : 'kpi'}><span>Quá hạn</span><strong>{formatVnd(overdue)}</strong><small>{overdue ? 'Cần nhắc thanh toán' : d.ledger.nextDue ? `Hạn gần nhất ${day(d.ledger.nextDue)}` : 'Không có khoản trễ'}</small></div>
      </div>
      {d.ledger.credit > 0 && <p>Trả dư <strong>{formatVnd(d.ledger.credit)}</strong>, tự trừ vào đơn sau.</p>}
      {canPay && (
        <div class="right">
          {owed > 0 && <a class="btn" href={`/quan-tri/cong-no/${d.account.id}?thu=all`}>Trả hết {formatVnd(owed)}</a>}
          {overdue > 0 && overdue < owed && <a class="btn" href={`/quan-tri/cong-no/${d.account.id}?thu=late`}>Trả phần trễ {formatVnd(overdue)}</a>}
          <button type="button" class="btn primary" data-dialog="pay">Ghi nhận thanh toán</button>
        </div>
      )}
      {canPay && (
        <PayDialog id="pay" action={`/quan-tri/cong-no/${d.account.id}/thanh-toan`} csrf={staff.csrf} due={targets[0]!.due} methods={DEBT_METHODS} targets={targets} form={payForm} err={flash?.err} prefill={amount || undefined} open={amount > 0}>
          <p class="muted">Chọn Công nợ tổng thì tiền trừ dần vào đơn đến hạn trước. Chọn một đơn thì chỉ trừ vào đơn đó.</p>
        </PayDialog>
      )}
      <h2>Đơn còn nợ ({open.length})</h2>
      {open.length === 0 ? <p class="ad-card muted">Không còn đơn nào đang nợ.</p> : table(open)}
      {settled.length > 0 && <details class="ad-card"><summary>Đơn đã trả đủ ({settled.length})</summary>{table(settled)}</details>}
      <section class="ad-card">
        <h2>Lịch sử thanh toán</h2>
        {d.payments.length === 0 && <p class="muted">Chưa có thanh toán.</p>}
        <PayList csrf={staff.csrf} rows={d.payments.map((p) => ({
          id: p.id, label: METHOD_LABEL[p.method] ?? p.method, target: p.order_code ? `Đơn ${p.order_code}` : 'Công nợ tổng', amount: p.amount, when: day(p.paid_at), staff: p.staff_name, reference: p.reference, note: p.note, receipt: !!p.has_receipt, voided: !!p.voided_at,
          voidAction: write ? `/quan-tri/cong-no/${d.account.id}/thanh-toan/${p.id}/huy` : undefined,
        }))} />
      </section>
    </AdminLayout>
  );
}

/** Số hóa đơn VAT của đơn, kèm nút mở pop up nhập hoặc sửa. `ve` là trang quay lại sau khi lưu. */
const InvoiceNo = ({ staff, o, ve }: { staff: Staff; o: { code: string; invoice_no?: string | null; invoice_date?: number | null }; ve?: string }) => {
  const id = `invoice-${o.code}`;
  return (
    <span class="invoice-no">
      {o.invoice_no ? <span><strong>{o.invoice_no}</strong>{o.invoice_date && <span class="muted"> · {fmtDay(o.invoice_date)}</span>}</span> : <span class="muted">Chưa có</span>}
      {can(staff, INVOICE_EDIT) && (
        <>
          <button type="button" class="btn sm" data-dialog={id} aria-label={`${o.invoice_no ? 'Sửa' : 'Nhập'} số hóa đơn của đơn ${o.code}`}>{o.invoice_no ? 'Sửa' : '+ Nhập'}</button>
          <dialog id={id} class="ad-dialog" aria-label={`Số hóa đơn của đơn ${o.code}`}>
            <div class="ad-dialog-head"><h2>Hóa đơn của đơn {o.code}</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
            <form method="post" action={`/quan-tri/don-hang/${o.code}/hoa-don`} class="stack customer-form">
              <input type="hidden" name="_csrf" value={staff.csrf} />{ve && <input type="hidden" name="ve" value={ve} />}
              <label>Số hóa đơn<input name="invoice_no" value={o.invoice_no ?? ''} maxlength={40} placeholder="Ví dụ: 1C26TQP-00000123" autocomplete="off" /></label>
              <label>Ngày hóa đơn (để trống = hôm nay)<input type="date" name="invoice_date" value={o.invoice_date ? vnDay(o.invoice_date) : ''} max={vnDay(Date.now())} /></label>
              {o.invoice_no && <p class="muted">Xoá trắng số hóa đơn rồi lưu nếu nhập nhầm đơn.</p>}
              <div class="ad-dialog-foot"><button class="btn primary">Lưu</button></div>
            </form>
          </dialog>
        </>
      )}
    </span>
  );
};

/** Ô chọn nhóm và thời hạn, dùng chung cho pop up thêm đại lý và đổi nhóm. */
const DealerGroupFields = ({ v, groups }: { v: (k: string) => string; groups: GroupRow[] }) => (
  <>
    <label>Nhóm khách<select name="group_id"><option value="">Không thuộc nhóm</option>{groups.filter((g) => g.is_active || g.id === v('group_id')).map((g) => <option value={g.id} selected={g.id === v('group_id')}>{g.name}</option>)}</select></label>
    <div class="two">
      <label>Vào nhóm từ<input type="date" name="starts_on" value={v('starts_on')} /></label>
      <label>Đến ngày<input type="date" name="ends_on" value={v('ends_on')} /></label>
    </div>
    <p class="muted">Để trống ngày kết thúc nếu không giới hạn.</p>
  </>
);

/** `form` là dữ liệu vừa gửi bị lỗi: mở lại đúng pop up (thêm mới, hoặc sửa hồ sơ của `editId`) và giữ nguyên chữ đã nhập. */
export function DealersPage({ staff, rows, shown, groups, q, filter, flash, form, editId }: { staff: Staff; rows: DealerRow[]; shown: DealerRow[]; groups: GroupRow[]; q?: string; filter: DealerFilter; flash?: Flash; form?: Record<string, unknown>; editId?: string }) {
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const canEdit = can(staff, 'customers.write');
  const typed = (k: string) => (typeof form?.[k] === 'string' ? form[k] : '');
  const newOpen = !!form && !editId;
  const inDialog = newOpen || (!!form && rows.some((r) => r.id === editId));
  const total = rows.reduce((s, r) => s + r.sales, 0);
  const buying = rows.filter((r) => r.orders > 0).length;
  const active = activeParams({ don: filter.orders, 'tham-gia': filter.joined, nhom: filter.group, han: filter.term });
  return (
    <AdminLayout title="Đại lý" staff={staff} nav="dealers">
      <div class="ad-head"><h1>Đại lý</h1>{canEdit && <button type="button" class="btn primary" data-dialog="dealer-new">+ Thêm đại lý</button>}</div>
      {!inDialog && <FlashMsg f={flash} />}
      {canEdit && (
        <dialog id="dealer-new" class="ad-dialog" aria-labelledby="dealer-new-title" open={newOpen}>
          <div class="ad-dialog-head"><h2 id="dealer-new-title">Thêm đại lý</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
          {newOpen && <FlashMsg f={flash} />}
          <form method="post" action="/quan-tri/dai-ly" class="stack customer-form">{csrf}
            <label>Email đăng nhập<input name="email" type="email" value={typed('email')} required placeholder="daily@congty.vn" maxlength={255} autocomplete="off" /></label>
            <label>Tên công ty / cửa hàng<input name="company_name" value={typed('company_name')} maxlength={200} autocomplete="off" /></label>
            <div class="two">
              <label>Người liên hệ<input name="contact_name" value={typed('contact_name')} maxlength={120} autocomplete="off" /></label>
              <label>Số điện thoại<input name="contact_phone" type="tel" value={typed('contact_phone')} maxlength={20} autocomplete="off" /></label>
            </div>
            <label>Địa chỉ<input name="address" value={typed('address')} maxlength={300} autocomplete="off" /></label>
            <label>Mã số thuế (không bắt buộc)<input name="tax_code" value={typed('tax_code')} inputmode="numeric" placeholder="10 hoặc 13 chữ số" maxlength={20} /></label>
            <DealerGroupFields v={typed} groups={groups} />
            <div class="ad-dialog-foot"><button class="btn primary">Tạo đại lý</button></div>
          </form>
        </dialog>
      )}
      <div class="kpis two">
        <div class="kpi"><span>Đại lý</span><strong>{rows.length}</strong><small>{buying} có đơn trong 12 tháng</small></div>
        <div class="kpi"><span>Doanh số 12 tháng</span><strong>{formatVnd(total)}</strong><small>Đơn đã giao, chưa gồm phí ship</small></div>
      </div>
      {rows.length > 0 && (
        <form method="get" action="/quan-tri/dai-ly" class="customer-filter" data-autosubmit>
          <div class="ad-search"><input name="q" type="search" value={q ?? ''} placeholder="Tìm tên, công ty, SĐT, email" aria-label="Tìm đại lý" /><button class="btn">Tìm</button></div>
          <div class="filters">
            <FilterSelect name="don" label="Đơn hàng" value={filter.orders} options={ORDER_FILTER} />
            <FilterSelect name="tham-gia" label="Tham gia" value={filter.joined} options={JOINED_FILTER} />
            <FilterSelect name="nhom" label="Nhóm" value={filter.group} options={[['none', 'Chưa có nhóm'], ...groups.map((g): [string, string] => [g.id, g.name])]} />
            <FilterSelect name="han" label="Hạn nhóm" value={filter.term} options={[['con', 'Còn hạn'], ['sap', 'Hết hạn trong 30 ngày'], ['het', 'Đã hết hạn']]} />
            {Object.keys(active).length > 0 && <a href={q ? `/quan-tri/dai-ly?q=${encodeURIComponent(q)}` : '/quan-tri/dai-ly'}>Xoá bộ lọc</a>}
          </div>
        </form>
      )}
      {shown.length === 0 && <p class="ad-card muted">{rows.length ? 'Không tìm thấy đại lý phù hợp.' : canEdit ? 'Chưa có đại lý. Bấm "+ Thêm đại lý" để tạo.' : 'Chưa có đại lý.'}</p>}
      <div class="dealer-list">
        {shown.map((r) => {
          const title = r.company_name || r.name || r.email;
          const editing = !!form && r.id === editId;
          const person = r.contact_name || (title !== r.name ? r.name : null);
          const saved: Record<string, string> = { company_name: r.company_name ?? '', contact_name: r.contact_name ?? '', contact_phone: r.contact_phone ?? '', address: r.address ?? '', tax_code: r.tax_code ?? '', group_id: r.group_id ?? '', starts_on: r.group_starts_at ? vnDay(r.group_starts_at) : '', ends_on: r.group_ends_at ? vnDay(r.group_ends_at) : '' };
          const { current, next, missing } = r.rank;
          return (
            <article class="dealer">
              <div class="who-name"><strong>{title}</strong>{title !== r.email && <span class="muted">{r.email}</span>}</div>
              <div class="money"><strong>{formatVnd(r.sales)}</strong><span class="muted">{r.orders} đơn</span></div>
              <div class="note"><span class={r.group_name ? 'st st-confirmed' : 'st'}>{r.group_name ?? 'Chưa có nhóm'}</span>{r.group_name && r.group_ends_at && <span class="muted"> đến {fmtDay(r.group_ends_at)}</span>}</div>
              {(person || r.contact_phone || r.address || r.tax_code) && (
                <div class="note contact">
                  {(person || r.contact_phone) && <p class="c-person">{person && <span>{person}</span>}{r.contact_phone && <a class="c-call" href={`tel:${r.contact_phone}`} aria-label={`Gọi ${person || title}: ${r.contact_phone}`}>📞 {r.contact_phone}</a>}</p>}
                  {r.address && <p class="muted">{r.address}</p>}
                  {r.tax_code && <p class="muted">MST {r.tax_code}</p>}
                </div>
              )}
              {(current || next) && (
                <div class="note">
                  Hạng đạt được: <strong>{current?.name ?? 'chưa có'}</strong>
                  {next ? <><progress max={r.sales + missing} value={r.sales} aria-label={`Tiến độ lên ${next.name}`} /><span class="muted">Còn {formatVnd(missing)} để lên {next.name}</span></> : <span class="muted"> (cao nhất)</span>}
                </div>
              )}
              <div class="acts">
                {canEdit && r.suggest && <form method="post" action={`/quan-tri/dai-ly/${r.id}/ap-dung-hang`}>{csrf}<input type="hidden" name="group_id" value={r.suggest.id} /><button class="btn primary">Áp dụng hạng {r.suggest.name}</button></form>}
                {canEdit && <button type="button" class="btn" data-dialog={`dealer-${r.id}`}>Sửa hồ sơ</button>}
                {can(staff, 'debts.read') && <a class="btn" href={`/quan-tri/cong-no/${r.id}`}>Công nợ</a>}
                <a class="btn" href={`/quan-tri/dai-ly/${r.id}`}>Chi tiết</a>
              </div>
              {canEdit && (
                <dialog id={`dealer-${r.id}`} class="ad-dialog" aria-label={`Sửa hồ sơ ${title}`} open={editing}>
                  <div class="ad-dialog-head"><h2>{title}</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
                  {editing && <FlashMsg f={flash} />}
                  <form method="post" action={`/quan-tri/dai-ly/${r.id}`} class="stack customer-form">{csrf}
                    <label>Tên công ty / cửa hàng<input name="company_name" value={editing ? typed('company_name') : saved.company_name} maxlength={200} autocomplete="off" /></label>
                    <DealerContactFields v={(k) => (editing ? typed(k) : saved[k] ?? '')} />
                    <AddressField v={(k) => (editing ? typed(k) : saved[k] ?? '')} />
                    <label>Mã số thuế (không bắt buộc)<input name="tax_code" value={editing ? typed('tax_code') : saved.tax_code} inputmode="numeric" placeholder="10 hoặc 13 chữ số" maxlength={20} /></label>
                    <DealerGroupFields v={(k) => (editing ? typed(k) : saved[k] ?? '')} groups={groups} />
                    <div class="ad-dialog-foot"><button class="btn primary">Lưu</button></div>
                  </form>
                  <form method="post" action={`/quan-tri/dai-ly/${r.id}/thanh-khach-le`} class="switch-type" data-confirm={`Chuyển ${title} về khách lẻ? Đại lý sẽ mất nhóm và giá đại lý.`}>{csrf}<button class="btn">Chuyển về khách lẻ</button></form>
                </dialog>
              )}
            </article>
          );
        })}
      </div>
    </AdminLayout>
  );
}

export function DealerDetailPage({ staff, d, flash }: { staff: Staff; d: { acc: { id: string; email: string; name: string | null; company_name: string | null; tax_code: string | null; contact_name: string | null; contact_phone: string | null; address: string | null; group_name: string | null; group_starts_at: number | null; group_ends_at: number | null }; sales: number; orders: number; byMonth: { month: string; sales: number; orders: number }[]; rank: RankResult; orders_list: { code: string; status: string; total: number; on_credit: number; created_at: number; invoice_no: string | null; invoice_date: number | null }[]; debt: { owed: number; overdue: number } }; flash?: Flash }) {
  return (
    <AdminLayout title="Chi tiết đại lý" staff={staff} nav="dealers">
      <p><a href="/quan-tri/dai-ly">← Đại lý</a></p>
      {can(staff, 'customers.write') && <p class="right"><a class="btn" href={`/quan-tri/dai-ly?q=${encodeURIComponent(d.acc.email)}`}>Sửa hồ sơ</a></p>}
      <h1>{d.acc.company_name || d.acc.name || d.acc.email}</h1>
      <FlashMsg f={flash} />
      <p>{d.acc.email}{d.acc.tax_code ? ` · MST ${d.acc.tax_code}` : ''} · Nhóm: <strong>{d.acc.group_name ?? 'chưa có'}</strong>{d.acc.group_starts_at ? ` (từ ${vnDay(d.acc.group_starts_at)}${d.acc.group_ends_at ? ` đến ${vnDay(d.acc.group_ends_at)}` : ', không giới hạn'})` : ''}</p>
      {(d.acc.contact_name || d.acc.contact_phone) && <p>Người liên hệ: {d.acc.contact_name}{d.acc.contact_name && d.acc.contact_phone && ' · '}{d.acc.contact_phone && <a href={`tel:${d.acc.contact_phone}`}>{d.acc.contact_phone}</a>}</p>}
      {d.acc.address && <p>Địa chỉ: {d.acc.address}</p>}
      <p>Doanh số 12 tháng: <strong>{formatVnd(d.sales)}</strong> ({d.orders} đơn) · Hạng đạt được: <strong>{d.rank.current?.name ?? '—'}</strong>{d.rank.next ? ` · Còn thiếu ${formatVnd(d.rank.missing)} để lên ${d.rank.next.name}` : ''}{can(staff, 'debts.read') && <> · Đang nợ <strong>{formatVnd(d.debt.owed)}</strong>{d.debt.overdue ? <> (quá hạn <strong class="err">{formatVnd(d.debt.overdue)}</strong>)</> : ''} · <a href={`/quan-tri/cong-no/${d.acc.id}`}>Xem công nợ</a></>}</p>
      <h2>Doanh số theo tháng</h2>
      <div class="table-wrap fit"><table>
        <thead><tr><th>Tháng</th><th class="num">Số đơn</th><th class="num">Doanh số</th></tr></thead>
        <tbody>{d.byMonth.length === 0 && <tr><td colspan={3} class="muted">Chưa có đơn đã giao.</td></tr>}{d.byMonth.map((m) => <tr><td>{m.month}</td><td class="num">{m.orders}</td><td class="num">{formatVnd(m.sales)}</td></tr>)}</tbody>
      </table></div>
      <h2>Đơn hàng gần đây</h2>
      <div class="table-wrap cards"><table>
        <thead><tr><th>Mã đơn</th><th>Thời gian</th><th>Trạng thái</th><th class="num">Tổng tiền</th><th>Số hóa đơn</th></tr></thead>
        <tbody>
          {d.orders_list.length === 0 && <tr><td colspan={5} class="muted">Chưa có đơn.</td></tr>}
          {d.orders_list.map((o) => (
            <tr>
              <td><OrderCode staff={staff} code={o.code} />{o.on_credit ? ' (công nợ)' : ''}</td>
              <td data-l="Thời gian">{fmtTime(o.created_at)}</td>
              <td data-l="Trạng thái"><span class={`st st-${o.status}`}>{ORDER_STATUS_LABEL[o.status as keyof typeof ORDER_STATUS_LABEL] ?? o.status}</span></td>
              <td class="num" data-l="Tổng tiền">{formatVnd(o.total)}</td>
              <td data-l="Hóa đơn"><InvoiceNo staff={staff} o={o} ve={`dai-ly/${d.acc.id}`} /></td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </AdminLayout>
  );
}

const pct = (now: number, before: number) => (before > 0 ? `${now >= before ? '+' : '−'}${Math.round((Math.abs(now - before) / before) * 100)}%` : now > 0 ? 'mới' : '—');

const Kpi = ({ label, icon, value, note, hot, bad }: { label: string; icon: AdminIcon; value: string; note: string; hot?: boolean; bad?: boolean }) => (
  <div class={hot ? 'kpi hot' : 'kpi'}>
    <span>{label}<Ic name={icon} size={16} /></span>
    <strong class={value.length > 11 ? 'long' : ''}>{value}</strong>
    <small class={bad ? 'err' : ''}>{note}</small>
  </div>
);
const Empty = ({ icon, text }: { icon: AdminIcon; text: string }) => <p class="empty"><Ic name={icon} />{text}</p>;

export function DashboardPage({ staff, d }: { staff: Staff; d: Dashboard }) {
  const todo = d.todo;
  /** `icon` là việc cửa hàng phải làm: có việc thì lên hàng nổi bật. Không có `icon` chỉ là số để theo dõi. */
  interface Todo { label: string; n: number; href: string; icon?: AdminIcon }
  const items: Todo[] = todo ? [
    ...(can(staff, 'orders.read') ? [
      { label: 'Chờ xác nhận', n: todo.pendingConfirm, href: '/quan-tri/don-hang?status=pending_confirm', icon: 'clock' },
      { label: 'Cần đóng gói', n: todo.packing, href: '/quan-tri/don-hang?status=confirmed,packing', icon: 'box' },
      { label: 'Yêu cầu đặt trước', n: todo.preorders, href: '/quan-tri/dat-truoc', icon: 'bag' },
      { label: 'Mới đặt', n: todo.pendingPayment, href: '/quan-tri/don-hang?status=pending_payment' },
      { label: 'Đang giao', n: todo.inTransit, href: '/quan-tri/don-hang?status=handed_over,shipping' },
      { label: 'Đang hoàn hàng', n: todo.returning, href: '/quan-tri/don-hang?status=returning' },
    ] satisfies Todo[] : []),
    ...(can(staff, REFUND_VIEW) ? [{ label: 'Yêu cầu hoàn tiền', n: todo.refunds, href: '/quan-tri/hoan-tien', icon: 'back' } satisfies Todo] : []),
    ...(can(staff, 'warranty.read') ? [
      { label: 'Kích hoạt bảo hành chờ duyệt', n: todo.activations, href: '/quan-tri/bao-hanh/cho-duyet', icon: 'shield' },
      { label: 'Yêu cầu bảo hành', n: todo.claims, href: '/quan-tri/bao-hanh/yeu-cau', icon: 'shield' },
    ] satisfies Todo[] : []),
    ...(can(staff, 'inventory.read') ? [{ label: 'Sắp hết hàng', n: todo.lowStock, href: '/quan-tri/ton-kho?loc=can-nhap' } satisfies Todo] : []),
  ] : [];
  const hot = items.filter((i) => i.icon && i.n > 0);
  const rest = items.filter((i) => !hot.includes(i));
  const days = d.sales?.days ?? [];
  const total = days.reduce((n, x) => n + x.revenue, 0);
  const max = Math.max(1, ...days.map((x) => x.revenue));
  const newOrders = d.orders && <Kpi label="Đơn mới hôm nay" icon="bag" value={String(d.orders.today)} note={`Tháng này ${d.orders.month} đơn`} hot={d.orders.today > 0} />;
  return (
    <AdminLayout title="Tổng quan" staff={staff} nav="home">
      <div class="dash">
        <header>
          <h1>Tổng quan</h1>
          <p>Theo dõi doanh thu, đơn hàng và các việc cần xử lý.</p>
        </header>
        {!d.todo && !d.sales && !d.debts && !d.dealers && <p class="muted">Tài khoản của bạn chưa được cấp quyền xem số liệu. Mở menu để vào phần việc của bạn.</p>}
        {(d.sales || d.orders || d.debts) && (
          <div class="kpis">
            {d.sales && <Kpi label="Doanh thu hôm nay" icon="chart" value={formatVnd(d.sales.today)} note={`Hôm qua ${formatVnd(d.sales.yesterday)} (${pct(d.sales.today, d.sales.yesterday)})`} />}
            {d.sales && <Kpi label="Doanh thu tháng này" icon="calendar" value={formatVnd(d.sales.month)} note={`Cùng kỳ tháng trước ${formatVnd(d.sales.lastMonthSamePeriod)} (${pct(d.sales.month, d.sales.lastMonthSamePeriod)})`} />}
            {d.sales && <Kpi label="Cả tháng trước" icon="chart" value={formatVnd(d.sales.lastMonth)} note="Tính theo ngày giao, không gồm ship" />}
            {newOrders}
            {d.debts && <Kpi label="Công nợ phải thu" icon="card" value={formatVnd(d.debts.owed)} bad={d.debts.overdue > 0} note={d.debts.overdue ? `Quá hạn ${formatVnd(d.debts.overdue)} (${d.debts.overdueCustomers} khách)` : `${d.debts.customers} khách đang nợ, chưa quá hạn`} />}
          </div>
        )}
        {items.length > 0 && (
          <section class="ad-card">
            <div class="dash-h"><h2>Việc cần xử lý</h2>{hot.length > 0 && <span class="pill">{hot.length} việc ưu tiên</span>}</div>
            {hot.length > 0 && <div class="todo-hot">{hot.map((i) => <a href={i.href}><i><Ic name={i.icon!} /></i><strong>{i.n}</strong><span>{i.label}</span><Ic name="arr" size={16} /></a>)}</div>}
            <div class="todo-rest">{rest.map((i) => <a href={i.href}><strong>{i.n}</strong><span>{i.label}</span></a>)}</div>
          </section>
        )}
        {(d.sales || d.orders) && (
          <div class={d.sales && d.orders ? 'dash-2 wide' : 'dash-2 one'}>
            {d.sales && (
              <section class="ad-card">
                <h2>Doanh thu 14 ngày gần nhất</h2>
                <p class="dash-sum"><strong>{formatVnd(total)}</strong><span>Theo ngày giao · Không gồm ship</span></p>
                <div class={total > 0 ? 'days' : 'days none'}>
                  {total === 0 && <p>Chưa ghi nhận doanh thu trong giai đoạn này.</p>}
                  <div>{days.map((x) => <div title={`${x.day}: ${formatVnd(x.revenue)} (${x.orders} đơn)`}>{total > 0 && <i style={`height:${Math.round((x.revenue / max) * 100)}%`}></i>}</div>)}</div>
                  <div class="axis">{days.map((x) => <span>{x.day.slice(8)}</span>)}</div>
                </div>
              </section>
            )}
            {d.orders && (
              <section class="ad-card">
                <div class="dash-h"><h2>Đơn mới nhất</h2>{can(staff, 'orders.read') && <a href="/quan-tri/don-hang">Xem tất cả đơn →</a>}</div>
                {d.orders.latest.length === 0 ? <Empty icon="doc" text="Chưa có đơn." /> : (
                  <>
                    <p class="dash-cols"><span>Mã đơn / Khách hàng</span><span>Giá trị / Trạng thái</span></p>
                    <ul>{d.orders.latest.map((o) => (
                      <li>
                        <div><a href={`/quan-tri/don-hang/${o.code}`}><b>{o.code}</b></a>{o.customer_type === 'dealer' && <em> · Đại lý</em>}<small>{o.customer_name} · {fmtTime(o.created_at)}</small></div>
                        <div><b>{formatVnd(o.total)}</b><span class={`st st-${o.status}`}>{ORDER_STATUS_LABEL[o.status as keyof typeof ORDER_STATUS_LABEL] ?? o.status}</span></div>
                      </li>
                    ))}</ul>
                  </>
                )}
              </section>
            )}
          </div>
        )}
        {(d.sales || d.dealers) && (
          <div class={d.sales && d.dealers ? 'dash-2' : 'dash-2 one'}>
            {d.sales && (
              <section class="ad-card">
                <h2>Bán chạy tháng này</h2>
                {d.sales.top.length === 0 ? <Empty icon="chart" text="Chưa có đơn đã giao trong tháng." /> : (
                  <ul>{d.sales.top.map((t) => <li><div>{t.name}<small>{t.sku} · {t.quantity} cái</small></div><div><b>{formatVnd(t.revenue)}</b></div></li>)}</ul>
                )}
              </section>
            )}
            {d.dealers && (
              <section class="ad-card">
                <div class="dash-h"><h2>Đại lý nổi bật (12 tháng)</h2><a href="/quan-tri/dai-ly">Xem tất cả đại lý →</a></div>
                {d.dealers.length === 0 ? <Empty icon="store" text="Chưa có doanh số đại lý." /> : (
                  <ul>{d.dealers.map((x) => <li><div><a href={`/quan-tri/dai-ly/${x.id}`}>{x.label}</a><small>{x.group ?? 'Chưa có nhóm'}</small></div><div><b>{formatVnd(x.sales)}</b></div></li>)}</ul>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </AdminLayout>
  );
}

export function RetailPage({ staff, r }: { staff: Staff; r: Retail }) {
  const max = Math.max(1, ...r.byDay.map((x) => x.revenue));
  const step = r.days > 30 ? 7 : r.days > 7 ? 2 : 1;
  const f = r.funnel;
  const pctOf = (n: number) => (f.created ? `${Math.round((n / f.created) * 100)}%` : '—');
  return (
    <AdminLayout title="Bán lẻ" staff={staff} nav="retail">
      <h1>Dashboard bán lẻ</h1>
      <div class="tabs">{[7, 30, 90].map((d) => <a href={`/quan-tri/ban-le?ngay=${d}`} class={r.days === d ? 'on' : ''}>{d} ngày</a>)}</div>
      <p class="muted">Chỉ tính khách lẻ (không gồm đại lý). Kỳ {vnDay(r.from)} đến {vnDay(r.to - 1)}, so với {r.days} ngày liền trước. Doanh thu là tiền hàng của đơn đã giao, không gồm phí ship.</p>
      <div class="kpis">
        <div class="kpi"><span>Doanh thu</span><strong>{formatVnd(r.cur.revenue)}</strong><small>Kỳ trước {formatVnd(r.prev.revenue)} ({pct(r.cur.revenue, r.prev.revenue)})</small></div>
        <div class="kpi"><span>Đơn đã giao</span><strong>{r.cur.orders}</strong><small>Kỳ trước {r.prev.orders} ({pct(r.cur.orders, r.prev.orders)})</small></div>
        <div class="kpi"><span>Giá trị đơn trung bình</span><strong>{formatVnd(r.cur.avgOrder)}</strong><small>Kỳ trước {formatVnd(r.prev.avgOrder)}</small></div>
        <div class="kpi"><span>Tỷ lệ huỷ</span><strong>{f.cancelRate}%</strong><small>{f.cancelled}/{f.created} đơn tạo trong kỳ</small></div>
        <div class="kpi"><span>Khách mới</span><strong>{r.customers.newCustomers}</strong><small>{r.customers.buyers} khách mua, {r.customers.repeat} khách mua từ 2 đơn</small></div>
      </div>
      <section class="ad-card">
        <h2>Doanh thu theo ngày</h2>
        <div class="bars">{r.byDay.map((x, i) => <div class="bar" title={`${x.day}: ${formatVnd(x.revenue)} (${x.orders} đơn)`}><i style={`height:${Math.round((x.revenue / max) * 100)}%`}></i><span>{i % step === 0 ? x.day.slice(8) : ''}</span></div>)}</div>
      </section>
      <div class="grid2">
        <section class="ad-card">
          <h2>Từ lúc đặt đến khi giao</h2>
          <div class="table-wrap"><table><tbody>
            <tr><td>Đơn đặt trong kỳ</td><td class="num">{f.created}</td><td class="num">100%</td></tr>
            <tr><td>Đã được xác nhận</td><td class="num">{f.confirmed}</td><td class="num">{pctOf(f.confirmed)}</td></tr>
            <tr><td>Đã giao thành công</td><td class="num">{f.delivered}</td><td class="num">{pctOf(f.delivered)}</td></tr>
            <tr><td>Bị huỷ</td><td class="num">{f.cancelled}</td><td class="num">{pctOf(f.cancelled)}</td></tr>
            <tr><td>Hoàn hàng</td><td class="num">{f.returned}</td><td class="num">{pctOf(f.returned)}</td></tr>
          </tbody></table></div>
        </section>
        <section class="ad-card">
          <h2>Theo hình thức thanh toán</h2>
          <div class="table-wrap"><table><tbody>{r.byPayment.length === 0 && <tr><td class="muted">Chưa có đơn đã giao.</td></tr>}{r.byPayment.map((p) => <tr><td>{PAY_LABEL[p.method] ?? p.method}</td><td class="num">{p.orders} đơn</td><td class="num">{formatVnd(p.revenue)}</td></tr>)}</tbody></table></div>
        </section>
        <section class="ad-card">
          <h2>Theo tỉnh thành</h2>
          <div class="table-wrap"><table><tbody>{r.byProvince.length === 0 && <tr><td class="muted">Chưa có đơn đã giao.</td></tr>}{r.byProvince.map((p) => <tr><td>{p.province}</td><td class="num">{p.orders} đơn</td><td class="num">{formatVnd(p.revenue)}</td></tr>)}</tbody></table></div>
        </section>
        <section class="ad-card">
          <h2>Mã giảm giá được dùng</h2>
          <div class="table-wrap"><table><tbody>{r.coupons.length === 0 && <tr><td class="muted">Không có đơn dùng mã trong kỳ.</td></tr>}{r.coupons.map((c) => <tr><td>{c.code}</td><td class="num">{c.uses} lượt</td><td class="num">giảm {formatVnd(c.discount)}</td></tr>)}</tbody></table></div>
        </section>
      </div>
      <section class="ad-card">
        <h2>Sản phẩm bán chạy</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>Mã</th><th>Sản phẩm</th><th class="num">Số lượng</th><th class="num">Doanh thu</th></tr></thead>
          <tbody>{r.top.length === 0 && <tr><td colspan={4} class="muted">Chưa có đơn đã giao trong kỳ.</td></tr>}{r.top.map((t) => <tr><td>{t.sku}</td><td>{t.name}</td><td class="num">{t.quantity}</td><td class="num">{formatVnd(t.revenue)}</td></tr>)}</tbody>
        </table></div>
      </section>
    </AdminLayout>
  );
}
