import { assertTransition, generateOrderCode, provinceName, stockEffect, type CheckoutInput, type OrderStatus } from '@toyoko/shared';
import { ApiError, notFound } from '../lib/errors';
import { outstandingFor, syncCreditOrder } from './groups';
import { createPayosLink, type PayosConfig } from '../lib/payos';
import { ensureRefundRequest } from './payments';
import { deductStatements, restockStatements } from './stock';
import { type Buyer, type LineAdjust, quoteCart } from './cart-quote';
import { releaseReservations, reserveStock } from './reservations';
import { findOrder, type OrderRow } from './order-lookup';
import { deliveredCredit, undoCredit } from './work-credits';

// ───────────── Tạo đơn ─────────────
export const SUPPORTED_PAYMENT_METHODS = ['cod', 'bank_transfer', 'payos'] as const;

export interface Gateways { payos: PayosConfig | null; origin: string }

/** Đơn do nhân viên tạo: không cần bước chờ xác nhận, ghi tên người tạo và có thể đặt phí giao riêng. */
export interface StaffOrder { staffId: string; shippingFee?: number; adjust?: Map<string, LineAdjust> }

export interface CreatedOrder { code: string; status: OrderStatus; total: number; paymentMethod: string; phone: string; expiresAt: number | null; checkoutUrl?: string }

async function existingByKey(db: D1Database, key: string | undefined, phone: string): Promise<CreatedOrder | null> {
  if (!key) return null;
  const o = await db.prepare('SELECT code, status, total, payment_method, customer_phone, payment_expires_at FROM orders WHERE idempotency_key = ?').bind(key).first<{ code: string; status: OrderStatus; total: number; payment_method: string; customer_phone: string; payment_expires_at: number | null }>();
  if (!o) return null;
  if (o.customer_phone !== phone) throw new ApiError(409, 'idempotency_conflict', 'Yêu cầu đặt hàng không hợp lệ, vui lòng tải lại trang');
  return { code: o.code, status: o.status, total: o.total, paymentMethod: o.payment_method, phone: o.customer_phone, expiresAt: o.payment_expires_at };
}

/** Giữ chỗ lượt dùng mã giảm giá một cách nguyên tử (không vượt usage_limit dù nhiều người đặt cùng lúc). */
async function claimCoupon(db: D1Database, couponId: string): Promise<boolean> {
  const r = await db.prepare('UPDATE coupons SET used_count = used_count + 1 WHERE id = ? AND is_active = 1 AND (usage_limit IS NULL OR used_count < usage_limit)').bind(couponId).run();
  return r.meta.changes === 1;
}
const unclaimCoupon = (db: D1Database, couponId: string) => db.prepare('UPDATE coupons SET used_count = MAX(used_count - 1, 0) WHERE id = ?').bind(couponId).run();

export async function createOrder(db: D1Database, input: CheckoutInput, channel: 'web' | 'app' | 'admin' = 'web', now = Date.now(), gw: Gateways = { payos: null, origin: '' }, dealer: Buyer | null = null, staff: StaffOrder | null = null): Promise<CreatedOrder> {
  if (!(SUPPORTED_PAYMENT_METHODS as readonly string[]).includes(input.paymentMethod) || (input.paymentMethod === 'payos' && !gw.payos)) {
    throw new ApiError(422, 'payment_method_unavailable', 'Hình thức thanh toán này chưa được hỗ trợ');
  }
  const key = input.idempotencyKey;
  const dup = await existingByKey(db, key, input.customer.phone);
  if (dup) return dup;
  if (key) {
    // Chiếm khoá trước khi giữ hàng: yêu cầu trùng sẽ chờ kết quả của yêu cầu đầu thay vì giữ hàng lần nữa
    await db.prepare('DELETE FROM idempotency_claims WHERE key = ? AND created_at < ?').bind(key, now - 120_000).run();
    const claim = await db.prepare('INSERT OR IGNORE INTO idempotency_claims (key, created_at) VALUES (?, ?)').bind(key, now).run();
    if (claim.meta.changes !== 1) {
      for (let i = 0; i < 20; i++) {
        await new Promise((r) => setTimeout(r, 150));
        const won = await existingByKey(db, key, input.customer.phone);
        if (won) return won;
        const still = await db.prepare('SELECT 1 AS x FROM idempotency_claims WHERE key = ?').bind(key).first();
        if (!still) break; // yêu cầu đầu thất bại và nhả khoá → để khách thử lại
      }
      throw new ApiError(409, 'order_in_progress', 'Đơn hàng đang được xử lý, vui lòng đợi vài giây rồi kiểm tra lại');
    }
    try {
      return await withGateway(db, await createOrderInner(db, input, channel, now, dealer, staff), input, gw, now);
    } catch (e) {
      await db.prepare('DELETE FROM idempotency_claims WHERE key = ?').bind(key).run();
      throw e;
    }
  }
  return withGateway(db, await createOrderInner(db, input, channel, now, dealer, staff), input, gw, now);
}

