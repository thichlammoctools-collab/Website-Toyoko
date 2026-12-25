// Cấu hình trang khách: nút mua hàng, nút đặt trước và thông tin đăng ký doanh nghiệp (bảng settings, khoá selling / company).
import { ApiError } from '../lib/errors';
import { auditStmt, putSetting } from './shop-config';

/** `cart`: nút Thêm vào giỏ và Mua ngay. `preorder`: nút Đặt trước ngay. Đại lý đăng nhập và nhân viên tạo đơn không bị ảnh hưởng. */
export interface SellingSettings { cart: boolean; preorder: boolean }
/** Ngày cấp và nơi cấp để trống thì không hiện trên web. */
export interface CompanyInfo { name: string; taxCode: string; regDate: string; regPlace: string; representative: string }

export const SELLING_OPEN: SellingSettings = { cart: true, preorder: true };
const DEFAULT_COMPANY: CompanyInfo = { name: 'Công ty TNHH Phát triển Quang Phú', taxCode: '', regDate: '', regPlace: '', representative: '' };

export async function getStorefront(db: D1Database): Promise<{ selling: SellingSettings; company: CompanyInfo }> {
  const { results } = await db.prepare("SELECT key, value FROM settings WHERE key IN ('selling','company')").all<{ key: string; value: string }>();
  const map = Object.fromEntries(results.map((r) => [r.key, JSON.parse(r.value)]));
  return { selling: { ...SELLING_OPEN, ...(map.selling ?? {}) }, company: { ...DEFAULT_COMPANY, ...(map.company ?? {}) } };
}

type Form = Record<string, unknown>;
const text = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');
export const readSelling = (f: Form): SellingSettings => ({ cart: f.cart === '1', preorder: f.preorder === '1' });
export const readCompany = (f: Form): CompanyInfo => ({ name: text(f.name), taxCode: text(f.taxCode).replace(/\s/g, ''), regDate: text(f.regDate), regPlace: text(f.regPlace), representative: text(f.representative) });

export async function saveStorefront(db: D1Database, actor: string, selling: SellingSettings, company: CompanyInfo, now = Date.now()): Promise<void> {
  if (company.name.length < 5) throw new ApiError(422, 'company_name', 'Nhập tên công ty');
  if (company.taxCode && !/^\d{10}(-\d{3})?$/.test(company.taxCode)) throw new ApiError(422, 'tax_code', 'Mã số thuế gồm 10 chữ số, hoặc 10 chữ số kèm mã chi nhánh như 0123456789-001');
  if (company.regDate && !/^\d{4}-\d{2}-\d{2}$/.test(company.regDate)) throw new ApiError(422, 'reg_date', 'Ngày cấp không hợp lệ');
  if ([company.name, company.regPlace, company.representative].some((x) => x.length > 150)) throw new ApiError(422, 'too_long', 'Mỗi ô tối đa 150 ký tự');
  const old = await getStorefront(db);
  await db.batch([
    putSetting(db, 'selling', selling, now), putSetting(db, 'company', company, now),
    auditStmt(db, actor, 'settings.storefront', 'storefront', { ...old.selling, ...old.company }, { ...selling, ...company }, now),
  ]);
}

export const BUYING_PAUSED = 'Website đang tạm ngừng nhận đơn đặt trực tuyến. Vui lòng gọi hotline hoặc nhắn Zalo để đặt hàng.';
