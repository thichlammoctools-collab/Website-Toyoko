import { ApiError, notFound } from '../lib/errors';
import { readImageFile, toWebp } from './admin-catalog';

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
export interface WarrantyRow { id: string; code: string; serial: string; phone: string; source: string; activated_at: number; expires_at: number; product_name: string; sku: string; dealer_name: string | null; images: string | null }
/** Tên hiển thị của đại lý: ưu tiên tên công ty, rồi tên người liên hệ, cuối cùng là email. */
const DEALER_NAME = "COALESCE(NULLIF(a.company_name, ''), NULLIF(a.name, ''), a.email)";
export interface DealerOption { id: string; name: string }
/** Đại lý để chọn khi kích hoạt bảo hành. */
export async function listDealerOptions(db: D1Database): Promise<DealerOption[]> {
  return (await db.prepare(`SELECT a.id, ${DEALER_NAME} AS name FROM customer_accounts a WHERE a.type = 'dealer' ORDER BY name COLLATE NOCASE`).all<DealerOption>()).results;
}
export interface SkuOption { sku: string; name: string }
/** Mã SKU gợi ý khi kích hoạt: chỉ sản phẩm có bảo hành. */
export async function listWarrantySkus(db: D1Database): Promise<SkuOption[]> {
  return (await db.prepare('SELECT v.sku, p.name FROM product_variants v JOIN products p ON p.id = v.product_id WHERE p.warranty_months > 0 ORDER BY v.sku').all<SkuOption>()).results;
}
/** Danh sách khoá ảnh lưu trong cột warranties.images. */
export const imageKeys = (json: string | null): string[] => (json ? (JSON.parse(json) as string[]) : []);
/** Lấy một ảnh của phiếu bảo hành; ảnh có thể chứa thông tin khách nên chỉ gọi sau khi đã kiểm tra quyền. */
export async function getWarrantyImage(db: D1Database, bucket: R2Bucket, id: string, index: number): Promise<R2ObjectBody> {
  const w = await db.prepare('SELECT images FROM warranties WHERE id = ?').bind(id).first<{ images: string | null }>();
  const key = imageKeys(w?.images ?? null)[index];
  const obj = key ? await bucket.get(key) : null;
  if (!obj) throw notFound('Không tìm thấy ảnh');
  return obj;
}
export async function listWarranties(db: D1Database, f: { q?: string; page: number }) {
  const like = likeOf(f.q);
  const where = like ? 'WHERE w.code LIKE ?1 OR w.serial LIKE ?1 OR w.phone LIKE ?1 OR a.company_name LIKE ?1 OR a.name LIKE ?1' : '';
  const total = (await (like ? db.prepare(`SELECT COUNT(*) AS n FROM warranties w LEFT JOIN customer_accounts a ON a.id = w.dealer_id ${where}`).bind(like) : db.prepare('SELECT COUNT(*) AS n FROM warranties w')).first<{ n: number }>())!.n;
  const st = db.prepare(`SELECT w.id, w.code, w.serial, w.phone, w.source, w.activated_at, w.expires_at, p.name AS product_name, v.sku, ${DEALER_NAME} AS dealer_name, w.images FROM warranties w JOIN product_variants v ON v.id = w.variant_id JOIN products p ON p.id = v.product_id LEFT JOIN customer_accounts a ON a.id = w.dealer_id ${where} ORDER BY w.created_at DESC LIMIT 30 OFFSET ${like ? '?2' : '?1'}`);
  const { results } = await (like ? st.bind(like, (f.page - 1) * PAGE) : st.bind((f.page - 1) * PAGE)).all<WarrantyRow>();
  return { rows: results, total, pages: Math.max(1, Math.ceil(total / PAGE)) };
}

const VN_OFFSET = 7 * 3_600_000;
/** Cộng tháng lịch theo giờ Việt Nam: kích hoạt ngày nào, hết hạn đúng ngày đó sau số tháng bảo hành, cùng giờ.
 *  Tính theo tháng trung bình 30,4375 ngày làm giờ hết hạn trôi dần (12 tháng lệch 6 giờ). */
