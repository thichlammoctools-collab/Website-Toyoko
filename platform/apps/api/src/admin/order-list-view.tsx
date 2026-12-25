import { formatVnd, ORDER_STATUS_LABEL, ORDER_STATUSES, type OrderStatus } from '@toyoko/shared';
import { type AdminIcon, Ic } from './icons';
import type { AdminOrderRow } from '../data/admin-orders';
import { shortVnd } from './format';
import { ORDER_LIST, payMethod, StatusPill } from './order-views';
import { AdminLayout, fmtDay, PayBadge, payState } from './views';
import { can, type Staff } from './auth';
import { PAY_FILTER_LABEL, PAY_FILTERS, type PayFilter } from '../data/pay-state';
import { ExportLinks } from './list-tools';
import { Pager } from './pager';
import { REFUND_VIEW } from './permissions';

export const lower = (s: string) => s[0]!.toLowerCase() + s.slice(1);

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

export const timeOf = (ms: number) => new Date(ms).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false });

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
    <strong class="peek-code">{o.code}</strong>{!!o.test_at && <> <span class="st st-test">Đơn thử</span></>}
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

/** Lời tả bộ lọc đang áp dụng, dùng ở cuối danh sách và đầu tệp xuất. */
export const orderFilterText = (p: { status?: string; pay?: PayFilter; q?: string; today?: boolean }) =>
  [p.status ? p.status.split(',').map((s) => ORDER_STATUS_LABEL[s as OrderStatus] ?? s).join(', ') : 'Tất cả trạng thái', p.pay && PAY_FILTER_LABEL[p.pay], p.q && `từ khoá “${p.q}”`, p.today && 'đặt hôm nay'].filter(Boolean).join(' · ');

export function OrdersPage(p: { staff: Staff; rows: AdminOrderRow[]; total: number; page: number; pages: number; counts: Record<string, number>; tabs: Record<string, number>; values: Record<string, number>; pendingRefunds: number; status?: string; q?: string; type?: 'retail' | 'dealer'; pay?: PayFilter; oldest?: boolean; today?: boolean; waiting?: { code: string; customer_name: string } | null }) {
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
  const exportable = p.total > 0 && can(p.staff, 'exports.write');
  const onlyWaiting = p.status === 'pending_confirm';
  const filters = orderFilterText(p);
  const tabTotal = Object.values(p.tabs).reduce((a, b) => a + b, 0);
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
      <a href={href({ status: undefined, ngay: undefined, page: 1 })} class={!p.status ? 'on' : ''}>Tất cả <b>{tabTotal}</b></a>
      {ORDER_STATUSES.filter((s) => p.tabs[s] || picked.includes(s)).map((s) => <a href={href({ status: s, ngay: undefined, page: 1 })} class={picked.includes(s) ? 'on' : ''}>{ORDER_STATUS_LABEL[s]} <b>{p.tabs[s] ?? 0}</b></a>)}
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
        <h1>{title} <small>{filtered ? `${p.total} đơn khớp bộ lọc` : `${p.total} đơn`}</small></h1>
        {(exportable || canCreate('retail') || canCreate('dealer')) && (
          <div class="actions">
            {exportable && <ExportLinks base={base} params={{ status: p.status, q: p.q, pay: p.pay, ngay: p.today ? 'hom-nay' : undefined }} />}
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
                    <td class="c-code"><a href={`/quan-tri/don-hang/${o.code}`}><strong>{o.code}</strong></a>{!!o.test_at && <span class="st st-test">Đơn thử</span>}</td>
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
