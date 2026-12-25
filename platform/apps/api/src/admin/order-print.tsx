import { Hono, type Context } from 'hono';
import { LOGO } from '../web/brand';
import { getCookie, setCookie } from 'hono/cookie';
import { raw } from 'hono/html';
import type { Child } from 'hono/jsx';
import { formatVnd, type OrderStatus } from '@toyoko/shared';
import type { AppEnv } from '../env';
import { getOrderDetail } from '../data/admin-orders';
import { getSite, type SiteConfig } from '../data/catalog';
import { orderPath } from '../data/order-link';
import { codDue, getShipments } from '../data/shipments';
import { qrPath } from '../lib/qr';
import { DEFAULT_PHONE } from '../web/format';
import { can, requireStaff } from './auth';
import { REFUND_VIEW } from './permissions';
import { CARRIER } from './order-views';
import { fmtDay, PAY_LABEL, payState } from './views';

type Kind = 'don' | 'giao';
/** Khổ giấy của từng mẫu, khổ đầu tiên là mặc định. K80 để máy in tự cắt theo độ dài nên không khai báo khổ. */
const PAPERS = {
  don: [
    { key: 'a4', label: 'A4', page: 'size:A4;margin:12mm' },
    { key: 'a5', label: 'A5', page: 'size:A5;margin:8mm' },
    { key: 'k80', label: 'Cuộn K80', page: 'margin:0' },
  ],
  giao: [
    { key: 'tem', label: 'Tem 100×150', page: 'size:100mm 150mm;margin:0' },
    { key: 'a6', label: 'A6', page: 'size:105mm 148mm;margin:0' },
    { key: 'a5', label: 'A5', page: 'size:A5;margin:0' },
  ],
} as const;
const TITLE: Record<Kind, string> = { don: 'Đơn hàng', giao: 'Đơn vận chuyển' };
/** Tem nhỏ chỉ đủ chỗ cho chừng này dòng hàng; phần còn lại xem ở phiếu đơn hàng. */
const LABEL_LINES = 6;

type Detail = Awaited<ReturnType<typeof getOrderDetail>>;
type Shipment = Awaited<ReturnType<typeof getShipments>>[number];
interface Doc { d: Detail; shop: { name: string; phone: string; address: string }; qr: string; company: string | null; due: number }

/** Địa chỉ chân trang cho phép HTML cơ bản; bản in chỉ cần chữ. */
const plain = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const shopOf = (site: SiteConfig) => ({ name: 'Công ty TNHH Quang Phú', phone: site.footer?.phone || DEFAULT_PHONE, address: plain(site.footer?.address ?? '') });
const addressOf = (a: Record<string, string>) => [a.street, a.ward, a.provinceName].filter(Boolean).join(', ');

/** Tiền đã hoàn và đang chờ hoàn, cùng nguồn với trang chi tiết đơn. */
const refundOf = (d: Detail) => {
  const sum = (s: string) => d.refundRequests.filter((r) => r.status === s).reduce((n, r) => n + r.amount, 0);
  return { done: sum('done'), waiting: sum('pending'), last: Math.max(0, ...d.refundRequests.map((r) => r.refunded_at ?? 0)) };
};

const Qr = ({ text }: { text: string }) => {
  const { size, d } = qrPath(text);
  return <svg class="qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Mã QR mở đơn" shape-rendering="crispEdges">{raw(`<path d="${d}"/>`)}</svg>;
};

