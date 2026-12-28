import { formatVnd } from '@toyoko/shared';
import type { Env } from '../env';
import { ApiError, notFound } from '../lib/errors';
import { getProduct, type ProductDetail } from './catalog';
import { contactPhone } from './dealer-applications';
import { filterSql, limitSql, pagesOf, whole, type ListFilter, type ListPage } from './list-filter';
import { adminNotices } from './notifications';

export type PreorderStatus = 'new' | 'contacted' | 'ordered' | 'closed';
export interface PreorderRow {
  id: string; variant_id: string; product_slug: string; product_name: string; sku: string; image_key: string | null; unit_price: number; quantity: number;
  name: string; phone: string; status: PreorderStatus; note: string | null; handled_by_name: string | null; created_at: number; updated_at: number;
}
type Variant = ProductDetail['variants'][number];

/** Hàng đặt (cửa hàng tự đặt tình trạng, hoặc đã bán hết số tồn mà vẫn nhận đặt): khách gửi yêu cầu đặt trước thay vì mua ngay. */
export const isPreorder = (v: Variant | undefined): v is Variant => !!v && v.price_retail > 0 && v.stock_state === 'backorder';

/** Số lượng từ đường dẫn hoặc form; sai thì về 1, tối đa 99 như giỏ hàng. */
export const preorderQty = (raw: unknown): number => {
  const n = typeof raw === 'string' && /^\d{1,4}$/.test(raw.trim()) ? Number(raw) : 1;
  return Math.min(99, Math.max(1, n));
};

/** Sản phẩm và mã hàng của trang đặt trước; `variant` rỗng khi mã đó không còn nhận đặt trước. */
export async function preorderTarget(db: D1Database, slug: string, sku: string | undefined): Promise<{ product: ProductDetail; variant?: Variant } | null> {
  const product = await getProduct(db, slug);
  if (!product) return null;
  const v = sku ? product.variants.find((x) => x.sku === sku) : product.variants[0];
  return { product, variant: isPreorder(v) ? v : undefined };
}

export interface PreorderErrors { name?: string; phone?: string }
export function checkContact(form: Record<string, unknown>): { name: string; phone: string; rawPhone: string; errors: PreorderErrors } {
  const text = (k: string, max: number) => (typeof form[k] === 'string' ? form[k].replace(/\s+/g, ' ').trim().slice(0, max) : '');
  const name = text('name', 100); const rawPhone = text('phone', 20);
  const phone = contactPhone(rawPhone) ?? '';
  const errors: PreorderErrors = {};
  if (!name) errors.name = 'Vui lòng nhập họ và tên.';
  if (!rawPhone) errors.phone = 'Vui lòng nhập số điện thoại.';
  else if (!phone) errors.phone = 'Số điện thoại chưa đúng định dạng. Vui lòng kiểm tra và nhập lại.';
  return { name, phone, rawPhone, errors };
}

