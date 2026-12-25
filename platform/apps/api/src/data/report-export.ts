import { ORDER_STATUS_LABEL, type OrderStatus } from '@toyoko/shared';
import { ApiError } from '../lib/errors';
import type { CellValue, Sheet } from '../lib/xlsx';
import { REFUND_VIEW } from '../admin/permissions';
import { allStock } from './admin-stock';
import { accountLedger, debtSummary } from './groups';
import { buildReport, reportRange } from './reports';
import { DELIVERED, GROSS, NET, SOLD } from './revenue';
import { DAY, vnDay } from '../lib/vn-time';

/** `perm`: quyền cần thêm ngoài quyền xem báo cáo. `now`: số liệu tại lúc xuất, không theo khoảng ngày. */
export const REPORT_TYPES = [
  { key: 'tong-hop', label: 'Tổng hợp bán hàng', hint: 'Doanh thu, giảm giá, phí giao, loại khách, thanh toán' },
  { key: 'theo-ngay', label: 'Doanh thu theo ngày', hint: 'Số đơn và doanh thu từng ngày' },
  { key: 'san-pham', label: 'Theo sản phẩm', hint: 'Số lượng và tiền hàng từng mã' },
  { key: 'khach-hang', label: 'Theo khách hàng', hint: 'Số đơn và doanh thu từng khách, đại lý', perm: 'exports.write' },
  { key: 'don-hang', label: 'Danh sách đơn đã giao', hint: 'Mỗi đơn một dòng, đủ các khoản tiền', perm: 'exports.write' },
  { key: 'hoan-tien', label: 'Hoàn tiền', hint: 'Các khoản đã hoàn cho khách', perm: REFUND_VIEW },
  { key: 'cong-no', label: 'Công nợ đại lý', hint: 'Còn nợ, quá hạn, hạn gần nhất', perm: 'debts.read', now: true },
  { key: 'ton-kho', label: 'Tồn kho', hint: 'Tồn, đang giữ, bán được từng mã', perm: 'inventory.read', now: true },
] as const satisfies readonly { key: string; label: string; hint: string; perm?: string | readonly string[]; now?: boolean }[];
export type ReportType = (typeof REPORT_TYPES)[number]['key'];
export const reportTypeOf = (k: string | undefined) => REPORT_TYPES.find((t) => t.key === k);

export interface ReportDoc { type: ReportType; title: string; period: string; notes: string[]; notice: string | null; sheets: Sheet[]; filename: string }

const MAX_ROWS = 20_000;
const DAYS = 'o.delivered_at >= ? AND o.delivered_at < ?';
const DONE = `${SOLD} AND ${DAYS}`;
const dmy = (d: string) => d.split('-').reverse().join('/');
const typeName = (t: string) => (t === 'dealer' ? 'Đại lý' : 'Khách lẻ');
const PAY: Record<string, string> = { cod: 'COD', bank_transfer: 'Chuyển khoản', payos: 'PayOS', cash: 'Tiền mặt', card: 'Quẹt thẻ' };
const payName = (m: string) => PAY[m] ?? m;
const STATUS_VI: Record<string, string> = { draft: 'Bản nháp', active: 'Đang bán', hidden: 'Đang ẩn', discontinued: 'Ngừng bán' };
const PERIOD_NOTE = 'Đơn đã giao hoặc hoàn tất, tính theo ngày giao. Doanh thu thuần là tiền hàng sau giảm giá, đã trừ tiền hoàn, không gồm phí giao hàng. Không tính đơn thử.';

/** Thà báo chọn khoảng ngắn hơn còn hơn âm thầm cắt bớt dòng. */
const whole = <T,>(rows: T[]): T[] => {
  if (rows.length > MAX_ROWS) throw new ApiError(422, 'too_many_rows', `Khoảng ngày này có hơn ${MAX_ROWS.toLocaleString('vi-VN')} dòng. Chọn khoảng ngắn hơn rồi xuất lại.`);
  return rows;
};

