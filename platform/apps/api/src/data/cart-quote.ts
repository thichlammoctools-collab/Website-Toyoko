import { calculateQuote, type Coupon, formatVnd, normalizeVnPhone, type Quote, shippingFeeFor } from '@toyoko/shared';
import { promotionsByIds, saleSql } from './promotions';
import type { Terms } from './groups';
import { getShopSettings, type ShopSettings } from './shop-config';
import { ApiError } from '../lib/errors';
import { stockFor } from './dealer-order';
import { availableSql, backorderSql } from './stock-status';
import { mediaUrl } from '../web/format';

// ───────────── Báo giá ─────────────
export interface VariantRow {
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
interface CouponResolved { id: string; code: string; coupon: Coupon }

/** Đại lý: dùng giá đại lý nếu đã nhập, chưa nhập thì dùng giá bán lẻ. */
const basePrice = (v: VariantRow, dealer?: boolean) => (dealer && v.price_dealer != null && v.price_dealer > 0 ? v.price_dealer : v.price_retail);

async function loadVariants(db: D1Database, ids: string[], dealer = false, now = Date.now()): Promise<Map<string, VariantRow>> {
  const sale = saleSql({ price: dealer ? '(CASE WHEN v.price_dealer > 0 THEN v.price_dealer ELSE v.price_retail END)' : 'v.price_retail', productId: 'p.id', categoryId: 'p.category_id', now, type: dealer ? 'dealer' : 'retail' });
  const sql = `SELECT v.id, v.sku, v.price_retail, v.price_dealer, ${backorderSql} AS allow_backorder, v.is_active, p.name, p.status, p.slug,
      (SELECT r2_key FROM product_images im WHERE im.product_id = p.id ORDER BY sort_order LIMIT 1) AS image_key,
      COALESCE(${availableSql}, 0) AS available,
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

/** Kiểm tra riêng mã giảm giá khi chưa có sản phẩm: mã có thật, còn hạn, còn lượt và đúng loại khách không. */
export async function checkCoupon(db: D1Database, code: string, phone: string | undefined, dealer: boolean): Promise<{ ok: boolean; message: string }> {
  const r = await resolveCoupon(db, code, Infinity, phone ? normalizeVnPhone(phone) ?? undefined : undefined, Date.now(), dealer);
  if (!r.ok) return r;
  const min = r.value.coupon.minSubtotal;
  return { ok: true, message: `Mã dùng được${min ? `, cho đơn từ ${formatVnd(min)}` : ''}. Thêm sản phẩm để áp dụng.` };
}

async function resolveCoupon(db: D1Database, code: string, subtotal: number, phone?: string, now = Date.now(), dealer = false): Promise<{ ok: true; value: CouponResolved } | { ok: false; message: string }> {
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

interface StockLine { variantId: string; requested: number; available: number | null; enough: boolean; backorder: boolean }

interface CartQuote {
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
