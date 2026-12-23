import { getSite } from './catalog';
import { DEFAULT_PHONE, mediaUrl } from '../web/format';
import {
  assertTransition, calculateQuote, generateOrderCode, normalizeVnPhone, ORDER_STATUS_LABEL, provinceName,
  shippingFeeFor, stockEffect, type CheckoutInput, type Coupon, type OrderStatus, type Quote,
} from '@toyoko/shared';
import { ApiError, notFound } from '../lib/errors';
import { stockFor } from './dealer-order';
import { outstandingFor, type Terms, syncCreditOrder } from './groups';
import { createPayosLink, type PayosConfig } from '../lib/payos';
import { ensureRefundRequest, PAID_SUM } from './payments';
import { PAY_STATE_LABEL, payStateOf } from './pay-state';
import { promotionsByIds, saleSql } from './promotions';
import { getShopSettings, type BankInfo, type ShopSettings } from './shop-config';
import { deductStatements, restockStatements } from './stock';
import { deliveredCredit, undoCredit } from './work-credits';

// ───────────── Báo giá ─────────────
interface VariantRow {
  id: string; sku: string; price_retail: number; price_dealer: number | null; allow_backorder: number; is_active: number; name: string; status: string;
  slug: string; image_key: string | null; available: number; has_inventory: number; sale_off: number; promotion_id: string | null;
}

export interface QuoteLineOut {
  variantId: string; sku: string; name: string; slug: string; image_key: string | null; unitPrice: number; quantity: number; lineTotal: number;
  /** Số tiền nhân viên giảm trên mỗi sản phẩm; unitPrice đã trừ khoản này. */
  unitDiscount: number;
  /** Giá trước khuyến mãi và trước khoản nhân viên giảm. */
  listPrice: number; promotion: { id: string; name: string } | null;
}
/** Giảm giá và ghi chú nhân viên nhập cho một dòng hàng, theo variantId. */
export interface LineAdjust { kind: 'amount' | 'percent'; value: number; note?: string }
export interface CouponResolved { id: string; code: string; coupon: Coupon }

/** Đại lý: dùng giá đại lý nếu đã nhập, chưa nhập thì dùng giá bán lẻ. */
const basePrice = (v: VariantRow, dealer?: boolean) => (dealer && v.price_dealer != null && v.price_dealer > 0 ? v.price_dealer : v.price_retail);

async function loadVariants(db: D1Database, ids: string[], dealer = false, now = Date.now()): Promise<Map<string, VariantRow>> {
  const sale = saleSql({ price: dealer ? '(CASE WHEN v.price_dealer > 0 THEN v.price_dealer ELSE v.price_retail END)' : 'v.price_retail', productId: 'p.id', categoryId: 'p.category_id', now, type: dealer ? 'dealer' : 'retail' });
  const sql = `SELECT v.id, v.sku, v.price_retail, v.price_dealer, v.allow_backorder, v.is_active, p.name, p.status, p.slug,
      (SELECT r2_key FROM product_images im WHERE im.product_id = p.id ORDER BY sort_order LIMIT 1) AS image_key,
      COALESCE((SELECT SUM(on_hand - reserved) FROM inventory WHERE variant_id = v.id), 0) AS available,
      (SELECT COUNT(*) FROM inventory WHERE variant_id = v.id) AS has_inventory,
      ${sale.off} AS sale_off, ${sale.id} AS promotion_id
    FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id IN (${ids.map(() => '?').join(',')})`;
  const { results } = await db.prepare(sql).bind(...ids).all<VariantRow>();
  return new Map(results.map((r) => [r.id, r]));
}

function mergeItems(items: { variantId: string; quantity: number }[]) {
  const m = new Map<string, number>();
  for (const i of items) m.set(i.variantId, (m.get(i.variantId) ?? 0) + i.quantity);
  return [...m].map(([variantId, quantity]) => ({ variantId, quantity }));
}

