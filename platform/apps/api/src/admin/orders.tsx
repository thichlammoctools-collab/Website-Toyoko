/** Danh sách đơn, chi tiết đơn và mọi thao tác trên đơn: xác nhận, đóng gói, thanh toán, giao hàng, hoá đơn. */
import { Hono } from 'hono';
import { ORDER_STATUS_LABEL } from '@toyoko/shared';
import type { Context } from 'hono';
import type { AppEnv } from '../env';
import { orderCodeFromQr, orderPath } from '../data/order-link';
import { PAY_FILTERS } from '../data/pay-state';
import { addNote, exportOrders, getOrderDetail, listOrders, setInvoice, staffCancel, staffConfirm, staffMarkPaid, staffPacked, staffStartPacking } from '../data/admin-orders';
import { creditOrderState, recordDebtPayment } from '../data/groups';
import { can, requireStaff } from './auth';
import { INVOICE_EDIT, PAY_RECORD, REFUND_VIEW } from './permissions';
import { ORDER_LIST, OrderDetailPage, payMethod } from './order-views';
import { lower, orderFilterText, OrdersPage } from './order-list-view';
import { sendList, urlOf } from './list-tools';
import { PackPage } from './order-pack-view';
import { orderNew } from './order-new';
import { orderPrint } from './order-print';
import { DELIVERIES_PATH } from './delivery-views';
import { createShipment, getShipments, markCompleted, markDelivered, markReturned, markReturning, markShipping, suggestDeliverTo } from '../data/shipments';
import { activeGhn } from '../data/integrations';
import { getShopSettings } from '../data/shop-config';
import { listCouriers, parseCourier, setCourier } from '../data/courier';
import { flashOf, media, OWNER, pageNo, qOf, str } from './request';
import { payState, type Flash } from './views';
import { ApiError } from '../lib/errors';
import { recordOrderPayment, voidOrderPayment } from '../data/order-payments';
import { returnableLines, returnGoods } from '../data/goods-return';
import { setOrderTest } from '../data/order-test';
import { findReceipt, ORDER_METHODS, parsePayForm } from '../data/receipts';
import { vnDayStart } from '../lib/vn-time';

export const orders = new Hono<AppEnv>();

