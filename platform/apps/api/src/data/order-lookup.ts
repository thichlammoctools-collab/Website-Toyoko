import { normalizeVnPhone, ORDER_STATUS_LABEL, type OrderStatus } from '@toyoko/shared';
import { type BankInfo, getShopSettings } from './shop-config';
import { PAID_SUM } from './payments';
import { getSite } from './catalog';
import { PAY_STATE_LABEL, payStateOf } from './pay-state';
import { DEFAULT_PHONE } from '../web/format';

// ───────────── Xem, huỷ, chuyển trạng thái ─────────────
/** Vận đơn khách xem được: hãng, mã vận đơn, trang tra cứu của hãng và hành trình hãng báo về. */
interface ShipmentView { carrier: string; tracking_code: string | null; tracking_url: string | null; events: { description: string; occurred_at: number }[] }
interface OrderView {
  code: string; status: OrderStatus; status_label: string; payment_method: string; payment_status: string; payment_label: string;
  subtotal: number; discount: number; shipping_fee: number; total: number; coupon_code: string | null;
  customer_name: string; customer_phone: string; shipping_address: Record<string, string>; customer_note: string | null;
  payment_expires_at: number | null; created_at: number; can_cancel: boolean;
  items: { sku: string; name: string; unit_price: number; quantity: number }[];
  events: { to_status: OrderStatus; label: string; reason: string | null; created_at: number }[];
  shipments: ShipmentView[];
  /** Khách tới cửa hàng nhận: địa chỉ và giờ nhận đang cài đặt. */
  pickup: { address: string; hours: string } | null;
  payment: { method: string; checkout_url?: string; qr_url?: string; transfer_content?: string; bank?: BankInfo } | null;
  /** Chỉ có với đơn đã huỷ, đang hoàn hoặc đã hoàn hàng. */
  closed: { at: number | null; reason: string | null; received: number; refunded: number; pending: number } | null;
  store_phone: string;
}

export interface OrderRow { id: string; account_id: string | null; code: string; status: OrderStatus; payment_method: string; payment_status: string; subtotal: number; discount: number; shipping_fee: number; total: number; coupon_code: string | null; customer_name: string; customer_phone: string; shipping_address: string; customer_note: string | null; payment_expires_at: number | null; created_at: number; on_credit: number; paid: number }

const bankQrUrl = (bank: BankInfo, amount: number, content: string) =>
  `https://img.vietqr.io/image/${encodeURIComponent(bank.bankId)}-${encodeURIComponent(bank.accountNo)}-compact2.png?amount=${amount}&addInfo=${encodeURIComponent(content)}&accountName=${encodeURIComponent(bank.accountName)}`;

export async function findOrder(db: D1Database, code: string, phone: string): Promise<OrderRow | null> {
  const p = normalizeVnPhone(phone);
  if (!p) return null;
  return db.prepare(`SELECT o.*, ${PAID_SUM} AS paid FROM orders o WHERE o.code = ? AND o.customer_phone = ?`).bind(code.trim().toUpperCase(), p).first<OrderRow>();
}

export async function getOrderView(db: D1Database, code: string, phone: string): Promise<OrderView | null> {
  const o = await findOrder(db, code, phone);
  return o ? orderView(db, o) : null;
}

async function shipmentViews(db: D1Database, orderId: string): Promise<ShipmentView[]> {
  const [ships, events] = await Promise.all([
    db.prepare("SELECT id, carrier, tracking_code FROM shipments WHERE order_id = ? AND status != 'cancelled' ORDER BY created_at").bind(orderId).all<{ id: string; carrier: string; tracking_code: string | null }>(),
    db.prepare("SELECT e.shipment_id, e.carrier_status, e.description, e.occurred_at FROM shipment_events e JOIN shipments s ON s.id = e.shipment_id WHERE s.order_id = ? AND s.status != 'cancelled' ORDER BY e.occurred_at DESC LIMIT 50").bind(orderId).all<{ shipment_id: string; carrier_status: string; description: string | null; occurred_at: number }>(),
  ]);
  return ships.results.map((s) => ({
    carrier: s.carrier === 'store' ? 'Cửa hàng giao' : s.carrier.toUpperCase(), tracking_code: s.tracking_code,
    tracking_url: s.carrier === 'ghn' && s.tracking_code ? `https://donhang.ghn.vn/?order_code=${encodeURIComponent(s.tracking_code)}` : null,
    events: events.results.filter((e) => e.shipment_id === s.id).map((e) => ({ description: e.description || e.carrier_status, occurred_at: e.occurred_at })),
  }));
}