const REPEAT_MS = 10 * 60_000;
/** Lưu yêu cầu và báo cho cửa hàng. Khách bấm gửi hai lần thì trả lại yêu cầu vừa tạo. Giá lấy từ máy chủ, không lấy từ form. */
export async function submitPreorder(db: D1Database, env: Env, p: ProductDetail, v: Variant, quantity: number, who: { name: string; phone: string }, now = Date.now()): Promise<string> {
  const same = await db.prepare("SELECT id FROM preorder_requests WHERE phone = ? AND variant_id = ? AND quantity = ? AND name = ? AND status = 'new' AND created_at > ? ORDER BY created_at DESC LIMIT 1")
    .bind(who.phone, v.id, quantity, who.name, now - REPEAT_MS).first<{ id: string }>();
  if (same) return same.id;
  const id = crypto.randomUUID();
  const body = [`Họ tên: ${who.name}`, `Điện thoại: ${who.phone}`, `Sản phẩm: ${p.name} (${v.sku})`, `Số lượng: ${quantity}`, `Đơn giá: ${formatVnd(v.price_retail)}`, `Tiền sản phẩm: ${formatVnd(v.price_retail * quantity)}`, 'Xem và xử lý ở trang quản trị, mục Đặt trước.'].join('\n');
  await db.batch([
    db.prepare('INSERT INTO preorder_requests (id, variant_id, product_slug, product_name, sku, image_key, unit_price, quantity, name, phone, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, v.id, p.slug, p.name, v.sku, p.images[0]?.r2_key ?? null, v.price_retail, quantity, who.name, who.phone, now, now),
    ...await adminNotices(db, env, `preorder:${id}`, `Yêu cầu đặt trước: ${v.sku} x${quantity} - ${who.name}`, body, now),
  ]);
  return id;
}

/** Trang xác nhận chỉ cần phần sản phẩm, không trả tên và số điện thoại của khách. */
export const getPreorderSummary = (db: D1Database, id: string) =>
  db.prepare('SELECT product_slug, product_name, sku, image_key, unit_price, quantity FROM preorder_requests WHERE id = ?').bind(id)
    .first<Pick<PreorderRow, 'product_slug' | 'product_name' | 'sku' | 'image_key' | 'unit_price' | 'quantity'>>();

export type PreorderTab = 'open' | 'ordered' | 'closed';
const TAB_OF = "CASE WHEN r.status IN ('new','contacted') THEN 'open' ELSE r.status END";
/** Yêu cầu theo tab, có tìm kiếm, lọc ngày gửi và phân trang. `counts` đếm theo cùng từ khoá và ngày. */
export async function searchPreorders(db: D1Database, tab: PreorderTab, f: ListFilter, p: ListPage) {
  const { where, args } = filterSql(f, ['r.name', 'r.phone', 'r.product_name', 'r.sku'], 'r.created_at');
  const w = ['1 = 1', ...where].join(' AND ');
  const [rows, counts] = await Promise.all([
    db.prepare(`SELECT r.*, s.name AS handled_by_name FROM preorder_requests r LEFT JOIN staff s ON s.id = r.handled_by
      WHERE ${w} AND ${TAB_OF} = ? ORDER BY r.status = 'new' DESC, r.created_at DESC, r.rowid DESC ${limitSql(p)}`).bind(...args, tab).all<PreorderRow>(),
    db.prepare(`SELECT ${TAB_OF} AS tab, COUNT(*) AS n FROM preorder_requests r WHERE ${w} GROUP BY 1`).bind(...args).all<{ tab: PreorderTab; n: number }>(),
  ]);
  const n = { open: 0, ordered: 0, closed: 0, ...Object.fromEntries(counts.results.map((c) => [c.tab, c.n])) } as Record<PreorderTab, number>;
  return { rows: p.all ? whole(rows.results) : rows.results, counts: n, total: n[tab], pages: pagesOf(n[tab]) };
}

const NEXT: Record<PreorderStatus, PreorderStatus[]> = { new: ['contacted', 'ordered', 'closed'], contacted: ['ordered', 'closed'], ordered: [], closed: [] };
export async function updatePreorder(db: D1Database, actor: string, id: string, to: string, rawNote: string, now = Date.now()) {
  const r = await db.prepare('SELECT status FROM preorder_requests WHERE id = ?').bind(id).first<{ status: PreorderStatus }>();
  if (!r) throw notFound('Không tìm thấy yêu cầu đặt trước');
  if (!NEXT[r.status].includes(to as PreorderStatus)) throw new ApiError(409, 'bad_transition', 'Yêu cầu này đã được xử lý, vui lòng tải lại trang');
  const note = rawNote.trim().slice(0, 500);
  const done = await db.prepare("UPDATE preorder_requests SET status = ?, note = COALESCE(NULLIF(?, ''), note), handled_by = ?, updated_at = ? WHERE id = ? AND status = ?").bind(to, note, actor, now, id, r.status).run();
  if (done.meta.changes !== 1) throw new ApiError(409, 'preorder_changed', 'Yêu cầu vừa được người khác cập nhật, vui lòng tải lại trang');
  await db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), actor, 'preorder.update', 'preorder_request', id, JSON.stringify({ status: r.status }), JSON.stringify({ status: to, note }), now).run();
}
