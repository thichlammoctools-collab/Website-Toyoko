import { ApiError, notFound } from '../lib/errors';

const PAGE = 30;
const likeOf = (q?: string) => (q ? `%${q.replace(/[%_]/g, '')}%` : null);

// ───────────── Nhật ký thao tác ─────────────
export interface AuditRow { id: string; action: string; entity_type: string; entity_id: string | null; before_json: string | null; after_json: string | null; created_at: number; staff_name: string | null }
export async function listAudit(db: D1Database, f: { q?: string; page: number }) {
  const like = likeOf(f.q);
  const where = like ? 'WHERE a.action LIKE ?1 OR a.entity_type LIKE ?1 OR a.entity_id LIKE ?1 OR s.name LIKE ?1' : '';
  const bind = (st: D1PreparedStatement) => (like ? st.bind(like) : st);
  const total = (await bind(db.prepare(`SELECT COUNT(*) AS n FROM audit_logs a LEFT JOIN staff s ON s.id = a.staff_id ${where}`)).first<{ n: number }>())!.n;
  const lim = like ? 'LIMIT 30 OFFSET ?2' : 'LIMIT 30 OFFSET ?1';
  const st = db.prepare(`SELECT a.id, a.action, a.entity_type, a.entity_id, a.before_json, a.after_json, a.created_at, s.name AS staff_name FROM audit_logs a LEFT JOIN staff s ON s.id = a.staff_id ${where} ORDER BY a.created_at DESC, a.rowid DESC ${lim}`);
  const { results } = await (like ? st.bind(like, (f.page - 1) * PAGE) : st.bind((f.page - 1) * PAGE)).all<AuditRow>();
  return { rows: results, total, pages: Math.max(1, Math.ceil(total / PAGE)) };
}

// ───────────── Bảo hành điện tử ─────────────
export interface WarrantyRow { id: string; code: string; serial: string; phone: string; source: string; activated_at: number; expires_at: number; product_name: string; sku: string }
export async function listWarranties(db: D1Database, f: { q?: string; page: number }) {
  const like = likeOf(f.q);
  const where = like ? 'WHERE w.code LIKE ?1 OR w.serial LIKE ?1 OR w.phone LIKE ?1' : '';
  const total = (await (like ? db.prepare(`SELECT COUNT(*) AS n FROM warranties w ${where}`).bind(like) : db.prepare('SELECT COUNT(*) AS n FROM warranties w')).first<{ n: number }>())!.n;
  const st = db.prepare(`SELECT w.id, w.code, w.serial, w.phone, w.source, w.activated_at, w.expires_at, p.name AS product_name, v.sku FROM warranties w JOIN product_variants v ON v.id = w.variant_id JOIN products p ON p.id = v.product_id ${where} ORDER BY w.created_at DESC LIMIT 30 OFFSET ${like ? '?2' : '?1'}`);
  const { results } = await (like ? st.bind(like, (f.page - 1) * PAGE) : st.bind((f.page - 1) * PAGE)).all<WarrantyRow>();
  return { rows: results, total, pages: Math.max(1, Math.ceil(total / PAGE)) };
}

const MONTH = 30.4375 * 86_400_000;
export async function activateWarranty(db: D1Database, actor: string, f: Record<string, unknown>, now = Date.now()) {
  const serial = String(f.serial ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9._\/-]{4,40}$/.test(serial)) throw new ApiError(422, 'bad_serial', 'Số serial gồm 4 đến 40 ký tự chữ, số');
  const phone = String(f.phone ?? '').replace(/[\s.]/g, '');
  if (!/^0\d{9}$/.test(phone)) throw new ApiError(422, 'bad_phone', 'Số điện thoại gồm 10 số, bắt đầu bằng 0');
  const sku = String(f.sku ?? '').trim();
  const v = await db.prepare('SELECT v.id, p.warranty_months FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.sku = ?').bind(sku).first<{ id: string; warranty_months: number }>();
  if (!v) throw new ApiError(422, 'bad_sku', 'Không tìm thấy mã SKU này');
  if (v.warranty_months <= 0) throw new ApiError(422, 'no_warranty', 'Sản phẩm này không có bảo hành');
  if (await db.prepare('SELECT 1 AS x FROM warranties WHERE serial = ?').bind(serial).first()) throw new ApiError(409, 'serial_taken', 'Serial này đã được kích hoạt bảo hành');
  const source = ['store', 'dealer', 'online'].includes(String(f.source)) ? String(f.source) : 'store';
  const id = crypto.randomUUID();
  const code = 'BH' + [...crypto.getRandomValues(new Uint8Array(6))].map((b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
  const expires = now + Math.round(v.warranty_months * MONTH);
  try {
    await db.batch([
      db.prepare("INSERT INTO serials (serial, variant_id, status, sold_at) VALUES (?, ?, 'sold', ?) ON CONFLICT(serial) DO UPDATE SET status = 'sold', sold_at = excluded.sold_at"
      ).bind(serial, v.id, now),
      db.prepare('INSERT INTO warranties (id, code, serial, variant_id, phone, source, activated_at, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(id, code, serial, v.id, phone, source, now, expires, now),
      db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(crypto.randomUUID(), actor, 'warranty.activate', 'warranty', id, JSON.stringify({ code, serial, sku, phone, source, expires }), now),
    ]);
  } catch (e) { if (String(e).includes('UNIQUE')) throw new ApiError(409, 'serial_taken', 'Serial này đã được kích hoạt bảo hành'); throw e; }
  return { code, expires };
}
export { notFound };
