import { ApiError, notFound } from '../lib/errors';
import { checkDealer, checkWarrantyInput, imageKeys, newWarranty, readWarrantyPhotos, serialTaken, warrantySource, withStoredPhotos, type WarrantyMedia } from './admin-extra';

// ───────────── Đọc mã quét được trên sản phẩm ─────────────
export type ScanResult =
  | { kind: 'product'; sku: string; name: string }
  | { kind: 'serial'; serial: string; sku: string | null; name: string | null }
  | { kind: 'unknown'; message: string };

const SERIAL_RE = /^[A-Z0-9._\/-]{4,40}$/;
/** Mã vạch bán lẻ EAN-13/UPC-A có số kiểm tra đúng: chung cho cả dòng sản phẩm, không phải serial. */
export function isGtin(s: string): boolean {
  if (!/^\d{12,13}$/.test(s)) return false;
  const d = [...s.padStart(13, '0')].map(Number);
  return d.reduce((sum, n, i) => sum + n * (i % 2 ? 3 : 1), 0) % 10 === 0;
}
/** Tách serial, SKU từ nội dung mã: đường dẫn có ?serial=&sku=, dạng "SN: ...", hoặc chỉ là một mã. */
export function parseCode(raw: string): { serial?: string; sku?: string; plain?: string } {
  const text = raw.trim().slice(0, 500);
  if (/^https?:\/\//i.test(text)) {
    let q: URLSearchParams;
    try { q = new URL(text).searchParams; } catch { return {}; }
    return { serial: q.get('serial') ?? q.get('sn') ?? undefined, sku: q.get('sku') ?? undefined };
  }
  const sn = /(?:S\/?N|SERIAL(?:\s*NO\.?)?)\s*[:=]\s*([A-Z0-9._\/-]{4,40})/i.exec(text);
  return sn ? { serial: sn[1] } : { plain: text };
}

type Product = { sku: string; name: string };
const PRODUCT = 'SELECT v.sku, p.name FROM product_variants v JOIN products p ON p.id = v.product_id';
export async function resolveScan(db: D1Database, raw: unknown): Promise<ScanResult> {
  const c = parseCode(String(raw ?? ''));
  const findSku = (code: string) => db.prepare(`${PRODUCT} WHERE p.warranty_months > 0 AND (v.sku = ?1 COLLATE NOCASE OR (v.barcode <> '' AND ltrim(v.barcode, '0') = ltrim(?1, '0'))) LIMIT 1`).bind(code).first<Product>();
  const product = c.sku || c.plain ? await findSku((c.sku ?? c.plain)!) : null;
  if (c.plain && product) return { kind: 'product', ...product };
  const serial = (c.serial ?? c.plain ?? '').trim().toUpperCase();
  if (c.plain && isGtin(serial)) return { kind: 'unknown', message: 'Đây là mã vạch chung của dòng sản phẩm, không phải số serial. Vui lòng quét mã serial hoặc nhập tay.' };
  if (!SERIAL_RE.test(serial)) return product ? { kind: 'product', ...product } : { kind: 'unknown', message: 'Mã này không có số serial. Vui lòng quét mã khác hoặc nhập tay.' };
  const known = product ?? await db.prepare(`${PRODUCT} JOIN serials s ON s.variant_id = v.id WHERE s.serial = ?`).bind(serial).first<Product>();
  return { kind: 'serial', serial, sku: known?.sku ?? null, name: known?.name ?? null };
}

