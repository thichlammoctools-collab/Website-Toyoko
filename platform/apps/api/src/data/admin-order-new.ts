import { checkoutSchema, normalizeVnPhone, type CheckoutInput } from '@toyoko/shared';
import { splitAddress } from '../lib/address';
import { ApiError } from '../lib/errors';
import { activeTerms, outstandingFor, type Terms } from './groups';
import { saleSql } from './promotions';
import type { Buyer, LineAdjust } from './orders';

export interface PickVariant { id: string; sku: string; barcode: string | null; name: string; price: number; stock: number | null; backorder: number }

/** Sản phẩm đang bán cho ô chọn hàng, giá theo loại khách và đã trừ khuyến mãi (cùng cách tính với quoteCart). stock = null: SKU chưa theo dõi tồn kho. */
export async function pickVariants(db: D1Database, dealer: boolean, now = Date.now()): Promise<PickVariant[]> {
  const base = dealer ? '(CASE WHEN v.price_dealer > 0 THEN v.price_dealer ELSE v.price_retail END)' : 'v.price_retail';
  const sale = saleSql({ price: base, productId: 'p.id', categoryId: 'p.category_id', now, type: dealer ? 'dealer' : 'retail' });
  const { results } = await db.prepare(`SELECT v.id, v.sku, v.barcode, CASE WHEN v.name IS NULL OR v.name = '' THEN p.name ELSE p.name || ' - ' || v.name END AS name,
      ${base} - ${sale.off} AS price, v.allow_backorder AS backorder,
      (SELECT SUM(on_hand - reserved) FROM inventory i WHERE i.variant_id = v.id) AS stock
    FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.is_active = 1 AND p.status = 'active' ORDER BY p.name, v.sku LIMIT 2000`).all<PickVariant>();
  return results;
}

export async function pickDealers(db: D1Database) {
  const { results } = await db.prepare("SELECT id, COALESCE(NULLIF(company_name, ''), NULLIF(name, ''), email) AS label, email, COALESCE(contact_phone, '') AS phone FROM customer_accounts WHERE type = 'dealer' ORDER BY label LIMIT 2000").all<{ id: string; label: string; email: string; phone: string }>();
  return results;
}

export interface DealerBuyer extends Buyer { id: string; name: string | null; company_name: string | null; tax_code: string | null; contact_name: string | null; contact_phone: string | null; address: string | null }

export async function dealerBuyer(db: D1Database, id: string): Promise<DealerBuyer> {
  const a = await db.prepare("SELECT id, email, name, company_name, tax_code, contact_name, contact_phone, address FROM customer_accounts WHERE id = ? AND type = 'dealer'").bind(id).first<Omit<DealerBuyer, 'terms'>>();
  if (!a) throw new ApiError(422, 'bad_dealer', 'Chọn đại lý đặt hàng');
  return { ...a, terms: await activeTerms(db, a.id) };
}

/** Thông tin điền sẵn: ưu tiên hồ sơ đại lý đã đăng ký, ô nào hồ sơ chưa có thì lấy của đơn gần nhất. */
export async function dealerPrefill(db: D1Database, d: DealerBuyer) {
  const last = await db.prepare(`SELECT customer_name, customer_phone, shipping_address FROM orders WHERE lower(customer_email) = ? AND customer_type = 'dealer'
    ORDER BY (json_extract(shipping_address, '$.ward') != '') DESC, created_at DESC LIMIT 1`).bind(d.email).first<{ customer_name: string; customer_phone: string; shipping_address: string }>();
  const a = last ? (JSON.parse(last.shipping_address) as Record<string, string>) : {};
  return {
    name: d.contact_name ?? last?.customer_name ?? d.name ?? d.company_name ?? '',
    // Đơn hàng chỉ nhận số di động; hồ sơ có thể là máy bàn
    phone: normalizeVnPhone(d.contact_phone ?? '') ?? last?.customer_phone ?? d.contact_phone ?? '',
    registered: d.address ? { text: d.address, ...splitAddress(d.address) } : null,
    last: a.ward ? { provinceCode: a.provinceCode, ward: a.ward, street: a.street } : null,
    email: d.email, companyName: d.company_name ?? '', taxCode: d.tax_code ?? '',
  };
}

export async function creditOf(db: D1Database, email: string, t: Terms | null) {
  if (!t || t.debt_days <= 0) return null;
  return { days: t.debt_days, mode: t.debt_mode, remaining: t.credit_limit > 0 ? Math.max(t.credit_limit - (await outstandingFor(db, email)), 0) : null };
}

type Form = Record<string, unknown>;
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const opt = (v: unknown) => text(v) || undefined;

export function parseItems(f: Form): { variantId: string; quantity: number }[] {
  let raw: unknown;
  try { raw = JSON.parse(text(f.items) || '[]'); } catch { raw = null; }
  if (!Array.isArray(raw) || !raw.length) throw new ApiError(422, 'empty', 'Chọn ít nhất một sản phẩm');
  if (raw.length > 100) throw new ApiError(422, 'too_many', 'Mỗi đơn tối đa 100 sản phẩm');
  return raw.map((r: { id?: unknown; qty?: unknown }) => {
    const quantity = Number(r?.qty);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) throw new ApiError(422, 'bad_quantity', 'Số lượng mỗi sản phẩm từ 1 đến 999');
    return { variantId: String(r.id ?? ''), quantity };
  });
}

