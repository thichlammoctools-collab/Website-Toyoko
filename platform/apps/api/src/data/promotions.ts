import { ApiError, notFound } from '../lib/errors';
import { audit, intIn } from './admin-form';
import { dayRange } from './coupons';

type CustomerType = 'retail' | 'dealer';
interface PromotionRow {
  id: string; name: string; kind: 'percent' | 'amount'; value: number; scope: 'all' | 'category' | 'product'; customer_type: CustomerType | null;
  allow_coupon: number; starts_at: number | null; ends_at: number | null; is_active: number; created_at: number;
}
export interface PromotionListRow extends PromotionRow { targets: number; target_name: string | null; sold: number; revenue: number; /** Mọi đơn từng dùng, kể cả đơn huỷ: còn đơn thì không xoá được. */ orders: number }

// ───────────── Giá khuyến mãi (dùng trong câu SQL) ─────────────
const running = (now: number, type: CustomerType) =>
  `pr.is_active = 1 AND (pr.starts_at IS NULL OR pr.starts_at <= ${Math.trunc(now)}) AND (pr.ends_at IS NULL OR pr.ends_at >= ${Math.trunc(now)}) AND (pr.customer_type IS NULL OR pr.customer_type = '${type}')`;

/**
 * Hai biểu thức SQL cho một phiên bản sản phẩm: số tiền được giảm (0 nếu không có) và mã chương trình tương ứng.
 * Nhiều chương trình cùng áp dụng thì lấy chương trình giảm nhiều nhất, không cộng dồn. Giảm số tiền chỉ áp dụng khi nhỏ hơn giá bán.
 * `price`, `productId`, `categoryId` là tên cột hoặc biểu thức do mã nguồn viết sẵn, không bao giờ là dữ liệu người dùng.
 */
export function saleSql(o: { price: string; productId: string; categoryId: string; now: number; type: CustomerType }) {
  const off = `(CASE pr.kind WHEN 'percent' THEN ${o.price} * pr.value / 100 WHEN 'amount' THEN CASE WHEN pr.value < ${o.price} THEN pr.value ELSE 0 END END)`;
  const from = `FROM promotions pr WHERE ${running(o.now, o.type)} AND ${off} > 0
    AND (pr.scope = 'all' OR EXISTS (SELECT 1 FROM promotion_targets pt WHERE pt.promotion_id = pr.id AND pt.target_id = CASE pr.scope WHEN 'category' THEN ${o.categoryId} ELSE ${o.productId} END))
    ORDER BY ${off} DESC, pr.id LIMIT 1`;
  return { off: `COALESCE((SELECT ${off} ${from}), 0)`, id: `(SELECT pr.id ${from})` };
}

/** Chương trình đang chạy cho một loại khách, để hiện trên website. */
export async function runningPromotions(db: D1Database, now = Date.now(), type: CustomerType = 'retail') {
  const { results } = await db.prepare(`SELECT pr.id, pr.name, pr.ends_at, pr.allow_coupon FROM promotions pr WHERE ${running(now, type)} ORDER BY pr.created_at DESC`).all<Pick<PromotionRow, 'id' | 'name' | 'ends_at' | 'allow_coupon'>>();
  return results;
}