export async function resolveCoupon(db: D1Database, code: string, subtotal: number, phone?: string, now = Date.now(), dealer = false): Promise<{ ok: true; value: CouponResolved } | { ok: false; message: string }> {
  const c = await db.prepare('SELECT * FROM coupons WHERE code = ? AND is_active = 1').bind(code).first<Record<string, number | string | null>>();
  if (!c) return { ok: false, message: 'Mã giảm giá không tồn tại hoặc đã hết hiệu lực' };
  if (c.customer_type && c.customer_type !== (dealer ? 'dealer' : 'retail')) return { ok: false, message: c.customer_type === 'dealer' ? 'Mã này chỉ dành cho đại lý đã đăng nhập' : 'Mã này chỉ dành cho khách lẻ' };
  if (c.starts_at && now < (c.starts_at as number)) return { ok: false, message: 'Mã giảm giá chưa đến thời gian áp dụng' };
  if (c.ends_at && now > (c.ends_at as number)) return { ok: false, message: 'Mã giảm giá đã hết hạn' };
  if (c.usage_limit != null && (c.used_count as number) >= (c.usage_limit as number)) return { ok: false, message: 'Mã giảm giá đã hết lượt sử dụng' };
  if (subtotal < (c.min_subtotal as number)) return { ok: false, message: `Đơn tối thiểu ${new Intl.NumberFormat('vi-VN').format(c.min_subtotal as number)}đ để dùng mã này` };
  if (c.per_customer_limit != null && phone) {
    const used = await db.prepare('SELECT COUNT(*) AS n FROM coupon_redemptions WHERE coupon_id = ? AND customer_phone = ?').bind(c.id, phone).first<{ n: number }>();
    if ((used?.n ?? 0) >= (c.per_customer_limit as number)) return { ok: false, message: 'Bạn đã dùng hết lượt của mã này' };
  }
  const minSubtotal = c.min_subtotal as number;
  const kind = c.kind as string;
  const coupon: Coupon =
    kind === 'percent' ? { kind, value: c.value as number, maxDiscount: (c.max_discount as number | null) ?? undefined, minSubtotal }
    : kind === 'amount' ? { kind, value: c.value as number, minSubtotal }
    : { kind: 'free_shipping', minSubtotal };
  return { ok: true, value: { id: c.id as string, code: c.code as string, coupon } };
}

/** Người mua là đại lý đăng nhập: email tài khoản và điều khoản nhóm đang hiệu lực (nếu có). */
export interface Buyer { email: string; terms: Terms | null }

export interface StockLine { variantId: string; requested: number; available: number | null; enough: boolean; backorder: boolean }

export interface CartQuote {
  lines: QuoteLineOut[];
  quote: Quote;
  coupon: { code: string; applied: boolean; message?: string } | null;
  shippingFeeBase: number;
  settings: ShopSettings;
  groupDiscount: number;
  /** Tồn kho từng dòng, chỉ có khi gọi với reportStock. available null: chưa nhập tồn kho. */
  stock: StockLine[] | null;
  _variants: Map<string, VariantRow>;
  _coupon: CouponResolved | null;
}

