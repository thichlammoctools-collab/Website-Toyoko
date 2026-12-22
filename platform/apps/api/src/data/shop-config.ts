// Cấu hình vận chuyển và thanh toán của cửa hàng (bảng settings, khoá shipping / payment / bank).
import { DEFAULT_SHIPPING, type ShippingConfig } from '@toyoko/shared';
import { ApiError } from '../lib/errors';
import { BANK_BINS } from '../lib/banks';

/** bankId là mã BIN (hoặc tên viết tắt với dữ liệu cũ) dùng để tạo VietQR; bankName là tên cho người đọc. */
export interface BankInfo { bankId: string; accountNo: string; accountName: string; bankName?: string }
export interface ShippingSettings extends ShippingConfig { store: boolean; ghn: boolean; pickup: boolean; pickupAddress: string; pickupHours: string }
/** Bật/tắt hình thức chỉ áp dụng cho khách đặt trên web; nhân viên tạo đơn vẫn chọn được COD và chuyển khoản. */
export interface PaymentSettings { cod: boolean; bankTransfer: boolean; payos: boolean; holdWebMinutes: number; holdStaffHours: number }
export interface ShopSettings { shipping: ShippingSettings; bank: BankInfo | null; payment: PaymentSettings }

export const DEFAULT_SHIPPING_SETTINGS: ShippingSettings = { ...DEFAULT_SHIPPING, store: true, ghn: false, pickup: false, pickupAddress: '', pickupHours: '' };
export const DEFAULT_PAYMENT: PaymentSettings = { cod: true, bankTransfer: true, payos: false, holdWebMinutes: 30, holdStaffHours: 24 };

export async function getShopSettings(db: D1Database): Promise<ShopSettings> {
  const { results } = await db.prepare("SELECT key, value FROM settings WHERE key IN ('shipping','bank','payment')").all<{ key: string; value: string }>();
  const map = Object.fromEntries(results.map((r) => [r.key, JSON.parse(r.value)]));
  return { shipping: { ...DEFAULT_SHIPPING_SETTINGS, ...(map.shipping ?? {}) }, bank: map.bank ?? null, payment: { ...DEFAULT_PAYMENT, ...(map.payment ?? {}) } };
}

export const putSetting = (db: D1Database, key: string, value: unknown, now: number) =>
  db.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').bind(key, JSON.stringify(value), now);
export const auditStmt = (db: D1Database, actor: string, action: string, id: string, before: unknown, after: unknown, now: number) =>
  db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), actor, action, 'settings', id, before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after), now);

type Form = Record<string, unknown>;
const text = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');
const digits = (v: unknown) => text(v).replace(/[.,\s]/g, '');
/** Tên chủ tài khoản đúng kiểu ngân hàng dùng: in hoa, không dấu. */
export const plainUpper = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toUpperCase().trim();

/** Giá trị đọc từ form để hiện lại khi báo lỗi, chưa kiểm tra. */
export interface ShippingForm { hcmFee: string; otherFee: string; freeThreshold: string; store: boolean; ghn: boolean; pickup: boolean; pickupAddress: string; pickupHours: string }
export interface PaymentForm { cod: boolean; bankTransfer: boolean; payos: boolean; bankId: string; accountNo: string; accountName: string; holdWebMinutes: string; holdStaffHours: string }

export const readShippingForm = (f: Form): ShippingForm => ({ hcmFee: digits(f.hcmFee), otherFee: digits(f.otherFee), freeThreshold: digits(f.freeThreshold), store: f.store === '1', ghn: f.ghn === '1', pickup: f.pickup === '1', pickupAddress: text(f.pickupAddress), pickupHours: text(f.pickupHours) });
export const readPaymentForm = (f: Form): PaymentForm => ({ cod: f.cod === '1', bankTransfer: f.bankTransfer === '1', payos: f.payos === '1', bankId: text(f.bankId), accountNo: text(f.accountNo).replace(/[\s.-]/g, '').toUpperCase(), accountName: plainUpper(text(f.accountName)), holdWebMinutes: digits(f.holdWebMinutes), holdStaffHours: digits(f.holdStaffHours) });
export const shippingFormOf = (s: ShippingSettings): ShippingForm => ({ ...s, hcmFee: String(s.hcmFee), otherFee: String(s.otherFee), freeThreshold: String(s.freeThreshold) });
export const paymentFormOf = (s: ShopSettings): PaymentForm => ({
  cod: s.payment.cod, bankTransfer: s.payment.bankTransfer && !!s.bank, payos: s.payment.payos,
  bankId: s.bank ? BANK_BINS.find(([bin, name]) => bin === s.bank!.bankId || name === s.bank!.bankName)?.[0] ?? s.bank.bankId : '', accountNo: s.bank?.accountNo ?? '', accountName: s.bank?.accountName ?? '',
  holdWebMinutes: String(s.payment.holdWebMinutes), holdStaffHours: String(s.payment.holdStaffHours),
});

function intIn(raw: string, min: number, max: number, what: string): number {
  if (!/^\d{1,10}$/.test(raw) || Number(raw) < min || Number(raw) > max) throw new ApiError(422, 'bad_number', `${what} phải từ ${min.toLocaleString('vi-VN')} đến ${max.toLocaleString('vi-VN')}`);
  return Number(raw);
}