/** Giảm giá (đ hoặc %) và ghi chú của từng dòng hàng. Chấp nhận "50.000" và "7,5". */
export function parseAdjust(f: Form): Map<string, LineAdjust> {
  const out = new Map<string, LineAdjust>();
  for (const r of JSON.parse(text(f.items) || '[]') as Form[]) {
    const note = text(r.note).slice(0, 200) || undefined;
    const raw = text(r.discount);
    const percent = r.discountKind === 'percent';
    const s = percent ? raw.replace(',', '.') : raw.replace(/[.,\s]/g, '');
    if (raw && !(percent ? /^\d{1,3}(\.\d{1,2})?$/ : /^\d{1,10}$/).test(s)) throw new ApiError(422, 'bad_discount', 'Giảm giá phải là số tiền hoặc phần trăm hợp lệ');
    if (percent && Number(s) > 100) throw new ApiError(422, 'bad_discount', 'Giảm giá không quá 100%');
    if (raw || note) out.set(String(r.id ?? ''), { kind: percent ? 'percent' : 'amount', value: Number(s), note });
  }
  return out;
}

/** Đơn khách nhận tại cửa hàng. Kiểm tra xong thì ward đổi thành '' để nhận ra đây không phải địa chỉ thật. */
export const PICKUP_ADDRESS = { provinceCode: 'hcm', ward: 'Cửa hàng', street: 'Khách nhận tại cửa hàng' };
export const isPickup = (f: Form) => f.delivery === 'pickup';

/** Phí giao nhân viên nhập (chấp nhận "30.000"); bỏ trống thì trả về undefined để tính tự động. */
export function parseShippingFee(f: Form): number | undefined {
  if (isPickup(f)) return 0;
  const s = text(f.shipping_fee).replace(/[.,\s]/g, '');
  if (!s) return undefined;
  if (!/^\d{1,8}$/.test(s)) throw new ApiError(422, 'bad_fee', 'Phí giao hàng phải là số tiền từ 0 đến 99.999.999đ');
  return Number(s);
}

const FIELD_ERR: [string, string][] = [
  ['customer.name', 'Nhập tên khách hàng (ít nhất 2 ký tự)'], ['customer.phone', 'Số điện thoại không hợp lệ'], ['customer.email', 'Email không hợp lệ'],
  ['shippingAddress.provinceCode', 'Chọn tỉnh/thành'], ['shippingAddress.ward', 'Nhập phường/xã'], ['shippingAddress.street', 'Nhập số nhà, tên đường'],
  ['paymentMethod', 'Chọn hình thức thanh toán'], ['note', 'Ghi chú tối đa 500 ký tự'], ['invoice.taxCode', 'Mã số thuế gồm 10 chữ số, hoặc 10 chữ số kèm -XXX'], ['invoice', 'Kiểm tra lại thông tin xuất hoá đơn'],
];

/** Đổi form của nhân viên thành dữ liệu đặt hàng, dùng chung quy tắc kiểm tra với trang khách. */
export function parseOrderForm(f: Form, dealer: boolean): CheckoutInput {
  const pickup = isPickup(f);
  const onCredit = f.payment === 'credit';
  if (onCredit && !dealer) throw new ApiError(422, 'credit_unavailable', 'Chỉ đơn đại lý mới ghi công nợ được');
  const company = text(f.inv_company); const tax = text(f.inv_tax); const invAddress = text(f.inv_address);
  const wantsInvoice = f.invoice === '1';
  if (wantsInvoice && (!company || !tax || !invAddress)) throw new ApiError(422, 'bad_invoice', 'Nhập đủ tên công ty, mã số thuế và địa chỉ để xuất hoá đơn');
  const customer = { name: text(f.name), phone: text(f.phone), email: dealer ? undefined : opt(f.email) };
  const r = checkoutSchema.safeParse({
    items: parseItems(f), customer,
    shippingAddress: {
      recipientName: customer.name, phone: customer.phone,
      ...(pickup ? PICKUP_ADDRESS : { provinceCode: text(f.provinceCode), ward: text(f.ward), street: text(f.street) }),
    },
    paymentMethod: onCredit ? 'cod' : text(f.payment), onCredit: onCredit || undefined,
    couponCode: opt(f.couponCode), note: opt(f.note), idempotencyKey: text(f.key),
    invoice: wantsInvoice ? { companyName: company, taxCode: tax, address: invAddress } : undefined,
  });
  if (!r.success) {
    const path = r.error.issues[0]!.path.join('.');
    throw new ApiError(422, 'invalid_input', FIELD_ERR.find(([k]) => path.startsWith(k))?.[1] ?? 'Thông tin đơn hàng chưa hợp lệ, vui lòng kiểm tra lại');
  }
  if (pickup) r.data.shippingAddress.ward = ''; // không phải địa chỉ thật: tránh tạo vận đơn hoặc điền sẵn cho lần sau
  return r.data;
}