/** Tính lại toàn bộ giá từ cơ sở dữ liệu. Không bao giờ tin số tiền từ trình duyệt/app. */
export async function quoteCart(db: D1Database, input: { items: { variantId: string; quantity: number }[]; provinceCode?: string; couponCode?: string; phone?: string; dealer?: boolean; terms?: Terms | null; shippingFee?: number; adjust?: Map<string, LineAdjust>; /** Báo tồn kho từng dòng thay vì dừng ở dòng thiếu hàng đầu tiên. Chỉ để xem giá, không dùng khi tạo đơn. */ reportStock?: boolean }): Promise<CartQuote> {
  const items = mergeItems(input.items);
  const variants = await loadVariants(db, items.map((i) => i.variantId), !!input.dealer);
  const promos = await promotionsByIds(db, [...variants.values()].map((v) => v.promotion_id));
  const lines: QuoteLineOut[] = [];
  const stock: StockLine[] = [];
  for (const it of items) {
    const v = variants.get(it.variantId);
    if (!v || !v.is_active || v.status !== 'active') throw new ApiError(422, 'variant_unavailable', 'Có sản phẩm trong giỏ không còn bán. Vui lòng xoá khỏi giỏ và thử lại.', { variantId: it.variantId });
    const listPrice = basePrice(v, input.dealer);
    const salePrice = listPrice - v.sale_off;
    const promo = v.promotion_id ? promos.get(v.promotion_id) : undefined;
    if (salePrice <= 0) throw new ApiError(422, 'price_on_request', `Sản phẩm "${v.name}" cần liên hệ để báo giá`, { variantId: v.id });
    if (input.reportStock) {
      const available = stockFor(v.has_inventory ? v.available : null, v.allow_backorder);
      stock.push({ variantId: v.id, requested: it.quantity, available, enough: available == null || available >= it.quantity, backorder: v.allow_backorder === 1 });
    } else if (!v.allow_backorder && v.available < it.quantity) {
      throw new ApiError(409, 'out_of_stock', `"${v.name}" chỉ còn ${Math.max(v.available, 0)} sản phẩm`, { variantId: v.id, available: Math.max(v.available, 0) });
    }
    const adj = input.adjust?.get(v.id);
    // Phần trăm có tối đa 2 số lẻ: nhân 100 để tính bằng số nguyên
    const unitDiscount = !adj ? 0 : adj.kind === 'percent' ? Math.floor((salePrice * Math.round(adj.value * 100)) / 10_000) : adj.value;
    if (unitDiscount > salePrice) throw new ApiError(422, 'bad_discount', `Giảm giá của "${v.name}" lớn hơn giá bán`);
    const unit = salePrice - unitDiscount;
    lines.push({ variantId: v.id, sku: v.sku, name: v.name, slug: v.slug, image_key: v.image_key, unitPrice: unit, quantity: it.quantity, lineTotal: unit * it.quantity, listPrice, unitDiscount, promotion: promo ? { id: promo.id, name: promo.name } : null });
  }
  const settings = await getShopSettings(db);
  const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0);
  const phone = input.phone ? normalizeVnPhone(input.phone) ?? undefined : undefined;

  let resolved: CouponResolved | null = null;
  let couponOut: CartQuote['coupon'] = null;
  if (input.couponCode) {
    const r = await resolveCoupon(db, input.couponCode, subtotal, phone, Date.now(), !!input.dealer);
    const blocking = [...promos.values()].find((p) => !p.allow_coupon);
    if (r.ok && blocking) couponOut = { code: r.value.code, applied: false, message: `Giỏ hàng có sản phẩm thuộc chương trình "${blocking.name}", không dùng chung với mã giảm giá` };
    else if (r.ok) { resolved = r.value; couponOut = { code: r.value.code, applied: true }; }
    else couponOut = { code: input.couponCode, applied: false, message: r.message };
  }
  // Nhân viên nhập phí giao riêng cho đơn thì giữ đúng số đó, không áp ngưỡng miễn phí
  const shippingFeeBase = input.shippingFee ?? shippingFeeFor(input.provinceCode, settings.shipping);
  const quote = calculateQuote({
    lines: lines.map((l) => ({ variantId: l.variantId, unitPrice: l.unitPrice, quantity: l.quantity })),
    shippingFee: shippingFeeBase, coupon: resolved?.coupon ?? null, freeShippingThreshold: input.shippingFee != null ? 0 : input.terms?.free_ship_threshold ?? settings.shipping.freeThreshold,
  });
  // Chiết khấu nhóm tính trên phần còn lại sau mã giảm giá để tổng không bao giờ âm
  const pct = input.dealer ? input.terms?.discount_percent ?? 0 : 0;
  const groupDiscount = pct > 0 ? Math.floor(((quote.subtotal - quote.discount) * pct) / 100) : 0;
  if (groupDiscount) { quote.discount += groupDiscount; quote.total -= groupDiscount; }
  return { lines, quote, coupon: couponOut, shippingFeeBase, settings, groupDiscount, stock: input.reportStock ? stock : null, _variants: variants, _coupon: resolved };
}

// ───────────── Kho: giữ hàng / trả hàng giữ ─────────────
async function defaultWarehouseId(db: D1Database): Promise<string | null> {
  const w = await db.prepare('SELECT id FROM warehouses WHERE is_active = 1 ORDER BY is_default DESC, created_at LIMIT 1').first<{ id: string }>();
  return w?.id ?? null;
}

