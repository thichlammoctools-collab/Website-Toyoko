import { ZaloButton } from './zalo';
import { Pager } from './pager';
import type { CourierOption } from '../data/courier';
import type { Child } from 'hono/jsx';
import { formatVnd, ORDER_STATUS_LABEL, ORDER_STATUSES, type OrderStatus } from '@toyoko/shared';
import type { AdminOrderRow } from '../data/admin-orders';
import { PAY_FILTER_LABEL, PAY_FILTERS, type PayFilter } from '../data/pay-state';
import { DEBT_METHODS, ORDER_METHODS } from '../data/receipts';
import { can, type Staff } from './auth';
import { shortVnd } from './format';
import { Ic, type AdminIcon } from './icons';
import { METHOD_LABEL, PayDialog, PayList } from './payment-views';
import { REFUND_VIEW } from './permissions';
import { AdminLayout, fmtDay, FlashMsg, fmtTime, InvoiceNo, PayBadge, payState, PAY_LABEL, type Flash } from './views';

/** Danh sách, mục menu và tên gọi của từng loại đơn. */
export const ORDER_LIST = {
  retail: { nav: 'orders-retail', path: '/quan-tri/don-le', title: 'Đơn lẻ', create: '/quan-tri/don-hang/tao?loai=le' },
  dealer: { nav: 'orders-dealer', path: '/quan-tri/don-dai-ly', title: 'Đơn đại lý', create: '/quan-tri/don-hang/tao?loai=dai-ly' },
} as const;
const lower = (s: string) => s[0]!.toLowerCase() + s.slice(1);

/** Ô theo dõi nhanh ở đầu trang đơn đại lý, theo thứ tự xử lý. `todo` là việc cửa hàng đang phải làm nên tô đỏ khi có đơn. Mỗi trạng thái nằm trong đúng một ô. */
export const ORDER_BOARD: { label: string; statuses: OrderStatus[]; todo?: AdminIcon }[] = [
  { label: 'Mới đặt', statuses: ['pending_payment'] },
  { label: 'Chờ xác nhận', statuses: ['pending_confirm'], todo: 'clock' },
  { label: 'Cần đóng gói', statuses: ['confirmed', 'packing'], todo: 'box' },
  { label: 'Đang giao', statuses: ['handed_over', 'shipping'] },
  { label: 'Đã giao', statuses: ['delivered', 'completed'] },
  { label: 'Hoàn hàng', statuses: ['returning', 'returned'] },
  { label: 'Đã huỷ', statuses: ['cancelled'] },
];

const timeOf = (ms: number) => new Date(ms).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false });
const payMethod = (o: { on_credit: number; payment_method: string }) => (o.on_credit ? 'Công nợ' : PAY_LABEL[o.payment_method] ?? o.payment_method);
/** Đơn đang đóng gói mà kho đã đối chiếu xong thì gọi là "Đã đóng gói": việc còn lại là giao cho bên vận chuyển. */
const StatusPill = ({ o }: { o: { status: OrderStatus; packed_at?: number | null } }) => (o.status === 'packing' && o.packed_at ? <span class="st st-packed">Đã đóng gói</span> : <span class={`st st-${o.status}`}>{ORDER_STATUS_LABEL[o.status]}</span>);

/** Tiền hoàn của đơn. Hai số này chỉ có khi người xem được phép xem hoàn tiền. */
const RefundPill = ({ o }: { o: AdminOrderRow }) => <>{!!o.refund_pending && <span class="st rf rf-wait">Chờ hoàn</span>}{!!o.refunded && <span class="st rf rf-done">Đã hoàn</span>}</>;
const RefundSum = ({ o }: { o: AdminOrderRow }) => <>{!!o.refund_pending && <small>Chờ hoàn {formatVnd(o.refund_pending)}</small>}{!!o.refunded && <small>Đã hoàn {formatVnd(o.refunded)}</small>}</>;

/** Số đơn và tổng tiền theo trạng thái. Bấm vào ô thì bỏ từ khoá và lọc thanh toán, để danh sách khớp đúng số trên ô. */
const OrderBoard = ({ base, status, counts, values }: { base: string; status?: string; counts: Record<string, number>; values: Record<string, number> }) => {
  const sum = (m: Record<string, number>, keys: readonly string[]) => keys.reduce((n, k) => n + (m[k] ?? 0), 0);
  const tiles = [{ label: 'Tất cả đơn', statuses: undefined, todo: undefined }, ...ORDER_BOARD];
  return (
    <nav class="order-board" aria-label="Theo dõi nhanh trạng thái đơn hàng">
      {tiles.map((t) => {
        const key = t.statuses?.join(','); const n = sum(counts, t.statuses ?? ORDER_STATUSES); const v = sum(values, t.statuses ?? ORDER_STATUSES);
        return <a href={key ? `${base}?status=${key}` : base} class={t.todo && n ? 'hot' : n ? '' : 'zero'} aria-current={(status ?? '') === (key ?? '') ? 'true' : undefined}><span>{t.label}</span>{t.todo && n > 0 && <Ic name={t.todo} size={16} />}<strong>{n}</strong><small title={formatVnd(v)}>{shortVnd(v)}</small></a>;
      })}
    </nav>
  );
};