/** Bộ lọc danh sách đơn đọc từ địa chỉ trang, dùng chung cho danh sách và tệp xuất. */
const orderFilter = (c: Context<AppEnv>, type?: 'retail' | 'dealer') => {
  const today = c.req.query('ngay') === 'hom-nay';
  return { today, f: { status: c.req.query('status') || undefined, q: qOf(c), type, pay: PAY_FILTERS.find((k) => k === c.req.query('pay')), since: today ? vnDayStart(Date.now()) : undefined } };
};
const ordersList = async (c: Context<AppEnv>, type?: 'retail' | 'dealer') => {
  // Máy quét cầm tay gõ cả địa chỉ trong mã QR vào ô tìm: mở thẳng đơn
  const scanned = orderCodeFromQr(c.req.query('q') ?? '');
  if (scanned) return c.redirect(orderPath(scanned), 302);
  const { f, today } = orderFilter(c, type); const { status, q, pay } = f;
  const page = pageNo(c);
  const oldest = c.req.query('sap') === 'cu';
  const r = await listOrders(c.env.DB, { ...f, page, oldest, refunds: can(c.get('staff'), REFUND_VIEW) });
  return c.html(<OrdersPage staff={c.get('staff')} {...r} page={page} status={status} q={q} type={type} pay={pay} oldest={oldest} today={today} />);
};
const ordersExport = (c: Context<AppEnv>, type?: 'retail' | 'dealer') => sendList(c, async () => {
  const { f, today } = orderFilter(c, type); const money = can(c.get('staff'), REFUND_VIEW);
  const list = type ? ORDER_LIST[type] : { path: '/quan-tri/don-hang', title: 'Đơn hàng' };
  const params = { status: f.status, q: f.q, pay: f.pay, ngay: today ? 'hom-nay' : undefined };
  const rows = await exportOrders(c.env.DB, f);
  return {
    key: list.path.split('/').pop()!, title: `Danh sách ${lower(list.title)}`, filter: orderFilterText({ ...f, today }), notes: ['Tiền tính bằng đồng. Dòng cộng gồm cả đơn đã huỷ và đơn thử nếu có trong danh sách.'], back: urlOf(list.path, params), excel: urlOf(`${list.path}/xuat`, { ...params, dang: 'excel' }),
    sheet: { name: list.title, tables: [{
      cols: [{ label: 'Mã đơn', kind: 'text', width: 16 }, { label: 'Ngày đặt', kind: 'date' }, { label: type === 'dealer' ? 'Đại lý' : 'Khách hàng', kind: 'text', width: 26 }, { label: 'Điện thoại', kind: 'text', width: 14 }, { label: 'Trạng thái', kind: 'text', width: 18 }, { label: 'Hình thức trả', kind: 'text', width: 18 }, { label: 'Thanh toán', kind: 'text', width: 18 },
        { label: 'Phí giao', kind: 'num', sum: true, width: 13 }, { label: 'Tổng tiền', kind: 'num', sum: true, width: 15 }, ...(money ? [{ label: 'Đã hoàn', kind: 'num' as const, sum: true, width: 14 }] : []), { label: 'Ngày giao', kind: 'date' }, { label: 'Số hoá đơn', kind: 'text', width: 14 }, { label: 'Đơn thử', kind: 'text', width: 10 }],
      rows: rows.map((o) => [o.code, o.created_at, o.company_name ? `${o.company_name} (${o.customer_name})` : o.customer_name, o.customer_phone, ORDER_STATUS_LABEL[o.status], payMethod(o), payState(o), o.shipping_fee, o.total, ...(money ? [o.refunded] : []), o.delivered_at, o.invoice_no, o.test_at ? 'Đơn thử' : '']),
    }] },
  };
});
orders.get('/don-le', requireStaff('orders.read'), (c) => ordersList(c, 'retail'));
orders.get('/don-dai-ly', requireStaff('orders.read'), (c) => ordersList(c, 'dealer'));
orders.get('/don-le/xuat', requireStaff('orders.read'), requireStaff('exports.write'), (c) => ordersExport(c, 'retail'));
orders.get('/don-dai-ly/xuat', requireStaff('orders.read'), requireStaff('exports.write'), (c) => ordersExport(c, 'dealer'));
orders.get('/don-hang/xuat', requireStaff('orders.read'), requireStaff('exports.write'), (c) => ordersExport(c));
/** Gộp cả hai loại: các ô "Việc cần xử lý" ở Tổng quan mở trang này vì số đếm gồm cả đơn lẻ lẫn đơn đại lý. */
orders.get('/don-hang', requireStaff('orders.read'), (c) => ordersList(c));

// Phải đứng trước /don-hang/:code để "tao" không bị hiểu là mã đơn
orders.route('/don-hang/tao', orderNew);
orders.route('/don-hang', orderPrint);
const detail = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200, payForm?: Record<string, unknown>) => {
  const db = c.env.DB; const staff = c.get('staff');
  const d = await getOrderDetail(db, c.req.param('code')!);
  const [credit, shipments, ghn, settings, couriers, deliverTo, returnable] = await Promise.all([
    d.order.on_credit && can(staff, 'debts.read') ? creditOrderState(db, d.order as { code: string; customer_email: string | null }) : null,
    getShipments(db, d.order.id), activeGhn(c.env), getShopSettings(db),
    can(staff, 'shipments.write') ? listCouriers(db) : [],
    can(staff, 'shipments.write') && d.order.status === 'packing' && d.address.ward === '' ? suggestDeliverTo(db, d.order as Parameters<typeof suggestDeliverTo>[1]) : undefined,
    can(staff, 'inventory.write') ? returnableLines(db, d.order.id) : [],
  ]);
  return c.html(<OrderDetailPage staff={staff} d={d} shipments={shipments} ghnEnabled={!!ghn} storeEnabled={settings.shipping.store} couriers={couriers} deliverTo={deliverTo} flash={flash} credit={credit} payForm={payForm} returnable={returnable} />, status);
};

// Người giao quét mã QR trên phiếu thì tới đúng thẻ đơn đó ở trang Đơn tôi giao.
orders.get('/don-hang/:code', requireStaff(['orders.read', 'deliveries.own']), (c) => (can(c.get('staff'), 'orders.read') ? detail(c, flashOf(c)) : c.redirect(`${DELIVERIES_PATH}?don=${encodeURIComponent(c.req.param('code').toUpperCase())}`, 302)));
// Trang đóng gói của kho: chỉ mở khi đơn đang ở bước đóng gói, còn lại quay về trang đơn
orders.get('/don-hang/:code/dong-goi', requireStaff('shipments.write'), async (c) => {
  const d = await getOrderDetail(c.env.DB, c.req.param('code'));
  if (!['confirmed', 'packing'].includes(d.order.status)) return c.redirect(orderPath(d.order.code), 302);
  return c.html(<PackPage staff={c.get('staff')} d={d} flash={flashOf(c)} />);
});

