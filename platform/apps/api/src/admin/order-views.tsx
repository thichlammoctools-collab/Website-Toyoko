import { ZaloButton } from './zalo';
import type { CourierOption } from '../data/courier';
import type { DeliverTo } from '../data/shipments';
import type { Child } from 'hono/jsx';
import { formatVnd, ORDER_STATUS_LABEL, PROVINCES, type OrderStatus } from '@toyoko/shared';
import { DEBT_METHODS, ORDER_METHODS } from '../data/receipts';
import { can, type Staff } from './auth';
import { Ic, type AdminIcon } from './icons';
import { METHOD_LABEL, PayDialog, PayList } from './payment-views';
import { PAY_RECORD, REFUND_VIEW } from './permissions';
import type { ReturnLine } from '../data/goods-return';
import { GoodsReturnCard } from './goods-return-view';
import { canRequestRefund } from '../data/refunds';
import { isLocked } from '../data/order-payments';
import { OWNER } from './request';
import { TestFlagButton, TestFlagDialog, TestNote } from './order-test-view';
import { AdminLayout, fmtDay, FlashMsg, fmtTime, InvoiceNo, PayBadge, payState, PAY_LABEL, type Flash } from './views';
import { lower, timeOf } from './order-list-view';

/** Danh sách, mục menu và tên gọi của từng loại đơn. */
export const ORDER_LIST = {
  retail: { nav: 'orders-retail', path: '/quan-tri/don-le', title: 'Đơn lẻ', create: '/quan-tri/don-hang/tao?loai=le' },
  dealer: { nav: 'orders-dealer', path: '/quan-tri/don-dai-ly', title: 'Đơn đại lý', create: '/quan-tri/don-hang/tao?loai=dai-ly' },
} as const;
export const payMethod = (o: { on_credit: number; payment_method: string }) => (o.on_credit ? 'Công nợ' : PAY_LABEL[o.payment_method] ?? o.payment_method);
/** Đơn đang đóng gói mà kho đã đối chiếu xong thì gọi là "Đã đóng gói": việc còn lại là giao cho bên vận chuyển. */
export const StatusPill = ({ o }: { o: { status: OrderStatus; packed_at?: number | null } }) => (o.status === 'packing' && o.packed_at ? <span class="st st-packed">Đã đóng gói</span> : <span class={`st st-${o.status}`}>{ORDER_STATUS_LABEL[o.status]}</span>);

export type Detail = Awaited<ReturnType<typeof import('../data/admin-orders').getOrderDetail>>;
type Shipment = Awaited<ReturnType<typeof import('../data/shipments').getShipments>>;
export const CARRIER: Record<string, string> = { store: 'Tự giao / thủ công', ghn: 'GHN' };
const SHIP_STATUS: Record<string, string> = { created: 'đã tạo vận đơn', shipping: 'đang giao', delivered: 'đã giao', returning: 'đang hoàn về', returned: 'đã hoàn', cancelled: 'đã huỷ' };
type CreditState = Awaited<ReturnType<typeof import('../data/groups').creditOrderState>>;

/** Tiêu đề thẻ có ô biểu tượng, theo thiết kế trang chi tiết đơn. */
const Head = ({ icon, children, side }: { icon: AdminIcon; children: Child; side?: Child }) => <div class="card-h"><i><Ic name={icon} size={16} /></i><h2>{children}</h2>{side}</div>;
export const Row = ({ label, children }: { label: string; children: Child }) => <div><dt>{label}</dt><dd>{children}</dd></div>;
const NONE = <span class="muted">Chưa có thông tin</span>;
export const addressOf = (a: Record<string, string>) => [a.street, a.ward, a.provinceName].filter(Boolean).join(', ');