/** Thẻ xem nhanh một đơn ở cột phải của trang Đơn lẻ; admin.js đổi thẻ khi bấm hình con mắt. */
const Peek = ({ o, hidden }: { o: AdminOrderRow; hidden: boolean }) => (
  <div class="peek" id={`xem-${o.code}`} hidden={hidden}>
    <strong class="peek-code">{o.code}</strong>
    <div><StatusPill o={o} /> <RefundPill o={o} /></div>
    <dl>
      <div><dt>Khách hàng</dt><dd>{o.customer_name}<small>{o.customer_phone}</small></dd></div>
      <div><dt>Ngày đặt</dt><dd>{fmtDay(o.created_at)}</dd></div>
      <div><dt>Giờ đặt</dt><dd>{timeOf(o.created_at)}</dd></div>
      <div><dt>Thanh toán</dt><dd>{payMethod(o)} <PayBadge o={o} /><RefundSum o={o} /></dd></div>
    </dl>
    <p class="peek-sum"><span>Tổng tiền</span><strong>{formatVnd(o.total)}</strong></p>
    <a class="btn danger block" href={`/quan-tri/don-hang/${o.code}`}>Xem chi tiết đơn<Ic name="arr" size={15} /></a>
  </div>
);

export function OrdersPage(p: { staff: Staff; rows: AdminOrderRow[]; total: number; page: number; pages: number; counts: Record<string, number>; values: Record<string, number>; pendingRefunds: number; status?: string; q?: string; type?: 'retail' | 'dealer'; pay?: PayFilter; oldest?: boolean; today?: boolean; waiting?: { code: string; customer_name: string } | null }) {
  const list = p.type && ORDER_LIST[p.type];
  const retail = p.type === 'retail';
  const base = list ? list.path : '/quan-tri/don-hang';
  const title = list ? list.title : 'Tất cả đơn hàng';
  const canCreate = (t: 'retail' | 'dealer') => can(p.staff, 'orders.write') && (t === 'retail' || can(p.staff, 'customers.read')) && (!p.type || p.type === t);
  const href = (o: Record<string, string | number | undefined>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ status: p.status, q: p.q, pay: p.pay, sap: p.oldest ? 'cu' : undefined, ngay: p.today ? 'hom-nay' : undefined, ...o })) if (v !== undefined && v !== '' && !(k === 'page' && Number(v) === 1)) u.set(k, String(v));
    const s = u.toString();
    return base + (s ? '?' + s : '');
  };
  const picked = (p.status ?? '').split(',').filter(Boolean);
  const allCount = Object.values(p.counts).reduce((a, b) => a + b, 0);
  const waiting = p.counts.pending_confirm ?? 0;
  const onlyWaiting = p.status === 'pending_confirm';
  const filters = [picked.length ? picked.map((s) => ORDER_STATUS_LABEL[s as OrderStatus] ?? s).join(', ') : 'Tất cả trạng thái', p.pay && PAY_FILTER_LABEL[p.pay], p.q && `từ khoá “${p.q}”`, p.today && 'đặt hôm nay'].filter(Boolean).join(' · ');
  const from = (p.page - 1) * 25;
  // Danh sách trống: chưa có đơn nào, đã đóng gói hết, hoặc bộ lọc không khớp
  const filtered = !!(p.status || p.q || p.pay || p.today);
  const empty = p.rows.length > 0 ? null
    : allCount === 0 && !p.q && !p.pay && !p.today ? {
      title: `Chưa có ${p.type ? lower(title) : 'đơn hàng'} nào`,
      text: retail ? 'Đơn khách đặt trên web và đơn nhân viên tạo sẽ hiện ở đây.' : 'Đơn đại lý tự đặt và đơn nhân viên tạo sẽ hiện ở đây.',
      acts: (['retail', 'dealer'] as const).filter(canCreate).map((t) => <a class="btn primary" href={ORDER_LIST[t].create}>Tạo {t === 'retail' ? 'đơn khách lẻ' : 'đơn đại lý'}</a>),
    }
    : p.status === 'confirmed,packing' && !p.q && !p.pay ? {
      title: 'Đã đóng gói hết',
      text: 'Không còn đơn nào chờ đóng gói. Đơn mới được xác nhận sẽ hiện ở đây.',
      acts: [<a class="btn" href="/quan-tri/tong-quan">Về Tổng quan</a>, <a class="btn primary" href={`${base}?status=handed_over,shipping`}>Xem đơn đang giao</a>],
    }
    : {
      title: 'Không tìm thấy đơn nào',
      text: `Không có đơn nào khớp: ${filters}. Kiểm tra lại từ khoá hoặc bỏ bộ lọc.`,
      acts: [filtered && <a class="btn" href={base}>Xoá bộ lọc</a>, p.q && (p.status || p.pay) && <a class="btn primary" href={href({ status: undefined, pay: undefined, page: 1 })}>Tìm trong tất cả đơn</a>],
    };
  const tabs = (
    <div class="tabs">
      <a href={href({ status: undefined, ngay: undefined, page: 1 })} class={!p.status ? 'on' : ''}>Tất cả <b>{allCount}</b></a>
      {ORDER_STATUSES.filter((s) => p.counts[s]).map((s) => <a href={href({ status: s, ngay: undefined, page: 1 })} class={picked.includes(s) ? 'on' : ''}>{ORDER_STATUS_LABEL[s]} <b>{p.counts[s]}</b></a>)}
    </div>
  );
  const pay = <select name="pay" aria-label="Trạng thái thanh toán"><option value="">Mọi thanh toán</option>{PAY_FILTERS.map((k) => <option value={k} selected={p.pay === k}>{PAY_FILTER_LABEL[k]}</option>)}</select>;
  const search = (
    <form class="ad-search order-search" method="get">
      {p.status && <input type="hidden" name="status" value={p.status} />}
      {p.oldest && <input type="hidden" name="sap" value="cu" />}
      {p.today && <input type="hidden" name="ngay" value="hom-nay" />}
      {pay}
      <label class="find"><Ic name="search" /><input name="q" value={p.q ?? ''} placeholder={p.type === 'dealer' ? 'Mã đơn, SĐT, tên đại lý, số hóa đơn' : 'Mã đơn, SĐT, tên khách, số hóa đơn'} aria-label="Tìm đơn" /></label>
      <button class="btn primary">Tìm đơn</button>
      <button type="button" class="btn" data-order-scan><Ic name="scan" />Quét mã đơn</button>
      <a class="sort" href={href({ sap: p.oldest ? undefined : 'cu', page: 1 })} title="Đổi thứ tự">{p.oldest ? 'Cũ nhất' : 'Mới nhất'}<Ic name="sort" size={15} /></a>
    </form>
  );
  const pager = <Pager page={p.page} pages={p.pages} total={p.total} per={25} href={(n) => href({ page: n })} />;
  return (
    <AdminLayout title={title} staff={p.staff} nav={list?.nav}>
      {p.pendingRefunds > 0 && can(p.staff, REFUND_VIEW) && <a class="alert" href="/quan-tri/hoan-tien">Có {p.pendingRefunds} yêu cầu hoàn tiền đang chờ xử lý →</a>}
      {p.today && <p class="alert">Đang xem đơn đặt hôm nay. <a href={href({ ngay: undefined, page: 1 })}>Xem mọi ngày</a></p>}
      <div class="ad-head">
        <h1>{title} <small>{p.total} đơn</small></h1>
        {(canCreate('retail') || canCreate('dealer')) && (
          <div class="actions">
            {canCreate('retail') && <a class="btn primary" href={ORDER_LIST.retail.create}>+ Tạo đơn lẻ</a>}
            {canCreate('dealer') && <a class="btn primary" href={ORDER_LIST.dealer.create}>+ Tạo đơn đại lý</a>}
          </div>
        )}
        <p class="sub">{retail ? 'Tìm theo mã đơn, lọc trạng thái và xem nhanh các đơn cần xác nhận.' : p.type ? 'Theo dõi đơn đại lý, thanh toán và tiến độ giao hàng.' : 'Đơn lẻ và đơn đại lý trong cùng một danh sách.'}</p>
      </div>
      <link rel="stylesheet" href="/assets/scan.css?v=2" />
      <script src="/assets/scan.js?v=1" defer></script>
      <script src="/assets/order-scan.js?v=1" defer></script>
      {retail && waiting > 0 && (
        <div class="banner">
          <i><Ic name="clock" size={20} /></i>
          <p><strong>{waiting} đơn chờ xác nhận</strong>{p.waiting && <span>{p.waiting.code} · {p.waiting.customer_name}{waiting > 1 ? ` và ${waiting - 1} đơn khác` : ''}</span>}</p>
          {onlyWaiting ? <span class="banner-tag">Đang xem đơn chờ</span> : <a class="banner-tag" href={`${base}?status=pending_confirm`}>Xem đơn chờ</a>}
        </div>
      )}
      {!retail && <OrderBoard base={base} status={p.status} counts={p.counts} values={p.values} />}
      <section class={`ad-card toolbar${retail ? ' tabs-first' : ''}`}>{search}{tabs}</section>
      <div class={retail && p.rows.length > 0 ? 'cols peek-cols' : ''}>
        {empty ? (
          <section class="ad-card empty-state"><h2>{empty.title}</h2><p>{empty.text}</p><div class="acts">{empty.acts}</div></section>
        ) : <section class="ad-card list-card">
          <div class="list-h"><h2>Danh sách {lower(title)}</h2><span>{p.rows.length} đơn hiển thị</span></div>
          <div class="table-wrap order-cards">
            <table>
              <thead><tr><th>Mã đơn</th><th>{p.type === 'dealer' ? 'Đại lý' : 'Khách hàng'}</th><th>Ngày đặt</th>{!retail && <th>Thanh toán</th>}<th class="num">Tổng tiền</th><th>Trạng thái</th>{retail && <th class="c-eye"><span class="vh">Xem nhanh</span></th>}</tr></thead>
              <tbody>
                {p.rows.map((o, i) => (
                  <tr class={retail && i === 0 ? 'on' : undefined}>
                    <td class="c-code"><a href={`/quan-tri/don-hang/${o.code}`}><strong>{o.code}</strong></a></td>
                    <td class="c-name">{o.company_name || o.customer_name} {!p.type && o.customer_type === 'dealer' && <span class="st">Đại lý</span>}<small>{o.company_name ? `${o.customer_name} · ` : ''}{o.customer_phone}</small></td>
                    <td class="c-day">{fmtDay(o.created_at)}<small>{timeOf(o.created_at)}</small></td>
                    {!retail && <td class="c-pay">{payMethod(o)} <PayBadge o={o} /></td>}
                    <td class="num c-sum"><strong>{formatVnd(o.total)}</strong>{retail && <small>{payMethod(o)}{o.refunded ? '' : ` · ${payState(o)}`}</small>}<RefundSum o={o} /></td>
                    <td class="c-st"><StatusPill o={o} /><RefundPill o={o} /></td>
                    {retail && <td class="c-eye"><a class="eye" href={`/quan-tri/don-hang/${o.code}`} data-peek={`xem-${o.code}`} aria-label={`Xem nhanh đơn ${o.code}`}><Ic name="eye" /></a></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p class="list-f"><span>Bộ lọc đang áp dụng: {filters}</span></p>
        </section>}
        {retail && p.rows.length > 0 && (
          <aside class="ad-card peek-card" aria-live="polite">
            <div class="list-h"><h2>Xem nhanh đơn</h2><Ic name="eye" /></div>
            {p.rows.map((o, i) => <Peek o={o} hidden={i > 0} />)}
          </aside>
        )}
      </div>
      {pager}
    </AdminLayout>
  );
}

type Detail = Awaited<ReturnType<typeof import('../data/admin-orders').getOrderDetail>>;
type Shipment = Awaited<ReturnType<typeof import('../data/shipments').getShipments>>;
export const CARRIER: Record<string, string> = { store: 'Tự giao / thủ công', ghn: 'GHN' };
const SHIP_STATUS: Record<string, string> = { created: 'đã tạo vận đơn', shipping: 'đang giao', delivered: 'đã giao', returning: 'đang hoàn về', returned: 'đã hoàn', cancelled: 'đã huỷ' };
type CreditState = Awaited<ReturnType<typeof import('../data/groups').creditOrderState>>;

/** Tiêu đề thẻ có ô biểu tượng, theo thiết kế trang chi tiết đơn. */
const Head = ({ icon, children, side }: { icon: AdminIcon; children: Child; side?: Child }) => <div class="card-h"><i><Ic name={icon} size={16} /></i><h2>{children}</h2>{side}</div>;
const Row = ({ label, children }: { label: string; children: Child }) => <div><dt>{label}</dt><dd>{children}</dd></div>;
const NONE = <span class="muted">Chưa có thông tin</span>;
const addressOf = (a: Record<string, string>) => [a.street, a.ward, a.provinceName].filter(Boolean).join(', ');

export function OrderDetailPage({ staff, d, shipments, ghnEnabled, storeEnabled = true, couriers, flash, credit, payForm }: { staff: Staff; d: Detail; shipments: Shipment; ghnEnabled: boolean; storeEnabled?: boolean; couriers: CourierOption[]; flash?: Flash; credit?: CreditState; payForm?: Record<string, unknown> }) {
  const o = d.order; const status = o.status as OrderStatus; const a = d.address;
  const dealer = o.customer_type === 'dealer';
  const list = ORDER_LIST[dealer ? 'dealer' : 'retail'];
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
  const live = shipments.filter((s) => s.status !== 'cancelled').at(-1);
  // Người giao chỉ có nghĩa với đơn tự giao đến địa chỉ khách; đổi được tới khi giao xong.
  const courierRow = !pickup && live?.carrier === 'store';
  const canCourier = courierRow && sw && (status === 'handed_over' || status === 'shipping');
  const courierOptions = (selected?: string | null) => couriers.map((c) => <option value={c.id} selected={c.id === selected}>{c.name} · {c.role_name}</option>);
  const canCancel = w && ['pending_payment', 'pending_confirm', 'confirmed', 'packing'].includes(status);
  // Việc tiếp theo của đơn: mỗi trạng thái có đúng một nút chính
  const next = (() => {
    if (status === 'pending_confirm' && w) return <form method="post" action={act('xac-nhan')}>{csrf}<p>Kiểm tra thông tin khách và sản phẩm rồi xác nhận để kho chuẩn bị hàng.</p><button class="btn primary block"><Ic name="check" size={15} />Xác nhận đơn</button></form>;
    if (!sw) return null;
    if (status === 'confirmed') return <form method="post" action={act('dong-goi')}>{csrf}<p>Đơn đã xác nhận. Lấy hàng, đối chiếu rồi đóng kiện.</p><button class="btn primary block"><Ic name="box" size={15} />Bắt đầu đóng gói</button></form>;
    if (status === 'packing') return (
      <>
        {o.packed_at ? <p class="note-ok"><Ic name="check" size={15} />Đã đóng gói lúc {fmtTime(o.packed_at)}{o.packed_by_name ? `, ${o.packed_by_name}` : ''}.</p>
          : <><p>Đối chiếu hàng và nhãn giao trước khi giao cho bên vận chuyển.</p><a class="btn primary block" href={act('dong-goi')}><Ic name="box" size={15} />Đối chiếu và đóng gói</a></>}
        <details class="more" open={!!o.packed_at}><summary>Giao cho bên vận chuyển</summary>
          <form method="post" action={act('van-chuyen')}>{csrf}
            <label>Bên giao hàng<select name="carrier">{(storeEnabled || pickup) && <option value="store">Tự giao / nhập mã vận đơn tay</option>}{ghnEnabled && !pickup && <option value="ghn">GHN (tạo vận đơn tự động)</option>}</select></label>
            {!pickup && (
              <div class="courier">
                <label>Người giao hàng *<select name="courier"><option value="">Chọn người giao</option>{courierOptions()}<option value="ext">Người ngoài (không có tài khoản)</option></select></label>
                <div class="courier-ext"><label>Tên người giao<input name="courierName" maxlength={80} /></label><label>Số điện thoại<input name="courierPhone" inputmode="tel" maxlength={20} /></label></div>
              </div>
            )}
            <label>Mã vận đơn (nếu có, bỏ trống với GHN)<input name="trackingCode" maxlength={60} /></label>
            <label>Khối lượng (gram)<input name="weightG" type="number" min="100" max="50000" value="1000" /></label>
            {ghnEnabled && !pickup && <><label>Mã quận/huyện GHN (chỉ cần khi hệ thống không tự nhận ra)<input name="ghnDistrictId" type="number" /></label><label>Mã phường/xã GHN (như trên)<input name="ghnWardCode" /></label></>}
            <p class="muted">Kho sẽ trừ hàng khi giao cho bên vận chuyển.</p>
            <button class={`btn block${o.packed_at ? ' primary' : ''}`}><Ic name="truck" size={15} />Bàn giao</button>
          </form>
        </details>
      </>
    );
    if (status === 'handed_over' || status === 'shipping') return (
      <>
        <form method="post" action={act('da-giao')}>{csrf}<p>Bấm khi khách đã nhận hàng.</p><button class="btn primary block"><Ic name="check" size={15} />Giao thành công</button></form>
        <div class="two-btn">
          {status === 'handed_over' && <form method="post" action={act('dang-giao')}>{csrf}<button class="btn block">Đang giao</button></form>}
          <form method="post" action={act('hoan-hang')} data-confirm="Đánh dấu giao thất bại, hàng đang hoàn về?">{csrf}<button class="btn danger block">Giao thất bại</button></form>
        </div>
      </>
    );
    if (status === 'returning') return <form method="post" action={act('da-nhan-hoan')}>{csrf}<p>Hàng đang hoàn về. Nhận đủ hàng rồi mới bấm.</p><button class="btn primary block">Đã nhận lại hàng (nhập kho)</button></form>;
    if (status === 'delivered') return <form method="post" action={act('hoan-tat')}>{csrf}<button class="btn primary block">Hoàn tất đơn</button></form>;
    return null;
  })();
  const refunds = money ? d.refundRequests : [];
  const sumOf = (s: string) => refunds.filter((r) => r.status === s).reduce((n, r) => n + r.amount, 0);
  const refunded = sumOf('done'); const waitingRefund = sumOf('pending');
  const lastRefund = Math.max(0, ...refunds.map((r) => r.refunded_at ?? 0));
  // Lịch sử gồm cả các mốc hoàn tiền, xếp theo thời gian cùng trạng thái đơn
  const history = [
    ...d.events.map((e) => ({ at: e.created_at, title: ORDER_STATUS_LABEL[e.to_status], who: e.staff_name ?? (e.actor_type === 'customer' ? 'Khách' : e.actor_type === 'webhook' ? 'Cổng thanh toán' : 'Hệ thống'), reason: e.reason })),
    ...refunds.map((r) => ({ at: r.created_at, title: `Yêu cầu hoàn ${formatVnd(r.amount)}`, who: r.created_by_name ?? 'Hệ thống', reason: r.reason as string | null })),
    ...refunds.filter((r) => r.refunded_at).map((r) => ({ at: r.refunded_at!, title: `Đã hoàn ${formatVnd(r.amount)}`, who: r.refunded_by ?? 'Hệ thống', reason: r.note })),
  ].sort((x, y) => x.at - y.at);
  const refundLink = w && !o.on_credit && received > 0 && o.payment_status !== 'refunded';
  return (
    <AdminLayout title={o.code} staff={staff} nav={list.nav} parent={list}>
      <FlashMsg f={payForm && canPay ? { ok: flash?.ok } : flash} />
      <div class="ad-head">
        <h1>{dealer ? 'Đơn đại lý' : 'Đơn lẻ'} {o.code}</h1>
        <div class="actions">
          {canCancel && <button type="button" class="btn danger" data-dialog="huy">Huỷ đơn</button>}
          <a class="btn" href={list.path}>← Về danh sách {lower(list.title)}</a>
          <a class="btn" href={act('in?mau=don')} target="_blank">In đơn hàng</a>
          {!pickup && <a class="btn" href={act('in?mau=giao')} target="_blank">In đơn vận chuyển</a>}
        </div>
        <p class="sub">Ngày đặt: {fmtDay(o.created_at)} · {timeOf(o.created_at)}</p>
      </div>
      {status === 'cancelled' && <p class="note-bad">Đơn đã huỷ{o.cancelled_at ? ` ngày ${fmtDay(o.cancelled_at)}` : ''}.{o.cancel_reason ? ` Lý do: ${o.cancel_reason.replace(/\.$/, '')}.` : ''} Hàng giữ cho đơn đã trả về kho.</p>}
      {waitingRefund > 0 && <p class="tip"><Ic name="clock" /><span>Đang chờ hoàn {formatVnd(waitingRefund)} cho khách. <a href="#hoan-tien">Xem hoàn tiền</a></span></p>}
      {refunded > 0 && <p class="note-ok"><Ic name="check" /><span>Đã hoàn {formatVnd(refunded)} cho khách{lastRefund ? ` lúc ${fmtTime(lastRefund)}` : ''}. <a href="#hoan-tien">Xem hoàn tiền</a></span></p>}
      <div class="sums">
        <section class="ad-card"><span>Tổng tiền<Ic name="card" /></span><strong class="big">{formatVnd(o.total)}</strong><small>{d.items.reduce((n, i) => n + i.quantity, 0)} sản phẩm · {o.shipping_fee ? `đã gồm phí giao ${formatVnd(o.shipping_fee)}` : 'miễn phí giao hàng'}</small></section>
        <section class="ad-card"><span>Thanh toán<Ic name="card" /></span><strong>{o.on_credit ? `Công nợ ${o.debt_days} ngày` : PAY_LABEL[o.payment_method] ?? o.payment_method}</strong><div><PayBadge o={{ on_credit: o.on_credit, payment_status: o.payment_status, paid: received }} /></div></section>
        <section class="ad-card"><span>Giao hàng<Ic name="truck" /></span><div><StatusPill o={{ status, packed_at: o.packed_at }} /></div><small>Trạng thái giao hàng</small></section>
      </div>
      <div class="cols detail-cols">
        <div class="stackv">
          <section class="ad-card">
            <Head icon={dealer ? 'store' : 'person'}>{dealer ? 'Thông tin đại lý' : 'Thông tin khách hàng'}</Head>
            <dl class="facts">
              <Row label={dealer ? 'Tên đại lý' : 'Họ và tên'}>{o.customer_name}</Row>
              <Row label="Số điện thoại"><a href={`tel:${o.customer_phone}`}>{o.customer_phone}</a> <ZaloButton phone={o.customer_phone} name={o.customer_name} /></Row>
              {o.customer_email && <Row label="Email">{o.customer_email}</Row>}
              {o.group_name && <Row label="Nhóm khách">{o.group_name}</Row>}
            </dl>
            {o.customer_note && <p class="tip"><Ic name="info" /><span>Khách ghi chú: {o.customer_note}</span></p>}
          </section>
          <section class="ad-card">
            <Head icon="box">Sản phẩm trong đơn</Head>
            <div class="table-wrap cards"><table>
              <thead><tr><th>Sản phẩm</th><th class="num">Đơn giá</th><th class="num">Số lượng</th><th class="num">Thành tiền</th></tr></thead>
              <tbody>{d.items.map((i) => <tr><td><strong>{i.name}</strong><small>Mã: {i.sku}</small>{i.unit_discount > 0 && <small>Đã giảm {formatVnd(i.unit_discount)} mỗi sản phẩm, từ {formatVnd(i.unit_price + i.unit_discount)}</small>}{i.note && <small>Ghi chú: {i.note}</small>}</td><td class="num" data-l="Đơn giá">{formatVnd(i.unit_price)}</td><td class="num" data-l="Số lượng"><strong>{i.quantity}</strong></td><td class="num" data-l="Thành tiền"><strong>{formatVnd(i.unit_price * i.quantity)}</strong></td></tr>)}</tbody>
            </table></div>
            <dl class="totals">
              <Row label="Tạm tính">{formatVnd(o.subtotal)}</Row>
              {o.group_discount > 0 && <Row label={`Chiết khấu nhóm ${o.group_name ?? ''}`}>−{formatVnd(o.group_discount)}</Row>}
              {o.discount - (o.group_discount ?? 0) > 0 && <Row label={`Giảm giá${o.coupon_code ? ` (${o.coupon_code})` : ''}`}>−{formatVnd(o.discount - (o.group_discount ?? 0))}</Row>}
              <Row label="Vận chuyển">{o.shipping_fee ? formatVnd(o.shipping_fee) : 'Miễn phí'}</Row>
              <Row label="Tổng cộng">{formatVnd(o.total)}</Row>
            </dl>
          </section>
          <section class="ad-card">
            <Head icon="card" side={canPay && <button type="button" class="btn primary" data-dialog="pay">Ghi nhận thanh toán</button>}>Thanh toán</Head>
            <p>{o.on_credit ? `Công nợ ${o.debt_days} ngày (${o.debt_mode === 'monthly' ? 'chốt tháng' : 'theo đơn'})` : PAY_LABEL[o.payment_method] ?? o.payment_method} · <strong>{payState({ on_credit: o.on_credit, payment_status: o.payment_status, paid: received })}</strong></p>
            {showMoney && (
              <div class="pay-kpis">
                <div><span>Tổng đơn</span><strong>{formatVnd(o.total)}</strong></div>
                <div><span>Đã thu</span><strong>{formatVnd(paid)}</strong></div>
                {refunded > 0 && <div><span>Đã hoàn</span><strong>{formatVnd(refunded)}</strong></div>}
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
            {canPay && (
              <PayDialog id="pay" action={act('thanh-toan')} csrf={staff.csrf} due={due} prefill={due} methods={o.on_credit ? DEBT_METHODS : ORDER_METHODS} form={payForm} err={flash?.err}>
                <p class="muted">Đơn {o.code}. Thu một phần cũng được, phần còn lại {o.on_credit ? 'vẫn tính vào công nợ' : 'thu khi giao hàng rồi ghi nhận tiếp'}.</p>
                {ghnCod && <p class="warn">GHN đang thu hộ {formatVnd(ghnCod)}. Nếu khách đã trả trước, hãy sửa tiền thu hộ trên GHN.</p>}
              </PayDialog>
            )}
            {refundLink && <p class="right"><a class="btn" href={`/quan-tri/hoan-tien/tao?don=${o.code}`}>Tạo yêu cầu hoàn tiền</a></p>}
          </section>
          {refunds.length > 0 && (
            <section class="ad-card" id="hoan-tien">
              <Head icon="back" side={<a class="btn" href="/quan-tri/hoan-tien">Mở trang Hoàn tiền</a>}>Hoàn tiền</Head>
              {refunds.map((r) => (
                <div class="refund-item">
                  <p><strong>{formatVnd(r.amount)}</strong> <span class={`st ${r.status === 'pending' ? 'rf-wait' : 'rf-done'}`}>{r.status === 'pending' ? 'Chờ hoàn' : 'Đã hoàn'}</span></p>
                  <dl class="facts">
                    <Row label="Lý do">{r.reason}</Row>
                    <Row label="Tạo yêu cầu">{fmtTime(r.created_at)} · {r.created_by_name ?? 'Hệ thống'}</Row>
                    {r.refunded_at && <Row label="Đã hoàn lúc">{fmtTime(r.refunded_at)}{r.refunded_by ? ` · ${r.refunded_by}` : ''}</Row>}
                    {r.method && <Row label="Hình thức">{r.method === 'payos' ? 'Qua PayOS' : METHOD_LABEL[r.method] ?? r.method}</Row>}
                    {r.note && <Row label="Ghi chú, mã giao dịch">{r.note}</Row>}
                    {r.payee_bank && <Row label="Hoàn về">{[r.payee_bank, r.payee_account_no, r.payee_account_name].filter(Boolean).join(' · ')}</Row>}
                  </dl>
                </div>
              ))}
            </section>
          )}
          <section class="ad-card">
            <Head icon="doc">Ghi chú nội bộ</Head>
            {d.notes.length === 0 && <p class="muted">Chưa có ghi chú.</p>}
            {d.notes.map((n) => <p><span class="muted">{n.staff_name} · {fmtTime(n.created_at)}</span><br />{n.body}</p>)}
            {w && <form method="post" action={act('ghi-chu')}>{csrf}<textarea name="body" rows={2} maxlength={1000} required aria-label="Ghi chú mới"></textarea><button class="btn">Thêm ghi chú</button></form>}
          </section>
        </div>
        <div class="stackv side">
          {next && <section class="ad-card todo-card"><Head icon="clock">Việc cần làm</Head>{next}</section>}
          <section class="ad-card">
            <Head icon="truck">Thông tin giao hàng</Head>
            <dl class="facts one">
              {a.recipientName && a.recipientName !== o.customer_name && <Row label="Người nhận">{a.recipientName}</Row>}
              <Row label="Địa chỉ giao hàng">{pickup ? 'Khách nhận tại cửa hàng' : addressOf(a) || NONE}</Row>
              <Row label="Đơn vị vận chuyển">{live ? CARRIER[live.carrier] ?? live.carrier : NONE}</Row>
              {courierRow && (
                <div class="courier-now">
                  <div><dt>Người giao</dt><dd>{live!.courier_name ? [live!.courier_name, live!.courier_phone ?? live!.courier_role].filter(Boolean).join(' · ') : NONE}</dd></div>
                  {canCourier && <button type="button" class="btn sm" data-dialog="nguoi-giao">{live!.courier_name ? 'Đổi' : 'Chọn'}</button>}
                </div>
              )}
              <Row label="Mã vận đơn">{live?.tracking_code ?? NONE}</Row>
              {live && <Row label="Vận đơn">{SHIP_STATUS[live.status] ?? live.status}{live.fee ? ` · phí ${formatVnd(live.fee)}` : ''}{live.cod_amount ? ` · thu hộ ${formatVnd(live.cod_amount)}` : ''}</Row>}
            </dl>
          </section>
          <section class="ad-card late">
            <Head icon="doc">Hóa đơn</Head>
            <p>Số hóa đơn: <InvoiceNo staff={staff} o={{ code: o.code, invoice_no: o.invoice_no, invoice_date: o.invoice_date }} /></p>
            {inv && <p class="muted">{inv.companyName}<br />MST {inv.taxCode}<br />{inv.address}{inv.email && <><br />{inv.email}</>}</p>}
          </section>
          <section class="ad-card late">
            <Head icon="clock">Lịch sử đơn</Head>
            <ol class="timeline">{history.map((h) => <li><strong>{h.title}</strong><small>{fmtTime(h.at)} · {h.who}{h.reason ? ` · ${h.reason}` : ''}</small></li>)}</ol>
          </section>
        </div>
      </div>
      {canCourier && (
        <dialog id="nguoi-giao" class="ad-dialog" aria-labelledby="nguoi-giao-title">
          <div class="ad-dialog-head"><h2 id="nguoi-giao-title">Đổi người giao</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
          <form method="post" action={act('nguoi-giao')} class="courier-form">{csrf}
            <div class="seg">
              <label><input type="radio" name="courierType" value="staff" checked={!live!.courier_name || !!live!.courier_staff_id} />Nhân viên</label>
              <label><input type="radio" name="courierType" value="ext" checked={!!live!.courier_name && !live!.courier_staff_id} />Người ngoài</label>
            </div>
            <div class="courier-staff"><label>Nhân viên giao<select name="courier"><option value="">Chọn người giao</option>{courierOptions(live!.courier_staff_id)}</select></label></div>
            <div class="courier-ext">
              <label>Tên người giao<input name="courierName" maxlength={80} value={live!.courier_staff_id ? '' : live!.courier_name ?? ''} /></label>
              <label>Số điện thoại<input name="courierPhone" inputmode="tel" maxlength={20} value={live!.courier_phone ?? ''} /></label>
            </div>
            <p class="muted">Việc đổi người giao được ghi vào nhật ký.</p>
            <div class="dlg-acts"><button type="button" class="btn" data-dialog-close>Huỷ</button><button class="btn primary">Lưu người giao</button></div>
          </form>
        </dialog>
      )}
      {canCancel && (
        <dialog id="huy" class="ad-dialog" aria-labelledby="huy-title">
          <div class="ad-dialog-head"><h2 id="huy-title">Huỷ đơn {o.code}?</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
          <form method="post" action={act('huy')} class="cancel-form">{csrf}
            <p>Đơn chuyển sang “Đã huỷ”, hàng đang giữ được trả về kho. Không thể hoàn tác.</p>
            {!o.on_credit && received > 0 && <p class="warn">Đơn đã nhận tiền: huỷ đơn sẽ tự tạo yêu cầu hoàn tiền.</p>}
            <label>Lý do huỷ đơn (khách sẽ thấy)<input name="reason" required minlength={3} maxlength={300} placeholder="Ví dụ: khách đổi ý, hết hàng" /></label>
            <div class="dlg-acts"><button type="button" class="btn" data-dialog-close>Giữ đơn</button><button class="btn primary">Huỷ đơn</button></div>
          </form>
        </dialog>
      )}
    </AdminLayout>
  );
}

/** Trang của kho: đối chiếu hàng và nhãn rồi xác nhận kiện đã đóng; xong thì hiện kết quả của cùng đơn đó. */
export function PackPage({ staff, d, flash }: { staff: Staff; d: Detail; flash?: Flash }) {
  const o = d.order; const a = d.address;
  const packed = !!o.packed_at;
  const pickup = a.ward === '';
  const base = `/quan-tri/don-hang/${o.code}`;
  const total = d.items.reduce((n, i) => n + i.quantity, 0);
  const receiver = a.recipientName || o.customer_name; const phone = a.phone || o.customer_phone;
  const checks: [string, string][] = [
    ['Đúng sản phẩm và số lượng', d.items.length === 1 ? `Mã ${d.items[0]!.sku} và số lượng khớp với đơn.` : `${d.items.length} mã sản phẩm và số lượng khớp với đơn.`],
    pickup ? ['Đúng thông tin người nhận', 'Tên và số điện thoại khách nhận tại cửa hàng đã đối chiếu.'] : ['Đúng thông tin trên nhãn giao', 'Người nhận, số điện thoại và địa chỉ đã đối chiếu.'],
    pickup ? ['Kiện đã đóng và ghi mã đơn', 'Kiện đã niêm phong, mã đơn nhìn rõ.'] : ['Kiện đã đóng và dán nhãn', 'Kiện đã niêm phong, nhãn nhìn rõ và chắc chắn.'],
  ];
  return (
    <AdminLayout title={packed ? 'Đã đóng gói' : 'Đóng gói'} staff={staff} nav={ORDER_LIST[o.customer_type === 'dealer' ? 'dealer' : 'retail'].nav} parent={{ path: base, title: o.code }}>
      <FlashMsg f={flash} />
      <div class="ad-head">
        <h1>{packed ? 'Đơn đã đóng gói' : 'Xử lý đơn cần đóng gói'}</h1>
        <div class="actions"><a class="btn" href={base}>← Về đơn {o.code}</a>{!pickup && <a class="btn" href={`${base}/in?mau=giao`} target="_blank">In đơn vận chuyển</a>}</div>
        <p class="sub">{packed ? `Đóng gói lúc ${fmtTime(o.packed_at)}${o.packed_by_name ? `, ${o.packed_by_name}` : ''}.` : 'Đối chiếu hàng và nhãn giao trước khi xác nhận kiện đã được đóng gói.'}</p>
      </div>
      <div class={`banner${packed ? ' good' : ''}`}>
        <i><Ic name={packed ? 'check' : 'box'} size={18} /></i>
        <p><strong>{o.customer_type === 'dealer' ? 'Đơn đại lý' : 'Đơn lẻ'} {o.code}</strong><span>{total} sản phẩm · {receiver}</span></p>
        <span class="banner-tag">{packed ? 'Đã đóng gói' : 'Cần đóng gói'}</span>
      </div>
      <form method="post" action={`${base}/da-dong-goi`} class="cols pack" data-pack>
        <input type="hidden" name="_csrf" value={staff.csrf} />
        <div class="stackv">
          <section class="ad-card">
            <h2>{packed ? 'Hàng đã đóng gói' : 'Hàng cần đóng gói'}</h2>
            <p class="sub">{packed ? 'Mã sản phẩm và số lượng đã được đối chiếu.' : 'So khớp mã sản phẩm và số lượng trước khi cho vào kiện.'}</p>
            <div class="table-wrap cards"><table>
              <thead><tr><th>Sản phẩm</th><th>Mã sản phẩm</th><th class="num">SL theo đơn</th><th class="num">SL đối chiếu</th></tr></thead>
              <tbody>{d.items.map((i) => (
                <tr><td><strong>{i.name}</strong>{i.note && <small>Ghi chú: {i.note}</small>}</td><td data-l="Mã sản phẩm">{i.sku}</td><td class="num" data-l="SL theo đơn"><strong>{i.quantity}</strong></td>
                  <td class="num" data-l="SL đối chiếu">{packed ? <strong class="good">{i.quantity}</strong> : <label class="tick"><input type="checkbox" data-line={i.quantity} aria-label={`Đã đếm đủ ${i.quantity} ${i.name}`} />Đủ {i.quantity}</label>}</td></tr>
              ))}</tbody>
            </table></div>
            <p class="pack-sum"><span>Tổng số lượng <b>{total}</b></span><span class="good"><b data-counted>{packed ? total : 0}</b> / {total} sản phẩm đã đối chiếu</span></p>
          </section>
          <section class="ad-card">
            <h2>{pickup ? 'Thông tin người nhận' : 'Thông tin nhãn giao'}</h2>
            <p class="sub">{pickup ? 'Khách nhận hàng tại cửa hàng.' : packed ? 'Thông tin đã đối chiếu với nhãn dán trên kiện.' : 'Đối chiếu người nhận và địa chỉ với nhãn dán trên kiện.'}</p>
            <dl class="lines">
              <Row label="Người nhận">{receiver}</Row>
              <Row label="Số điện thoại">{phone}</Row>
              <Row label="Địa chỉ nhận">{pickup ? 'Tại cửa hàng' : addressOf(a)}</Row>
              {o.customer_note && <Row label="Khách ghi chú">{o.customer_note}</Row>}
            </dl>
          </section>
        </div>
        <section class="ad-card side">
          <div class="list-h"><h2>{packed ? 'Kết quả kiểm tra' : 'Kiểm tra đóng gói'}</h2><span class={`st ${packed ? 'st-packed' : ''}`} data-checked>{packed ? '3/3 đã kiểm tra' : '0/3 đã kiểm tra'}</span></div>
          <div class="checks">{checks.map(([t, s], i) => (
            <label><input type="checkbox" name={`check${i + 1}`} value="1" required={!packed} checked={packed} disabled={packed} /><span><strong>{t}</strong><small>{s}</small></span></label>
          ))}</div>
          {packed
            ? <><p class="tip"><Ic name="info" /><span>Kiện chưa được bàn giao cho đơn vị vận chuyển.</span></p><a class="btn primary block" href={base}><Ic name="truck" size={15} />Giao cho bên vận chuyển</a><a class="btn block" href="/quan-tri/tong-quan">Về Tổng quan</a></>
            : <><p class="err" role="alert" data-pack-err></p><button class="btn primary block"><Ic name="check" size={15} />Xác nhận đã đóng gói</button><p class="muted">Xác nhận đóng gói không đồng nghĩa với đã bàn giao vận chuyển.</p></>}
        </section>
      </form>
    </AdminLayout>
  );
}