async function content(db: D1Database, type: ReportType, from: string, to: string, a: number, b: number, now: number): Promise<{ title: string; notes: string[]; sheets: Sheet[] }> {
  const list = async <T,>(sql: string) => whole((await db.prepare(`${sql} LIMIT ${MAX_ROWS + 1}`).bind(a, b).all<T>()).results);
  switch (type) {
    case 'tong-hop': {
      const r = await buildReport(db, from, to, now); const t = r.totals; const p = r.prev;
      const share = (first: string, rows: CellValue[][]) => ({ cols: [{ label: first, kind: 'text' as const, width: 38 }, { label: 'Số đơn', kind: 'num' as const, sum: true }, { label: 'Doanh thu', kind: 'num' as const, sum: true }], rows });
      return { title: 'Tổng hợp bán hàng', notes: [PERIOD_NOTE, `Kỳ trước: ${dmy(r.prevFrom)} đến ${dmy(r.prevTo)}.`], sheets: [{ name: 'Tổng hợp', tables: [
        { cols: [{ label: 'Chỉ tiêu', kind: 'text', width: 38 }, { label: 'Kỳ này', kind: 'num' }, { label: 'Kỳ trước', kind: 'num' }], rows: [
          ['Số đơn đã giao (không kể đơn hoàn toàn bộ)', t.orders, p.orders], ['Số đơn đã hoàn toàn bộ tiền hàng', t.refundedOrders, p.refundedOrders], ['Tiền hàng theo giá bán', t.subtotal, p.subtotal], ['Giảm giá', t.discount, p.discount], ['Doanh thu gộp', t.gross, p.gross], ['Đã hoàn cho khách', t.refunded, p.refunded], ['Doanh thu thuần', t.revenue, p.revenue],
          ['Trung bình mỗi đơn', t.avgOrder, p.avgOrder], ['Phí giao hàng', t.shipping, p.shipping], ['Khách trả trước khi hoàn', t.collected, p.collected],
          ['Đơn đã huỷ trong kỳ', t.cancelled, null],
        ] },
        { title: 'Khách lẻ và đại lý', ...share('Loại khách', r.byType.map((x) => [typeName(x.type), x.orders, x.revenue])) },
        { title: 'Hình thức thanh toán', ...share('Hình thức', r.byPayment.map((x) => [payName(x.method), x.orders, x.revenue])) },
      ] }] };
    }
    case 'theo-ngay': {
      const r = await buildReport(db, from, to, now);
      return { title: 'Doanh thu theo ngày', notes: [PERIOD_NOTE], sheets: [{ name: 'Theo ngày', tables: [{
        cols: [{ label: 'Ngày', kind: 'date', width: 16 }, { label: 'Số đơn', kind: 'num', sum: true }, { label: 'Doanh thu', kind: 'num', sum: true }],
        rows: r.byDay.map((d) => [Date.parse(`${d.day}T00:00:00+07:00`), d.orders, d.revenue]),
      }] }] };
    }
    case 'san-pham': {
      // Tên lấy ở đơn giao gần nhất: SQLite trả các cột còn lại theo dòng có MAX().
      const rows = await list<{ sku: string; name: string; orders: number; quantity: number; revenue: number }>(`SELECT i.sku, i.name, COUNT(DISTINCT o.id) AS orders, SUM(i.quantity) AS quantity, SUM(i.quantity * i.unit_price) AS revenue, MAX(o.delivered_at) AS latest
        FROM order_items i JOIN orders o ON o.id = i.order_id WHERE ${DONE} GROUP BY i.sku ORDER BY revenue DESC, i.sku`);
      return { title: 'Doanh thu theo sản phẩm', notes: ['Đơn đã giao hoặc hoàn tất, tính theo ngày giao. Tiền hàng theo giá bán, chưa trừ giảm giá và phần hoàn một phần của đơn. Không tính đơn đã hoàn toàn bộ và đơn thử.'], sheets: [{ name: 'Theo sản phẩm', tables: [{
        cols: [{ label: 'Mã hàng', kind: 'text', width: 18 }, { label: 'Tên hàng', kind: 'text', width: 60 }, { label: 'Số đơn có mã này', kind: 'num', width: 18 }, { label: 'Số lượng', kind: 'num', sum: true, width: 12 }, { label: 'Tiền hàng', kind: 'num', sum: true }],
        rows: rows.map((r) => [r.sku, r.name, r.orders, r.quantity, r.revenue]),
      }] }] };
    }
    case 'khach-hang': {
      // Đại lý gộp theo tài khoản (email), khách lẻ gộp theo số điện thoại.
      const rows = await list<{ type: string; name: string; phone: string; company: string | null; orders: number; revenue: number; latest: number }>(`SELECT o.customer_type AS type, o.customer_name AS name, o.customer_phone AS phone,
          (SELECT company_name FROM customer_accounts c WHERE c.email = lower(o.customer_email)) AS company, COUNT(*) AS orders, SUM(${NET}) AS revenue, MAX(o.delivered_at) AS latest
        FROM orders o WHERE ${DONE} GROUP BY o.customer_type, CASE WHEN o.customer_type = 'dealer' AND COALESCE(o.customer_email, '') != '' THEN lower(o.customer_email) ELSE o.customer_phone END ORDER BY revenue DESC, o.customer_phone`);
      return { title: 'Doanh thu theo khách hàng', notes: [PERIOD_NOTE, 'Khách lẻ gộp theo số điện thoại, đại lý gộp theo tài khoản.'], sheets: [{ name: 'Theo khách hàng', tables: [{
        cols: [{ label: 'Khách hàng', kind: 'text', width: 34 }, { label: 'Công ty', kind: 'text', width: 34 }, { label: 'Điện thoại', kind: 'text', width: 15 }, { label: 'Loại khách', kind: 'text', width: 12 }, { label: 'Đơn gần nhất', kind: 'date', width: 15 }, { label: 'Số đơn', kind: 'num', sum: true, width: 10 }, { label: 'Doanh thu', kind: 'num', sum: true }],
        rows: rows.map((r) => [r.name, r.company, r.phone, typeName(r.type), r.latest, r.orders, r.revenue]),
      }] }] };
    }
    case 'don-hang': {
      const rows = await list<{ code: string; delivered_at: number; customer_name: string; customer_phone: string; customer_type: string; payment_method: string; subtotal: number; shipping_fee: number; total: number; invoice_no: string | null; gross: number; net: number }>(
        `SELECT o.code, o.delivered_at, o.customer_name, o.customer_phone, o.customer_type, o.payment_method, o.subtotal, o.shipping_fee, o.total, o.invoice_no, ${GROSS} AS gross, ${NET} AS net FROM orders o WHERE ${DELIVERED} AND ${DAYS} ORDER BY o.delivered_at, o.code`);
      return { title: 'Danh sách đơn đã giao', notes: [PERIOD_NOTE], sheets: [{ name: 'Đơn đã giao', tables: [{
        cols: [{ label: 'Ngày giao', kind: 'date' }, { label: 'Mã đơn', kind: 'text', width: 20 }, { label: 'Khách hàng', kind: 'text', width: 30 }, { label: 'Điện thoại', kind: 'text', width: 14 }, { label: 'Loại khách', kind: 'text', width: 12 }, { label: 'Thanh toán', kind: 'text', width: 15 }, { label: 'Số hoá đơn', kind: 'text', width: 13 },
          { label: 'Tiền hàng', kind: 'num', sum: true, width: 14 }, { label: 'Giảm giá', kind: 'num', sum: true, width: 14 }, { label: 'Doanh thu gộp', kind: 'num', sum: true, width: 15 }, { label: 'Đã hoàn', kind: 'num', sum: true, width: 14 }, { label: 'Doanh thu thuần', kind: 'num', sum: true, width: 16 }, { label: 'Phí giao', kind: 'num', sum: true, width: 12 }, { label: 'Khách trả', kind: 'num', sum: true, width: 14 }],
        rows: rows.map((r) => [r.delivered_at, r.code, r.customer_name, r.customer_phone, typeName(r.customer_type), payName(r.payment_method), r.invoice_no, r.subtotal, r.subtotal - r.gross, r.gross, r.gross - r.net, r.net, r.shipping_fee, r.total]),
      }] }] };
    }
    case 'hoan-tien': {
      const rows = await list<{ created_at: number; code: string; status: OrderStatus; customer_name: string; customer_phone: string; method: string; reason: string | null; note: string | null; staff: string | null; amount: number }>(`SELECT r.created_at, o.code, o.status, o.customer_name, o.customer_phone, r.method,
          (SELECT q.reason FROM refund_requests q WHERE q.refund_id = r.id) AS reason, r.note, s.name AS staff, r.amount
        FROM refunds r JOIN orders o ON o.id = r.order_id LEFT JOIN staff s ON s.id = r.approved_by WHERE o.test_at IS NULL AND r.created_at >= ? AND r.created_at < ? ORDER BY r.created_at, o.code`);
      return { title: 'Hoàn tiền', notes: ['Tính theo ngày hoàn tiền, gồm cả đơn đã huỷ và đơn trả hàng. Trang Báo cáo trừ tiền hoàn vào ngày giao của đơn nên số có thể khác.'], sheets: [{ name: 'Hoàn tiền', tables: [{
        cols: [{ label: 'Ngày hoàn', kind: 'date' }, { label: 'Mã đơn', kind: 'text', width: 20 }, { label: 'Trạng thái đơn', kind: 'text', width: 18 }, { label: 'Khách hàng', kind: 'text', width: 28 }, { label: 'Điện thoại', kind: 'text', width: 14 }, { label: 'Hình thức', kind: 'text', width: 15 }, { label: 'Lý do', kind: 'text', width: 34 }, { label: 'Ghi chú', kind: 'text', width: 26 }, { label: 'Người duyệt', kind: 'text', width: 20 }, { label: 'Số tiền', kind: 'num', sum: true }],
        rows: rows.map((r) => [r.created_at, r.code, ORDER_STATUS_LABEL[r.status] ?? r.status, r.customer_name, r.customer_phone, payName(r.method), r.reason, r.note, r.staff, r.amount]),
      }] }] };
    }
    case 'cong-no': {
      const sum = await debtSummary(db, now); const name = (x: { company_name: string | null; name: string | null; email: string }) => x.company_name || x.name || x.email;
      const lines: CellValue[][] = [];
      for (const s of sum) for (const l of (await accountLedger(db, s.id, now)).ledger.lines) if (l.remaining > 0) lines.push([name(s), l.code, l.invoice_no ?? null, l.delivered_at, l.due, l.overdue ? 'Quá hạn' : 'Trong hạn', l.total, l.paid, l.remaining]);
      return { title: 'Công nợ đại lý', notes: ['Đơn ghi nợ đã giao mà chưa trả đủ. Đơn chưa giao không tính vào công nợ.'], sheets: [
        { name: 'Theo đại lý', tables: [{ title: 'Theo đại lý', cols: [{ label: 'Đại lý', kind: 'text', width: 36 }, { label: 'Email', kind: 'text', width: 30 }, { label: 'Quá hạn từ', kind: 'date' }, { label: 'Hạn sắp tới', kind: 'date' }, { label: 'Quá hạn', kind: 'num', sum: true }, { label: 'Còn nợ', kind: 'num', sum: true }],
          rows: sum.map((s) => [name(s), s.email, s.overdueSince, s.nextDue, s.overdue, s.owed]) }] },
        { name: 'Từng đơn', tables: [{ title: 'Từng đơn còn nợ', cols: [{ label: 'Đại lý', kind: 'text', width: 36 }, { label: 'Mã đơn', kind: 'text', width: 20 }, { label: 'Số hoá đơn', kind: 'text', width: 14 }, { label: 'Ngày giao', kind: 'date' }, { label: 'Hạn trả', kind: 'date' }, { label: 'Tình trạng', kind: 'text', width: 13 }, { label: 'Giá trị đơn', kind: 'num', sum: true }, { label: 'Đã trả', kind: 'num', sum: true }, { label: 'Còn nợ', kind: 'num', sum: true }], rows: lines }] },
      ] };
    }
    case 'ton-kho': {
      const { rows, warehouse } = await allStock(db);
      return { title: 'Tồn kho', notes: [`${warehouse ? `${warehouse.name}. ` : ''}Mã chưa nhập tồn để trống số lượng. Có thể bán là tồn kho trừ hàng đang giữ cho đơn.`], sheets: [{ name: 'Tồn kho', tables: [{
        cols: [{ label: 'Mã hàng', kind: 'text', width: 18 }, { label: 'Tên hàng', kind: 'text', width: 60 }, { label: 'Tình trạng', kind: 'text', width: 14 }, { label: 'Tồn kho', kind: 'num', sum: true, width: 11 }, { label: 'Đang giữ', kind: 'num', sum: true, width: 11 }, { label: 'Có thể bán', kind: 'num', sum: true, width: 12 }, { label: 'Luân chuyển', kind: 'num', sum: true, width: 13 }],
        rows: rows.map((r) => [r.sku, r.variant_name ? `${r.name} (${r.variant_name})` : r.name, STATUS_VI[r.status] ?? r.status, r.on_hand, r.on_hand == null ? null : r.reserved, r.on_hand == null ? null : r.on_hand - (r.reserved ?? 0), r.in_transit]),
      }] }] };
    }
  }
}