/** Nội dung đơn cho khách xem. Nơi gọi phải kiểm tra trước là người xem có quyền (đúng số điện thoại hoặc đúng tài khoản). */
export async function orderView(db: D1Database, o: OrderRow): Promise<OrderView> {
  const [shipments, items, events, settings] = await Promise.all([
    shipmentViews(db, o.id),
    db.prepare('SELECT sku, name, unit_price, quantity FROM order_items WHERE order_id = ?').bind(o.id).all<OrderView['items'][number]>(),
    db.prepare('SELECT to_status, reason, created_at FROM order_events WHERE order_id = ? ORDER BY created_at, rowid').bind(o.id).all<{ to_status: OrderStatus; reason: string | null; created_at: number }>(),
    getShopSettings(db),
  ]);
  const payosLink = o.payment_method === 'payos' ? (await db.prepare("SELECT checkout_url FROM payments WHERE order_id = ? AND status = 'pending'").bind(o.id).first<{ checkout_url: string | null }>())?.checkout_url ?? null : null;
  const isClosed = o.status === 'cancelled' || o.status === 'returning' || o.status === 'returned';
  const money = isClosed && !o.on_credit ? await db.prepare(`SELECT
      COALESCE((SELECT SUM(amount) FROM payments WHERE order_id = ?1 AND status = 'succeeded'), 0) AS received,
      COALESCE((SELECT SUM(amount) FROM refunds WHERE order_id = ?1), 0) AS refunded,
      COALESCE((SELECT SUM(amount) FROM refund_requests WHERE order_id = ?1 AND status = 'pending'), 0) AS pending`).bind(o.id).first<{ received: number; refunded: number; pending: number }>() : null;
  // Đơn hoàn hàng tính từ lúc giao không thành; đơn huỷ tính từ lúc huỷ.
  const closing = events.results.find((e) => e.to_status === (o.status === 'cancelled' ? 'cancelled' : 'returning')) ?? events.results.find((e) => e.to_status === o.status);
  const site = await getSite(db);
  const showQr = o.payment_method === 'bank_transfer' && o.status === 'pending_payment' && settings.bank;
  const address = JSON.parse(o.shipping_address) as Record<string, string>;
  return {
    code: o.code, status: o.status, status_label: ORDER_STATUS_LABEL[o.status], payment_method: o.payment_method, payment_status: o.payment_status, payment_label: PAY_STATE_LABEL[payStateOf(o)],
    subtotal: o.subtotal, discount: o.discount, shipping_fee: o.shipping_fee, total: o.total, coupon_code: o.coupon_code,
    customer_name: o.customer_name, customer_phone: o.customer_phone, shipping_address: address, customer_note: o.customer_note,
    payment_expires_at: o.payment_expires_at, created_at: o.created_at, can_cancel: o.status === 'pending_payment' || o.status === 'pending_confirm',
    items: items.results, shipments, pickup: address.ward === '' ? { address: settings.shipping.pickupAddress, hours: settings.shipping.pickupHours } : null,
    closed: isClosed ? { at: closing?.created_at ?? null, reason: o.status === 'cancelled' ? closing?.reason ?? null : null, received: money?.received ?? 0, refunded: money?.refunded ?? 0, pending: money?.pending ?? 0 } : null,
    store_phone: site.footer?.phone || DEFAULT_PHONE,
    events: events.results.map((e) => ({ ...e, label: ORDER_STATUS_LABEL[e.to_status] })),
    payment: o.payment_method === 'payos' && o.status === 'pending_payment' && payosLink ? { method: 'payos', checkout_url: payosLink } : showQr ? { method: 'bank_transfer', qr_url: bankQrUrl(settings.bank!, o.total, o.code), transfer_content: o.code, bank: settings.bank! } : { method: o.payment_method },
  };
}
