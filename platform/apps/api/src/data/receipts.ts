import { ApiError, notFound } from '../lib/errors';
import { MAX_IMAGE_BYTES, sniffImage, toWebp } from './admin-catalog';
import { dayRange } from './groups';
import { parseVnd } from './refunds';

export type PayMethod = 'cash' | 'bank_transfer' | 'card';
export const ORDER_METHODS: PayMethod[] = ['bank_transfer', 'cash', 'card'];
export const DEBT_METHODS: PayMethod[] = ['bank_transfer', 'cash'];
export interface Media { bucket: R2Bucket; images?: ImagesBinding }
/** Một khoản tiền trong lần ghi nhận: mỗi hình thức một dòng, có mã tham chiếu và chứng từ riêng. */
export interface PayLine { method: PayMethod; amount: number; reference: string | null; file: { bytes: Uint8Array; ext: string; type: string } | null }
export interface PayInput { requestId: string; lines: PayLine[]; total: number; paidAt: number; note: string | null }

const MAX_LINES = 5;
const MAX_PDF_BYTES = 10 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined ? [] : [v]);
const text = (v: unknown) => (v === undefined || v === null || v instanceof File ? '' : String(v).trim());

/** Nhận ảnh hoặc PDF, xác định theo nội dung thật của file chứ không theo tên. */
async function readReceipt(f: unknown): Promise<PayLine['file']> {
  if (!(f instanceof File) || f.size === 0) return null;
  if (f.size > MAX_PDF_BYTES) throw new ApiError(422, 'too_big', 'Chứng từ tối đa 10 MB (ảnh tối đa 5 MB)');
  const bytes = new Uint8Array(await f.arrayBuffer());
  if (String.fromCharCode(...bytes.subarray(0, 5)) === '%PDF-') return { bytes, ext: 'pdf', type: 'application/pdf' };
  const kind = sniffImage(bytes);
  if (!kind) throw new ApiError(422, 'bad_type', 'Chứng từ chỉ nhận ảnh PNG, JPG, WebP hoặc file PDF');
  if (bytes.length > MAX_IMAGE_BYTES) throw new ApiError(422, 'too_big', 'Ảnh chứng từ tối đa 5 MB');
  return { bytes, ...kind };
}

/** Đọc form ghi nhận thanh toán. Các ô method, amount, reference, receipt lặp lại theo từng dòng hình thức. */
export async function parsePayForm(f: Record<string, unknown>, methods: PayMethod[], now = Date.now()): Promise<PayInput> {
  const [ms, amounts, refs, files] = [list(f.method), list(f.amount), list(f.reference), list(f.receipt)];
  if (amounts.length > MAX_LINES) throw new ApiError(422, 'too_many', `Mỗi lần ghi nhận tối đa ${MAX_LINES} dòng`);
  const lines: PayLine[] = [];
  for (let i = 0; i < Math.max(amounts.length, 1); i++) {
    const raw = text(amounts[i]); const reference = text(refs[i]).slice(0, 100) || null;
    const file = await readReceipt(files[i]);
    if (!raw && !reference && !file && amounts.length > 1) continue; // dòng thêm ra nhưng để trống
    const amount = parseVnd(raw);
    if (!amount) throw new ApiError(422, 'bad_amount', 'Nhập số tiền lớn hơn 0, ví dụ 250.000');
    const method = methods.find((m) => m === ms[i]);
    if (!method) throw new ApiError(422, 'bad_method', 'Chọn hình thức thanh toán');
    lines.push({ method, amount, reference, file });
  }
  if (!lines.length) throw new ApiError(422, 'bad_amount', 'Nhập số tiền đã nhận');
  const refsUsed = lines.filter((l) => l.reference).map((l) => `${l.method}|${l.reference!.toUpperCase()}`);
  if (new Set(refsUsed).size !== refsUsed.length) throw new ApiError(422, 'dup_reference', 'Hai dòng đang trùng mã tham chiếu');
  const on = text(f.paid_on); const day = on ? dayRange(on) : null;
  if (on && (!day || day.start > now)) throw new ApiError(422, 'bad_date', 'Ngày thanh toán không hợp lệ');
  const requestId = text(f.requestId);
  if (requestId && !UUID.test(requestId)) throw new ApiError(422, 'bad_request_id', 'Biểu mẫu không hợp lệ, vui lòng tải lại trang');
  return { requestId: requestId || crypto.randomUUID(), lines, total: lines.reduce((s, l) => s + l.amount, 0), paidAt: day ? Math.min(day.end, now) : now, note: text(f.note).slice(0, 300) || null };
}

/** Mã của từng dòng suy ra từ requestId, nên gửi lại cùng một form không ghi tiền hai lần. */
export const lineId = (requestId: string, i: number) => (i === 0 ? requestId : `${requestId}-${i}`);

/** Lưu chứng từ rồi ghi sổ; không ghi được thì xoá file vừa lưu. `write` trả về false nếu không ghi dòng nào. */
export async function withReceipts(media: Media | undefined, lines: PayLine[], write: (keys: (string | null)[]) => Promise<boolean>): Promise<boolean> {
  const keys: (string | null)[] = [];
  const saved = () => keys.filter((k): k is string => !!k);
  let ok = false;
  try {
    for (const l of lines) {
      if (!l.file || !media) { keys.push(null); continue; }
      const out = l.file.ext === 'pdf' ? l.file : await toWebp(media.images, l.file.bytes, l.file);
      const key = `receipts/${crypto.randomUUID()}.${out.ext}`;
      await media.bucket.put(key, out.bytes, { httpMetadata: { contentType: out.type } });
      keys.push(key);
    }
    ok = await write(keys);
    return ok;
  } finally { if (!ok && saved().length) await media!.bucket.delete(saved()); }
}

/** Chứng từ của một khoản thu. `kind` cho biết thuộc đơn hàng hay công nợ để kiểm tra quyền trước khi mở file. */
export async function findReceipt(db: D1Database, paymentId: string): Promise<{ key: string; kind: 'order' | 'debt' }> {
  const r = await db.prepare("SELECT receipt_key AS key, 'order' AS kind FROM payments WHERE id = ?1 AND receipt_key IS NOT NULL UNION ALL SELECT receipt_key, 'debt' FROM debt_payments WHERE id = ?1 AND receipt_key IS NOT NULL LIMIT 1").bind(paymentId).first<{ key: string; kind: 'order' | 'debt' }>();
  if (!r) throw notFound('Không tìm thấy chứng từ');
  return r;
}
