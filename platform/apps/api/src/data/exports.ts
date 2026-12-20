import { ApiError } from '../lib/errors';

export const EXPORT_TYPES = ['ban-hang', 'khach-hang', 'hang-hoa'] as const;
export type ExportType = (typeof EXPORT_TYPES)[number];
const VN_OFFSET = 7 * 3600_000;
const dayStart = (s: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); return m ? Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!) - VN_OFFSET : null; };
const vnDate = (ms: number) => new Date(ms + VN_OFFSET).toISOString().slice(0, 10);

/** Ô CSV: chặn công thức Excel (=,+,-,@) và đóng ngoặc kép đúng chuẩn. */
export const cell = (v: unknown) => {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const toCsv = (head: string[], rows: unknown[][]) => '\uFEFF' + [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';

export async function buildExport(db: D1Database, actor: string, type: ExportType, from: string, to: string, now = Date.now()): Promise<{ filename: string; csv: string }> {
  if (!EXPORT_TYPES.includes(type)) throw new ApiError(404, 'not_found', 'Không có loại xuất này');
  const a = dayStart(from); const b = dayStart(to);
  if (a == null || b == null) throw new ApiError(422, 'bad_date', 'Chọn ngày bắt đầu và kết thúc');
  const end = b + 86_400_000;
  if (end <= a) throw new ApiError(422, 'bad_date', 'Ngày kết thúc phải sau ngày bắt đầu');
  if (end - a > 366 * 86_400_000) throw new ApiError(422, 'bad_range', 'Chỉ xuất tối đa 1 năm mỗi lần');
  let csv = '';
  if (type === 'ban-hang') {
    const { results } = await db.prepare(`SELECT o.code, o.delivered_at, o.customer_name, o.customer_phone, o.payment_method, o.subtotal, o.discount, o.shipping_fee, o.total, o.invoice_info, o.customer_type,
        i.sku, i.name, i.quantity, i.unit_price
      FROM orders o JOIN order_items i ON i.order_id = o.id
      WHERE o.status IN ('delivered','completed') AND o.delivered_at >= ? AND o.delivered_at < ? ORDER BY o.delivered_at, o.code, i.rowid LIMIT 20000`).bind(a, end).all<Record<string, any>>();
    csv = toCsv(['Ngày chứng từ', 'Số chứng từ', 'Khách hàng', 'Điện thoại', 'Mã số thuế', 'Tên công ty', 'Mã hàng', 'Tên hàng', 'ĐVT', 'Số lượng', 'Đơn giá', 'Thành tiền', 'Chiết khấu đơn', 'Phí vận chuyển', 'Tổng đơn', 'Hình thức thanh toán', 'Loại khách'],
      results.map((r) => {
        let inv: { taxCode?: string; companyName?: string } = {}; try { inv = r.invoice_info ? JSON.parse(r.invoice_info) : {}; } catch { /* bỏ qua */ }
        return [vnDate(r.delivered_at), r.code, r.customer_name, r.customer_phone, inv.taxCode ?? '', inv.companyName ?? '', r.sku, r.name, 'Cái', r.quantity, r.unit_price, r.quantity * r.unit_price, r.discount, r.shipping_fee, r.total, r.payment_method, r.customer_type === 'dealer' ? 'Đại lý' : 'Khách lẻ'];
      }));
  } else if (type === 'khach-hang') {
    const { results } = await db.prepare(`SELECT DISTINCT c.phone, c.name, c.email, c.company_name, c.tax_code, c.invoice_address FROM customers c JOIN orders o ON o.customer_id = c.id
      WHERE o.status IN ('delivered','completed') AND o.delivered_at >= ? AND o.delivered_at < ? ORDER BY c.name LIMIT 20000`).bind(a, end).all<Record<string, any>>();
    csv = toCsv(['Mã khách hàng', 'Tên khách hàng', 'Điện thoại', 'Email', 'Tên công ty', 'Mã số thuế', 'Địa chỉ'], results.map((r) => [r.phone, r.name, r.phone, r.email, r.company_name, r.tax_code, r.invoice_address]));
  } else {
    const { results } = await db.prepare(`SELECT v.sku, p.name, v.price_retail, p.warranty_months FROM product_variants v JOIN products p ON p.id = v.product_id ORDER BY v.sku LIMIT 20000`).all<Record<string, any>>();
    csv = toCsv(['Mã hàng', 'Tên hàng', 'ĐVT', 'Giá bán lẻ', 'Bảo hành (tháng)'], results.map((r) => [r.sku, r.name, 'Cái', r.price_retail, r.warranty_months]));
  }
  await db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), actor, 'export.misa', 'export', type, JSON.stringify({ from, to }), now).run();
  return { filename: `misa-${type}-${from}-${to}.csv`, csv };
}
