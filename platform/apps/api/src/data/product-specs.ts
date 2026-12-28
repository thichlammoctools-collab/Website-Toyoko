import { ApiError } from '../lib/errors';

export interface ProductSpec { name: string; value: string }
export const MAX_SPECS = 40;

export const specsQuery = (db: D1Database, productId: string) =>
  db.prepare('SELECT name, value FROM product_specs WHERE product_id = ? ORDER BY sort_order, rowid').bind(productId);

const list = (v: unknown) => (Array.isArray(v) ? v : v == null ? [] : [v]).map((x) => String(x).replace(/\s+/g, ' ').trim());

/** Đọc các dòng thông số từ form theo đúng thứ tự trên màn hình. Dòng trống cả hai ô thì bỏ, thiếu một ô thì báo lỗi. */
export function parseSpecs(f: Record<string, unknown>): ProductSpec[] {
  const names = list(f['spec_name[]']); const values = list(f['spec_value[]']);
  const out = names.map((name, i) => ({ name, value: values[i] ?? '' })).filter((s) => s.name || s.value);
  for (const s of out) {
    if (!s.name) throw new ApiError(422, 'bad_spec', `Dòng thông số "${s.value.slice(0, 60)}" chưa có tên`);
    if (!s.value) throw new ApiError(422, 'bad_spec', `Thông số "${s.name.slice(0, 60)}" chưa có giá trị`);
    if (s.name.length > 100 || s.value.length > 500) throw new ApiError(422, 'bad_spec', `Thông số "${s.name.slice(0, 60)}" quá dài: tên tối đa 100 ký tự, giá trị tối đa 500 ký tự`);
  }
  if (out.length > MAX_SPECS) throw new ApiError(422, 'too_many_specs', `Mỗi sản phẩm tối đa ${MAX_SPECS} dòng thông số`);
  return out;
}

export const replaceSpecs = (db: D1Database, productId: string, specs: ProductSpec[]): D1PreparedStatement[] => [
  db.prepare('DELETE FROM product_specs WHERE product_id = ?').bind(productId),
  ...specs.map((s, i) => db.prepare('INSERT INTO product_specs (id, product_id, name, value, sort_order) VALUES (?, ?, ?, ?, ?)').bind(crypto.randomUUID(), productId, s.name, s.value, i)),
];
