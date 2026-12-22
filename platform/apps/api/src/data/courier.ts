import { contactPhone } from './dealer-applications';
import { ApiError, notFound } from '../lib/errors';

/** Người đi giao một đơn tự giao. `staffId` rỗng là người ngoài, không có tài khoản. */
export interface Courier { staffId: string | null; name: string; phone: string | null }
export interface CourierOption { id: string; name: string; role_name: string }

export async function listCouriers(db: D1Database): Promise<CourierOption[]> {
  return (await db.prepare('SELECT s.id, s.name, r.name AS role_name FROM staff s JOIN roles r ON r.id = s.role_id WHERE s.is_active = 1 ORDER BY s.name COLLATE NOCASE').all<CourierOption>()).results;
}

/** Đọc ô chọn người giao trên form; chưa chọn gì thì trả null. */
export async function parseCourier(db: D1Database, f: Record<string, unknown>): Promise<Courier | null> {
  const picked = String(f.courier ?? '');
  if (f.courierType === 'ext' || picked === 'ext') {
    const name = String(f.courierName ?? '').trim().slice(0, 80);
    const phone = contactPhone(String(f.courierPhone ?? '').trim());
    if (name.length < 2) throw new ApiError(422, 'bad_courier', 'Nhập tên người giao');
    if (!phone) throw new ApiError(422, 'bad_courier', 'Số điện thoại người giao không hợp lệ');
    return { staffId: null, name, phone };
  }
  if (!picked) return null;
  const s = await db.prepare('SELECT id, name FROM staff WHERE id = ? AND is_active = 1').bind(picked).first<{ id: string; name: string }>();
  if (!s) throw new ApiError(422, 'bad_courier', 'Nhân viên giao hàng không còn hoạt động');
  return { staffId: s.id, name: s.name, phone: null };
}

const label = (name: string | null, phone: string | null) => (name ? [name, phone].filter(Boolean).join(' · ') : null);

/** Đổi người giao của vận đơn tự giao khi đơn chưa giao xong; việc đổi được ghi vào nhật ký. */
export async function setCourier(db: D1Database, code: string, c: Courier | null, staffId: string, now = Date.now()) {
  if (!c) throw new ApiError(422, 'bad_courier', 'Hãy chọn người giao');
  const s = await db.prepare(`SELECT s.id, s.courier_staff_id, s.courier_name, s.courier_phone, o.id AS order_id, o.status FROM shipments s JOIN orders o ON o.id = s.order_id
    WHERE o.code = ? AND s.carrier = 'store' AND s.status != 'cancelled' ORDER BY s.created_at DESC LIMIT 1`).bind(code)
    .first<{ id: string; courier_staff_id: string | null; courier_name: string | null; courier_phone: string | null; order_id: string; status: string }>();
  if (!s) throw notFound('Đơn này không có vận đơn tự giao');
  if (s.status !== 'handed_over' && s.status !== 'shipping') throw new ApiError(409, 'bad_state', 'Chỉ đổi được người giao khi đơn chưa giao xong');
  if (s.courier_staff_id === c.staffId && s.courier_name === c.name && s.courier_phone === c.phone) return;
  await db.batch([
    db.prepare('UPDATE shipments SET courier_staff_id = ?, courier_name = ?, courier_phone = ?, updated_at = ? WHERE id = ?').bind(c.staffId, c.name, c.phone, now, s.id),
    db.prepare('INSERT INTO audit_logs (id, staff_id, action, entity_type, entity_id, before_json, after_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), staffId, 'shipment.courier', 'order', s.order_id, JSON.stringify({ courier: label(s.courier_name, s.courier_phone) }), JSON.stringify({ courier: label(c.name, c.phone) }), now),
  ]);
}