const movement = (db: D1Database, variantId: string, warehouseId: string, deltaReserved: number, reason: string, orderId: string, now: number) =>
  db.prepare('INSERT INTO stock_movements (id, variant_id, warehouse_id, delta_on_hand, delta_reserved, reason, ref_type, ref_id, created_at) VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), variantId, warehouseId, deltaReserved, reason, 'order', orderId, now);

export async function releaseReservations(db: D1Database, orderId: string, now = Date.now()): Promise<void> {
  const { results } = await db
    .prepare("SELECT variant_id, warehouse_id, SUM(delta_reserved) AS qty FROM stock_movements WHERE ref_type = 'order' AND ref_id = ? AND reason IN ('order_reserve','order_release') GROUP BY variant_id, warehouse_id HAVING qty > 0")
    .bind(orderId).all<{ variant_id: string; warehouse_id: string; qty: number }>();
  if (!results.length) return;
  await db.batch(results.flatMap((r) => [
    db.prepare('UPDATE inventory SET reserved = MAX(reserved - ?, 0), updated_at = ? WHERE variant_id = ? AND warehouse_id = ?').bind(r.qty, now, r.variant_id, r.warehouse_id),
    movement(db, r.variant_id, r.warehouse_id, -r.qty, 'order_release', orderId, now),
  ]));
}

async function reserveStock(db: D1Database, orderId: string, lines: QuoteLineOut[], variants: Map<string, VariantRow>, now: number): Promise<string | null> {
  const warehouseId = await defaultWarehouseId(db);
  for (const l of lines) {
    const v = variants.get(l.variantId)!;
    if (!v.has_inventory || !warehouseId) {
      if (!v.allow_backorder) throw new ApiError(409, 'out_of_stock', `"${v.name}" tạm hết hàng`);
      continue;
    }
    const guard = v.allow_backorder ? '' : ' AND on_hand - reserved >= ?';
    const params = v.allow_backorder ? [l.quantity, now, l.variantId, warehouseId] : [l.quantity, now, l.variantId, warehouseId, l.quantity];
    const res = await db.prepare(`UPDATE inventory SET reserved = reserved + ?, updated_at = ? WHERE variant_id = ? AND warehouse_id = ?${guard}`).bind(...params).run();
    if (res.meta.changes === 1) await movement(db, l.variantId, warehouseId, l.quantity, 'order_reserve', orderId, now).run();
    else if (!v.allow_backorder) {
      await releaseReservations(db, orderId, now);
      throw new ApiError(409, 'out_of_stock', `"${v.name}" vừa hết hàng, vui lòng kiểm tra lại giỏ`);
    }
  }
  return warehouseId;
}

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

// ───────────── Xem, huỷ, chuyển trạng thái ─────────────
/** Vận đơn khách xem được: hãng, mã vận đơn, trang tra cứu của hãng và hành trình hãng báo về. */
export interface ShipmentView { carrier: string; tracking_code: string | null; tracking_url: string | null; events: { description: string; occurred_at: number }[] }
export interface OrderView {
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

export const bankQrUrl = (bank: BankInfo, amount: number, content: string) =>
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

/** Tình trạng hiện tại của các mặt hàng trong giỏ (theo mã biến thể) hoặc của đơn cũ cần đặt lại (theo SKU). */
export async function checkCartItems(db: D1Database, by: { ids?: string[]; skus?: string[] }) {
  let ids = by.ids ?? [];
  if (by.skus?.length) {
    const { results } = await db.prepare(`SELECT id FROM product_variants WHERE sku IN (${by.skus.map(() => '?').join(',')})`).bind(...by.skus).all<{ id: string }>();
    ids = [...ids, ...results.map((r) => r.id)];
  }
  if (!ids.length) return [];
  const [variants, cats] = await Promise.all([
    loadVariants(db, ids),
    db.prepare(`SELECT v.id, c.slug FROM product_variants v JOIN products p ON p.id = v.product_id JOIN categories c ON c.id = p.category_id WHERE v.id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all<{ id: string; slug: string }>(),
  ]);
  const category = new Map(cats.results.map((r) => [r.id, r.slug]));
  return [...variants.values()].map((v) => ({
    variantId: v.id, sku: v.sku, name: v.name, slug: v.slug, image: mediaUrl(v.image_key),
    price: Math.max(v.price_retail - v.sale_off, 0), available: !!v.is_active && v.status === 'active',
    maxQty: v.allow_backorder ? 99 : Math.max(1, Math.min(99, v.available)), category_slug: category.get(v.id) ?? null,
  }));
}
