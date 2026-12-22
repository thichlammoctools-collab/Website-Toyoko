import { ApiError, notFound } from '../lib/errors';
import { MAX_IMAGE_BYTES, sniffImage, toWebp } from './admin-catalog';

const PREFIX = 'staff/';
/** Ảnh nhân viên chỉ xem được khi đã đăng nhập quản trị, không nằm ở /media công khai. */
export const avatarUrl = (key: string) => `/quan-tri/anh-nhan-vien/${key.slice(PREFIX.length)}`;

export interface AvatarStaff { id: string; name: string; email: string; role: string; avatar: string | null; level: number; manager: string | null }
export async function getAvatarStaff(db: D1Database, id: string): Promise<AvatarStaff> {
  const s = await db.prepare('SELECT s.id, s.name, s.email, r.name AS role, s.avatar_key AS avatar, s.level, m.name AS manager FROM staff s JOIN roles r ON r.id = s.role_id LEFT JOIN staff m ON m.id = s.manager_id WHERE s.id = ?').bind(id).first<AvatarStaff>();
  if (!s) throw notFound('Không tìm thấy nhân viên');
  return s;
}

async function replace(db: D1Database, bucket: R2Bucket, actor: string, s: AvatarStaff, key: string | null, now: number) {
  await db.batch([
    db.prepare('UPDATE staff SET avatar_key = ?, updated_at = ? WHERE id = ?').bind(key, now, s.id),
    db.prepare("INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, ?, 'staff', ?, ?, ?, ?)")
      .bind(crypto.randomUUID(), actor, key ? 'staff.avatar' : 'staff.avatar_delete', s.id, JSON.stringify({ avatar: s.avatar }), JSON.stringify({ avatar: key }), now),
  ]);
  if (s.avatar) await bucket.delete(s.avatar);
}

async function readImage(file: unknown) {
  if (!(file instanceof File) || file.size === 0) throw new ApiError(422, 'no_file', 'Chưa chọn ảnh');
  if (file.size > MAX_IMAGE_BYTES) throw new ApiError(422, 'too_big', 'Ảnh tối đa 5 MB');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffImage(bytes);
  if (!kind) throw new ApiError(422, 'bad_type', 'Chỉ nhận ảnh PNG, JPG hoặc WebP');
  return { bytes, kind };
}

/** Kiểm tra ảnh chọn lúc tạo nhân viên trước khi tạo tài khoản, để ảnh sai không để lại tài khoản dở dang. */
export async function checkAvatarFile(file: unknown): Promise<boolean> {
  if (!(file instanceof File) || file.size === 0) return false;
  await readImage(file);
  return true;
}

export async function setStaffAvatar(db: D1Database, bucket: R2Bucket, actor: string, staffId: string, file: unknown, images?: ImagesBinding, now = Date.now()): Promise<void> {
  const { bytes, kind } = await readImage(file);
  const s = await getAvatarStaff(db, staffId);
  const out = await toWebp(images, bytes, kind, { width: 320, height: 320, fit: 'cover' });
  const key = `${PREFIX}${crypto.randomUUID()}.${out.ext}`;
  await bucket.put(key, out.bytes, { httpMetadata: { contentType: out.type } });
  try { await replace(db, bucket, actor, s, key, now); }
  catch (e) { await bucket.delete(key); throw e; }
}

export async function deleteStaffAvatar(db: D1Database, bucket: R2Bucket, actor: string, staffId: string, now = Date.now()): Promise<void> {
  const s = await getAvatarStaff(db, staffId);
  if (s.avatar) await replace(db, bucket, actor, s, null, now);
}

export async function readAvatar(bucket: R2Bucket, name: string): Promise<{ body: ReadableStream; headers: Record<string, string> }> {
  const obj = await bucket.get(PREFIX + name);
  if (!obj) throw notFound('Không tìm thấy ảnh');
  // Mỗi lần đổi ảnh là một tên mới nên trình duyệt giữ lâu được; "private" để CDN không lưu.
  return { body: obj.body, headers: { 'Content-Type': obj.httpMetadata?.contentType ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=604800, immutable' } };
}