// ───────────── Khách gửi yêu cầu ─────────────
export async function submitWarrantyRequest(db: D1Database, media: WarrantyMedia, f: Record<string, unknown>, now = Date.now(), beforeSave?: () => Promise<void>, accountId: string | null = null) {
  const input = await checkWarrantyInput(db, f);
  const source = warrantySource(f.source);
  const shop = (typeof f.shop_name === 'string' ? f.shop_name.trim().slice(0, 150) : '') || null;
  if (source === 'dealer' && !shop) throw new ApiError(422, 'need_shop', 'Nhập tên cửa hàng, đại lý đã bán sản phẩm');
  const waiting = () => new ApiError(409, 'request_pending', 'Yêu cầu cho serial này đã được gửi và đang chờ duyệt');
  if (await db.prepare("SELECT 1 AS x FROM warranty_requests WHERE serial = ? AND phone = ? AND status = 'pending'").bind(input.serial, input.phone).first()) throw waiting();
  const photos = await readWarrantyPhotos(f);
  await beforeSave?.(); // giới hạn số lần gửi: chỉ đếm yêu cầu hợp lệ, gõ sai không bị tính
  try {
    await withStoredPhotos(media, photos, (keys) => db.prepare('INSERT INTO warranty_requests (id, serial, variant_id, phone, source, shop_name, images, created_at, updated_at, account_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), input.serial, input.variantId, input.phone, source, source === 'dealer' ? shop : null, keys.length ? JSON.stringify(keys) : null, now, now, accountId).run());
  } catch (e) { if (String(e).includes('UNIQUE')) throw waiting(); throw e; }
}

// ───────────── Nhân viên duyệt ─────────────
export interface WarrantyRequestRow { image_key: string | null; id: string; serial: string; phone: string; source: string; shop_name: string | null; images: string | null; created_at: number; sku: string; product_name: string }
export async function listWarrantyRequests(db: D1Database): Promise<WarrantyRequestRow[]> {
  return (await db.prepare("SELECT r.id, r.serial, r.phone, r.source, r.shop_name, r.images, r.created_at, v.sku, p.name AS product_name, (SELECT r2_key FROM product_images im WHERE im.product_id = p.id ORDER BY sort_order, id LIMIT 1) AS image_key FROM warranty_requests r JOIN product_variants v ON v.id = r.variant_id JOIN products p ON p.id = v.product_id WHERE r.status = 'pending' ORDER BY r.created_at LIMIT 100").all<WarrantyRequestRow>()).results;
}
export const countWarrantyRequests = async (db: D1Database) => (await db.prepare("SELECT COUNT(*) AS n FROM warranty_requests WHERE status = 'pending'").first<{ n: number }>())!.n;

const pending = async (db: D1Database, id: string) => {
  const r = await db.prepare("SELECT serial, phone, images, created_at FROM warranty_requests WHERE id = ? AND status = 'pending'").bind(id).first<{ serial: string; phone: string; images: string | null; created_at: number }>();
  if (!r) throw notFound('Yêu cầu không còn ở trạng thái chờ duyệt');
  return r;
};
/** Duyệt: tạo phiếu bảo hành, hạn tính từ lúc khách gửi. Nhân viên được sửa SKU, nguồn và chọn đại lý. */
export async function approveWarrantyRequest(db: D1Database, actor: string, id: string, f: Record<string, unknown>, now = Date.now()) {
  const r = await pending(db, id);
  const input = await checkWarrantyInput(db, { serial: r.serial, phone: r.phone, sku: f.sku });
  const source = warrantySource(f.source);
  const dealerId = await checkDealer(db, source, f.dealer_id);
  const w = newWarranty(db, actor, { ...input, source, dealerId, images: imageKeys(r.images), activatedAt: r.created_at }, now);
  try {
    // Khách gửi khi đang đăng nhập: duyệt xong thì sản phẩm vào thẳng mục Bảo hành của tài khoản đó.
    const link = db.prepare('INSERT OR IGNORE INTO account_warranties (account_id, warranty_id, created_at) SELECT account_id, ?, ? FROM warranty_requests WHERE id = ? AND account_id IS NOT NULL').bind(w.id, now, id);
    await db.batch([...w.statements, link, db.prepare("UPDATE warranty_requests SET status = 'approved', staff_id = ?, updated_at = ? WHERE id = ?").bind(actor, now, id)]);
  } catch (e) { if (String(e).includes('UNIQUE')) throw serialTaken(); throw e; }
  return { code: w.code };
}
export async function rejectWarrantyRequest(db: D1Database, bucket: R2Bucket, actor: string, id: string, reasonRaw: unknown, now = Date.now()) {
  const reason = String(reasonRaw ?? '').trim().slice(0, 300);
  if (reason.length < 3) throw new ApiError(422, 'need_reason', 'Nhập lý do từ chối');
  const r = await pending(db, id);
  const done = await db.prepare("UPDATE warranty_requests SET status = 'rejected', reject_reason = ?, images = NULL, staff_id = ?, updated_at = ? WHERE id = ? AND status = 'pending'").bind(reason, actor, now, id).run();
  if (done.meta.changes !== 1) throw notFound('Yêu cầu không còn ở trạng thái chờ duyệt');
  await db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(crypto.randomUUID(), actor, 'warranty.reject', 'warranty_request', id, JSON.stringify({ serial: r.serial, phone: r.phone, reason }), now).run();
  const keys = imageKeys(r.images);
  if (keys.length) await bucket.delete(keys); // phiếu bị từ chối thì không giữ ảnh của khách
}
export async function getRequestImage(db: D1Database, bucket: R2Bucket, id: string, index: number): Promise<R2ObjectBody> {
  const r = await db.prepare('SELECT images FROM warranty_requests WHERE id = ?').bind(id).first<{ images: string | null }>();
  const key = imageKeys(r?.images ?? null)[index];
  const obj = key ? await bucket.get(key) : null;
  if (!obj) throw notFound('Không tìm thấy ảnh');
  return obj;
}