/** `ghnReady`: GHN đã có khoá và đã kiểm tra được. */
export async function saveShipping(db: D1Database, actor: string, f: ShippingForm, ghnReady: boolean, now = Date.now()): Promise<void> {
  const { shipping: old } = await getShopSettings(db);
  const next: ShippingSettings = {
    hcmFee: intIn(f.hcmFee, 0, 10_000_000, 'Phí giao trong TP. Hồ Chí Minh'), otherFee: intIn(f.otherFee, 0, 10_000_000, 'Phí giao tỉnh thành khác'),
    freeThreshold: intIn(f.freeThreshold, 0, 1_000_000_000, 'Mức miễn phí giao'),
    store: f.store, ghn: f.ghn, pickup: f.pickup, pickupAddress: f.pickupAddress, pickupHours: f.pickupHours,
  };
  if (!next.store && !next.ghn) throw new ApiError(422, 'no_carrier', 'Phải bật ít nhất một cách giao: Tự giao hoặc GHN');
  // GHN đang bật từ trước mà khoá vừa hỏng thì vẫn cho lưu phần khác, chỉ chặn lúc bật mới
  if (next.ghn && !old.ghn && !ghnReady) throw new ApiError(422, 'ghn_not_ready', 'Hãy kết nối GHN thành công trước khi bật');
  if (next.pickup && next.pickupAddress.length < 5) throw new ApiError(422, 'pickup_address', 'Nhập địa chỉ để khách tới nhận hàng');
  if (next.pickupAddress.length > 200 || next.pickupHours.length > 100) throw new ApiError(422, 'too_long', 'Địa chỉ tối đa 200 ký tự, giờ nhận hàng tối đa 100 ký tự');
  await db.batch([putSetting(db, 'shipping', next, now), auditStmt(db, actor, 'settings.shipping', 'shipping', old, next, now)]);
}

export async function savePayment(db: D1Database, actor: string, f: PaymentForm, payosReady: boolean, now = Date.now()): Promise<void> {
  const old = await getShopSettings(db);
  let bank: BankInfo | null = null;
  if (f.bankId || f.accountNo || f.accountName) {
    // Mã cũ không có trong danh sách (nhập tay trước đây) thì giữ nguyên được, không nhận mã lạ mới
    const known = BANK_BINS.find(([bin]) => bin === f.bankId);
    if (!known && f.bankId !== old.bank?.bankId) throw new ApiError(422, 'bad_bank', 'Chọn ngân hàng trong danh sách');
    if (!/^[0-9A-Z]{4,19}$/.test(f.accountNo)) throw new ApiError(422, 'bad_account', 'Số tài khoản gồm 4 đến 19 chữ số hoặc chữ cái');
    if (!/^[A-Z0-9 .,&()/-]{3,60}$/.test(f.accountName)) throw new ApiError(422, 'bad_account_name', 'Nhập tên chủ tài khoản, 3 đến 60 ký tự');
    bank = { bankId: f.bankId, bankName: known?.[1] ?? old.bank?.bankName, accountNo: f.accountNo, accountName: f.accountName };
  }
  const next: PaymentSettings = {
    cod: f.cod, bankTransfer: f.bankTransfer, payos: f.payos,
    holdWebMinutes: intIn(f.holdWebMinutes, 10, 1440, 'Thời gian giữ đơn trên web (phút)'), holdStaffHours: intIn(f.holdStaffHours, 1, 168, 'Thời gian giữ đơn nhân viên tạo (giờ)'),
  };
  if (!next.cod && !next.bankTransfer && !next.payos) throw new ApiError(422, 'no_method', 'Phải bật ít nhất một hình thức thanh toán');
  if (next.bankTransfer && !bank) throw new ApiError(422, 'need_bank', 'Nhập tài khoản nhận chuyển khoản trước khi bật Chuyển khoản');
  if (next.payos && !old.payment.payos && !payosReady) throw new ApiError(422, 'payos_not_ready', 'Hãy kết nối PayOS thành công trước khi bật');
  if (!bank && old.bank && await db.prepare("SELECT 1 AS x FROM orders WHERE payment_method = 'bank_transfer' AND status = 'pending_payment' LIMIT 1").first()) {
    throw new ApiError(409, 'bank_in_use', 'Đang có đơn chờ chuyển khoản nên chưa xoá được tài khoản. Hãy tắt Chuyển khoản và chờ xử lý xong các đơn đó');
  }
  const flat = (p: PaymentSettings, b: BankInfo | null) => ({ ...p, bank: b ? b.bankName ?? b.bankId : null, account_no: b?.accountNo ?? null, account_name: b?.accountName ?? null });
  await db.batch([
    putSetting(db, 'payment', next, now),
    bank ? putSetting(db, 'bank', bank, now) : db.prepare("DELETE FROM settings WHERE key = 'bank'"),
    auditStmt(db, actor, 'settings.payment', 'payment', flat(old.payment, old.bank), flat(next, bank), now),
  ]);
}
