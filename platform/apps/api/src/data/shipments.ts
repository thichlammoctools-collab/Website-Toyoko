import { addressSchema, provinceName, type OrderStatus } from '@toyoko/shared';
import { ApiError, notFound } from '../lib/errors';
import { cancelGhnOrder, createGhnOrder, mapGhnStatus, resolveAddress, type GhnConfig } from '../lib/ghn';
import { transitionOrder, type Actor } from './orders';
import { PAID_SUM } from './payments';
import type { Courier } from './courier';
import { splitAddress } from '../lib/address';
import { getShopSettings } from './shop-config';

type Carrier = 'store' | 'ghn';
interface OrderRow { id: string; code: string; status: OrderStatus; payment_method: string; payment_status: string; on_credit: number; paid: number; total: number; customer_name: string; customer_phone: string; shipping_address: string; customer_note: string | null }

const load = async (db: D1Database, code: string) => {
  const o = await db.prepare(`SELECT o.id, o.code, o.status, o.payment_method, o.payment_status, o.on_credit, ${PAID_SUM} AS paid, o.total, o.customer_name, o.customer_phone, o.shipping_address, o.customer_note FROM orders o WHERE o.code = ?`).bind(code).first<OrderRow>();
  if (!o) throw notFound('Không tìm thấy đơn hàng');
  return o;
};

export async function getShipments(db: D1Database, orderId: string) {
  const { results } = await db.prepare(`SELECT s.id, s.carrier, s.tracking_code, s.fee, s.cod_amount, s.status, s.created_at, s.courier_staff_id, s.courier_name, s.courier_phone, r.name AS courier_role
    FROM shipments s LEFT JOIN staff st ON st.id = s.courier_staff_id LEFT JOIN roles r ON r.id = st.role_id WHERE s.order_id = ? ORDER BY s.created_at`).bind(orderId)
    .all<{ id: string; carrier: Carrier; tracking_code: string | null; fee: number | null; cod_amount: number; status: string; created_at: number; courier_staff_id: string | null; courier_name: string | null; courier_phone: string | null; courier_role: string | null }>();
  return results;
}

/** Số tiền còn phải thu khi giao hàng: đúng phần còn thiếu; đơn ghi công nợ thu sau nên không thu khi giao. */
export const codDue = (o: { on_credit: number; payment_status: string; total: number; paid: number }) => (o.on_credit || o.payment_status !== 'unpaid' ? 0 : Math.max(0, o.total - o.paid));

interface CreateShipmentInput { carrier: Carrier; trackingCode?: string; weightG?: number; ghnDistrictId?: number; ghnWardCode?: string; courier?: Courier | null; requireCourier?: boolean; deliverTo?: DeliverTo }

/** Địa chỉ giao tận nơi cho đơn vốn chọn nhận tại cửa hàng. */
export interface DeliverTo { provinceCode: string; ward: string; street: string }
const deliverToSchema = addressSchema.pick({ provinceCode: true, ward: true, street: true });

/** Địa chỉ điền sẵn khi đổi đơn nhận tại cửa hàng sang tự giao: hồ sơ đại lý trước, sau đó tới đơn giao tận nơi gần nhất của khách. */
export async function suggestDeliverTo(db: D1Database, o: { customer_type: string; customer_email: string | null; customer_phone: string }): Promise<DeliverTo> {
  if (o.customer_type === 'dealer' && o.customer_email) {
    const a = await db.prepare("SELECT address FROM customer_accounts WHERE lower(email) = lower(?) AND type = 'dealer'").bind(o.customer_email).first<{ address: string | null }>();
    if (a?.address) return splitAddress(a.address);
  }
  const last = await db.prepare("SELECT shipping_address FROM orders WHERE customer_phone = ? AND customer_type = ? AND json_extract(shipping_address, '$.ward') != '' ORDER BY created_at DESC LIMIT 1")
    .bind(o.customer_phone, o.customer_type).first<{ shipping_address: string }>();
  const a = last ? JSON.parse(last.shipping_address) as Partial<DeliverTo> : {};
  return { provinceCode: a.provinceCode ?? '', ward: a.ward ?? '', street: a.street ?? '' };
}

