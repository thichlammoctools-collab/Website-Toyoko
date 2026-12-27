// Đọc nhật ký thao tác để hiển thị: lọc, và tra tên đối tượng từ bảng nghiệp vụ. Dữ liệu đã ghi giữ nguyên.

import { limitSql, whole } from './list-filter';

export interface AuditRow { id: string; action: string; entity_type: string; entity_id: string | null; before_json: string | null; after_json: string | null; created_at: number; staff_name: string | null }
export interface AuditFilter { q?: string; staff?: string; type?: string; from?: string; to?: string; page: number }

/** Nhóm thao tác trên ô lọc. `other` gom mọi loại chưa nằm trong nhóm nào. */
export const AUDIT_TYPES: { key: string; label: string; entities: string[] }[] = [
  { key: 'order', label: 'Đơn hàng, hoàn tiền', entities: ['order', 'refund_request', 'preorder_request'] },
  { key: 'product', label: 'Sản phẩm, danh mục', entities: ['product', 'category'] },
  { key: 'post', label: 'Bài viết', entities: ['post', 'post_category'] },
  { key: 'promo', label: 'Khuyến mãi', entities: ['coupon', 'promotion'] },
  { key: 'customer', label: 'Khách hàng, đại lý, công nợ', entities: ['customer_account', 'customer_group', 'dealer_application'] },
  { key: 'warranty', label: 'Bảo hành', entities: ['warranty', 'warranty_request', 'warranty_claim'] },
  { key: 'staff', label: 'Nhân viên, vai trò', entities: ['staff', 'role'] },
  { key: 'other', label: 'Xuất file, cài đặt', entities: ['export', 'settings', 'notification'] },
];

const PAGE = 30;
const ACCOUNT_NAME = "COALESCE(NULLIF(company_name, ''), NULLIF(name, ''), email)";
/** Tên hiển thị của từng loại đối tượng; dùng cho cả hiển thị lẫn ô tìm. */
const NAME_SQL: Record<string, string> = {
  product: 'SELECT id, name AS label FROM products',
  category: 'SELECT id, name AS label FROM categories',
  post: 'SELECT id, title AS label FROM posts',
  post_category: 'SELECT id, name AS label FROM post_categories',
  order: 'SELECT id, code AS label FROM orders',
  refund_request: "SELECT r.id AS id, o.code AS label FROM refund_requests r JOIN orders o ON o.id = r.order_id",
  preorder_request: "SELECT id, name || ' · ' || product_name AS label FROM preorder_requests",
  coupon: 'SELECT id, code AS label FROM coupons',
  promotion: 'SELECT id, name AS label FROM promotions',
  customer_account: `SELECT id, ${ACCOUNT_NAME} AS label FROM customer_accounts`,
  customer_group: 'SELECT id, name AS label FROM customer_groups',
  dealer_application: "SELECT id, COALESCE(NULLIF(company_name, ''), name) AS label FROM dealer_applications",
  warranty: 'SELECT id, code AS label FROM warranties',
  warranty_request: 'SELECT id, serial AS label FROM warranty_requests',
  warranty_claim: 'SELECT c.id AS id, w.code AS label FROM warranty_claims c JOIN warranties w ON w.id = c.warranty_id',
  staff: 'SELECT id, name AS label FROM staff',
  role: 'SELECT id, name AS label FROM roles',
};

/** 'YYYY-MM-DD' theo giờ Việt Nam; sai định dạng thì bỏ qua. */
const dayMs = (d?: string) => {
  const ms = d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? Date.parse(`${d}T00:00:00+07:00`) : NaN;
  return Number.isNaN(ms) ? null : ms;
};