const act = (name: string, ok: string, fn: (c: Context<AppEnv>, code: string, staffId: string) => Promise<unknown>, perm: string | string[] = 'orders.write', next = '') =>
  orders.post(`/don-hang/:code/${name}`, requireStaff(perm), async (c) => {
    const code = c.req.param('code');
    try {
      await fn(c, code, c.get('staff').id);
      return c.redirect(`/quan-tri/don-hang/${code}${next}?ok=${encodeURIComponent(ok)}`, 303);
    } catch (e) {
      if (e instanceof ApiError) return detail(c, { err: e.message }, e.status === 409 ? 409 : 422);
      throw e;
    }
  });
act('xac-nhan', 'Đã xác nhận đơn', (c, code, id) => staffConfirm(c.env.DB, code, id));
act('dong-goi', 'Đã chuyển sang đóng gói', (c, code, id) => staffStartPacking(c.env.DB, code, id), 'shipments.write', '/dong-goi');
act('da-dong-goi', 'Đã xác nhận đóng gói', async (c, code, id) => { const f = await c.req.parseBody(); await staffPacked(c.env.DB, code, id, [f.check1, f.check2, f.check3]); }, 'shipments.write', '/dong-goi');
act('nhap-lai-kho', 'Đã nhập lại hàng vào kho', async (c, code, id) => returnGoods(c.env.DB, id, (await getOrderDetail(c.env.DB, code)).order.id, Object.fromEntries(Object.entries(await c.req.parseBody()).filter(([k]) => k.startsWith('qty_')).map(([k, v]) => [k.slice(4), v]))), 'inventory.write');
act('da-nhan-tien', 'Đã ghi nhận nhận tiền', (c, code, id) => staffMarkPaid(c.env.DB, code, id), PAY_RECORD);
// Đơn thường: người xử lý đơn ghi nhận. Đơn công nợ: người thu công nợ ghi nhận, tiền vào sổ công nợ của đại lý.
orders.post('/don-hang/:code/thanh-toan', requireStaff([...PAY_RECORD, 'debts.write']), async (c) => {
  const code = c.req.param('code'); const st = c.get('staff');
  const f = await c.req.parseBody({ all: true });
  const o = await c.env.DB.prepare('SELECT code, on_credit, customer_email FROM orders WHERE code = ?').bind(code).first<{ code: string; on_credit: number; customer_email: string | null }>();
  if (!o) return c.notFound();
  if (!can(st, o.on_credit ? 'debts.write' : PAY_RECORD)) throw new ApiError(403, 'forbidden', 'Bạn không có quyền ghi nhận thanh toán cho đơn này');
  try {
    let ok = 'Đã ghi nhận thanh toán';
    if (o.on_credit) {
      const credit = await creditOrderState(c.env.DB, o);
      if (!credit) throw new ApiError(409, 'no_account', 'Không tìm thấy tài khoản đại lý của đơn này');
      await recordDebtPayment(c.env.DB, st.id, credit.accountId, { ...f, order_code: code }, media(c));
    } else if (await recordOrderPayment(c.env.DB, code, st.id, await parsePayForm(f, ORDER_METHODS), media(c)) === 'refund_requested') ok = 'Đơn đã huỷ trước đó nên hệ thống đã tạo yêu cầu hoàn tiền';
    return c.redirect(`/quan-tri/don-hang/${code}?ok=${encodeURIComponent(ok)}`, 303);
  } catch (e) {
    if (e instanceof ApiError) return detail(c, { err: e.message }, e.status === 409 ? 409 : 422, f);
    throw e;
  }
});
act('thanh-toan/:pid/huy', 'Đã huỷ ghi nhận thanh toán', async (c, code, id) => voidOrderPayment(c.env.DB, code, c.req.param('pid')!, { id, canApprove: can(c.get('staff'), 'refunds.write') }, str((await c.req.parseBody()).reason)), PAY_RECORD);
act('don-thu', 'Đã đánh dấu đơn thử', async (c, code, id) => setOrderTest(c.env.DB, code, id, true, str((await c.req.parseBody()).reason)), OWNER);
act('bo-don-thu', 'Đã bỏ đánh dấu đơn thử', async (c, code, id) => setOrderTest(c.env.DB, code, id, false, str((await c.req.parseBody()).reason)), OWNER);
// Chứng từ có thông tin tài khoản khách nên chỉ mở cho người được xem tiền, không đi qua /media công khai.
orders.get('/chung-tu/:id', requireStaff(), async (c) => {
  const r = await findReceipt(c.env.DB, c.req.param('id'));
  if (!can(c.get('staff'), r.kind === 'debt' ? 'debts.read' : REFUND_VIEW)) throw new ApiError(403, 'forbidden', 'Bạn không có quyền xem chứng từ này');
  const obj = await c.env.MEDIA.get(r.key);
  if (!obj) return c.notFound();
  return c.body(obj.body, 200, { 'Content-Type': obj.httpMetadata?.contentType ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'inline' });
});
act('huy', 'Đã huỷ đơn', async (c, code, id) => staffCancel(c.env.DB, code, id, String((await c.req.parseBody()).reason ?? '')));
act('ghi-chu', 'Đã thêm ghi chú', async (c, code, id) => addNote(c.env.DB, code, id, String((await c.req.parseBody()).body ?? '')));
// Nhập được từ trang đơn, trang đại lý và trang công nợ: `ve` cho biết trang cần quay lại.
orders.post('/don-hang/:code/hoa-don', requireStaff(INVOICE_EDIT), async (c) => {
  const code = c.req.param('code')!; const f = await c.req.parseBody();
  const back = /^(dai-ly|cong-no)\/[\w-]+$/.test(String(f.ve ?? '')) ? String(f.ve) : `don-hang/${encodeURIComponent(code)}`;
  let flash = 'ok=' + encodeURIComponent('Đã lưu số hóa đơn');
  try { await setInvoice(c.env.DB, code, c.get('staff').id, f); }
  catch (e) { if (!(e instanceof ApiError) || e.status === 404) throw e; flash = 'err=' + encodeURIComponent(e.message); }
  return c.redirect(`/quan-tri/${back}?${flash}`, 303);
});