/** Giao cho hãng vận chuyển: tạo vận đơn rồi chuyển đơn sang "đã giao cho hãng" (trừ kho). */
export async function createShipment(db: D1Database, ghn: GhnConfig | null, code: string, input: CreateShipmentInput, actor: Actor, now = Date.now()) {
  const o = await load(db, code);
  if (o.status !== 'packing') throw new ApiError(409, 'bad_state', 'Chỉ giao cho hãng vận chuyển được khi đơn đang đóng gói');
  if (await db.prepare("SELECT 1 AS x FROM shipments WHERE order_id = ? AND status NOT IN ('cancelled')").bind(o.id).first()) throw new ApiError(409, 'shipment_exists', 'Đơn đã có vận đơn');
  let address = JSON.parse(o.shipping_address) as Record<string, string>;
  // Đơn nhận tại cửa hàng nhưng cửa hàng mang đến tận nơi: từ đây là đơn giao tận nơi, có địa chỉ và người giao
  const moved = input.carrier === 'store' && address.ward === '' && !!input.deliverTo;
  if (moved) {
    const r = deliverToSchema.safeParse(input.deliverTo);
    if (!r.success) throw new ApiError(422, 'bad_address', `Địa chỉ giao hàng: ${r.error.issues[0]!.message}`);
    address = { ...address, ...r.data, provinceName: provinceName(r.data.provinceCode) };
  }
  // Đơn tự giao mang đến cho khách thì phải biết ai đi giao; khách nhận tại cửa hàng thì không.
  const courier = input.carrier === 'store' ? input.courier ?? null : null;
  if (input.requireCourier && input.carrier === 'store' && !courier && address.ward !== '') throw new ApiError(422, 'need_courier', 'Hãy chọn người giao hàng');
  // Tắt "Tự giao" thì đơn giao tận nơi phải đi hãng; khách tới nhận thì vẫn bàn giao tại quầy
  if (input.carrier === 'store' && address.ward !== '' && !(await getShopSettings(db)).shipping.store) throw new ApiError(422, 'carrier_unavailable', 'Cách tự giao đang tắt trong Cấu hình vận chuyển');
  const cod = codDue(o);
  const weightG = Math.max(100, Math.min(input.weightG ?? 1000, 50000));
  let tracking = (input.trackingCode ?? '').trim() || null; let fee: number | null = null; let raw: unknown = null;

  if (input.carrier === 'ghn') {
    if (!ghn) throw new ApiError(422, 'carrier_unavailable', 'GHN chưa được kết nối hoặc đang tắt');
    const addr = JSON.parse(o.shipping_address) as { street: string; ward: string; provinceName: string; recipientName: string; phone: string };
    let place = input.ghnDistrictId && input.ghnWardCode ? { districtId: input.ghnDistrictId, wardCode: input.ghnWardCode, districtName: '', wardName: '' } : await resolveAddress(ghn, addr.provinceName, addr.ward);
    if (!place) throw new ApiError(422, 'address_unresolved', 'Không tự xác định được quận/huyện và phường/xã trên GHN. Hãy nhập mã quận/huyện và mã phường/xã GHN, hoặc chọn hình thức khác.');
    const { results: items } = await db.prepare('SELECT name, quantity FROM order_items WHERE order_id = ?').bind(o.id).all<{ name: string; quantity: number }>();
    const r = await createGhnOrder(ghn, {
      clientOrderCode: o.code, toName: addr.recipientName, toPhone: addr.phone, toAddress: `${addr.street}, ${addr.ward}, ${addr.provinceName}`,
      toDistrictId: place.districtId, toWardCode: place.wardCode, codAmount: cod, insuranceValue: Math.min(o.total, 5_000_000), weightG, note: o.customer_note ?? undefined, items,
    });
    tracking = r.trackingCode; fee = r.fee; raw = { place };
  }

  const id = crypto.randomUUID();
  try {
    await db.batch([
      db.prepare("INSERT INTO shipments (id, order_id, carrier, tracking_code, fee, cod_amount, weight_g, status, raw, courier_staff_id, courier_name, courier_phone, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'created', ?, ?, ?, ?, ?, ?)").bind(id, o.id, input.carrier, tracking, fee, cod, weightG, raw ? JSON.stringify(raw) : null, courier?.staffId ?? null, courier?.name ?? null, courier?.phone ?? null, now, now),
      db.prepare('UPDATE orders SET shipping_carrier = ?, shipping_address = ?, updated_at = ? WHERE id = ?').bind(input.carrier, moved ? JSON.stringify(address) : o.shipping_address, now, o.id),
    ]);
  } catch (e) {
    if (input.carrier === 'ghn' && tracking) await cancelGhnOrder(ghn!, tracking).catch(() => {});
    if (String(e).includes('tracking_code')) throw new ApiError(409, 'tracking_taken', 'Mã vận đơn này đã được dùng');
    throw e;
  }
  try { await transitionOrder(db, o, 'handed_over', actor, `Giao cho ${input.carrier === 'ghn' ? 'GHN' : 'bên giao hàng'}${tracking ? ` (mã ${tracking})` : ''}${moved ? `, đổi từ nhận tại cửa hàng sang giao tới ${address.street}, ${address.ward}, ${address.provinceName}` : ''}`, now); }
  catch (e) {
    await db.prepare("UPDATE shipments SET status = 'cancelled', updated_at = ? WHERE id = ?").bind(now, id).run();
    if (moved) await db.prepare('UPDATE orders SET shipping_address = ? WHERE id = ?').bind(o.shipping_address, o.id).run();
    if (input.carrier === 'ghn' && tracking) await cancelGhnOrder(ghn!, tracking).catch(() => {});
    throw e;
  }
  return id;
}