export function OrderDetailPage({ staff, d, shipments, ghnEnabled, storeEnabled = true, couriers, deliverTo, flash, credit, payForm, returnable = [] }: { staff: Staff; d: Detail; shipments: Shipment; ghnEnabled: boolean; storeEnabled?: boolean; couriers: CourierOption[]; deliverTo?: DeliverTo; flash?: Flash; credit?: CreditState; payForm?: Record<string, unknown>; returnable?: ReturnLine[] }) {
  const o = d.order; const status = o.status as OrderStatus; const a = d.address;
  const dealer = o.customer_type === 'dealer';
  const list = ORDER_LIST[dealer ? 'dealer' : 'retail'];
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const act = (name: string) => `/quan-tri/don-hang/${o.code}/${name}`;
  const pickup = a.ward === ''; // khách nhận tại cửa hàng: không có gì để giao
  const w = can(staff, 'orders.write');
  const record = can(staff, PAY_RECORD);
  const sw = can(staff, 'shipments.write');
  const money = can(staff, REFUND_VIEW);
  const inv = o.invoice_info ? JSON.parse(o.invoice_info) as { companyName: string; taxCode: string; address: string; email?: string } : null;
  // Đơn thường thu theo bảng payments; đơn công nợ thu theo sổ công nợ của đại lý
  const received = d.payments.filter((p) => p.status === 'succeeded').reduce((s, p) => s + p.amount, 0);
  const paid = o.on_credit ? credit?.paid ?? 0 : received;
  const locked = isLocked({ status, payment_status: o.payment_status });
  const closed = ['cancelled', 'returning', 'returned'].includes(status);
  const due = closed ? 0 : o.on_credit ? credit?.remaining ?? 0 : o.payment_status === 'unpaid' ? Math.max(0, o.total - received) : 0;
  const canPay = due > 0 && (o.on_credit ? can(staff, 'debts.write') && !!credit : record);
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
            <label>Bên giao hàng<select name="carrier">{pickup && <option value="pickup">Khách nhận tại cửa hàng</option>}{storeEnabled && <option value="store">Tự giao / nhập mã vận đơn tay</option>}{ghnEnabled && !pickup && <option value="ghn">GHN (tạo vận đơn tự động)</option>}</select></label>
            {(!pickup || storeEnabled) && (
              <div class="courier">
                <label>Người giao hàng *<select name="courier"><option value="">Chọn người giao</option>{courierOptions()}<option value="ext">Người ngoài (không có tài khoản)</option></select></label>
                <div class="courier-ext"><label>Tên người giao<input name="courierName" maxlength={80} /></label><label>Số điện thoại<input name="courierPhone" inputmode="tel" maxlength={20} /></label></div>
                {pickup && (
                  <>
                    <p class="muted">Đơn này đang là khách nhận tại cửa hàng. Nhập địa chỉ để người giao mang hàng đến.</p>
                    <label>Tỉnh/thành *<select name="provinceCode"><option value="">Chọn tỉnh/thành</option>{PROVINCES.map((p) => <option value={p.code} selected={p.code === deliverTo?.provinceCode}>{p.name}</option>)}</select></label>
                    <label>Phường/xã *<input name="ward" maxlength={100} value={deliverTo?.ward} /></label>
                    <label>Số nhà, tên đường *<input name="street" maxlength={255} value={deliverTo?.street} /></label>
                  </>
                )}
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
  const refundLink = canRequestRefund(staff) && !locked && !o.on_credit && received > 0 && o.payment_status !== 'refunded';
  return (
    <AdminLayout title={o.code} staff={staff} nav={list.nav} parent={list}>
      <FlashMsg f={payForm && canPay ? { ok: flash?.ok } : flash} />
      <div class="ad-head">
        <h1>{dealer ? 'Đơn đại lý' : 'Đơn lẻ'} {o.code}{!!o.test_at && <> <span class="st st-test">Đơn thử</span></>}</h1>
        <div class="actions">
          {can(staff, OWNER) && <TestFlagButton on={!!o.test_at} />}
          {canCancel && <button type="button" class="btn danger" data-dialog="huy">Huỷ đơn</button>}
          <a class="btn" href={list.path}>← Về danh sách {lower(list.title)}</a>
          <a class="btn" href={act('in?mau=don')} target="_blank">In đơn hàng</a>
          {!pickup && <a class="btn" href={act('in?mau=giao')} target="_blank">In đơn vận chuyển</a>}
        </div>
        <p class="sub">Ngày đặt: {fmtDay(o.created_at)} · {timeOf(o.created_at)}</p>
      </div>
      {!!o.test_at && <TestNote />}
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
            {!o.on_credit && money && <PayList askReason csrf={staff.csrf} rows={d.payments.filter((p) => p.status === 'succeeded' || p.voided_at).map((p) => ({
              id: p.id, label: p.method ? METHOD_LABEL[p.method] ?? p.method : PAY_LABEL[p.provider] ?? p.provider, amount: p.amount, when: fmtTime(p.paid_at), staff: p.staff_name, reference: p.reference ?? p.provider_ref, note: p.note, receipt: !!p.has_receipt, voided: !!p.voided_at, voidReason: p.void_reason,
              voidAction: record && p.provider !== 'payos' && !closed && !locked && ['unpaid', 'paid'].includes(o.payment_status) && (can(staff, 'refunds.write') || p.staff_id === staff.id) ? act(`thanh-toan/${p.id}/huy`) : undefined,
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
            {locked && !o.on_credit && <p class="muted">Đơn đã hoàn tất và đã khoá, không sửa được khoản thu.{canRequestRefund(staff) && o.payment_status !== 'refunded' && <> Khách trả hàng thì tạo yêu cầu ở mục <a href="/quan-tri/hoan-tien/tao">Hoàn tiền</a>.</>}</p>}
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
          {returnable.length > 0 && <GoodsReturnCard code={o.code} csrf={staff.csrf} lines={returnable} />}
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
      {can(staff, OWNER) && <TestFlagDialog staff={staff} code={o.code} on={!!o.test_at} action={act(o.test_at ? 'bo-don-thu' : 'don-thu')} />}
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