function OrderSheet({ d, shop, qr, company, due, showPaid }: Doc & { showPaid: boolean }) {
  const o = d.order; const a = d.address;
  const paid = d.payments.filter((p) => p.status === 'succeeded').reduce((s, p) => s + p.amount, 0);
  const refund = refundOf(d);
  return (
    <>
      <header class="head">
        <img src={LOGO} alt="" />
        <div class="shop"><strong>{shop.name}</strong>{shop.address && <span>{shop.address}</span>}<span>Điện thoại: {shop.phone}</span></div>
        <div class="code"><Qr text={qr} /></div>
      </header>
      <div class="title"><h1>Đơn hàng</h1><p><strong>{o.code}</strong> · Ngày {fmtDay(o.created_at)}</p></div>
      <div class="who">
        <p><b>{o.customer_type === 'dealer' ? 'Đại lý' : 'Khách hàng'}:</b> {company ? `${company} (${o.customer_name})` : o.customer_name}</p>
        <p><b>Điện thoại:</b> {o.customer_phone}</p>
        <p><b>Giao đến:</b> {[a.recipientName !== o.customer_name && a.recipientName, a.phone !== o.customer_phone && a.phone, addressOf(a)].filter(Boolean).join(', ')}</p>
        <p><b>Thanh toán:</b> {o.on_credit ? `Công nợ ${o.debt_days} ngày` : PAY_LABEL[o.payment_method] ?? o.payment_method}{showPaid && ` · ${payState({ on_credit: o.on_credit, payment_status: o.payment_status, paid })}`}</p>
        {o.customer_note && <p><b>Ghi chú:</b> {o.customer_note}</p>}
      </div>
      <table class="items">
        <thead><tr><th class="stt">STT</th><th>Sản phẩm</th><th class="n">SL</th><th class="n">Đơn giá</th><th class="n">Thành tiền</th></tr></thead>
        <tbody>
          {d.items.map((i, k) => (
            <tr><td class="stt">{k + 1}</td><td>{i.name}<small>{i.sku}{i.unit_discount > 0 ? ` · đã giảm ${formatVnd(i.unit_discount)}/sản phẩm` : ''}</small></td><td class="n">{i.quantity}</td><td class="n">{formatVnd(i.unit_price)}</td><td class="n">{formatVnd(i.unit_price * i.quantity)}</td></tr>
          ))}
        </tbody>
      </table>
      <dl class="sums">
        <div><dt>Tạm tính ({d.items.reduce((s, i) => s + i.quantity, 0)} sản phẩm)</dt><dd>{formatVnd(o.subtotal)}</dd></div>
        {o.discount > 0 && <div><dt>Giảm giá{o.coupon_code ? ` (${o.coupon_code})` : ''}</dt><dd>-{formatVnd(o.discount)}</dd></div>}
        <div><dt>Vận chuyển</dt><dd>{formatVnd(o.shipping_fee)}</dd></div>
        <div class="total"><dt>Tổng cộng</dt><dd>{formatVnd(o.total)}</dd></div>
        {showPaid && !o.on_credit && paid > 0 && <div><dt>Đã thanh toán</dt><dd>{formatVnd(paid)}</dd></div>}
        {showPaid && refund.done > 0 && <div><dt>Đã hoàn tiền{refund.last ? ` ngày ${fmtDay(refund.last)}` : ''}</dt><dd>-{formatVnd(refund.done)}</dd></div>}
        {showPaid && refund.done > 0 && <div><dt>Thực thu sau hoàn</dt><dd>{formatVnd(Math.max(0, paid - refund.done))}</dd></div>}
        {showPaid && refund.waiting > 0 && <div><dt>Đang chờ hoàn</dt><dd>{formatVnd(refund.waiting)}</dd></div>}
        {!o.on_credit && <div class="due"><dt>Còn phải thu</dt><dd>{formatVnd(due)}</dd></div>}
      </dl>
      <div class="sign"><p>Người lập phiếu</p><p>Người giao hàng</p><p>Người nhận hàng</p></div>
    </>
  );
}

function ShippingLabel({ d, shop, qr, company, due, shipment }: Doc & { shipment?: Shipment }) {
  const o = d.order; const a = d.address;
  const rest = d.items.slice(LABEL_LINES);
  return (
    <>
      <header class="head">
        <img src={LOGO} alt="" />
        <div class="shop"><strong>{shipment ? CARRIER[shipment.carrier] ?? shipment.carrier : 'Đơn vận chuyển'}</strong>{shipment?.tracking_code && <span>Mã vận đơn: <b>{shipment.tracking_code}</b></span>}<span>Mã đơn: <b>{o.code}</b></span><span>Ngày đặt {fmtDay(o.created_at)}</span></div>
        <div class="code"><Qr text={qr} /></div>
      </header>
      <section class="from"><b>Từ:</b> {shop.name} · {shop.phone}{shop.address && <><br />{shop.address}</>}</section>
      <section class="to">
        <b>Đến:</b>
        <p class="name">{a.recipientName || o.customer_name}</p>
        {company && <p>{company}</p>}
        <p class="phone">{a.phone || o.customer_phone}</p>
        <p>{addressOf(a)}</p>
      </section>
      <section class="cod"><span>Tiền thu hộ (COD)</span><strong>{due > 0 ? formatVnd(due) : 'Không thu tiền'}</strong></section>
      <section class="goods">
        <b>Hàng gửi ({d.items.reduce((s, i) => s + i.quantity, 0)} sản phẩm)</b>
        <ul>{d.items.slice(0, LABEL_LINES).map((i) => <li><span>{i.sku} · {i.name}</span><b>×{i.quantity}</b></li>)}</ul>
        {rest.length > 0 && <p>Và {rest.length} mã hàng khác, xem phiếu đơn hàng.</p>}
        {o.customer_note && <p class="note"><b>Ghi chú:</b> {o.customer_note}</p>}
      </section>
      <footer class="recv"><p>Chữ ký người nhận</p></footer>
    </>
  );
}