async function step(db: D1Database, code: string, from: OrderStatus[], to: OrderStatus, actor: Actor, reason: string, shipStatus: string, now = Date.now()) {
  const o = await load(db, code);
  if (!from.includes(o.status)) throw new ApiError(409, 'bad_state', 'Trạng thái đơn không phù hợp với thao tác này');
  await transitionOrder(db, o, to, actor, reason, now);
  await db.prepare("UPDATE shipments SET status = ?, updated_at = ? WHERE order_id = ? AND status != 'cancelled'").bind(shipStatus, now, o.id).run();
}
export const markShipping = (db: D1Database, code: string, actor: Actor) => step(db, code, ['handed_over'], 'shipping', actor, 'Đang giao hàng', 'shipping');
export const markDelivered = (db: D1Database, code: string, actor: Actor) => step(db, code, ['handed_over', 'shipping'], 'delivered', actor, 'Giao hàng thành công', 'delivered');
export const markReturning = (db: D1Database, code: string, actor: Actor, why = 'Giao thất bại, hàng đang hoàn về') => step(db, code, ['handed_over', 'shipping'], 'returning', actor, why, 'returning');
export const markReturned = (db: D1Database, code: string, actor: Actor) => step(db, code, ['returning'], 'returned', actor, 'Đã nhận lại hàng hoàn, nhập lại kho', 'returned');
export const markCompleted = (db: D1Database, code: string, actor: Actor) => step(db, code, ['delivered'], 'completed', actor, 'Hoàn tất đơn hàng', 'delivered');

/** Webhook GHN: ghi lịch sử vận đơn và đẩy trạng thái đơn tới bước tương ứng. */
export async function handleGhnWebhook(db: D1Database, body: { OrderCode?: string; Status?: string; Description?: string; Time?: string }, now = Date.now()): Promise<'updated' | 'ignored' | 'duplicate'> {
  if (!body.OrderCode || !body.Status) return 'ignored';
  const sh = await db.prepare("SELECT s.id, o.code, o.status FROM shipments s JOIN orders o ON o.id = s.order_id WHERE s.carrier = 'ghn' AND s.tracking_code = ?").bind(body.OrderCode).first<{ id: string; code: string; status: OrderStatus }>();
  if (!sh) return 'ignored';
  const at = body.Time ? Date.parse(body.Time) || now : now;
  const dup = await db.prepare('SELECT 1 AS x FROM shipment_events WHERE shipment_id = ? AND carrier_status = ? AND occurred_at = ?').bind(sh.id, body.Status, at).first();
  if (dup) return 'duplicate';
  await db.prepare('INSERT INTO shipment_events (id, shipment_id, carrier_status, description, occurred_at, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), sh.id, body.Status, body.Description ?? null, at, now).run();
  const target = mapGhnStatus(body.Status);
  const actor: Actor = { type: 'webhook' };
  try {
    if (target === 'shipping' && sh.status === 'handed_over') await markShipping(db, sh.code, actor);
    else if (target === 'delivered' && (sh.status === 'handed_over' || sh.status === 'shipping')) await markDelivered(db, sh.code, actor);
    else if (target === 'returning' && (sh.status === 'handed_over' || sh.status === 'shipping')) await markReturning(db, sh.code, actor, `GHN: ${body.Description || body.Status}`);
    else if (target === 'returned' && sh.status === 'returning') await markReturned(db, sh.code, actor);
  } catch (e) { console.error('ghn webhook step failed', sh.code, e); }
  return 'updated';
}