export function addMonthsVn(now: number, months: number): number {
  const d = new Date(now + VN_OFFSET);
  const day = d.getUTCDate();
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1, d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds()));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return target.getTime() - VN_OFFSET;
}
/** Ảnh khi mua nằm ở hai ô image1, image2 nên mỗi phiếu tối đa 2 ảnh; ô để trống thì bỏ qua. */
const WARRANTY_IMAGE_FIELDS = ['image1', 'image2'];
const WARRANTY_IMAGE_SIDE = 1280;
export interface WarrantyMedia { bucket: R2Bucket; images?: ImagesBinding }
export interface WarrantyInput { serial: string; phone: string; sku: string; variantId: string; months: number }
/** Kiểm tra serial, số điện thoại, SKU; dùng chung cho nhân viên kích hoạt và khách tự gửi. */
export async function checkWarrantyInput(db: D1Database, f: Record<string, unknown>): Promise<WarrantyInput> {
  const serial = String(f.serial ?? '').trim().toUpperCase();
  if (!/^[A-Z0-9._\/-]{4,40}$/.test(serial)) throw new ApiError(422, 'bad_serial', 'Số serial gồm 4 đến 40 ký tự chữ, số');
  const phone = String(f.phone ?? '').replace(/[\s.]/g, '');
  if (!/^0\d{9}$/.test(phone)) throw new ApiError(422, 'bad_phone', 'Số điện thoại gồm 10 số, bắt đầu bằng 0');
  const sku = String(f.sku ?? '').trim();
  const v = await db.prepare('SELECT v.id, p.warranty_months FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.sku = ?').bind(sku).first<{ id: string; warranty_months: number }>();
  if (!v) throw new ApiError(422, 'bad_sku', 'Không tìm thấy mã SKU này');
  if (v.warranty_months <= 0) throw new ApiError(422, 'no_warranty', 'Sản phẩm này không có bảo hành');
  if (await db.prepare('SELECT 1 AS x FROM warranties WHERE serial = ?').bind(serial).first()) throw serialTaken();
  return { serial, phone, sku, variantId: v.id, months: v.warranty_months };
}
export const warrantySource = (raw: unknown) => (['store', 'dealer', 'online'].includes(String(raw)) ? String(raw) : 'store');
/** Đại lý bắt buộc khi nguồn là đại lý; nguồn khác thì bỏ qua. */
export async function checkDealer(db: D1Database, source: string, raw: unknown): Promise<string | null> {
  if (source !== 'dealer') return null;
  const id = String(raw ?? '').trim();
  if (!id) throw new ApiError(422, 'need_dealer', 'Chọn đại lý đã bán sản phẩm');
  if (!(await db.prepare("SELECT 1 AS x FROM customer_accounts WHERE id = ? AND type = 'dealer'").bind(id).first())) throw new ApiError(422, 'bad_dealer', 'Không tìm thấy đại lý này');
  return id;
}
/** Đọc và kiểm tra ảnh trong form trước, để ảnh sai thì chưa ghi gì. */
export const readWarrantyPhotos = (f: Record<string, unknown>) => Promise.all(WARRANTY_IMAGE_FIELDS.map((k) => f[k]).filter((x) => x instanceof File && x.size > 0).map(readImageFile));
/** Lưu ảnh rồi chạy `save` với các khoá ảnh; ghi dữ liệu lỗi thì xoá ảnh vừa lưu. */
export async function withStoredPhotos(media: WarrantyMedia | undefined, photos: Awaited<ReturnType<typeof readWarrantyPhotos>>, save: (keys: string[]) => Promise<unknown>) {
  const keys: string[] = [];
  try {
    for (const p of media ? photos : []) {
      const out = await toWebp(media!.images, p.bytes, p.kind, WARRANTY_IMAGE_SIDE);
      const key = `warranty/${crypto.randomUUID()}.${out.ext}`;
      await media!.bucket.put(key, out.bytes, { httpMetadata: { contentType: out.type } });
      keys.push(key);
    }
    await save(keys);
  } catch (e) { if (keys.length) await media!.bucket.delete(keys); throw e; }
}
/** Câu lệnh tạo phiếu bảo hành. Chạy trong db.batch để serial, phiếu và nhật ký cùng thành công hoặc cùng huỷ. */
export function newWarranty(db: D1Database, actor: string, w: WarrantyInput & { source: string; dealerId: string | null; images: string[]; activatedAt: number }, now: number) {
  const id = crypto.randomUUID();
  const code = 'BH' + [...crypto.getRandomValues(new Uint8Array(6))].map((b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
  const expires = addMonthsVn(w.activatedAt, w.months);
  const { serial, sku, phone, source, dealerId } = w;
  return { id, code, expires, statements: [
    db.prepare("INSERT INTO serials (serial, variant_id, status, sold_at) VALUES (?, ?, 'sold', ?) ON CONFLICT(serial) DO UPDATE SET status = 'sold', sold_at = excluded.sold_at").bind(serial, w.variantId, w.activatedAt),
    db.prepare('INSERT INTO warranties (id, code, serial, variant_id, phone, source, dealer_id, images, activated_at, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, code, serial, w.variantId, phone, source, dealerId, w.images.length ? JSON.stringify(w.images) : null, w.activatedAt, expires, now),
    db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), actor, 'warranty.activate', 'warranty', id, JSON.stringify({ code, serial, sku, phone, source, dealer_id: dealerId, images: w.images, expires }), now),
  ] };
}
export const serialTaken = () => new ApiError(409, 'serial_taken', 'Serial này đã được kích hoạt bảo hành');

export async function activateWarranty(db: D1Database, actor: string, f: Record<string, unknown>, now = Date.now(), media?: WarrantyMedia) {
  const input = await checkWarrantyInput(db, f);
  const source = warrantySource(f.source);
  const dealerId = await checkDealer(db, source, f.dealer_id);
  const photos = media ? await readWarrantyPhotos(f) : [];
  let out = { code: '', expires: 0 };
  try {
    await withStoredPhotos(media, photos, async (images) => {
      const w = newWarranty(db, actor, { ...input, source, dealerId, images, activatedAt: now }, now);
      await db.batch(w.statements);
      out = { code: w.code, expires: w.expires };
    });
  } catch (e) { if (String(e).includes('UNIQUE')) throw serialTaken(); throw e; }
  return out;
}
export { notFound };

// ───────────── Tra cứu và yêu cầu bảo hành (khách) ─────────────
export interface WarrantyLookup { code: string; serial: string; product: string; sku: string; activated_at: number; expires_at: number; active: boolean; claims: { id: string; description: string; status: string; resolution: string | null; created_at: number }[] }
const normSerial = (s: unknown) => String(s ?? '').trim().toUpperCase();
const normPhone = (s: unknown) => String(s ?? '').replace(/[\s.]/g, '');

/** Khách tra bảo hành bằng serial + số điện thoại đã đăng ký. Sai một trong hai thì trả cùng một thông báo, không lộ serial có tồn tại hay không. */
export async function lookupWarranty(db: D1Database, serialRaw: unknown, phoneRaw: unknown, now = Date.now()): Promise<WarrantyLookup> {
  const w = await db.prepare('SELECT w.id, w.code, w.serial, w.activated_at, w.expires_at, p.name AS product, v.sku FROM warranties w JOIN product_variants v ON v.id = w.variant_id JOIN products p ON p.id = v.product_id WHERE w.serial = ? AND w.phone = ?')
    .bind(normSerial(serialRaw), normPhone(phoneRaw)).first<{ id: string; code: string; serial: string; activated_at: number; expires_at: number; product: string; sku: string }>();
  if (!w) {
    // Khách đã gửi yêu cầu kích hoạt (đúng cả serial và số điện thoại) thì cho biết kết quả duyệt.
    const r = await db.prepare('SELECT status, reject_reason FROM warranty_requests WHERE serial = ? AND phone = ? ORDER BY created_at DESC LIMIT 1').bind(normSerial(serialRaw), normPhone(phoneRaw)).first<{ status: string; reject_reason: string | null }>();
    if (r?.status === 'pending') throw new ApiError(404, 'pending', 'Yêu cầu kích hoạt đã nhận và đang chờ cửa hàng duyệt.');
    if (r?.status === 'rejected') throw new ApiError(404, 'rejected', `Yêu cầu kích hoạt chưa được chấp nhận: ${r.reject_reason}`);
  }
  if (!w) throw notFound('Không tìm thấy bảo hành. Kiểm tra lại số serial và số điện thoại đã đăng ký.');
  const { results } = await db.prepare('SELECT id, description, status, resolution, created_at FROM warranty_claims WHERE warranty_id = ? ORDER BY created_at DESC LIMIT 20').bind(w.id).all<WarrantyLookup['claims'][number]>();
  return { code: w.code, serial: w.serial, product: w.product, sku: w.sku, activated_at: w.activated_at, expires_at: w.expires_at, active: w.expires_at > now, claims: results };
}

export async function submitClaim(db: D1Database, serialRaw: unknown, phoneRaw: unknown, descriptionRaw: unknown, now = Date.now()) {
  const info = await lookupWarranty(db, serialRaw, phoneRaw, now);
  const description = String(descriptionRaw ?? '').trim();
  if (description.length < 10 || description.length > 1000) throw new ApiError(422, 'bad_description', 'Mô tả lỗi từ 10 đến 1000 ký tự');
  if (!info.active) throw new ApiError(409, 'expired', 'Sản phẩm đã hết hạn bảo hành, vui lòng liên hệ cửa hàng để được hỗ trợ');
  if (info.claims.some((c) => c.status === 'received' || c.status === 'repairing')) throw new ApiError(409, 'claim_open', 'Sản phẩm này đang có một yêu cầu bảo hành chưa xử lý xong');
  const w = await db.prepare('SELECT id FROM warranties WHERE code = ?').bind(info.code).first<{ id: string }>();
  const id = crypto.randomUUID();
  await db.prepare('INSERT INTO warranty_claims (id, warranty_id, description, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, w!.id, description, 'received', now, now).run();
  return { id, code: info.code };
}

// ───────────── Xử lý yêu cầu (nhân viên) ─────────────
export interface ClaimRow { id: string; description: string; status: string; resolution: string | null; created_at: number; updated_at: number; code: string; serial: string; phone: string; product_name: string; sku: string; warranty_id: string; images: string | null }
export async function listClaims(db: D1Database, status?: string) {
  const ok = ['received', 'repairing', 'done', 'rejected'].includes(String(status));
  const st = db.prepare(`SELECT c.id, c.description, c.status, c.resolution, c.created_at, c.updated_at, w.code, w.serial, w.phone, p.name AS product_name, v.sku, w.id AS warranty_id, w.images
    FROM warranty_claims c JOIN warranties w ON w.id = c.warranty_id JOIN product_variants v ON v.id = w.variant_id JOIN products p ON p.id = v.product_id
    ${ok ? 'WHERE c.status = ?' : ''} ORDER BY CASE c.status WHEN 'received' THEN 0 WHEN 'repairing' THEN 1 ELSE 2 END, c.created_at DESC LIMIT 100`);
  return (await (ok ? st.bind(status) : st).all<ClaimRow>()).results;
}
const NEXT: Record<string, string[]> = { received: ['repairing', 'rejected'], repairing: ['done', 'rejected'], done: [], rejected: [] };
export async function updateClaim(db: D1Database, actor: string, id: string, to: string, resolution: string, now = Date.now()) {
  const c = await db.prepare('SELECT status FROM warranty_claims WHERE id = ?').bind(id).first<{ status: string }>();
  if (!c) throw notFound('Không tìm thấy yêu cầu bảo hành');
  if (!(NEXT[c.status] ?? []).includes(to)) throw new ApiError(409, 'bad_transition', 'Không thể chuyển yêu cầu sang trạng thái này');
  const note = resolution.trim().slice(0, 500);
  if ((to === 'done' || to === 'rejected') && note.length < 3) throw new ApiError(422, 'need_resolution', 'Nhập kết quả xử lý hoặc lý do từ chối');
  const r = await db.prepare('UPDATE warranty_claims SET status = ?, resolution = COALESCE(NULLIF(?, \'\'), resolution), technician_id = ?, updated_at = ? WHERE id = ? AND status = ?').bind(to, note, actor, now, id, c.status).run();
  if (r.meta.changes !== 1) throw new ApiError(409, 'claim_changed', 'Yêu cầu vừa được cập nhật, vui lòng tải lại');
  await db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), actor, 'warranty.claim', 'warranty_claim', id, JSON.stringify({ status: c.status }), JSON.stringify({ status: to, resolution: note }), now).run();
}