function PrintPage({ kind, paper, code, warn, children }: { kind: Kind; paper: (typeof PAPERS)[Kind][number]; code: string; warn?: string; children: Child }) {
  const url = (k: Kind, kho?: string) => `${orderPath(code)}/in?mau=${k}${kho ? `&kho=${kho}` : ''}`;
  return (
    <html lang="vi">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex, nofollow" />
        <title>{`${TITLE[kind]} ${code}`}</title>
        <link rel="stylesheet" href="/assets/order-print.css?v=2" />
        <style>{raw(`@page{${paper.page}}`)}</style>
        <script src="/assets/order-print.js?v=1" defer></script>
      </head>
      <body>
        <nav class="bar" aria-label="Tuỳ chọn in">
          <a href={orderPath(code)}>← Đơn {code}</a>
          <div class="pick" aria-label="Mẫu in">{(['don', 'giao'] as const).map((k) => <a href={url(k)} class={k === kind ? 'on' : ''}>{TITLE[k]}</a>)}</div>
          <div class="pick" aria-label="Khổ giấy">{PAPERS[kind].map((p) => <a href={url(kind, p.key)} class={p.key === paper.key ? 'on' : ''}>{p.label}</a>)}</div>
          <button type="button" data-print>In</button>
        </nav>
        {warn && <p class="warn" role="alert">{warn}</p>}
        <main class={`sheet ${kind} ${paper.key}`}>{children}</main>
      </body>
    </html>
  );
}

const WARN: Partial<Record<OrderStatus, string>> = {
  pending_payment: 'Đơn này chưa nhận được tiền chuyển khoản.', pending_confirm: 'Đơn này chưa được xác nhận.',
  cancelled: 'Đơn này đã huỷ, không giao hàng.', returning: 'Đơn này đang hoàn hàng.', returned: 'Đơn này đã hoàn hàng.',
};

export const orderPrint = new Hono<AppEnv>().get('/:code/in', requireStaff('orders.read'), async (c: Context<AppEnv>) => {
  const db = c.env.DB;
  const kind: Kind = c.req.query('mau') === 'giao' ? 'giao' : 'don';
  // Mỗi máy tính thường gắn với một máy in, nên nhớ khổ giấy đã chọn trên máy đó
  const cookie = `qp_in_${kind}`;
  const find = (key: string | undefined) => PAPERS[kind].find((p) => p.key === key);
  const chosen = find(c.req.query('kho'));
  if (chosen) setCookie(c, cookie, chosen.key, { path: '/quan-tri', maxAge: 31536000, sameSite: 'Lax', secure: new URL(c.req.url).protocol === 'https:', httpOnly: true });
  const paper = chosen ?? find(getCookie(c, cookie)) ?? PAPERS[kind][0];

  const d = await getOrderDetail(db, c.req.param('code')!);
  const o = d.order; const status = o.status as OrderStatus;
  const [site, shipments, account] = await Promise.all([
    getSite(db), getShipments(db, o.id),
    o.customer_type === 'dealer' && o.customer_email ? db.prepare('SELECT company_name FROM customer_accounts WHERE email = ?').bind(o.customer_email).first<{ company_name: string | null }>() : null,
  ]);
  const shipment = shipments.filter((s) => s.status !== 'cancelled').at(-1);
  const closed = ['cancelled', 'returning', 'returned'].includes(status);
  const paid = d.payments.filter((p) => p.status === 'succeeded').reduce((s, p) => s + p.amount, 0);
  const now = closed ? 0 : codDue({ on_credit: o.on_credit, payment_status: o.payment_status, total: o.total, paid });
  // GHN thu đúng số tiền đã khai lúc tạo vận đơn, dù sau đó khách có trả trước
  const due = kind === 'giao' && !closed && shipment?.carrier === 'ghn' ? shipment.cod_amount : now;
  const showPaid = can(c.get('staff'), REFUND_VIEW);
  const refund = refundOf(d);
  const warn = [o.test_at && 'Đây là đơn thử.', WARN[status], showPaid && refund.done > 0 && `Đơn này đã hoàn ${formatVnd(refund.done)} cho khách.`, showPaid && refund.waiting > 0 && `Đang chờ hoàn ${formatVnd(refund.waiting)} cho khách.`].filter(Boolean).join(' ');
  const doc: Doc = { d, shop: shopOf(site), qr: new URL(c.req.url).origin + orderPath(o.code), company: account?.company_name ?? null, due };
  return c.html(
    <PrintPage kind={kind} paper={paper} code={o.code} warn={warn || undefined}>
      {kind === 'giao' ? <ShippingLabel {...doc} shipment={shipment} /> : <OrderSheet {...doc} showPaid={showPaid} />}
    </PrintPage>,
  );
});