/** `all`: lấy hết các dòng khớp bộ lọc để xuất tệp. */
export async function listAudit(db: D1Database, f: AuditFilter, all = false) {
  const conds: string[] = []; const args: (string | number)[] = [];
  const text = f.q?.replace(/[%_]/g, '').trim();
  if (text) {
    const like = `%${text}%`;
    const own = ['a.action', 'a.entity_type', 'a.entity_id', 's.name', 'a.before_json', 'a.after_json'].map((c) => `${c} LIKE ?`);
    // Tên đối tượng nằm ở bảng nghiệp vụ, không nằm trong nhật ký.
    const named = Object.entries(NAME_SQL).map(([type, sql]) => `(a.entity_type = '${type}' AND a.entity_id IN (SELECT id FROM (${sql}) WHERE label LIKE ?))`);
    conds.push(`(${[...own, ...named].join(' OR ')})`);
    args.push(...Array<string>(own.length + named.length).fill(like));
  }
  if (f.staff) { conds.push('a.staff_id = ?'); args.push(f.staff); }
  const group = AUDIT_TYPES.find((t) => t.key === f.type);
  if (group) { conds.push(`a.entity_type IN (${group.entities.map(() => '?').join(', ')})`); args.push(...group.entities); }
  const from = dayMs(f.from); const to = dayMs(f.to);
  if (from != null) { conds.push('a.created_at >= ?'); args.push(from); }
  if (to != null) { conds.push('a.created_at < ?'); args.push(to + 86_400_000); }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const src = 'FROM audit_logs a LEFT JOIN staff s ON s.id = a.staff_id';
  const count = db.prepare(`SELECT COUNT(*) AS n ${src} ${where}`);
  const total = (await (args.length ? count.bind(...args) : count).first<{ n: number }>())!.n;
  const { results: rows } = await db.prepare(`SELECT a.id, a.action, a.entity_type, a.entity_id, a.before_json, a.after_json, a.created_at, s.name AS staff_name ${src} ${where} ORDER BY a.created_at DESC, a.rowid DESC ${limitSql({ page: f.page, all }, PAGE)}`)
    .bind(...args).all<AuditRow>();
  if (all) whole(rows);
  const people = (await db.prepare('SELECT DISTINCT s.id, s.name FROM audit_logs a JOIN staff s ON s.id = a.staff_id ORDER BY s.name').all<{ id: string; name: string }>()).results;
  return { rows, total, pages: Math.max(1, Math.ceil(total / PAGE)), people, names: await namesFor(db, rows) };
}

/** Tra tên cho đối tượng của các dòng đang hiện, và cho các mã (vai trò, người quản lý, nhóm...) nằm trong chi tiết. */
async function namesFor(db: D1Database, rows: AuditRow[]): Promise<Record<string, string>> {
  const ids = new Map<string, Set<string>>();
  const want = (type: string, id: unknown) => {
    if (typeof id !== 'string' || !id || !NAME_SQL[type]) return;
    if (!ids.has(type)) ids.set(type, new Set());
    ids.get(type)!.add(id);
  };
  const REFS: Record<string, string> = { roleId: 'role', managerId: 'staff', group_id: 'customer_group', accountId: 'customer_account', dealer_id: 'customer_account', category_id: 'category', post_category_id: 'post_category' };
  for (const r of rows) {
    want(r.entity_type, r.entity_id);
    for (const json of [r.before_json, r.after_json]) {
      if (!json) continue;
      const o = JSON.parse(json) as Record<string, unknown>;
      for (const [k, type] of Object.entries(REFS)) want(type, o?.[k]);
      if (Array.isArray(o?.post_products)) for (const id of o.post_products) want('product', id);
      if (Array.isArray(o?.targets)) for (const id of o.targets) { want('product', id); want('category', id); }
      if (Array.isArray(o?.targetIds)) for (const id of o.targetIds) { want('product', id); want('category', id); }
    }
  }
  const out: Record<string, string> = {};
  for (const [type, set] of ids) {
    const { results } = await db.prepare(`SELECT id, label FROM (${NAME_SQL[type]}) WHERE id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify([...set])).all<{ id: string; label: string | null }>();
    for (const x of results) if (x.label) out[x.id] = x.label;
  }
  return out;
}
