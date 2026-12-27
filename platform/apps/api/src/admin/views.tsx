import type { Child } from 'hono/jsx';
import { FAVICON, Logo, TOUCH_ICON } from '../web/brand';
import type { Staff } from './auth';
import { can } from './auth';
import { Ic, type AdminIcon } from './icons';
import { PAY_STATE_LABEL, payStateOf } from '../data/pay-state';
import { avatarUrl } from '../data/staff-avatar';
import { INVOICE_EDIT, isCourier, REFUND_VIEW } from './permissions';
import { vnDay } from '../lib/vn-time';

export const fmtTime = (ms: number | null | undefined) => (ms ? new Date(ms).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false }) : '');
export const fmtDay = (ms: number) => new Date(ms).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
export const PAY_LABEL: Record<string, string> = { cod: 'COD', bank_transfer: 'Chuyển khoản', payos: 'PayOS', vnpay: 'VNPay', momo: 'MoMo' };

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
        <link rel="apple-touch-icon" href={TOUCH_ICON} />
        <link rel="icon" href={FAVICON} type="image/svg+xml" />
        <link rel="preload" href="/assets/inter-latin.woff2" as="font" type="font/woff2" crossorigin="" />
        <link rel="preload" href="/assets/inter-vietnamese.woff2" as="font" type="font/woff2" crossorigin="" />
        <link rel="stylesheet" href="/assets/admin.css?v=55" />
        {nav && SETTINGS_KEYS.includes(nav) && <link rel="stylesheet" href="/assets/admin-settings.css?v=8" />}
        <script src="/assets/admin-menu.js?v=1"></script>
        <script src="/assets/pwa.js?v=2" defer></script>
        <script src="/assets/ios-install.js?v=2" defer></script>
        <script src="/assets/webp.js?v=1" defer></script>
        <script src="/assets/admin.js?v=29" defer></script>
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
              <a href="/quan-tri/tong-quan" class="ad-brand"><img class="ad-mark" src={FAVICON} alt="" width="35" height="35" /><Logo sub="Quản trị" /></a>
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

type NavKey = 'home' | 'deliveries' | 'account' | 'retail' | 'orders-retail' | 'orders-dealer' | 'preorders' | 'customers' | 'groups' | 'dealers' | 'sales' | 'bonus' | 'my-sales' | 'dealer-apps' | 'debts' | 'refunds' | 'products' | 'categories' | 'stock' | 'coupons' | 'warranty' | 'posts' | 'audit' | 'notify' | 'export' | 'report' | 'staff' | 'roles' | 'cfg-storefront' | 'cfg-shipping' | 'cfg-payment';
const SETTINGS_KEYS: NavKey[] = ['account', 'categories', 'notify', 'staff', 'roles', 'audit', 'cfg-storefront', 'cfg-shipping', 'cfg-payment'];
interface NavItem { key: NavKey; path: string; label: string; icon: AdminIcon; show: boolean }
/** Menu dọc, nhóm theo chức năng. Chỉ hiện mục nhân viên được phép; nhóm rỗng thì ẩn. */
interface NavGroup { title: string; items: NavItem[]; settings?: boolean }
function navGroups(staff: Staff): NavGroup[] {
  const owner = can(staff, '*');
  const groups: NavGroup[] = [
    { title: '', items: [
      { key: 'home', path: 'tong-quan', label: 'Tổng quan', icon: 'grid', show: true },
      { key: 'deliveries', path: 'don-toi-giao', label: 'Đơn tôi giao', icon: 'truck', show: isCourier(staff) },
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
    { title: 'Website', items: [
      { key: 'posts', path: 'bai-viet', label: 'Bài viết', icon: 'doc', show: can(staff, 'posts.write') },
    ] },
    { title: 'Khách lẻ', items: [
      { key: 'customers', path: 'khach-hang', label: 'Khách hàng', icon: 'person', show: can(staff, 'customers.read') },
      { key: 'warranty', path: 'bao-hanh', label: 'Bảo hành', icon: 'shield', show: can(staff, 'warranty.read') },
    ] },
    { title: 'Đại lý', items: [
      { key: 'dealers', path: 'dai-ly', label: 'Đại lý', icon: 'store', show: can(staff, 'customers.read') },
      { key: 'groups', path: 'nhom-khach', label: 'Nhóm khách', icon: 'person', show: can(staff, 'customers.read') },
      { key: 'dealer-apps', path: 'dang-ky-dai-ly', label: 'Đăng ký đại lý', icon: 'doc', show: can(staff, 'customers.read') },
      { key: 'sales', path: 'phan-cong-sale', label: 'Phân công sale', icon: 'person', show: can(staff, 'sales.assign') },
      { key: 'debts', path: 'cong-no', label: 'Công nợ', icon: 'card', show: can(staff, 'debts.read') },
    ] },
    { title: 'Nhân sự', items: [
      { key: 'bonus', path: 'luong-thuong-sale', label: 'Lương thưởng', icon: 'card', show: can(staff, 'payroll.write') },
    ] },
    { title: 'Báo cáo', items: [
      { key: 'report', path: 'bao-cao', label: 'Báo cáo', icon: 'chart', show: can(staff, 'reports.read') },
      { key: 'retail', path: 'ban-le', label: 'Bán lẻ', icon: 'bag', show: can(staff, 'reports.read') },
      { key: 'export', path: 'xuat-misa', label: 'Xuất MISA', icon: 'out', show: can(staff, 'exports.write') },
    ] },
    // Ít dùng: nằm trong menu tài khoản ở đáy, không lẫn với việc hằng ngày.
    { title: 'Cài đặt', settings: true, items: [
      { key: 'cfg-storefront', path: 'cau-hinh-ban-hang', label: 'Bán hàng trên web', icon: 'store', show: owner },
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
/** Chữ đầy đủ trên máy tính, chữ ngắn trên điện thoại. */
export const Label = ({ full, short }: { full: string; short: string }) => <><span class="d-only">{full}</span><span class="m-only">{short}</span></>;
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

export type Flash = { ok?: string; err?: string };
export const FlashMsg = ({ f }: { f?: Flash }) => <>{f?.ok && <p class="ok" role="status">{f.ok}</p>}{f?.err && <p class="err" role="alert">{f.err}</p>}</>;

export const Search = ({ action, q, placeholder }: { action: string; q?: string; placeholder: string }) => (
  <section class="ad-card toolbar"><form class="ad-search" method="get" action={action}><FindBox q={q} placeholder={placeholder} /></form></section>
);
export const STATUS_VI: Record<string, string> = { draft: 'Nháp', active: 'Đang bán', hidden: 'Ẩn', discontinued: 'Ngừng kinh doanh' };
/** Chữ cái đầu của tên gọi (từ cuối cùng bắt đầu bằng chữ): "Dai ly 2212" ra L, không ra 2. */
const initialOf = (name: string) => { const words = name.trim().split(/\s+/); return ([...(words.reverse().find((w) => /^\p{L}/u.test(w)) ?? words[0]!)][0] ?? '?').toUpperCase(); };
/** Khách chưa có ảnh: chữ cái đầu của tên trên nền màu, mỗi người giữ một màu cố định. */
export const Initial = ({ name }: { name: string }) => <span class={`ini ini-${[...name].reduce((n, ch) => n + ch.codePointAt(0)!, 0) % 6}`} aria-hidden="true">{initialOf(name)}</span>;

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
};export const Empty = ({ icon, text }: { icon: AdminIcon; text: string }) => <p class="empty"><Ic name={icon} />{text}</p>;
