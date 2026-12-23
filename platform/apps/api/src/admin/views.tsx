import { SaleName } from './sales-assign-views';
import { ZaloButton } from './zalo';
import { mediaUrl } from '../web/format';
import { vnMonthStart } from '../data/dashboard';
import { Pager, paginate, PER_PAGE, splitName } from './pager';
import { Thumb } from './thumb';
import type { Child } from 'hono/jsx';
import { canRequestRefund } from '../data/refunds';
import { formatVnd, ORDER_STATUS_LABEL } from '@toyoko/shared';
import type { Staff } from './auth';
import { can } from './auth';
import { shortVnd } from './format';
import { Ic, type AdminIcon } from './icons';
import { PAY_STATE_LABEL, payStateOf } from '../data/pay-state';
import { avatarUrl } from '../data/staff-avatar';
import type { AdminCategory, AdminProduct } from '../data/admin-catalog';
import type { AccountFilter, AccountRow } from '../data/dealers';
import type { Dashboard } from '../data/dashboard';
import type { Retail } from '../data/retail';
import { DEALER_TABS, inTab, termOver, termSoon, type DealerFilter, type DealerRow, type DealerSale, type DealerTab, type RankResult } from '../data/dealer-stats';
import { vnDay, type GroupRow, type Ledger } from '../data/groups';
import type { ClaimRow, DealerOption, SkuOption, WarrantyRow } from '../data/admin-extra';
import type { WarrantyRequestRow } from '../data/warranty-requests';
import { imageKeys } from '../data/admin-extra';
import { INVOICE_EDIT, REFUND_VIEW } from './permissions';
import { METHOD_LABEL, PayDialog, PayList, type PayTarget } from './payment-views';
import { DEBT_METHODS } from '../data/receipts';

export const fmtTime = (ms: number | null | undefined) => (ms ? new Date(ms).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }) : '');
export const fmtDay = (ms: number) => new Date(ms).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
export const PAY_LABEL: Record<string, string> = { cod: 'COD', bank_transfer: 'Chuyển khoản', payos: 'PayOS', vnpay: 'VNPay', momo: 'MoMo' };
const PAYTX_LABEL: Record<string, string> = { pending: 'đang chờ', succeeded: 'thành công', failed: 'thất bại', cancelled: 'đã huỷ', expired: 'hết hạn' };

export const payState = (o: Parameters<typeof payStateOf>[0]) => PAY_STATE_LABEL[payStateOf(o)];
export const PayBadge = ({ o }: { o: Parameters<typeof payStateOf>[0] }) => <span class={`st pay-${payStateOf(o)}`}>{payState(o)}</span>;

/** Chuông thông báo: không có JS thì là liên kết tới trang Thông báo, có JS thì mở ô việc mới. */
const Bell = () => <a class="nf-bell" href="/quan-tri/thong-bao" data-notif aria-label="Thông báo" aria-expanded="false" aria-controls="nf-pop"><Ic name="bell" /><b data-notif-count hidden /></a>;

/** `parent` là trang danh sách chứa trang này, hiện ở giữa thanh đường dẫn. */
export function AdminLayout({ title, staff, nav, parent, children }: { title: string; staff?: Staff; nav?: NavKey; parent?: { path: string; title: string }; children: Child }) {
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
        <link rel="stylesheet" href="/assets/admin.css?v=44" />
        {nav && SETTINGS_KEYS.includes(nav) && <link rel="stylesheet" href="/assets/admin-settings.css?v=5" />}
        <script src="/assets/admin-menu.js?v=1"></script>
        <script src="/assets/pwa.js?v=2" defer></script>
        <script src="/assets/webp.js?v=1" defer></script>
        <script src="/assets/admin.js?v=28" defer></script>
        {(staff?.bonus || nav === 'my-sales') && <script src="/assets/admin-push.js?v=2" defer></script>}
      </head>
      <body>
        {staff ? (
          <div class="ad-shell">
            <input type="checkbox" id="ad-menu" class="ad-menu-toggle" aria-label="Mở menu" />
            <header class="ad-top">
              <label for="ad-menu" class="ad-burger" aria-label="Mở menu">☰</label>
              <strong>Quản trị Toyoko</strong>
              <Bell />
            </header>
            <label for="ad-menu" class="ad-scrim"></label>
            <aside class="ad-side">
              <a href="/quan-tri/tong-quan" class="ad-brand"><i aria-hidden="true">T</i><span>TOYOKO<small>Quản trị</small></span></a>
              <button type="button" class="ad-mini" data-mini aria-pressed="false" title="Thu gọn menu"><Ic name="chev" size={14} /><span>Thu gọn</span></button>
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
                <p><a href="/quan-tri/tong-quan">Quản trị Toyoko</a><Ic name="chev" size={13} />{parent && <><a href={parent.path}>{parent.title}</a><Ic name="chev" size={13} /></>}<b>{title}</b></p>
                <div class="ad-tools"><Bell /><span><Ic name="calendar" size={15} />{new Date().toLocaleDateString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh' })}</span></div>
              </div>
              <main class="ad-main">{children}</main>
            </div>
            <div id="nf-pop" class="nf-pop" role="dialog" aria-label="Thông báo mới" hidden />
          </div>
        ) : (
          <main class="ad-main">{children}</main>
        )}
      </body>
    </html>
  );
}

type NavKey = 'home' | 'account' | 'retail' | 'orders-retail' | 'orders-dealer' | 'preorders' | 'customers' | 'groups' | 'dealers' | 'sales' | 'bonus' | 'my-sales' | 'dealer-apps' | 'debts' | 'refunds' | 'products' | 'categories' | 'stock' | 'coupons' | 'warranty' | 'audit' | 'notify' | 'export' | 'report' | 'staff' | 'roles' | 'cfg-shipping' | 'cfg-payment';
const SETTINGS_KEYS: NavKey[] = ['account', 'categories', 'groups', 'notify', 'staff', 'roles', 'audit', 'cfg-shipping', 'cfg-payment'];
interface NavItem { key: NavKey; path: string; label: string; icon: AdminIcon; show: boolean }
/** Menu dọc, nhóm theo chức năng. Chỉ hiện mục nhân viên được phép; nhóm rỗng thì ẩn. */
interface NavGroup { title: string; items: NavItem[]; settings?: boolean }
function navGroups(staff: Staff): NavGroup[] {
  const owner = can(staff, '*');
  const groups: NavGroup[] = [
    { title: '', items: [
      { key: 'home', path: 'tong-quan', label: 'Tổng quan', icon: 'grid', show: true },
      { key: 'my-sales', path: 'doanh-thu-cua-toi', label: staff.bonus === 'sales' ? 'Doanh thu của tôi' : 'Thưởng của tôi', icon: 'chart', show: !!staff.bonus },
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
      { key: 'categories', path: 'danh-muc', label: 'Danh mục', icon: 'grid', show: can(staff, 'products.write') },
      { key: 'stock', path: 'ton-kho', label: 'Tồn kho', icon: 'stack', show: can(staff, 'inventory.read') },
    ] },
    { title: 'Khách lẻ', items: [
      { key: 'customers', path: 'khach-hang', label: 'Khách hàng', icon: 'person', show: can(staff, 'customers.read') },
      { key: 'warranty', path: 'bao-hanh', label: 'Bảo hành', icon: 'shield', show: can(staff, 'warranty.read') },
    ] },
    { title: 'Đại lý', items: [
      { key: 'dealers', path: 'dai-ly', label: 'Đại lý', icon: 'store', show: can(staff, 'customers.read') },
      { key: 'dealer-apps', path: 'dang-ky-dai-ly', label: 'Đăng ký đại lý', icon: 'doc', show: can(staff, 'customers.read') },
      { key: 'sales', path: 'phan-cong-sale', label: 'Phân công sale', icon: 'person', show: can(staff, 'customers.read') },
      { key: 'bonus', path: 'luong-thuong-sale', label: 'Lương thưởng', icon: 'card', show: can(staff, 'payroll.write') },
      { key: 'debts', path: 'cong-no', label: 'Công nợ', icon: 'card', show: can(staff, 'debts.read') },
    ] },
    { title: 'Báo cáo', items: [
      { key: 'report', path: 'bao-cao', label: 'Báo cáo', icon: 'chart', show: can(staff, 'reports.read') },
      { key: 'retail', path: 'ban-le', label: 'Bán lẻ', icon: 'bag', show: can(staff, 'reports.read') },
      { key: 'export', path: 'xuat-misa', label: 'Xuất MISA', icon: 'out', show: can(staff, 'exports.write') },
    ] },
    // Ít dùng: nằm trong menu tài khoản ở đáy, không lẫn với việc hằng ngày.
    { title: 'Cài đặt', settings: true, items: [
      { key: 'groups', path: 'nhom-khach', label: 'Nhóm khách', icon: 'person', show: can(staff, 'customers.read') },
      { key: 'cfg-shipping', path: 'cau-hinh-van-chuyen', label: 'Vận chuyển', icon: 'truck', show: owner },
      { key: 'cfg-payment', path: 'cau-hinh-thanh-toan', label: 'Thanh toán', icon: 'card', show: owner },
      { key: 'notify', path: 'thong-bao', label: 'Thông báo', icon: 'bell', show: owner },
      { key: 'staff', path: 'nhan-vien', label: 'Nhân viên', icon: 'person', show: owner },
      { key: 'roles', path: 'phan-quyen', label: 'Phân quyền', icon: 'lock', show: owner },
      { key: 'audit', path: 'nhat-ky', label: 'Nhật ký', icon: 'doc', show: can(staff, 'audit.read') },
    ] },
  ];
  return groups.map((g) => ({ ...g, items: g.items.filter((i) => i.show) })).filter((g) => g.items.length > 0);
}

const NavLink = ({ i, nav }: { i: NavItem; nav?: NavKey }) => <a href={`/quan-tri/${i.path}`} class={nav === i.key ? 'on' : ''} aria-current={nav === i.key ? 'page' : undefined} title={i.label}><Ic name={i.icon} /><span>{i.label}</span></a>;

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

/** Đầu trang dùng chung: tiêu đề và số lượng bên trái, các nút bên phải, câu mô tả ở dưới. `back` là nút quay về danh sách. */
export const PageHead = ({ title, count, countCls, sub, back, children }: { title: string; count?: string; countCls?: string; sub?: Child; back?: { path: string; title: string }; children?: Child }) => (
  <div class="ad-head">
    <h1>{title}{count && <> <small class={countCls}>{count}</small></>}</h1>
    {(back || children) && <div class="actions">{back && <a class="btn" href={back.path}>← {back.title}</a>}{children}</div>}
    {sub && <p class="sub">{sub}</p>}
  </div>
);
/** Ô tìm kiếm có kính lúp và nút Tìm, đặt trong khung .ad-search. */
export const FindBox = ({ q, placeholder }: { q?: string; placeholder: string }) => <><label class="find"><Ic name="search" /><input name="q" type="search" value={q ?? ''} placeholder={placeholder} aria-label={placeholder} /></label><button class="btn primary">Tìm</button></>;