const ship = (name: string, ok: string, fn: (c: Context<AppEnv>, code: string, staffId: string) => Promise<unknown>) => act(name, ok, fn, 'shipments.write');
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined; };
ship('van-chuyen', 'Đã tạo vận đơn và chuyển đơn cho bên giao hàng', async (c, code, id) => {
  const f = await c.req.parseBody();
  const carrier = f.carrier === 'ghn' ? 'ghn' : 'store';
  // Form của đơn nhận tại cửa hàng có thêm ô địa chỉ: chọn "Tự giao" thì đơn chuyển sang giao tới địa chỉ đó
  const deliverTo = f.carrier === 'store' && f.street !== undefined ? { provinceCode: String(f.provinceCode ?? ''), ward: String(f.ward ?? ''), street: String(f.street) } : undefined;
  await createShipment(c.env.DB, carrier === 'ghn' ? await activeGhn(c.env) : null, code, { carrier, trackingCode: String(f.trackingCode ?? ''), weightG: num(f.weightG), ghnDistrictId: num(f.ghnDistrictId), ghnWardCode: String(f.ghnWardCode ?? '').trim() || undefined, courier: f.carrier === 'store' ? await parseCourier(c.env.DB, f) : null, requireCourier: true, deliverTo }, { type: 'staff', id });
});
ship('nguoi-giao', 'Đã lưu người giao', async (c, code, id) => setCourier(c.env.DB, code, await parseCourier(c.env.DB, await c.req.parseBody()), id));
ship('dang-giao', 'Đã chuyển sang đang giao', (c, code, id) => markShipping(c.env.DB, code, { type: 'staff', id }));
ship('da-giao', 'Đã ghi nhận giao thành công', (c, code, id) => markDelivered(c.env.DB, code, { type: 'staff', id }));
ship('hoan-hang', 'Đã chuyển sang hoàn hàng', (c, code, id) => markReturning(c.env.DB, code, { type: 'staff', id }));
ship('da-nhan-hoan', 'Đã nhận lại hàng hoàn, kho được cộng lại', (c, code, id) => markReturned(c.env.DB, code, { type: 'staff', id }));
ship('hoan-tat', 'Đơn đã hoàn tất', (c, code, id) => markCompleted(c.env.DB, code, { type: 'staff', id }));