export async function promotionsByIds(db: D1Database, ids: (string | null)[]) {
  const uniq = [...new Set(ids.filter((x): x is string => !!x))];
  if (!uniq.length) return new Map<string, PromotionRow>();
  const { results } = await db.prepare('SELECT * FROM promotions WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(uniq)).all<PromotionRow>();
  return new Map(results.map((r) => [r.id, r]));
}

// ───────────── Quản trị ─────────────
export async function listPromotions(db: D1Database) {
  const { results } = await db.prepare(`SELECT p.*,
      (SELECT COUNT(*) FROM promotion_targets t WHERE t.promotion_id = p.id) AS targets,
      (SELECT COALESCE(c.name, pd.name) FROM promotion_targets t LEFT JOIN categories c ON p.scope = 'category' AND c.id = t.target_id LEFT JOIN products pd ON p.scope = 'product' AND pd.id = t.target_id WHERE t.promotion_id = p.id LIMIT 1) AS target_name,
      EXISTS (SELECT 1 FROM order_items x WHERE x.promotion_id = p.id) AS orders,
      COALESCE(s.sold, 0) AS sold, COALESCE(s.revenue, 0) AS revenue
    FROM promotions p LEFT JOIN (
      SELECT i.promotion_id, SUM(i.quantity) AS sold, SUM(i.quantity * i.unit_price) AS revenue FROM order_items i JOIN orders o ON o.id = i.order_id
      WHERE i.promotion_id IS NOT NULL AND o.test_at IS NULL AND o.status NOT IN ('cancelled','returned') GROUP BY i.promotion_id
    ) s ON s.promotion_id = p.id ORDER BY p.created_at DESC LIMIT 200`).all<PromotionListRow>();
  return results;
}

export async function getPromotion(db: D1Database, id: string): Promise<PromotionRow & { targetIds: string[] }> {
  const p = await db.prepare('SELECT * FROM promotions WHERE id = ?').bind(id).first<PromotionRow>();
  if (!p) throw notFound('Không tìm thấy chương trình');
  const { results } = await db.prepare('SELECT target_id FROM promotion_targets WHERE promotion_id = ?').bind(id).all<{ target_id: string }>();
  return { ...p, targetIds: results.map((r) => r.target_id) };
}

/** Danh sách để chọn sản phẩm áp dụng. */
export async function promotionProducts(db: D1Database) {
  const { results } = await db.prepare("SELECT p.id, p.name, (SELECT MIN(v.price_retail) FROM product_variants v WHERE v.product_id = p.id AND v.is_active = 1) AS price, (SELECT GROUP_CONCAT(v.sku, ', ') FROM product_variants v WHERE v.product_id = p.id) AS skus FROM products p WHERE p.status <> 'discontinued' ORDER BY p.name").all<{ id: string; name: string; price: number | null; skus: string | null }>();
  return results;
}

const customerTypeOf = (v: unknown): CustomerType | null => (v === 'retail' || v === 'dealer' ? v : null);
export const listOf = (v: unknown): string[] => (Array.isArray(v) ? v : v == null ? [] : [v]).map(String).filter(Boolean);

/** Lưu chương trình: có `id` là sửa, không có là tạo mới. Chương trình mới ở trạng thái tắt, `f.active = '1'` thì bật ngay. */
export async function savePromotion(db: D1Database, actor: string, f: Record<string, unknown>, id?: string, now = Date.now()) {
  const before = id ? await getPromotion(db, id) : null;
  const name = String(f.name ?? '').trim();
  if (name.length < 2 || name.length > 80) throw new ApiError(422, 'bad_name', 'Tên chương trình từ 2 đến 80 ký tự');
  const kind = String(f.kind);
  if (kind !== 'percent' && kind !== 'amount') throw new ApiError(422, 'bad_kind', 'Bạn chọn cách giảm giá');
  const value = kind === 'percent' ? intIn(f.value_percent, 1, 90, 'Phần trăm giảm')! : intIn(f.value_amount, 1000, 100_000_000, 'Số tiền giảm')!;
  const scope = String(f.scope);
  if (scope !== 'all' && scope !== 'category' && scope !== 'product') throw new ApiError(422, 'bad_scope', 'Bạn chọn phạm vi áp dụng');
  const { start, end } = dayRange(f.starts, f.ends);
  const type = customerTypeOf(f.customer_type);
  const allowCoupon = f.allow_coupon ? 1 : 0;
  const active = f.active === '1' ? 1 : 0;

  let targets: string[] = [];
  if (scope !== 'all') {
    const picked = JSON.stringify(listOf(scope === 'category' ? f.category : f.product));
    const { results } = await db.prepare(`SELECT id FROM ${scope === 'category' ? 'categories' : 'products'} WHERE id IN (SELECT value FROM json_each(?))`).bind(picked).all<{ id: string }>();
    targets = results.map((r) => r.id);
    if (!targets.length) throw new ApiError(422, 'no_target', scope === 'category' ? 'Bạn chọn ít nhất một danh mục' : 'Bạn chọn ít nhất một sản phẩm');
  }
  const pid = id ?? crypto.randomUUID();
  await db.batch([
    id
      ? db.prepare('UPDATE promotions SET name = ?, kind = ?, value = ?, scope = ?, customer_type = ?, allow_coupon = ?, starts_at = ?, ends_at = ?, updated_at = ? WHERE id = ?').bind(name, kind, value, scope, type, allowCoupon, start, end, now, id)
      : db.prepare('INSERT INTO promotions (id, name, kind, value, scope, customer_type, allow_coupon, starts_at, ends_at, is_active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(pid, name, kind, value, scope, type, allowCoupon, start, end, active, now, now),
    db.prepare('DELETE FROM promotion_targets WHERE promotion_id = ?').bind(pid),
    db.prepare('INSERT INTO promotion_targets (promotion_id, target_id) SELECT ?, value FROM json_each(?)').bind(pid, JSON.stringify(targets)),
  ]);
  await audit(db, actor, id ? 'promotion.update' : 'promotion.create', 'promotion', pid, before, { name, kind, value, scope, customer_type: type, allow_coupon: allowCoupon, start, end, targets, ...(id ? {} : { is_active: active }) }, now);
  return pid;
}

export async function setPromotionActive(db: D1Database, actor: string, id: string, active: boolean, now = Date.now()) {
  const r = await db.prepare('UPDATE promotions SET is_active = ?, updated_at = ? WHERE id = ?').bind(active ? 1 : 0, now, id).run();
  if (r.meta.changes !== 1) throw notFound('Không tìm thấy chương trình');
  await audit(db, actor, active ? 'promotion.enable' : 'promotion.disable', 'promotion', id, null, { is_active: active ? 1 : 0 }, now);
}

/** Chỉ xoá chương trình chưa bán được hàng; đã có đơn thì tắt để giữ số liệu. */
export async function deletePromotion(db: D1Database, actor: string, id: string, now = Date.now()) {
  const before = await getPromotion(db, id);
  const [, r] = await db.batch([
    db.prepare('DELETE FROM promotion_targets WHERE promotion_id = ?1 AND NOT EXISTS (SELECT 1 FROM order_items WHERE promotion_id = ?1)').bind(id),
    db.prepare('DELETE FROM promotions WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM order_items WHERE promotion_id = ?1)').bind(id),
  ]);
  if (r!.meta.changes < 1) throw new ApiError(409, 'in_use', 'Chương trình đã có đơn hàng nên không xoá được. Bạn tắt chương trình để ngừng giảm giá.');
  await audit(db, actor, 'promotion.delete', 'promotion', id, before, null, now);
}