/** Danh sách trống ở cấp trang: biểu tượng, tiêu đề, một câu giải thích và việc làm tiếp. */
export const EmptyList = ({ title, text, children }: { title: string; text?: string; children?: Child }) => (
  <section class="ad-card empty-state"><span class="es-icon" aria-hidden="true"><Ic name="doc" size={22} /></span><h2>{title}</h2>{text && <p>{text}</p>}<div class="acts">{children}</div></section>
);

export const MessagePage = ({ staff, title, message, fault }: { staff?: Staff; title: string; message: string; fault?: { code: string; retry: string } }) => (
  <AdminLayout title={title} staff={staff}>
    <section class={fault ? 'ad-card narrow fault' : 'ad-card narrow'}>
      {fault && <span class="fault-mark" aria-hidden="true">!</span>}
      <h1>{title}</h1>
      <p>{message}</p>
      {fault && <a class="btn primary" href={fault.retry}>Thử lại</a>}
      <a class={fault ? 'btn' : 'btn primary'} href="/quan-tri/tong-quan">{staff ? 'Về Tổng quan' : 'Đăng nhập'}</a>
      {fault && <p class="fault-code">Mã lỗi <b>{fault.code}</b></p>}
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

export function RefundsPage({ staff, pending, done, flash }: { staff: Staff; pending: Awaited<ReturnType<typeof import('../data/admin-orders').listRefundRequests>>; done: Awaited<ReturnType<typeof import('../data/admin-orders').listRefundRequests>>; flash?: { ok?: string; err?: string } }) {
  const canDo = can(staff, 'refunds.write');
  return (
    <AdminLayout title="Hoàn tiền" staff={staff} nav="refunds">
      {flash?.ok && <p class="ok" role="status">{flash.ok}</p>}
      {flash?.err && <p class="err" role="alert">{flash.err}</p>}
      <PageHead title="Hoàn tiền" count={`${pending.length} chờ xử lý`} sub={'Chuyển tiền lại cho khách bằng ngân hàng của công ty, sau đó bấm "Đã hoàn" để ghi nhận. Mỗi yêu cầu chỉ ghi nhận một lần.'}>{canRequestRefund(staff) && <a class="btn primary" href="/quan-tri/hoan-tien/tao">+ Tạo yêu cầu hoàn tiền</a>}</PageHead>
      {pending.length === 0 && <EmptyList title="Không có yêu cầu hoàn tiền nào đang chờ" text="Đơn huỷ đã nhận tiền sẽ có yêu cầu ở đây." />}
      {pending.map((r) => (
        <section class="ad-card">
          <div class="list-h"><h2><OrderCode staff={staff} code={r.code} /></h2><span>{fmtTime(r.created_at)}</span></div>
          <dl class="facts">
            <div><dt>Khách hàng</dt><dd>{r.customer_name} · {r.customer_phone}</dd></div>
            <div><dt>Cần hoàn</dt><dd>{formatVnd(r.amount)}</dd></div>
            <div><dt>Lý do</dt><dd>{r.reason}</dd></div>
            {r.payee_bank && <>
              <div><dt>Ngân hàng</dt><dd>{r.payee_bank}</dd></div>
              <div><dt>Số tài khoản</dt><dd>{r.payee_account_no}</dd></div>
              <div><dt>Chủ tài khoản</dt><dd>{r.payee_account_name ?? 'Chưa nhập'}</dd></div>
            </>}
          </dl>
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
      <section class="ad-card list-card">
        <div class="list-h"><h2>Đã hoàn gần đây</h2><span>{done.length} yêu cầu</span></div>
        <div class="table-wrap cards"><table>
          <thead><tr><th>Đơn</th><th>Khách</th><th class="num">Số tiền</th><th>Lúc hoàn</th></tr></thead>
          <tbody>{done.length === 0 && <tr><td colspan={4} class="muted">Chưa hoàn tiền cho đơn nào.</td></tr>}{done.map((r) => <tr><td><OrderCode staff={staff} code={r.code} /></td><td>{r.customer_name}</td><td class="num" data-l="Số tiền"><strong>{formatVnd(r.amount)}</strong></td><td data-l="Lúc hoàn">{fmtTime(r.resolved_at)}</td></tr>)}</tbody>
        </table></div>
      </section>
    </AdminLayout>
  );
}

export { Pager };
export type Flash = { ok?: string; err?: string };
export const FlashMsg = ({ f }: { f?: Flash }) => <>{f?.ok && <p class="ok" role="status">{f.ok}</p>}{f?.err && <p class="err" role="alert">{f.err}</p>}</>;

const Search = ({ action, q, placeholder }: { action: string; q?: string; placeholder: string }) => (
  <section class="ad-card toolbar"><form class="ad-search" method="get" action={action}><FindBox q={q} placeholder={placeholder} /></form></section>
);
const PRODUCTS = { path: '/quan-tri/san-pham', title: 'Sản phẩm' };
const WARRANTY = { path: '/quan-tri/bao-hanh', title: 'Bảo hành' };
const DEBTS = { path: '/quan-tri/cong-no', title: 'Công nợ' };
const DEALERS = { path: '/quan-tri/dai-ly', title: 'Đại lý' };
export const STATUS_VI: Record<string, string> = { draft: 'Nháp', active: 'Đang bán', hidden: 'Ẩn', discontinued: 'Ngừng kinh doanh' };

export interface CategoryForm { id: string; values: Record<string, unknown> }
export function CategoriesPage({ staff, rows, flash, siteOrigin, open }: { staff: Staff; rows: AdminCategory[]; flash?: Flash; siteOrigin?: string; open?: CategoryForm }) {
  const w = can(staff, 'products.write');
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const inDialog = !!open && (open.id === 'new' || rows.some((r) => r.id === open.id));
  const Thumb = ({ r }: { r: AdminCategory }) => (r.image_key || r.cover_key
    ? <img class="cat-img" src={mediaUrl(r.image_key || r.cover_key)} alt="" loading="lazy" width="56" height="56" />
    : <span class="cat-img none" aria-hidden="true"><Ic name="box" size={20} /></span>);
  const dialog = (id: string, title: string, r?: AdminCategory) => {
    const typed = open?.id === id ? open.values : undefined;
    const val = (k: 'name' | 'slug' | 'sort_order' | 'description') => (typed ? String(typed[k] ?? '') : String(r?.[k] ?? (k === 'sort_order' ? 0 : '')));
    const visible = typed ? !!typed.is_visible : r ? !!r.is_visible : true;
    const shown = r?.image_key || r?.cover_key;
    return (
      <dialog id={`cat-${id}`} class="ad-dialog pp-dialog" aria-label={title} open={open?.id === id}>
        <div class="ad-dialog-head"><h2>{title}</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
        {open?.id === id && <FlashMsg f={flash} />}
        <form method="post" action={r ? `/quan-tri/danh-muc/${r.id}` : '/quan-tri/danh-muc'} enctype="multipart/form-data" class="cat-form" data-img-field>{csrf}
          <span class="cat-label">Ảnh danh mục (không bắt buộc)</span>
          <div class="cat-photo">
            <span class="cat-preview" data-img-preview data-fallback={r?.cover_key ? mediaUrl(r.cover_key) : ''}>{shown ? <img src={mediaUrl(shown)} alt="" /> : <Ic name="box" size={28} />}</span>
            <div>
              <span class="cat-photo-btns">
                <label class="btn sm cat-pick"><span data-img-label>{r?.image_key ? 'Đổi ảnh' : 'Chọn ảnh'}</span><input type="file" name="image" accept="image/png,image/jpeg,image/webp" /></label>
                <button type="button" class="btn sm danger" data-img-clear hidden={!r?.image_key}>Bỏ ảnh</button>
              </span>
              <input type="hidden" name="remove_image" value="" data-img-remove />
              <span class="hint">JPG, PNG, WebP, tối đa 5 MB. Nên dùng ảnh nền trắng.</span>
              <span class="hint">Chưa chọn thì web lấy ảnh sản phẩm mới nhất trong danh mục.</span>
            </div>
          </div>
          <label>Tên danh mục<input name="name" value={val('name')} required minlength={2} maxlength={100} placeholder="Ví dụ: Máy khoan pin" /></label>
          <label>Đường dẫn (để trống sẽ tự tạo theo tên)<input name="slug" value={val('slug')} maxlength={100} placeholder="may-khoan-pin" /></label>
          <label>Thứ tự hiển thị<input name="sort_order" type="number" value={val('sort_order')} /></label>
          <label>Mô tả ngắn (tuỳ chọn)<textarea name="description" rows={2} maxlength={500}>{val('description')}</textarea></label>
          <label class="radio"><input type="checkbox" name="is_visible" value="1" checked={visible} /> Hiển thị trên website</label>
          <div class="cat-foot"><button type="button" class="btn" data-dialog-close>Huỷ</button><button class="btn primary">{r ? 'Lưu' : 'Tạo danh mục'}</button></div>
        </form>
      </dialog>
    );
  };
  return (
    <AdminLayout title="Danh mục" staff={staff} nav="categories">
      <PageHead title="Danh mục sản phẩm" count={`${rows.length} danh mục`} sub="Ảnh, tên, đường dẫn và thứ tự hiển thị của danh mục trên website.">
        {w && <button type="button" class="btn primary" data-dialog="cat-new">+ Tạo danh mục</button>}
      </PageHead>
      {!inDialog && <FlashMsg f={flash} />}
      {w && dialog('new', 'Tạo danh mục mới')}
      {rows.length === 0 ? <EmptyList title="Chưa có danh mục nào" text="Thêm danh mục để nhóm sản phẩm trên website.">{w && <button type="button" class="btn primary" data-dialog="cat-new">+ Tạo danh mục</button>}</EmptyList> : (
        <div class="cat-list">
          <div class="cat-row cat-head" aria-hidden="true"><span>Ảnh</span><span>Tên danh mục</span><span>Đường dẫn</span><span class="num">Thứ tự</span><span class="num">Sản phẩm</span><span>Hiển thị</span><span /></div>
          {rows.map((r) => (
            <div class="cat-row">
              <Thumb r={r} />
              <div class="cat-name"><strong>{r.name}</strong>{r.description && <div class="muted">{r.description}</div>}<small class={r.image_key || r.cover_key ? '' : 'warn'}>{r.image_key ? 'Ảnh riêng' : r.cover_key ? 'Lấy từ sản phẩm' : 'Chưa có ảnh'}</small></div>
              <a class="cat-slug" href={`${siteOrigin ?? ''}/danh-muc/${r.slug}`} target="_blank" rel="noopener">{r.slug}</a>
              <span class="cat-num num" data-l="Thứ tự">{r.sort_order}</span>
              <span class="cat-num num" data-l="Sản phẩm">{r.product_count}</span>
              <span class="cat-state">{r.is_visible ? <span class="st st-completed">Đang hiện</span> : <span class="st">Đang ẩn</span>}</span>
              {w && (
                <div class="cat-act">
                  <button type="button" class="btn sm" data-dialog={`cat-${r.id}`} aria-label={`Sửa ${r.name}`}>Sửa</button>
                  <form method="post" action={`/quan-tri/danh-muc/${r.id}/xoa`} class="cat-del" data-confirm={`Xoá danh mục "${r.name}"? Hành động này không hoàn tác được.`}>{csrf}<button class="btn sm danger">Xoá</button></form>
                </div>
              )}
              {w && dialog(r.id, 'Sửa danh mục', r)}
            </div>
          ))}
        </div>
      )}
    </AdminLayout>
  );
}

/** Ô mã vạch kèm nút Quét (scan.js), đứng cùng hàng với ba ô giá. */
function BarcodeField({ id, name, value, form }: { id: string; name: string; value: string; form?: string }) {
  return (
    <div class="bc">
      <label for={id}>Mã vạch</label>
      <div class="scan-field"><input id={id} name={name} form={form} value={value} maxlength={64} autocomplete="off" placeholder="Để quét khi tạo đơn" /><button type="button" class="btn" data-scan-into={id}>Quét</button></div>
    </div>
  );
}
const ScanAssets = () => <><link rel="stylesheet" href="/assets/scan.css?v=2" /><script src="/assets/scan.js?v=1" defer></script></>;

/** Mã vạch và ba ô giá dùng chung cho thêm sản phẩm, thêm phiên bản và sửa từng phiên bản. */
function PriceFields({ names, retail, dealer, compare, form, lead }: { names: [string, string, string]; retail: string; dealer: string; compare: string; form?: string; lead: any }) {
  return (
    <div data-prices>
      <div class="f3 f4">
        {lead}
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
const ProductScript = () => <script src="/assets/product-form.js?v=3" defer></script>;

export function ProductNewPage({ staff, categories, values, flash }: { staff: Staff; categories: AdminCategory[]; values?: Record<string, unknown>; flash?: Flash }) {
  const vals = values ?? {};
  const v = (k: string, def = '') => (typeof vals[k] === 'string' ? vals[k] as string : def);
  return (
    <AdminLayout title="Thêm sản phẩm" staff={staff} nav="products" parent={PRODUCTS}>
      <PageHead title="Thêm sản phẩm mới" back={PRODUCTS} sub="Nhập thông tin chính và giá, thêm ảnh ở bước sau."><button class="btn primary" form="pf">Tạo sản phẩm</button></PageHead>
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
          <PriceFields names={['price_retail', 'price_dealer', 'price_compare']} retail={v('price_retail')} dealer={v('price_dealer')} compare={v('price_compare')}
            lead={<BarcodeField id="barcode_new" name="barcode" value={v('barcode')} />} />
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
      <div class="savebar" data-savebar><span>Tạo xong sẽ thêm ảnh ở bước sau</span><div><button type="button" class="btn" data-discard>Nhập lại</button><button class="btn primary" form="pf">Tạo sản phẩm</button></div></div>
      <ScanAssets />
      <ProductScript />
    </AdminLayout>
  );
}

/** Bản chỉ xem cho nhân viên không có quyền sửa: đủ để tư vấn và lấy hàng, không có ô nhập. Giá đại lý chỉ hiện với người được xem khách hàng. */
function ProductViewPage({ staff, p, category, siteOrigin }: { staff: Staff; p: AdminProduct; category?: string; siteOrigin?: string }) {
  const dealer = can(staff, 'customers.read');
  return (
    <AdminLayout title={p.name} staff={staff} nav="products" parent={PRODUCTS}>
      <PageHead title={p.name} back={PRODUCTS}><a class="btn" href={`${siteOrigin ?? ''}/san-pham/${p.slug}`} target="_blank" rel="noopener">Xem trên website</a></PageHead>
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
    <AdminLayout title={p.name} staff={staff} nav="products" parent={PRODUCTS}>
      <PageHead title="Sửa sản phẩm" back={PRODUCTS} sub={p.name}><a class="btn" href={`${siteOrigin ?? ''}/san-pham/${p.slug}`} target="_blank" rel="noopener">Xem trên website</a><button class="btn primary" form="pf">Lưu thay đổi</button></PageHead>
      <FlashMsg f={flash} />

      <section class="ad-card" id="anh">
        <h2>Ảnh sản phẩm <small>{p.images.length}/12</small></h2>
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
          <ScanAssets />
          <div class={p.variants.length > 1 ? 'many' : ''} data-variants>
            {p.variants.map((v) => (
              <div class={v.is_active ? 'variant' : 'variant off'} id={`v-${v.id}`} data-variant>
                <div class="variant-head">
                  <div><strong>{v.sku}</strong>{v.name && <div class="muted">{v.name}</div>}</div>
                  <label class="radio"><input type="checkbox" name={`active_${v.id}`} checked={!!v.is_active} /> Đang bán</label>
                </div>
                <PriceFields names={[`price_${v.id}`, `dealer_${v.id}`, `compare_${v.id}`]} retail={money(v.price_retail)} dealer={money(v.price_dealer)} compare={money(v.price_compare)}
                  lead={<BarcodeField id={`barcode_${v.id}`} name={`barcode_${v.id}`} value={v.barcode ?? ''} />} />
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
            <PriceFields form="vf" names={['price_retail', 'price_dealer', 'price_compare']} retail={money(first?.price_retail ?? null)} dealer={money(first?.price_dealer ?? null)} compare={money(first?.price_compare ?? null)}
              lead={<BarcodeField form="vf" id="barcode_vf" name="barcode" value="" />} />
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
      <div class="savebar" data-savebar><span data-save-state role="status"></span><div><button type="button" class="btn" data-discard>Huỷ thay đổi</button><button class="btn primary" form="pf">Lưu thay đổi</button></div></div>
      <ProductScript />
    </AdminLayout>
  );
}

/** Ảnh sản phẩm khi mua, bấm để xem lớn. */
const WarrantyPhotos = ({ base = '/quan-tri/bao-hanh', id, images }: { base?: string; id: string; images: string | null }) => (
  <span class="warranty-photos">{imageKeys(images).map((_, i) => (
    <a href={`${base}/${id}/anh/${i}`} target="_blank" rel="noopener"><img src={`${base}/${id}/anh/${i}`} alt={`Ảnh khi mua ${i + 1}`} loading="lazy" width="48" height="48" /></a>
  ))}</span>
);
/** Ba trang bảo hành đi cùng nhau. `waiting` là số khách tự kích hoạt đang chờ duyệt. */
const WarrantyTabs = ({ on, waiting, claims }: { on: 'all' | 'pending' | 'claims'; waiting?: number; claims?: number }) => (
  <nav class="tabs" aria-label="Bảo hành">
    <a href="/quan-tri/bao-hanh" class={on === 'all' ? 'on' : ''}>Phiếu bảo hành</a>
    <a href="/quan-tri/bao-hanh/cho-duyet" class={on === 'pending' ? 'on' : ''}>Khách kích hoạt chờ duyệt{waiting ? <b>{waiting}</b> : null}</a>
    <a href="/quan-tri/bao-hanh/yeu-cau" class={on === 'claims' ? 'on' : ''}>Yêu cầu bảo hành{claims ? <b>{claims}</b> : null}</a>
  </nav>
);
const WARRANTY_SOURCE: Record<string, string> = { store: 'Mua tại cửa hàng', dealer: 'Đại lý', online: 'Online' };
export function WarrantyPage({ staff, rows, total, page, pages, q, waiting, claims, dealers, skus, form, flash }: { staff: Staff; rows: WarrantyRow[]; total: number; page: number; pages: number; q?: string; waiting: number; claims: number; dealers: DealerOption[]; skus: SkuOption[]; form?: Record<string, unknown>; flash?: Flash }) {
  const v = (k: string) => (typeof form?.[k] === 'string' ? form[k] : '');
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const now = Date.now();
  return (
    <AdminLayout title="Bảo hành" staff={staff} nav="warranty">
      <PageHead title="Bảo hành điện tử" count={`${total} phiếu`} >{can(staff, 'warranty.write') && <button type="button" class="btn primary" data-dialog="warranty-new">+ Kích hoạt bảo hành</button>}</PageHead>
      {!form && <FlashMsg f={flash} />}
      <WarrantyTabs on="all" waiting={waiting} claims={claims} />
      <link rel="stylesheet" href="/assets/scan.css?v=2" />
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
      {rows.length === 0 ? <EmptyList title={q ? `Không có phiếu nào khớp “${q}”` : 'Chưa có phiếu bảo hành nào'} text={q ? 'Thử số điện thoại, mã bảo hành hoặc serial khác.' : 'Phiếu được tạo khi sản phẩm được kích hoạt bảo hành.'}>{q && <a class="btn" href="/quan-tri/bao-hanh">Xoá tìm kiếm</a>}</EmptyList> : (
      <div class="lt lt-warranty">
        <div class="lt-head" aria-hidden="true"><span>Ảnh</span><span>Sản phẩm</span><span>Serial</span><span>Khách · Nơi bán</span><span>Kích hoạt</span><span>Hết hạn</span><span>Trạng thái</span></div>
        <ul>{rows.map((w) => {
          const [name, spec] = splitName(w.product_name);
          const left = Math.ceil((w.expires_at - now) / 86_400_000);
          const state = w.expires_at < now ? 'out' : left <= 30 ? 'soon' : 'ok';
          return (
            <li class={state === 'out' ? 'off' : undefined}>
              <Thumb image={w.image_key} />
              <div class="lt-name"><strong>{name}</strong><small>{w.code} · {w.sku}{spec && <> · {spec}</>}</small></div>
              <div data-l="Serial">{w.serial}</div>
              <div data-l="Khách"><strong>{w.phone}</strong><small>{w.dealer_name ? `Đại lý: ${w.dealer_name}` : WARRANTY_SOURCE[w.source]}</small>{w.images && <WarrantyPhotos id={w.id} images={w.images} />}</div>
              <div data-l="Kích hoạt">{fmtDay(w.activated_at)}</div>
              <div data-l="Hết hạn"><strong>{fmtDay(w.expires_at)}</strong>{state !== 'out' && <small class={state === 'soon' ? 'warn' : undefined}>còn {left} ngày</small>}</div>
              <div class="lt-st"><span class={`st ${state === 'ok' ? 'st-completed' : state === 'soon' ? 'st-pending_confirm' : ''}`}>{state === 'ok' ? 'Còn hạn' : state === 'soon' ? 'Sắp hết hạn' : 'Hết hạn'}</span></div>
            </li>
          );
        })}</ul>
      </div>
      )}
      <Pager base="/quan-tri/bao-hanh" page={page} pages={pages} total={total} q={q} />
    </AdminLayout>
  );
}

export function ExportPage({ staff, flash }: { staff: Staff; flash?: Flash }) {
  const day = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);
  const today = day(Date.now()); const first = today.slice(0, 8) + '01';
  return (
    <AdminLayout title="Xuất MISA" staff={staff} nav="export">
      <PageHead title="Xuất file cho MISA" sub="File CSV (mở được bằng Excel). Chỉ tính đơn đã giao hoặc hoàn tất theo ngày giao hàng." />
      <FlashMsg f={flash} />
      <section class="ad-card">
        <form method="get" action="/quan-tri/xuat-misa/tai" class="row-form">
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
export function WarrantyRequestsPage({ staff, rows: all, page: at, dealers, skus, flash }: { page: number; staff: Staff; rows: WarrantyRequestRow[]; dealers: DealerOption[]; skus: SkuOption[]; flash?: Flash }) {
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const w = can(staff, 'warranty.write');
  const { rows, ...pg } = paginate(all, at);
  return (
    <AdminLayout title="Kích hoạt chờ duyệt" staff={staff} nav="warranty" parent={WARRANTY}>
      <PageHead title="Khách kích hoạt chờ duyệt" count={`${all.length} yêu cầu`} sub="Xem ảnh khách gửi, chọn nơi bán rồi duyệt hoặc từ chối." />
      <WarrantyTabs on="pending" waiting={all.length} />
      <FlashMsg f={flash} />
      {rows.length === 0 && <EmptyList title="Không có yêu cầu nào chờ duyệt" text="Khách quét mã trên sản phẩm và gửi thông tin thì sẽ hiện ở đây." />}
      <datalist id="warranty-skus">{skus.map((s) => <option value={s.sku}>{s.name}</option>)}</datalist>
      {rows.map((r) => (
        <section class="ad-card">
          <div class="list-h with-img"><Thumb image={r.image_key} /><h2>{r.product_name}</h2><span>Gửi ngày {fmtDay(r.created_at)}</span></div>
          <dl class="facts">
            <div><dt>Mã SKU</dt><dd>{r.sku}</dd></div>
            <div><dt>Số serial</dt><dd>{r.serial}</dd></div>
            <div><dt>Điện thoại khách</dt><dd>{r.phone}</dd></div>
            <div><dt>Nơi mua khách ghi</dt><dd>{WARRANTY_SOURCE[r.source]}{r.shop_name ? `: ${r.shop_name}` : ''}</dd></div>
          </dl>
          {r.images ? <p>Ảnh: <WarrantyPhotos base="/quan-tri/bao-hanh/cho-duyet" id={r.id} images={r.images} /></p> : <p class="muted">Khách không gửi ảnh.</p>}
          {w && <>
            <form method="post" action={`/quan-tri/bao-hanh/cho-duyet/${r.id}`} class="row-form warranty-form">{csrf}
              <label>Mã SKU sản phẩm<input name="sku" value={r.sku} list="warranty-skus" autocomplete="off" required /></label>
              <label>Nguồn<select name="source">{Object.entries(WARRANTY_SOURCE).map(([value, label]) => <option value={value} selected={r.source === value}>{label}</option>)}</select></label>
              <label class="warranty-dealer">Đại lý đã bán<select name="dealer_id"><option value="">Chọn đại lý</option>{dealers.map((d) => <option value={d.id}>{d.name}</option>)}</select></label>
              <button class="btn primary" name="to" value="approve">Duyệt</button>
            </form>
            <details class="more reject"><summary>Từ chối</summary>
              <form method="post" action={`/quan-tri/bao-hanh/cho-duyet/${r.id}`} class="stack">{csrf}
                <label>Lý do (khách sẽ thấy)<input name="reason" maxlength={300} required /></label>
                <button class="btn danger" name="to" value="reject">Từ chối yêu cầu</button>
              </form>
            </details>
          </>}
        </section>
      ))}
      <Pager base="/quan-tri/bao-hanh/cho-duyet" {...pg} />
    </AdminLayout>
  );
}

const CLAIM_ST: Record<string, string> = { received: 'st-pending_confirm', repairing: 'st-confirmed', done: 'st-completed', rejected: 'st-cancelled' };
const CLAIM_LABEL: Record<string, string> = { received: 'Mới nhận', repairing: 'Đang sửa', done: 'Đã xong', rejected: 'Từ chối' };
export function ClaimsPage({ staff, rows: all, page: at, flash }: { page: number; staff: Staff; rows: ClaimRow[]; flash?: Flash }) {
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const w = can(staff, 'warranty.write');
  const { rows, ...pg } = paginate(all, at);
  return (
    <AdminLayout title="Yêu cầu bảo hành" staff={staff} nav="warranty" parent={WARRANTY}>
      <PageHead title="Yêu cầu bảo hành" count={`${all.length} yêu cầu`} sub="Khách báo lỗi trên website. Cập nhật tình trạng để khách theo dõi." />
      <WarrantyTabs on="claims" />
      <FlashMsg f={flash} />
      {rows.length === 0 && <EmptyList title="Chưa có yêu cầu bảo hành nào" text="Khách báo lỗi trên website thì sẽ hiện ở đây." />}
      {rows.map((c) => (
        <section class="ad-card">
          <div class="list-h with-img"><Thumb image={c.image_key} /><h2>{c.product_name}</h2><span class={`st ${CLAIM_ST[c.status] ?? ''}`}>{CLAIM_LABEL[c.status]}</span></div>
          <dl class="facts">
            <div><dt>Khách báo</dt><dd>{c.description}</dd></div>
            <div><dt>Điện thoại khách</dt><dd>{c.phone}</dd></div>
            <div><dt>Mã SKU · Số serial</dt><dd>{c.sku} · {c.serial}</dd></div>
            <div><dt>Mã bảo hành</dt><dd>{c.code}</dd></div>
          </dl>
          {c.images && <p>Ảnh khi mua: <WarrantyPhotos id={c.warranty_id} images={c.images} /></p>}
          <p class="muted">Gửi lúc {fmtTime(c.created_at)}{c.resolution ? ` · Kết quả: ${c.resolution}` : ''}</p>
          {w && (c.status === 'received' || c.status === 'repairing') && (
            <form method="post" action={`/quan-tri/bao-hanh/yeu-cau/${c.id}`} class="stack">{csrf}
              <label>Kết quả xử lý hoặc lý do từ chối<input name="resolution" maxlength={500} /></label>
              <div class="right">
                <button class="btn danger" name="to" value="rejected">Từ chối</button>
                {c.status === 'received' ? <button class="btn primary" name="to" value="repairing">Nhận sửa</button> : <button class="btn primary" name="to" value="done">Đã xong</button>}
              </div>
            </form>
          )}
        </section>
      ))}
      <Pager base="/quan-tri/bao-hanh/yeu-cau" {...pg} />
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
/** Khách chưa có ảnh: chữ cái đầu của tên trên nền màu, mỗi người giữ một màu cố định. */
export const Initial = ({ name }: { name: string }) => <span class={`ini ini-${[...name].reduce((n, ch) => n + ch.codePointAt(0)!, 0) % 6}`} aria-hidden="true">{[...name.trim().split(/\s+/).pop()!][0]?.toUpperCase() ?? '?'}</span>;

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
      <PageHead title="Khách hàng" count={`${total} khách`} sub="Hồ sơ khách lẻ, số đơn và ngày tham gia.">{canEdit && <button type="button" class="btn primary" data-dialog="customer-new">+ Tạo khách hàng</button>}</PageHead>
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
      <form method="get" action="/quan-tri/khach-hang" class="ad-card toolbar customer-filter" data-autosubmit>
        <div class="ad-search"><FindBox q={q} placeholder="Tìm tên, email, SĐT, công ty" /></div>
        <div class="filters">
          <FilterSelect name="don" label="Đơn hàng" value={filter.orders} options={ORDER_FILTER} />
          <FilterSelect name="tham-gia" label="Tham gia" value={filter.joined} options={JOINED_FILTER} />
          {Object.keys(active).length > 0 && <a href={q ? `/quan-tri/khach-hang?q=${encodeURIComponent(q)}` : '/quan-tri/khach-hang'}>Xoá bộ lọc</a>}
        </div>
      </form>
      {rows.length === 0 ? <EmptyList title={q || Object.keys(active).length > 0 ? 'Không tìm thấy khách hàng phù hợp' : 'Chưa có khách hàng'} text={q || Object.keys(active).length > 0 ? 'Thử tên, email, số điện thoại hoặc bộ lọc khác.' : 'Khách tạo tài khoản hoặc được thêm mới sẽ hiện ở đây.'}>{(q || Object.keys(active).length > 0) && <a class="btn" href="/quan-tri/khach-hang">Xoá tìm và lọc</a>}</EmptyList> : (
      <div class="table-wrap cards customer-cards"><table>
        <thead><tr><th>Khách</th><th>Công ty / MST</th><th>Địa chỉ</th><th class="num">Số đơn</th><th>Tham gia</th>{canEdit && <th></th>}</tr></thead>
        <tbody>
          {rows.map((a) => {
            const editing = a.id === editId;
            const saved: Record<string, string> = { company_name: a.company_name ?? '', tax_code: a.tax_code ?? '', address: a.address ?? '' };
            const title = a.name || a.email;
            return (
              <tr>
                <td class="c-who"><span class="who-ava"><Initial name={title} /><span><strong>{title}</strong>{title !== a.email && <span class="muted c-mail">{a.email}</span>}</span><ZaloButton phone={a.zalo_phone} name={title} /></span></td>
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
      )}
      <Pager base="/quan-tri/khach-hang" q={q} extra={active} page={page} pages={pages} total={total} />
    </AdminLayout>
  );
}

const groupDebt = (g: GroupRow) => (g.debt_days ? `${g.debt_days} ngày, ${g.debt_mode === 'monthly' ? 'chốt cuối tháng' : 'theo từng đơn'}` : 'Không ghi nợ');

export function GroupsPage({ staff, rows, flash, q, state, form, editId }: { staff: Staff; rows: GroupRow[]; flash?: Flash; q?: string; state?: 'on' | 'off'; form?: Record<string, unknown>; editId?: string }) {
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const canEdit = can(staff, 'groups.write');
  const needle = q?.toLocaleLowerCase('vi');
  const found = rows.filter((g) => !needle || g.name.toLocaleLowerCase('vi').includes(needle));
  const on = found.filter((g) => g.is_active).length;
  const shown = found.filter((g) => !state || !!g.is_active === (state === 'on'));
  const href = (s?: 'on' | 'off') => { const u = new URLSearchParams({ ...(s ? { loc: s === 'on' ? 'hoat-dong' : 'da-tat' } : {}), ...(q ? { q } : {}) }).toString(); return `/quan-tri/nhom-khach${u ? '?' + u : ''}`; };
  const newOpen = !!form && !editId;
  // Lỗi hiện trong pop up đang mở; nhóm đang sửa không còn trên trang thì hiện đầu trang.
  const inDialog = newOpen || shown.some((g) => g.id === editId);

  const dialog = (id: string, heading: string, open: boolean, g?: GroupRow) => {
    // Form bị lỗi thì giữ nguyên những gì người dùng vừa gõ.
    const val = (k: keyof GroupRow & string) => (open && form ? String(form[k] ?? '') : g?.[k] == null ? '' : String(g[k]));
    const active = open && form ? !!form.is_active : g ? !!g.is_active : true;
    return (
      <dialog id={id} class="ad-dialog group-dialog" aria-label={heading} open={open}>
        <div class="ad-dialog-head"><h2>{heading}</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
        {open && <FlashMsg f={flash} />}
        <form method="post" action={g ? `/quan-tri/nhom-khach/${g.id}` : '/quan-tri/nhom-khach'} class="stack group-form">{csrf}
          <h3>Thông tin nhóm</h3>
          <div class="two">
            <label>Tên nhóm *<input name="name" value={val('name')} required minlength={2} maxlength={60} placeholder="Ví dụ: Đại lý cấp 1" autocomplete="off" /></label>
            <label>Chiết khấu trên giá đang áp dụng (%)<input name="discount_percent" type="number" min="0" max="50" value={val('discount_percent')} placeholder="0" /></label>
          </div>
          <h3>Công nợ</h3>
          <div class="two">
            <label>Số ngày công nợ (0 = không ghi nợ)<input name="debt_days" type="number" min="0" max="365" value={val('debt_days')} placeholder="0" /></label>
            <label>Cách tính hạn trả<select name="debt_mode"><option value="per_order" selected={val('debt_mode') !== 'monthly'}>Theo từng đơn</option><option value="monthly" selected={val('debt_mode') === 'monthly'}>Theo tháng (chốt cuối tháng)</option></select></label>
          </div>
          <p class="muted">Theo từng đơn: hạn trả = ngày giao + số ngày. Theo tháng: hạn trả = ngày chốt + số ngày.</p>
          <label>Hạn mức công nợ (đ, 0 = không giới hạn)<input name="credit_limit" data-money inputmode="numeric" value={val('credit_limit')} placeholder="0" /></label>
          <h3>Ưu đãi và xếp hạng</h3>
          <div class="two">
            <label>Miễn phí ship từ (đ)<input name="free_ship_threshold" data-money inputmode="numeric" value={val('free_ship_threshold')} placeholder="Để trống = theo cài đặt chung" /></label>
            <label>Doanh số 12 tháng để đạt hạng (đ)<input name="rank_min_sales" data-money inputmode="numeric" value={val('rank_min_sales')} placeholder="Để trống = không xét hạng" /></label>
          </div>
          <label>Ghi chú<input name="note" value={val('note')} maxlength={300} placeholder="Không bắt buộc" /></label>
          <label class="radio"><input type="checkbox" name="is_active" checked={active} /> Đang hoạt động</label>
          <div class="group-foot"><button type="button" class="btn" data-dialog-close>Huỷ</button><button class="btn primary">{g ? 'Lưu nhóm' : 'Tạo nhóm'}</button></div>
        </form>
      </dialog>
    );
  };

  return (
    <AdminLayout title="Nhóm khách" staff={staff} nav="dealers">
      <PageHead title="Nhóm khách hàng" count={`${rows.length} nhóm`} back={{ path: '/quan-tri/dai-ly', title: 'Đại lý' }}
        sub="Chiết khấu, công nợ và ưu đãi dùng chung cho các đại lý trong cùng nhóm. Điều khoản được chốt vào từng đơn lúc đặt hàng.">
        {canEdit && <button type="button" class="btn primary" data-dialog="group-new">+ Tạo nhóm</button>}
      </PageHead>
      {!inDialog && <FlashMsg f={flash} />}
      {canEdit && dialog('group-new', 'Tạo nhóm mới', newOpen)}
      {rows.length === 0 ? (
        <EmptyList title="Chưa có nhóm nào" text="Tạo nhóm để áp chiết khấu và công nợ cho đại lý.">{canEdit && <button type="button" class="btn primary" data-dialog="group-new">+ Tạo nhóm</button>}</EmptyList>
      ) : (
        <>
          <section class="ad-card toolbar">
            <form class="ad-search" method="get">
              {state && <input type="hidden" name="loc" value={state === 'on' ? 'hoat-dong' : 'da-tat'} />}
              <FindBox q={q} placeholder="Tìm tên nhóm" />
            </form>
            <div class="tabs">
              <a href={href()} class={state ? '' : 'on'}>Tất cả <b>{found.length}</b></a>
              <a href={href('on')} class={state === 'on' ? 'on' : ''}>Đang hoạt động <b>{on}</b></a>
              <a href={href('off')} class={state === 'off' ? 'on' : ''}>Đã tắt <b>{found.length - on}</b></a>
            </div>
          </section>
          {shown.length === 0 && (
            <EmptyList title="Không có nhóm phù hợp" text={q ? 'Thử tên khác hoặc bỏ bộ lọc.' : 'Chưa có nhóm nào ở mục này.'}><a class="btn" href="/quan-tri/nhom-khach">Xem tất cả</a></EmptyList>
          )}
          <div class="group-cards">
            {shown.map((g) => (
              <section class="ad-card">
                <div class="list-h"><h2>{g.name}</h2><span class={g.is_active ? 'st st-completed' : 'st'}>{g.is_active ? 'Đang hoạt động' : 'Đã tắt'}</span></div>
                <p class="muted">{g.members} đại lý trong nhóm{g.note ? ` · ${g.note}` : ''}</p>
                <dl class="lines sum-rows">
                  <div><dt>Chiết khấu</dt><dd>{g.discount_percent}%</dd></div>
                  <div><dt>Công nợ</dt><dd>{groupDebt(g)}</dd></div>
                  <div><dt>Hạn mức nợ</dt><dd>{g.credit_limit ? formatVnd(g.credit_limit) : 'Không giới hạn'}</dd></div>
                  <div><dt>Miễn phí ship từ</dt><dd>{g.free_ship_threshold != null ? formatVnd(g.free_ship_threshold) : 'Theo cài đặt chung'}</dd></div>
                  <div><dt>Doanh số xét hạng</dt><dd>{g.rank_min_sales != null ? formatVnd(g.rank_min_sales) : 'Không xét hạng'}</dd></div>
                </dl>
                {canEdit && <div class="group-foot"><button type="button" class="btn" data-dialog={`group-${g.id}`} aria-label={`Sửa nhóm ${g.name}`}>Sửa nhóm</button></div>}
                {canEdit && dialog(`group-${g.id}`, 'Sửa nhóm', editId === g.id, g)}
              </section>
            ))}
          </div>
        </>
      )}
    </AdminLayout>
  );
}

type DebtRow = { id: string; email: string; name: string | null; company_name: string | null; owed: number; overdue: number; nextDue: number | null; overdueSince: number | null; dueSoon: number; committed: number; limit: number; zalo_phone: string | null };
const daysPast = (due: number) => Math.max(1, Math.ceil((Date.now() - due) / 86_400_000));
const daysLeft = (due: number) => Math.max(0, Math.ceil((due - Date.now()) / 86_400_000));
type Collections = Awaited<ReturnType<typeof import('../data/groups').debtCollections>>;
const dealerName = (r: { company_name: string | null; name: string | null; email: string }) => r.company_name || r.name || r.email;

export function DebtsPage({ staff, rows, pending, collected, q, loc, page }: { page: number; staff: Staff; rows: DebtRow[]; pending: { orders: number; total: number }; collected: Collections; q?: string; loc?: string }) {
  const sum = (k: 'owed' | 'overdue' | 'dueSoon') => rows.reduce((s, r) => s + r[k], 0);
  const total = sum('owed'); const over = sum('overdue'); const soon = sum('dueSoon');
  const late = rows.filter((r) => r.overdue > 0); const near = rows.filter((r) => r.dueSoon > 0);
  const only = loc === 'qua-han' || loc === 'sap-den-han' ? loc : undefined;
  const needle = q?.toLocaleLowerCase('vi');
  const shown = (only === 'qua-han' ? late : only === 'sap-den-han' ? near : rows).filter((r) => !needle || [r.company_name, r.name, r.email].some((x) => x?.toLocaleLowerCase('vi').includes(needle)));
  const href = (f?: string) => { const u = new URLSearchParams({ ...(f ? { loc: f } : {}), ...(q ? { q } : {}) }).toString(); return `/quan-tri/cong-no${u ? '?' + u : ''}`; };
  const pg = paginate(shown, page);
  const pay = can(staff, 'debts.write');
  const month = <div class="kpi"><span>Đã thu tháng này</span><strong>{formatVnd(collected.month.total)}</strong><small>{collected.month.count ? `${collected.month.count} khoản thu` : 'Chưa có lần thu nào'}</small></div>;
  const recent = collected.recent.length > 0 && (
    <section class="ad-card debt-recent">
      <h2>Thu gần đây</h2>
      {collected.recent.map((p) => (
        <a href={`/quan-tri/cong-no/${p.account_id}`}>
          <span class="muted">{fmtDay(p.paid_at)}</span><strong>{dealerName(p)}</strong>
          <span class="muted">{METHOD_LABEL[p.method] ?? p.method}{p.reference ? ` · ${p.reference}` : ''}</span><span class="muted">{p.staff_name}</span>
          <strong class="amt">{formatVnd(p.amount)}</strong>
        </a>
      ))}
    </section>
  );
  const waiting = pending.orders > 0 && <p class="muted">Còn {pending.orders} đơn ghi nợ chưa giao ({formatVnd(pending.total)}), giao xong mới tính vào công nợ.</p>;
  return (
    <AdminLayout title="Công nợ" staff={staff} nav="debts">
      <PageHead title="Công nợ đại lý" count={rows.length ? `${rows.length} đại lý đang nợ` : undefined} sub="Số tiền đại lý còn nợ, khoản quá hạn và các khoản đã thu.">
        {rows.length > 0 && can(staff, 'reports.export') && <a class="btn" href="/quan-tri/bao-cao/xuat?loai=cong-no&dang=excel">Xuất báo cáo công nợ</a>}
      </PageHead>
      {rows.length > 0 ? (
        <>
          <div class="kpis debt-kpis">
            <div class="kpi"><span>Phải thu</span><strong>{formatVnd(total)}</strong><small>{rows.length} đại lý đang nợ</small></div>
            <div class={over ? 'kpi bad' : 'kpi'}><span>Quá hạn</span><strong>{formatVnd(over)}</strong><small>{late.length ? `${late.length} đại lý cần nhắc` : 'Không có khoản trễ'}</small></div>
            <div class="kpi"><span>Đến hạn trong 7 ngày</span><strong>{formatVnd(soon)}</strong><small>{near.length ? `${near.length} đại lý` : 'Không có khoản nào'}</small></div>
            {month}
          </div>
          {waiting}
          <section class="ad-card toolbar">
            <form class="ad-search" method="get">
              {only && <input type="hidden" name="loc" value={only} />}
              <FindBox q={q} placeholder="Tìm tên, công ty, email" />
            </form>
            <div class="tabs">
              <a href={href()} class={only ? '' : 'on'}>Tất cả <b>{rows.length}</b></a>
              <a href={href('qua-han')} class={only === 'qua-han' ? 'on' : ''}>Quá hạn <b>{late.length}</b></a>
              <a href={href('sap-den-han')} class={only === 'sap-den-han' ? 'on' : ''}>Sắp đến hạn <b>{near.length}</b></a>
            </div>
          </section>
          {shown.length === 0 ? (
            <EmptyList title="Không có khách phù hợp" text={q ? 'Thử tên, công ty hoặc email khác.' : only === 'qua-han' ? 'Chưa có đại lý nào quá hạn.' : 'Không có khoản nào đến hạn trong 7 ngày tới.'}><a class="btn" href="/quan-tri/cong-no">Xem tất cả</a></EmptyList>
          ) : (
            <div class="debt-list">
              <div class="debt debt-head" aria-hidden="true"><span>Đại lý</span><span class="num">Còn nợ</span><span>Hạn mức đã dùng</span><span class="num">Quá hạn</span><span>Hạn gần nhất</span><span /></div>
              {pg.rows.map((r) => {
                const pct = r.limit > 0 ? Math.round((r.committed / r.limit) * 100) : null;
                return (
                  <div class={r.overdue ? 'debt late' : 'debt'}>
                    <a class="who-ava" href={`/quan-tri/cong-no/${r.id}`}><Initial name={dealerName(r)} /><span><strong>{dealerName(r)}</strong>{dealerName(r) !== r.email && <span class="muted c-mail">{r.email}</span>}</span></a>
                    <strong class="d-owed num">{formatVnd(r.owed)}</strong>
                    <span class="d-limit">{pct === null ? <span class="muted">Không giới hạn</span> : (
                      <><span class="muted">{pct}% của {formatVnd(r.limit)}</span><span class="meter" aria-hidden="true"><i class={pct >= 90 ? 'hot' : ''} style={`width:${Math.min(pct, 100)}%`} /></span></>
                    )}</span>
                    <span class={r.overdue ? 'd-over num err' : 'd-over num muted'}>{formatVnd(r.overdue)}</span>
                    <span class="d-due">{r.overdue > 0
                      ? <span class="st st-cancelled">Trễ {daysPast(r.overdueSince!)} ngày</span>
                      : r.nextDue ? <span class={r.dueSoon > 0 ? 'st st-pending_payment' : 'st'}>{r.dueSoon > 0 ? `Còn ${daysLeft(r.nextDue)} ngày` : fmtDay(r.nextDue)}</span> : null}</span>
                    <span class="d-act"><ZaloButton phone={r.zalo_phone} name={dealerName(r)} />{pay
                      ? <a class="btn sm" href={`/quan-tri/cong-no/${r.id}?thu=all`}>Ghi thu tiền</a>
                      : <a class="btn sm" href={`/quan-tri/cong-no/${r.id}`}>Xem</a>}</span>
                  </div>
                );
              })}
            </div>
          )}
          <Pager base="/quan-tri/cong-no" q={q} extra={only ? { loc: only } : undefined} page={pg.page} pages={pg.pages} total={pg.total} />
        </>
      ) : (
        <>
          <div class="kpis two">
            <div class="kpi"><span>Phải thu</span><strong>{formatVnd(0)}</strong><small>Chưa có đại lý nào nợ</small></div>
            {month}
          </div>
          {waiting}
          <section class="ad-card debt-empty">
            <span class="tick" aria-hidden="true">✓</span>
            <h2>Không đại lý nào đang nợ</h2>
            <p class="muted">Công nợ tự hiện ở đây sau 3 bước:</p>
            <ol>
              <li><strong>Chọn nhóm có công nợ</strong><span>Gán đại lý vào nhóm khách có số ngày công nợ lớn hơn 0.</span></li>
              <li><strong>Đặt đơn ghi nợ</strong><span>Đơn của đại lý chọn hình thức ghi nợ.</span></li>
              <li><strong>Giao thành công</strong><span>Đơn giao xong thì tính vào công nợ.</span></li>
            </ol>
            {can(staff, 'customers.read') && <p class="acts-mid"><a class="btn primary" href="/quan-tri/nhom-khach">Xem nhóm khách</a><a class="btn" href="/quan-tri/dai-ly">Xem đại lý</a></p>}
          </section>
        </>
      )}
      {recent}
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
    <AdminLayout title="Công nợ khách" staff={staff} nav="debts" parent={DEBTS}>
      <PageHead title={d.account.company_name || d.account.name || d.account.email} back={DEBTS} sub={d.account.email} />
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
      <h2 class="sec">Đơn còn nợ <small>{open.length} đơn</small></h2>
      {open.length === 0 ? <p class="ad-card muted">Không còn đơn nào đang nợ.</p> : table(open)}
      {settled.length > 0 && <details class="ad-card"><summary>Đơn đã trả đủ <small>{settled.length} đơn</small></summary>{table(settled)}</details>}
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
export const InvoiceNo = ({ staff, o, ve }: { staff: Staff; o: { code: string; invoice_no?: string | null; invoice_date?: number | null }; ve?: string }) => {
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
const DEALER_TAB_LABEL: Record<DealerTab, string> = { 'len-hang': 'Đủ lên hạng', 'sap-het-han': 'Sắp hết hạn nhóm', 'het-han': 'Đã hết hạn nhóm', 'chua-nhom': 'Chưa có nhóm', 'chua-don': 'Chưa có đơn' };
const titleOf = (r: DealerRow) => r.company_name || r.name || r.email;
/** Tên nhóm đặt giữa câu: "Hạng Vàng" thành "hạng Vàng", tên khác giữ nguyên. */
const tierName = (name: string) => name.replace(/^Hạng\s/, 'hạng ');

export function DealersPage({ staff, rows, matched, debts, waiting, groups, q, filter, page, flash, form, editId }: { page: number; staff: Staff; rows: DealerRow[]; matched: DealerRow[]; debts?: DebtRow[]; waiting: number; groups: GroupRow[]; q?: string; filter: DealerFilter; flash?: Flash; form?: Record<string, unknown>; editId?: string }) {
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const canEdit = can(staff, 'customers.write');
  const typed = (k: string) => (typeof form?.[k] === 'string' ? form[k] : '');
  const newOpen = !!form && !editId;
  const inDialog = newOpen || (!!form && rows.some((r) => r.id === editId));
  const total = rows.reduce((s, r) => s + r.sales, 0);
  const done = rows.reduce((s, r) => s + r.orders, 0);
  const never = rows.filter((r) => r.all_orders === 0).length;
  const buying = rows.filter((r) => r.orders > 0).length;
  const active = activeParams({ don: filter.orders, 'tham-gia': filter.joined, nhom: filter.group, sale: filter.sale, han: filter.term });
  // Mục lọc nhanh đếm theo từ khoá và ô chọn đang dùng, nên bấm vào luôn ra đúng số đã ghi.
  const shown = filter.tab ? matched.filter((r) => inTab(r, filter.tab!)) : matched;
  const tabs = DEALER_TABS.map((k) => ({ k, n: matched.filter((r) => inTab(r, k)).length })).filter((t) => t.k !== 'het-han' || t.n > 0 || filter.tab === 'het-han');
  const href = (tab?: string) => { const u = new URLSearchParams({ ...(tab ? { loc: tab } : {}), ...(q ? { q } : {}), ...active }).toString(); return `/quan-tri/dai-ly${u ? '?' + u : ''}`; };
  const sales = [...new Map(rows.filter((r) => r.sales_staff_id).map((r): [string, string] => [r.sales_staff_id!, r.sales_name!]))].sort((a, b) => a[1].localeCompare(b[1], 'vi'));
  const owes = new Map(debts?.map((d) => [d.id, d]));
  const owed = debts?.reduce((s, d) => s + d.owed, 0) ?? 0; const late = debts?.reduce((s, d) => s + d.overdue, 0) ?? 0;
  const at = form && editId ? shown.findIndex((r) => r.id === editId) : -1;
  const pg = paginate(shown, at >= 0 ? Math.floor(at / PER_PAGE) + 1 : page);
  return (
    <AdminLayout title="Đại lý" staff={staff} nav="dealers">
      <PageHead title="Đại lý" count={`${rows.length} đại lý`} sub={debts ? 'Nhóm giá, doanh số 12 tháng và công nợ của từng đại lý.' : 'Nhóm giá và doanh số 12 tháng của từng đại lý.'}>{canEdit && <button type="button" class="btn primary" data-dialog="dealer-new">+ Thêm đại lý</button>}</PageHead>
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
      <div class={debts ? 'kpis dlr-kpis' : 'kpis dlr-kpis no-debt'}>
        <div class="kpi"><span>Doanh số 12 tháng</span><strong>{formatVnd(total)}</strong><small>{done} đơn đã giao, chưa gồm phí ship</small></div>
        <div class={debts ? 'kpi wide-only' : 'kpi'}><span>Đang mua hàng</span><strong>{buying} / {rows.length}</strong><small>{never ? `${never} đại lý chưa có đơn` : 'Đại lý có đơn trong 12 tháng'}</small></div>
        {debts && <a class={late ? 'kpi late' : 'kpi'} href="/quan-tri/cong-no"><span>Còn nợ</span><strong>{formatVnd(owed)}</strong><small class={late ? 'err' : undefined}>{late ? `Quá hạn ${formatVnd(late)}` : 'Không có khoản quá hạn'}</small></a>}
        <a class="kpi wide-only" href="/quan-tri/dang-ky-dai-ly"><span>Đăng ký chờ duyệt</span><strong>{waiting}</strong><small>Xem đơn đăng ký ›</small></a>
      </div>
      {waiting > 0 && <a class="dlr-wait" href="/quan-tri/dang-ky-dai-ly"><span>{waiting} đăng ký đại lý chờ duyệt</span><span>Xem ›</span></a>}
      {rows.length > 0 && (
        <section class="ad-card toolbar dlr-bar">
          <form method="get" action="/quan-tri/dai-ly" data-autosubmit>
            {filter.tab && <input type="hidden" name="loc" value={filter.tab} />}
            <div class="ad-search"><FindBox q={q} placeholder="Tìm tên, SĐT, email, MST" /></div>
            <input type="checkbox" id="dlr-more" class="dlr-more" checked={Object.keys(active).length > 0} />
            <label for="dlr-more" class="btn">Bộ lọc</label>
            <div class="filters">
              <FilterSelect name="nhom" label="Nhóm" value={filter.group} options={[['none', 'Chưa có nhóm'], ...groups.map((g): [string, string] => [g.id, g.name])]} />
              <FilterSelect name="sale" label="Sale" value={filter.sale} options={[['none', 'Chưa có sale'], ...sales]} />
              <FilterSelect name="tham-gia" label="Tham gia" value={filter.joined} options={JOINED_FILTER} />
              {Object.keys(active).length > 0 && <a href={`/quan-tri/dai-ly${q ? `?q=${encodeURIComponent(q)}` : ''}`}>Xoá bộ lọc</a>}
            </div>
          </form>
          <div class="tabs">
            <a href={href()} class={filter.tab ? '' : 'on'}>Tất cả <b>{matched.length}</b></a>
            {tabs.map(({ k, n }) => <a href={href(k)} class={filter.tab === k ? 'on' : ''}>{DEALER_TAB_LABEL[k]} <b>{n}</b></a>)}
          </div>
        </section>
      )}
      {shown.length === 0 && (rows.length
        ? <EmptyList title="Không tìm thấy đại lý phù hợp" text="Thử tên, số điện thoại hoặc bộ lọc khác."><a class="btn" href="/quan-tri/dai-ly">Xoá tìm và lọc</a></EmptyList>
        : <EmptyList title="Chưa có đại lý" text={canEdit ? 'Bấm "+ Thêm đại lý" để tạo đại lý đầu tiên.' : undefined} />)}
      {shown.length > 0 && (
        <div class={debts ? 'dlr-list' : 'dlr-list no-debt'}>
          <div class="dlr dlr-head" aria-hidden="true"><span>Đại lý</span><span>Liên hệ</span><span>Nhóm giá</span><span>Doanh số 12 tháng</span>{debts && <span class="num">Còn nợ</span>}<span>Sale phụ trách</span><span /></div>
          {pg.rows.map((r) => {
            const title = titleOf(r);
            const person = r.contact_name || (title !== r.name ? r.name : null);
            const { current, next, missing } = r.rank;
            const debt = owes.get(r.id);
            return (
              <article class="dlr">
                <div class="who-ava"><Initial name={title} /><span><a class="d-name" href={`/quan-tri/dai-ly/${r.id}`}>{title}</a>{title !== r.email && <span class="muted c-mail">{r.email}</span>}</span></div>
                <div class="d-contact">{person && <span>{person}</span>}{r.contact_phone && <a class="c-call" href={`tel:${r.contact_phone}`} aria-label={`Gọi ${person || title}: ${r.contact_phone}`}>{r.contact_phone}</a>}{!person && !r.contact_phone && <span class="muted">Chưa có liên hệ</span>}<ZaloButton phone={r.zalo_phone} name={title} /></div>
                <div class="d-group"><span class={r.group_name ? 'st st-confirmed' : 'st st-pending_payment'}>{r.group_name ?? 'Chưa có nhóm'}</span>
                  {r.group_name && (r.group_ends_at ? <small class={termOver(r) ? 'err' : termSoon(r) ? 'warn' : 'muted'}>{termOver(r) ? 'đã hết hạn' : termSoon(r) ? 'hết hạn' : 'đến'} {fmtDay(r.group_ends_at)}</small> : <small class="muted">không thời hạn</small>)}</div>
                <div class="d-sales"><span><strong class={r.sales ? undefined : 'muted'}>{formatVnd(r.sales)}</strong> <small class="muted">{r.all_orders === 0 ? 'Chưa có đơn' : `${r.orders} đơn`}</small></span>
                  {r.promote ? <><span class="meter" aria-hidden="true"><i style="width:100%" /></span><small class="up">Đã đủ mức {tierName(r.suggest!.name)}</small></>
                    : next ? <><span class="meter" aria-hidden="true"><i style={`width:${Math.floor((r.sales / (r.sales + missing)) * 100)}%`} /></span><small class="muted">Còn {formatVnd(missing)} lên {next.name}</small></>
                    : current && <small class="muted">Đang ở hạng cao nhất</small>}</div>
                {debts && <div class="d-debt">{debt ? <a href={`/quan-tri/cong-no/${r.id}`} aria-label={`Công nợ của ${title}: ${formatVnd(debt.owed)}`}><span class="narrow-only">Nợ </span>{formatVnd(debt.owed)}</a> : <span class="muted">Không nợ</span>}{debt && debt.overdue > 0 && <small class="err">Quá hạn {formatVnd(debt.overdue)}</small>}</div>}
                <div class="d-sale"><span class="narrow-only muted">Sale phụ trách</span><SaleName r={r} /></div>
                <div class="d-act">
                  {r.contact_phone && <a class="btn narrow-only" href={`tel:${r.contact_phone}`} aria-label={`Gọi ${person || title}`}>Gọi</a>}
                  <span class="narrow-only"><ZaloButton phone={r.zalo_phone} name={title} /></span>
                  {canEdit && r.suggest && <form method="post" action={`/quan-tri/dai-ly/${r.id}/ap-dung-hang`} data-confirm={`${r.promote ? 'Đưa' : 'Chuyển'} ${title} ${r.promote ? 'lên' : 'sang'} ${tierName(r.suggest.name)}? Giá đại lý sẽ đổi theo nhóm này từ hôm nay.`}>{csrf}<input type="hidden" name="group_id" value={r.suggest.id} /><button class={r.promote ? 'btn primary' : 'btn'}>{r.promote ? `Lên ${tierName(r.suggest.name)}` : `Đổi sang ${tierName(r.suggest.name)}`}</button></form>}
                  {canEdit ? <button type="button" class="btn" data-dialog={`dealer-${r.id}`}>{r.group_id || r.suggest ? 'Sửa hồ sơ' : 'Chọn nhóm'}</button> : <a class="btn" href={`/quan-tri/dai-ly/${r.id}`}>Chi tiết</a>}
                </div>
              </article>
            );
          })}
        </div>
      )}
      {canEdit && pg.rows.map((r) => {
        const title = titleOf(r);
        const editing = !!form && r.id === editId;
        const saved: Record<string, string> = { company_name: r.company_name ?? '', contact_name: r.contact_name ?? '', contact_phone: r.contact_phone ?? '', address: r.address ?? '', tax_code: r.tax_code ?? '', group_id: r.group_id ?? '', starts_on: r.group_starts_at ? vnDay(r.group_starts_at) : '', ends_on: r.group_ends_at ? vnDay(r.group_ends_at) : '' };
        return (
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
        );
      })}
      <Pager base="/quan-tri/dai-ly" q={q} extra={{ ...(filter.tab ? { loc: filter.tab } : {}), ...active }} page={pg.page} pages={pg.pages} total={pg.total} />
    </AdminLayout>
  );
}

type DealerChartData = Awaited<ReturnType<typeof import('../data/dealer-stats').dealerCharts>>;
const monthName = (m: string) => `T${Number(m.slice(5))}/${m.slice(0, 4)}`;

function DealerCharts({ id, c }: { id: string; c: DealerChartData }) {
  const { range, months } = c;
  const first = months[0]!.month; const last = months[months.length - 1]!.month;
  const period: Record<string, string> = range.preset ? (range.preset === 12 ? {} : { ky: String(range.preset) }) : { tu: first, den: last };
  const href = (q: Record<string, string>) => { const u = new URLSearchParams(q).toString(); return `/quan-tri/dai-ly/${id}${u ? '?' + u : ''}#bieu-do`; };
  const sortQ: Record<string, string> = c.sort === 'so-luong' ? { theo: 'so-luong' } : {};
  const max = Math.max(1, ...months.map((m) => m.sales));
  const best = months.reduce((a, m) => (m.sales > a.sales ? m : a), months[0]!);
  const value = (p: DealerChartData['top'][number]) => (c.sort === 'so-luong' ? p.quantity : p.amount);
  const topMax = Math.max(1, ...c.top.map(value));
  const years = new Set(months.map((m) => m.month.slice(0, 4))).size;
  const step = Math.ceil(months.length / 12);
  return (
    <div class="dc" id="bieu-do">
      <section class="ad-card dc-sales">
        <div class="dc-head">
          <div><h2>Doanh số theo thời gian</h2><p class="muted">Đơn đã giao, không gồm phí ship</p></div>
          <nav class="dc-pick" aria-label="Khoảng thời gian">
            {([3, 6, 12] as const).map((n) => <a href={href({ ...(n === 12 ? {} : { ky: String(n) }), ...sortQ })} class={range.preset === n ? 'on' : ''}>{n} tháng</a>)}
            <details class={range.preset ? '' : 'on'}>
              <summary>Tuỳ chọn</summary>
              <form method="get" action={`/quan-tri/dai-ly/${id}#bieu-do`}>
                {c.sort === 'so-luong' && <input type="hidden" name="theo" value="so-luong" />}
                <label>Từ tháng<input type="month" name="tu" value={first} required /></label>
                <label>Đến tháng<input type="month" name="den" value={last} required /></label>
                <button class="btn primary">Xem</button>
              </form>
            </details>
          </nav>
        </div>
        {c.orders === 0 ? (
          <div class="dc-none"><strong>Chưa có đơn đã giao</strong><span>Biểu đồ sẽ hiện khi đại lý có đơn giao xong trong khoảng này.</span></div>
        ) : (
          <>
            <p class="dc-sum">Tổng {formatVnd(c.sales)} · {c.orders} đơn · <span>cao nhất {monthName(best.month)}: {formatVnd(best.sales)}</span></p>
            <div class="dc-bars" role="img" aria-label="Biểu đồ doanh số theo tháng, số liệu có trong bảng bên dưới">
              {months.map((m, i) => (
                <div class={m === best ? 'best' : ''} title={`${monthName(m.month)}: ${formatVnd(m.sales)} (${m.orders} đơn)`}>
                  <span class="dc-col">{m === best && <em>{shortVnd(m.sales)}</em>}{m.sales > 0 && <i style={`height:${Math.max(2, (m.sales / max) * 100).toFixed(1)}%`} />}</span>
                  <small>{i % step === 0 ? `T${Number(m.month.slice(5))}${years > 1 && (i === 0 || m.month.endsWith('-01')) ? `/${m.month.slice(2, 4)}` : ''}` : ''}</small>
                </div>
              ))}
            </div>
          </>
        )}
        <details class="dc-more">
          <summary>Xem bảng số</summary>
          <table><thead><tr><th>Tháng</th><th class="num">Số đơn</th><th class="num">Doanh số</th></tr></thead>
            <tbody>{[...months].reverse().map((m) => <tr><td>{monthName(m.month)}</td><td class="num">{m.orders}</td><td class="num">{formatVnd(m.sales)}</td></tr>)}</tbody></table>
        </details>
      </section>
      <section class="ad-card dc-top">
        <h2>Sản phẩm đại lý mua nhiều nhất</h2>
        <p class="muted">Cùng khoảng thời gian với biểu đồ doanh số</p>
        <nav class="dc-pick" aria-label="Xếp theo">
          <a href={href(period)} class={c.sort === 'tien' ? 'on' : ''}>Theo tiền</a>
          <a href={href({ ...period, theo: 'so-luong' })} class={c.sort === 'so-luong' ? 'on' : ''}>Theo số lượng</a>
        </nav>
        {c.top.length === 0 ? <div class="dc-none"><strong>Chưa mua sản phẩm nào</strong></div> : (
          <ol>
            {c.top.map((p) => (
              <li>
                {p.image_key ? <img src={mediaUrl(p.image_key)} alt="" loading="lazy" width="42" height="42" /> : <span class="none" aria-hidden="true"><Ic name="box" size={18} /></span>}
                <div>
                  <div class="dc-line"><strong>{p.name}</strong><b>{c.sort === 'so-luong' ? `${p.quantity} cái` : shortVnd(p.amount)}</b></div>
                  <span class="dc-meter"><i style={`width:${((value(p) / topMax) * 100).toFixed(1)}%`} /></span>
                  <small class="muted">{p.sku} · {c.sort === 'so-luong' ? formatVnd(p.amount) : `${p.quantity} cái`}</small>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

export function DealerDetailPage({ staff, d, charts, flash }: { charts: DealerChartData; staff: Staff; d: { acc: DealerSale & { id: string; email: string; name: string | null; company_name: string | null; tax_code: string | null; contact_name: string | null; contact_phone: string | null; address: string | null; group_name: string | null; group_starts_at: number | null; group_ends_at: number | null; zalo_phone?: string | null }; sales: number; orders: number; byMonth: { month: string; sales: number; orders: number }[]; rank: RankResult; orders_list: { code: string; status: string; total: number; on_credit: number; created_at: number; invoice_no: string | null; invoice_date: number | null }[]; debt: { owed: number; overdue: number } }; flash?: Flash }) {
  return (
    <AdminLayout title="Chi tiết đại lý" staff={staff} nav="dealers" parent={DEALERS}>
      <PageHead title={d.acc.company_name || d.acc.name || d.acc.email} back={DEALERS} sub={d.acc.email}><ZaloButton phone={d.acc.zalo_phone} name={d.acc.company_name || d.acc.name || d.acc.email} />{can(staff, 'customers.write') && <a class="btn" href={`/quan-tri/dai-ly?q=${encodeURIComponent(d.acc.email)}`}>Sửa hồ sơ</a>}</PageHead>
      <FlashMsg f={flash} />
      <div class="kpis">
        <div class="kpi"><span>Doanh số 12 tháng</span><strong>{formatVnd(d.sales)}</strong><small>{d.orders} đơn đã giao</small></div>
        <div class="kpi"><span>Hạng đạt được</span><strong>{d.rank.current?.name ?? '—'}</strong><small>{d.rank.next ? `Còn thiếu ${formatVnd(d.rank.missing)} để lên ${d.rank.next.name}` : 'Không còn hạng cao hơn'}</small></div>
        {can(staff, 'debts.read') && <div class={d.debt.overdue ? 'kpi bad' : 'kpi'}><span>Đang nợ</span><strong>{formatVnd(d.debt.owed)}</strong><small>{d.debt.overdue ? `Quá hạn ${formatVnd(d.debt.overdue)} · ` : ''}<a href={`/quan-tri/cong-no/${d.acc.id}`}>Xem công nợ</a></small></div>}
      </div>
      <DealerCharts id={d.acc.id} c={charts} />
      <section class="ad-card">
        <h2>Thông tin đại lý</h2>
        <dl class="facts">
          <div><dt>Nhóm</dt><dd>{d.acc.group_name ?? 'Chưa có'}{d.acc.group_starts_at ? <small class="muted"> từ {vnDay(d.acc.group_starts_at)}{d.acc.group_ends_at ? ` đến ${vnDay(d.acc.group_ends_at)}` : ', không giới hạn'}</small> : null}</dd></div>
          <div><dt>Sale phụ trách</dt><dd><SaleName r={d.acc} /></dd></div>
          {(d.acc.contact_name || d.acc.contact_phone) && <div><dt>Người liên hệ</dt><dd>{d.acc.contact_name}{d.acc.contact_name && d.acc.contact_phone && ' · '}{d.acc.contact_phone && <a href={`tel:${d.acc.contact_phone}`}>{d.acc.contact_phone}</a>}</dd></div>}
          {d.acc.address && <div><dt>Địa chỉ</dt><dd>{d.acc.address}</dd></div>}
          {d.acc.tax_code && <div><dt>Mã số thuế</dt><dd>{d.acc.tax_code}</dd></div>}
        </dl>
      </section>
      <h2 class="sec">Đơn hàng gần đây</h2>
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

const Kpi = ({ label, icon, value, note, hot, bad, href }: { label: string; icon: AdminIcon; value: string; note: string; hot?: boolean; bad?: boolean; href?: string }) => {
  const body = <>
    <span>{label}<Ic name={icon} size={16} /></span>
    <strong class={value.length > 11 ? 'long' : ''}>{value}</strong>
    <small class={bad ? 'err' : ''}>{note}</small>
  </>;
  const cls = hot ? 'kpi hot' : 'kpi';
  return href ? <a class={cls} href={href}>{body}</a> : <div class={cls}>{body}</div>;
};const Empty = ({ icon, text }: { icon: AdminIcon; text: string }) => <p class="empty"><Ic name={icon} />{text}</p>;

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
  // Thẻ chỉ có khi nhân viên được xem số liệu đó, nên trang đích cũng mở được. Khoảng ngày khớp cách tính ở thẻ.
  const today = vnDay(Date.now());
  const monthStart = `${today.slice(0, 8)}01`;
  const lastMonthEnd = vnDay(vnMonthStart(Date.now()) - 1);
  const report = (from: string, to: string) => `/quan-tri/bao-cao?from=${from}&to=${to}`;
  const newOrders = d.orders && <Kpi href="/quan-tri/don-hang?ngay=hom-nay" label="Đơn mới hôm nay" icon="bag" value={String(d.orders.today)} note={`Tháng này ${d.orders.month} đơn`} hot={d.orders.today > 0} />;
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
            {d.sales && <Kpi href={report(today, today)} label="Doanh thu hôm nay" icon="chart" value={formatVnd(d.sales.today)} note={`Hôm qua ${formatVnd(d.sales.yesterday)} (${pct(d.sales.today, d.sales.yesterday)})`} />}
            {d.sales && <Kpi href={report(monthStart, today)} label="Doanh thu tháng này" icon="calendar" value={formatVnd(d.sales.month)} note={`Cùng kỳ tháng trước ${formatVnd(d.sales.lastMonthSamePeriod)} (${pct(d.sales.month, d.sales.lastMonthSamePeriod)})`} />}
            {d.sales && <Kpi href={report(`${lastMonthEnd.slice(0, 8)}01`, lastMonthEnd)} label="Cả tháng trước" icon="chart" value={formatVnd(d.sales.lastMonth)} note="Tính theo ngày giao, không gồm ship" />}
            {newOrders}
            {d.debts && <Kpi href="/quan-tri/cong-no" label="Công nợ phải thu" icon="card" value={formatVnd(d.debts.owed)} bad={d.debts.overdue > 0} note={d.debts.overdue ? `Quá hạn ${formatVnd(d.debts.overdue)} (${d.debts.overdueCustomers} khách)` : `${d.debts.customers} khách đang nợ, chưa quá hạn`} />}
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
                  <div>{days.map((x) => <a href={report(x.day, x.day)} title={`${x.day}: ${formatVnd(x.revenue)} (${x.orders} đơn)`} aria-label={`Báo cáo ngày ${x.day}: ${formatVnd(x.revenue)}`}>{total > 0 && <i style={`height:${Math.round((x.revenue / max) * 100)}%`}></i>}</a>)}</div>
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
                  <ul>{d.sales.top.map((t) => <li><div>{can(staff, 'products.read') ? <a href={`/quan-tri/san-pham?q=${encodeURIComponent(t.sku)}`}>{t.name}</a> : t.name}<small>{t.sku} · {t.quantity} cái</small></div><div><b>{formatVnd(t.revenue)}</b></div></li>)}</ul>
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
      <PageHead title="Bán lẻ" sub={<>Chỉ tính khách lẻ (không gồm đại lý). Kỳ {fmtDay(r.from)} đến {fmtDay(r.to - 1)}, so với {r.days} ngày liền trước. Doanh thu là tiền hàng của đơn đã giao, không gồm phí ship.</>} />
      <div class="tabs">{[7, 30, 90].map((d) => <a href={`/quan-tri/ban-le?ngay=${d}`} class={r.days === d ? 'on' : ''}>{d} ngày</a>)}</div>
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
