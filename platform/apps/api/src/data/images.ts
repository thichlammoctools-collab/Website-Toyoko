import { ApiError } from '../lib/errors';

// ───────────── Ảnh sản phẩm ─────────────
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** Nhận dạng định dạng ảnh theo nội dung file (không tin tên file hay content-type do client gửi). */
export function sniffImage(b: Uint8Array): { ext: string; type: string } | null {
  const at = (i: number, s: string) => [...s].every((ch, k) => b[i + k] === ch.charCodeAt(0));
  if (b.length > 12 && b[0] === 0x89 && at(1, 'PNG')) return { ext: 'png', type: 'image/png' };
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', type: 'image/jpeg' };
  if (b.length > 12 && at(0, 'RIFF') && at(8, 'WEBP')) return { ext: 'webp', type: 'image/webp' };
  return null;
}

/** Đổi sang WebP, mặc định cạnh dài tối đa 1600px. Lỗi hoặc không có dịch vụ thì giữ nguyên bản. */
export async function toWebp(images: ImagesBinding | undefined, bytes: Uint8Array, kind: { ext: string; type: string }, size: number | ImageTransform = 1600): Promise<{ bytes: Uint8Array; ext: string; type: string }> {
  if (!images || kind.ext === 'webp') return { bytes, ...kind };
  try {
    const out = await images.input(new Blob([bytes]).stream()).transform(typeof size === 'number' ? { width: size, height: size, fit: 'scale-down' } : size).output({ format: 'image/webp', quality: 80 });
    const res = new Uint8Array(await out.response().arrayBuffer());
    return res.length > 0 && res.length < bytes.length ? { bytes: res, ext: 'webp', type: 'image/webp' } : { bytes, ...kind };
  } catch { return { bytes, ...kind }; }
}

/** Đọc file ảnh từ form: kiểm tra dung lượng và nội dung thật của file. */
export async function readImageFile(file: unknown): Promise<{ bytes: Uint8Array; kind: { ext: string; type: string } }> {
  if (!file || typeof file === 'string' || typeof (file as File).arrayBuffer !== 'function' || (file as File).size === 0) throw new ApiError(422, 'no_file', 'Chưa chọn ảnh');
  if ((file as File).size > MAX_IMAGE_BYTES) throw new ApiError(422, 'too_big', 'Ảnh tối đa 5 MB');
  const bytes = new Uint8Array(await (file as File).arrayBuffer());
  const kind = sniffImage(bytes);
  if (!kind) throw new ApiError(422, 'bad_type', 'Chỉ nhận ảnh PNG, JPG hoặc WebP');
  return { bytes, kind };
}