/** Với PayOS: tạo link thanh toán sau khi đơn đã giữ hàng; nếu cổng lỗi thì huỷ đơn để trả hàng giữ. */
async function withGateway(db: D1Database, created: CreatedOrder, input: CheckoutInput, gw: Gateways, now: number): Promise<CreatedOrder> {
  if (input.paymentMethod !== 'payos' || !gw.payos) return created;
  const row = await db.prepare('SELECT o.id, o.status, p.id AS pid, p.checkout_url FROM orders o JOIN payments p ON p.order_id = o.id WHERE o.code = ?').bind(created.code).first<{ id: string; status: OrderStatus; pid: string; checkout_url: string | null }>();
  if (!row) return created;
  if (row.checkout_url) return { ...created, checkoutUrl: row.checkout_url }; // yêu cầu gửi lại: dùng link cũ
  const q = `code=${encodeURIComponent(created.code)}&phone=${encodeURIComponent(created.phone)}&new=1`;
  try {
    let orderCode = 0;
    // Mã giao dịch PayOS phải là số duy nhất: thử lại nếu trùng (hiếm khi 2 đơn cùng mili giây)
    for (let attempt = 0; ; attempt++) {
      orderCode = Date.now() * 100 + Math.floor(Math.random() * 100);
      try { await db.prepare('UPDATE payments SET provider_ref = ? WHERE id = ?').bind(String(orderCode), row.pid).run(); break; }
      catch (e) { if (attempt >= 5 || !String(e).includes('provider_ref')) throw e; }
    }
    const link = await createPayosLink(gw.payos, {
      orderCode, amount: created.total, description: created.code, expiredAt: created.expiresAt ?? now + 30 * 60_000,
      returnUrl: `${gw.origin}/tra-cuu-don?${q}`, cancelUrl: `${gw.origin}/tra-cuu-don?${q}`,
      items: [{ name: `Đơn hàng ${created.code}`, quantity: 1, price: created.total }],
    });
    await db.prepare('UPDATE payments SET checkout_url = ?, qr_code = ? WHERE id = ?').bind(link.checkoutUrl, link.qrCode, row.pid).run();
    return { ...created, checkoutUrl: link.checkoutUrl };
  } catch (e) {
    await transitionOrder(db, { id: row.id, status: row.status }, 'cancelled', { type: 'system' }, 'Không tạo được link thanh toán', now).catch(() => {});
    throw e;
  }
}

