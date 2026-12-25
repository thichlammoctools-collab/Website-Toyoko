import { RETURNABLE_SQL } from './goods-return';
import { filterSql, limitSql, pagesOf, whole, type ListFilter, type ListPage } from './list-filter';

export type RefundStatus = 'pending' | 'done' | 'rejected';
export interface RefundRow {
  id: string; amount: number; reason: string; status: RefundStatus; created_at: number; resolved_at: number | null;
  payee_bank: string | null; payee_account_no: string | null; payee_account_name: string | null; code: string; customer_name: string; customer_phone: string;
  created_by: string | null; created_by_name: string | null; method: string | null; note: string | null; resolved_by_name: string | null; order_id: string; /** Số hàng còn nhập lại kho được. */ returnable: number;
}

/** Ngày để lọc: yêu cầu đang chờ tính theo lúc tạo, đã xong hoặc đã huỷ tính theo lúc xử lý. */
const AT = 'COALESCE(r.resolved_at, r.created_at)';

/** Yêu cầu hoàn tiền theo trạng thái, có tìm kiếm, lọc ngày và phân trang. `counts` đếm theo cùng từ khoá và ngày. */
export async function searchRefunds(db: D1Database, status: RefundStatus, f: ListFilter, p: ListPage) {
  const { where, args } = filterSql(f, ['o.code', 'o.customer_name', 'o.customer_phone'], AT);
  const w = ['1 = 1', ...where].join(' AND ');
  const [rows, counts] = await Promise.all([
    db.prepare(`SELECT r.id, r.order_id, ${RETURNABLE_SQL('o')} AS returnable, r.amount, r.reason, r.status, r.created_at, r.resolved_at, r.payee_bank, r.payee_account_no, r.payee_account_name, o.code, o.customer_name, o.customer_phone,
        a.staff_id AS created_by, s.name AS created_by_name, f.method, f.note, COALESCE(d.name, (SELECT x.name FROM audit_logs l JOIN staff x ON x.id = l.staff_id WHERE l.entity_type = 'refund_request' AND l.entity_id = r.id AND l.action = 'refund.cancel' LIMIT 1)) AS resolved_by_name
      FROM refund_requests r JOIN orders o ON o.id = r.order_id
      LEFT JOIN audit_logs a ON a.entity_type = 'refund_request' AND a.entity_id = r.id AND a.action = 'refund.request' LEFT JOIN staff s ON s.id = a.staff_id
      LEFT JOIN refunds f ON f.id = r.refund_id LEFT JOIN staff d ON d.id = f.approved_by
      WHERE ${w} AND r.status = ? ORDER BY ${AT} DESC, r.rowid DESC ${limitSql(p)}`).bind(...args, status).all<RefundRow>(),
    db.prepare(`SELECT r.status, COUNT(*) AS n FROM refund_requests r JOIN orders o ON o.id = r.order_id WHERE ${w} GROUP BY r.status`).bind(...args).all<{ status: RefundStatus; n: number }>(),
  ]);
  const n = { pending: 0, done: 0, rejected: 0, ...Object.fromEntries(counts.results.map((c) => [c.status, c.n])) } as Record<RefundStatus, number>;
  return { rows: p.all ? whole(rows.results) : rows.results, counts: n, total: n[status], pages: pagesOf(n[status]) };
}