export async function buildReportDoc(db: D1Database, type: ReportType, fromQ?: string, toQ?: string, now = Date.now()): Promise<ReportDoc> {
  const isNow = !!(reportTypeOf(type) as { now?: boolean }).now;
  const range = reportRange(isNow ? undefined : fromQ, isNow ? undefined : toQ, now);
  const from = vnDay(range.from); const to = vnDay(range.to);
  const time = new Date(now + 7 * 3600_000).toISOString().slice(11, 16);
  const made = `lúc ${time}, ${dmy(vnDay(now))}`;
  return {
    type, notice: range.notice, ...(await content(db, type, from, to, range.from, range.to + DAY, now)),
    period: isNow ? `Số liệu ${made}` : `${from === to ? `Ngày ${dmy(from)}` : `Từ ${dmy(from)} đến ${dmy(to)}`}. Lập ${made}`,
    filename: `bao-cao-${type}-${isNow ? vnDay(now) : from === to ? from : `${from}-den-${to}`}.xlsx`,
  };
}

/** Ghi lại ai đã xuất báo cáo nào, cả khi tải Excel lẫn khi mở bản in. */
export const logReportExport = (db: D1Database, actor: string, type: ReportType, after: { from?: string; to?: string; format: 'excel' | 'print' }, now = Date.now()) =>
  db.prepare("INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, after_json, created_at) VALUES (?, ?, 'export.report', 'export', ?, ?, ?)")
    .bind(crypto.randomUUID(), actor, type, JSON.stringify(after), now).run();