async function createOrderInner(db: D1Database, input: CheckoutInput, channel: 'web' | 'app' | 'admin', now: number, dealer?: Buyer | null, staff?: StaffOrder | null): Promise<CreatedOrder> {
  const terms = dealer?.terms ?? null;
  const cart = await quoteCart(db, { items: input.items, provinceCode: input.shippingAddress.provinceCode, couponCode: input.couponCode, phone: input.customer.phone, dealer: !!dealer, terms, shippingFee: staff?.shippingFee ?? (input.pickup ? 0 : undefined), adjust: staff?.adjust });
  if (input.pickup && !staff && !cart.settings.shipping.pickup) throw new ApiError(422, 'pickup_unavailable', 'Cửa hàng hiện không nhận đơn lấy tại cửa hàng, vui lòng chọn giao tận nơi');
  // Ghi công nợ: chỉ đại lý đang trong nhóm có công nợ, và không vượt hạn mức
  let onCredit = false;
  if (input.onCredit) {
    if (!dealer || !terms || terms.debt_days <= 0) throw new ApiError(422, 'credit_unavailable', 'Tài khoản của bạn chưa được ghi công nợ');
    if (terms.credit_limit > 0) {
      const used = await outstandingFor(db, dealer.email);
      if (used + cart.quote.total > terms.credit_limit) throw new ApiError(422, 'credit_limit', `Vượt hạn mức công nợ, còn lại ${new Intl.NumberFormat('vi-VN').format(Math.max(terms.credit_limit - used, 0))}đ`);
    }
    onCredit = true;
  }
  const payMethod = onCredit ? 'cod' : input.paymentMethod;
  if (input.couponCode && !cart._coupon) throw new ApiError(422, 'coupon_invalid', cart.coupon?.message ?? 'Mã giảm giá không hợp lệ');
  // Chủ cửa hàng tắt hình thức nào thì khách trên web không đặt được bằng hình thức đó; đơn ghi công nợ không tính là COD
  const on = cart.settings.payment;
  if (!staff && !onCredit && ((payMethod === 'cod' && !on.cod) || (payMethod === 'bank_transfer' && !on.bankTransfer))) {
    throw new ApiError(422, 'payment_method_unavailable', 'Hình thức thanh toán này đang tạm ngừng, vui lòng chọn hình thức khác');
  }
  if (payMethod === 'bank_transfer' && !cart.settings.bank) {
    throw new ApiError(422, 'payment_method_unavailable', 'Cửa hàng chưa cấu hình tài khoản nhận chuyển khoản');
  }

  const orderId = crypto.randomUUID();
  const warehouseId = await reserveStock(db, orderId, cart.lines, cart._variants, now);
  if (cart._coupon && !(await claimCoupon(db, cart._coupon.id))) {
    await releaseReservations(db, orderId, now);
    throw new ApiError(422, 'coupon_invalid', 'Mã giảm giá đã hết lượt sử dụng');
  }
  const pending = payMethod !== 'cod';
  const status: OrderStatus = pending ? 'pending_payment' : staff ? 'confirmed' : 'pending_confirm';
  // Đơn nhân viên tạo hộ: khách thường chuyển khoản sau, nên giữ hàng lâu hơn
  const expiresAt = pending ? now + (staff ? on.holdStaffHours * 3_600_000 : on.holdWebMinutes * 60_000) : null;
  const addr = input.shippingAddress;
  const addressJson = JSON.stringify({ ...addr, provinceName: provinceName(addr.provinceCode) });

  for (let attempt = 0; attempt < 4; attempt++) {
    const code = generateOrderCode(new Date(now));
    const stmts: D1PreparedStatement[] = [
      db.prepare("INSERT INTO customers (id, phone, name, email, type, created_at, updated_at) VALUES (?, ?, ?, ?, 'retail', ?, ?) ON CONFLICT(phone) DO UPDATE SET name = COALESCE(customers.name, excluded.name), email = COALESCE(customers.email, excluded.email), updated_at = excluded.updated_at")
        .bind(crypto.randomUUID(), input.customer.phone, input.customer.name, input.customer.email ?? null, now, now),
      db.prepare(`INSERT INTO orders (id, code, customer_id, channel, status, payment_method, payment_status, subtotal, discount, shipping_fee, total, coupon_code,
          customer_name, customer_phone, customer_email, shipping_address, shipping_carrier, warehouse_id, invoice_info, customer_note, payment_expires_at, created_at, updated_at, idempotency_key, customer_type, on_credit, group_name, group_discount, debt_days, debt_mode, created_by, confirmed_at)
        VALUES (?, ?, (SELECT id FROM customers WHERE phone = ?), ?, ?, ?, 'unpaid', ?, ?, ?, ?, ?, ?, ?, ?, ?, 'store', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(orderId, code, input.customer.phone, channel, status, payMethod, cart.quote.subtotal, cart.quote.discount, cart.quote.shippingFee, cart.quote.total,
          cart._coupon?.code ?? null, input.customer.name, input.customer.phone, dealer?.email ?? input.customer.email ?? null, addressJson, warehouseId,
          input.invoice ? JSON.stringify(input.invoice) : null, input.note ?? null, expiresAt, now, now, input.idempotencyKey ?? null, dealer ? 'dealer' : 'retail',
          onCredit ? 1 : 0, terms?.name ?? null, cart.groupDiscount, onCredit ? terms!.debt_days : null, onCredit ? terms!.debt_mode : null,
          staff?.staffId ?? null, status === 'confirmed' ? now : null),
      ...cart.lines.map((l) => db.prepare('INSERT INTO order_items (id, order_id, variant_id, sku, name, unit_price, quantity, unit_discount, note, promotion_id, list_price) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(crypto.randomUUID(), orderId, l.variantId, l.sku, l.name, l.unitPrice, l.quantity, l.unitDiscount, staff?.adjust?.get(l.variantId)?.note ?? null, l.promotion?.id ?? null, l.listPrice)),
      db.prepare("INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason, created_at) VALUES (?, ?, NULL, ?, ?, ?, ?, ?)")
        .bind(crypto.randomUUID(), orderId, status, staff ? 'staff' : 'customer', staff?.staffId ?? null, staff ? 'Nhân viên tạo đơn' : 'Khách đặt hàng', now),
      db.prepare("INSERT INTO payments (id, order_id, provider, amount, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)").bind(crypto.randomUUID(), orderId, payMethod, cart.quote.total, now),
    ];
    if (cart._coupon) {
      stmts.push(
        db.prepare('INSERT INTO coupon_redemptions (id, coupon_id, order_id, customer_phone, amount, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), cart._coupon.id, orderId, input.customer.phone, cart.quote.discount, now),
      );
    }
    try {
      await db.batch(stmts);
      return { code, status, total: cart.quote.total, paymentMethod: payMethod, phone: input.customer.phone, expiresAt };
    } catch (e) {
      if (String(e).includes('orders.code') && attempt < 3) continue; // trùng mã đơn → thử mã khác
      await releaseReservations(db, orderId, now);
      if (cart._coupon) await unclaimCoupon(db, cart._coupon.id);
      if (String(e).includes('idempotency_key')) { // 2 yêu cầu cùng khoá chạy song song: trả về đơn của yêu cầu thắng
        const won = await existingByKey(db, input.idempotencyKey, input.customer.phone);
        if (won) return won;
      }
      throw e;
    }
  }
  throw new ApiError(500, 'order_code_collision', 'Không tạo được mã đơn, vui lòng thử lại');
}

export interface Actor { type: 'customer' | 'staff' | 'system' | 'webhook'; id?: string }

/** Cửa duy nhất để đổi trạng thái đơn: kiểm tra bước hợp lệ, ghi lịch sử, xử lý kho. */
export async function transitionOrder(db: D1Database, order: { id: string; status: OrderStatus }, to: OrderStatus, actor: Actor, reason?: string, now = Date.now()): Promise<void> {
  assertTransition(order.status, to);
  const effect = stockEffect(order.status, to);
  const res = await db.prepare(`UPDATE orders SET status = ?, updated_at = ?, cancelled_at = CASE WHEN ? = 'cancelled' THEN ? ELSE cancelled_at END, cancel_reason = CASE WHEN ? = 'cancelled' THEN ? ELSE cancel_reason END WHERE id = ? AND status = ?`)
    .bind(to, now, to, now, to, reason ?? null, order.id, order.status).run();
  if (res.meta.changes !== 1) throw new ApiError(409, 'order_changed', 'Đơn hàng vừa được cập nhật, vui lòng tải lại');
  const stmts = [db.prepare('INSERT INTO order_events (id, order_id, from_status, to_status, actor_type, actor_id, reason, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), order.id, order.status, to, actor.type, actor.id ?? null, reason ?? null, now)];
  if (effect === 'deduct') stmts.push(...(await deductStatements(db, order.id, now)));
  if (effect === 'restock') stmts.push(...(await restockStatements(db, order.id, now)));
  // Giao xong không có nghĩa là đã nhận tiền (shipper còn giữ tiền thu hộ, đơn công nợ trả sau): nhân viên ghi nhận tiền riêng.
  if (to === 'delivered') stmts.push(db.prepare('UPDATE orders SET delivered_at = ? WHERE id = ? AND delivered_at IS NULL').bind(now, order.id));
  if (to === 'delivered') stmts.push(deliveredCredit(db, order.id, now));
  if (to === 'cancelled' || to === 'returning') stmts.push(undoCredit(db, order.id, now));
  if (to === 'cancelled') {
    stmts.push(
      db.prepare("UPDATE payments SET status = 'cancelled' WHERE order_id = ? AND status = 'pending'").bind(order.id),
      db.prepare('UPDATE coupons SET used_count = MAX(used_count - 1, 0) WHERE id IN (SELECT coupon_id FROM coupon_redemptions WHERE order_id = ?)').bind(order.id),
      db.prepare('DELETE FROM coupon_redemptions WHERE order_id = ?').bind(order.id),
    );
  }
  try { await db.batch(stmts); }
  catch (e) { // không để đơn đổi trạng thái mà kho/lịch sử không theo kịp: trả về trạng thái cũ
    await db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ? AND status = ?').bind(order.status, now, order.id, to).run();
    throw e;
  }
  if (effect === 'release') await releaseReservations(db, order.id, now);
  if (to === 'delivered' || to === 'cancelled' || to === 'returned') await syncCreditOrder(db, order.id, now); // công nợ tổng được chia lại giữa các đơn
  if (to === 'cancelled') await ensureRefundRequest(db, order.id, 'Đơn đã huỷ sau khi nhận tiền', now);
}

export async function cancelOrderByCustomer(db: D1Database, code: string, phone: string): Promise<void> {
  const o = await findOrder(db, code, phone);
  if (!o) throw notFound('Không tìm thấy đơn hàng');
  await cancelOrder(db, o);
}

/** Khách tự huỷ đơn chưa xử lý và chưa trả tiền. */
export async function cancelOrder(db: D1Database, o: OrderRow): Promise<void> {
  if (o.status !== 'pending_payment' && o.status !== 'pending_confirm') throw new ApiError(409, 'cannot_cancel', 'Đơn đã được xử lý, vui lòng gọi hotline để được hỗ trợ huỷ đơn');
  const got = await db.prepare("SELECT 1 AS x FROM payments WHERE order_id = ? AND status = 'succeeded'").bind(o.id).first();
  if (o.payment_status !== 'unpaid' || got) throw new ApiError(409, 'cannot_cancel_paid', 'Đơn đã thanh toán, vui lòng gọi hotline để được huỷ và hoàn tiền');
  await transitionOrder(db, o, 'cancelled', { type: 'customer' }, 'Khách huỷ đơn');
}

/** Cron: huỷ đơn chờ thanh toán quá hạn, trả hàng giữ, dọn bảng giới hạn tốc độ. */
export async function expirePendingOrders(db: D1Database, now = Date.now()): Promise<number> {
  const { results } = await db.prepare("SELECT id, status FROM orders WHERE status = 'pending_payment' AND payment_expires_at < ? LIMIT 200").bind(now).all<{ id: string; status: OrderStatus }>();
  let n = 0;
  for (const o of results) {
    try { await transitionOrder(db, o, 'cancelled', { type: 'system' }, 'Quá hạn thanh toán', now); n++; } catch (e) { console.error('expire failed', o.id, e); }
  }
  await db.prepare('DELETE FROM rate_limits WHERE expires_at < ?').bind(now).run();
  await db.prepare('DELETE FROM idempotency_claims WHERE created_at < ?').bind(now - 86_400_000).run();
  return n;
}
