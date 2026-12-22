import { formatVnd } from '@toyoko/shared';

/** Việc mới hiện ở chuông thông báo. Lấy thẳng từ dữ liệu nghiệp vụ nên việc xử lý xong thì tự biến mất. */
export interface FeedItem { kind: 'retail' | 'dealer' | 'warranty' | 'preorder' | 'refund' | 'application'; title: string; detail: string; href: string; at: number; unread: boolean }
export interface FeedPerms { orders: boolean; warranty: boolean; refunds: boolean; customers: boolean }
export interface Feed { items: FeedItem[]; unread: number; more: boolean }

const LIMIT = 50;
const WINDOW = 30 * 86_400_000;
const ORDER_STATE: Record<string, string> = { pending_payment: 'chờ thanh toán', pending_confirm: 'chờ xác nhận', confirmed: 'chờ đóng gói' };
type Row = Omit<FeedItem, 'unread'>;

export async function staffFeed(db: D1Database, p: FeedPerms, staffId: string, now = Date.now()): Promise<Feed> {
  const from = now - WINDOW;
  const list = async <T>(sql: string, map: (r: T) => Row): Promise<Row[]> => (await db.prepare(sql).bind(from, LIMIT + 1).all<T>()).results.map(map);
  const jobs: Promise<Row[]>[] = [];
  if (p.orders) {
    jobs.push(list<{ code: string; status: string; total: number; customer_name: string; customer_type: string; created_at: number }>(
      "SELECT code, status, total, customer_name, customer_type, created_at FROM orders WHERE status IN ('pending_payment','pending_confirm','confirmed') AND created_at >= ? ORDER BY created_at DESC LIMIT ?",
      (o) => ({ kind: o.customer_type === 'dealer' ? 'dealer' : 'retail', title: `${o.customer_type === 'dealer' ? 'Đơn đại lý' : 'Đơn lẻ'} mới, ${ORDER_STATE[o.status]}`, detail: `${o.code} · ${o.customer_name} · ${formatVnd(o.total)}`, href: `/quan-tri/don-hang/${o.code}`, at: o.created_at })));
    jobs.push(list<{ product_name: string; quantity: number; name: string; phone: string; created_at: number }>(
      "SELECT product_name, quantity, name, phone, created_at FROM preorder_requests WHERE status = 'new' AND created_at >= ? ORDER BY created_at DESC LIMIT ?",
      (r) => ({ kind: 'preorder', title: 'Yêu cầu đặt trước mới', detail: `${r.name} · ${r.phone} · ${r.quantity} × ${r.product_name}`, href: '/quan-tri/dat-truoc', at: r.created_at })));
  }
  if (p.warranty) jobs.push(list<{ serial: string; phone: string; created_at: number }>(
    "SELECT serial, phone, created_at FROM warranty_requests WHERE status = 'pending' AND created_at >= ? ORDER BY created_at DESC LIMIT ?",
    (r) => ({ kind: 'warranty', title: 'Khách gửi yêu cầu kích hoạt bảo hành', detail: `Serial ${r.serial} · ${r.phone}`, href: '/quan-tri/bao-hanh/cho-duyet', at: r.created_at })));
  if (p.refunds) jobs.push(list<{ code: string; amount: number; created_at: number }>(
    "SELECT o.code, r.amount, r.created_at FROM refund_requests r JOIN orders o ON o.id = r.order_id WHERE r.status = 'pending' AND r.created_at >= ? ORDER BY r.created_at DESC LIMIT ?",
    (r) => ({ kind: 'refund', title: 'Yêu cầu hoàn tiền chờ duyệt', detail: `Đơn ${r.code} · ${formatVnd(r.amount)}`, href: '/quan-tri/hoan-tien', at: r.created_at })));
  // Đăng ký đại lý chưa có trang riêng: ghi đủ thông tin liên hệ ngay trên dòng, bấm vào thì sang Đại lý.
  if (p.customers) jobs.push(list<{ name: string; phone: string; company_name: string | null; created_at: number }>(
    "SELECT name, phone, company_name, created_at FROM dealer_applications WHERE status = 'new' AND created_at >= ? ORDER BY created_at DESC LIMIT ?",
    (r) => ({ kind: 'application', title: 'Đăng ký đại lý mới', detail: [r.name, r.phone, r.company_name].filter(Boolean).join(' · '), href: '/quan-tri/dai-ly', at: r.created_at })));

  const [seen, parts] = await Promise.all([
    db.prepare('SELECT notif_seen_at AS n FROM staff WHERE id = ?').bind(staffId).first<{ n: number }>(),
    Promise.all(jobs),
  ]);
  const all = parts.flat().sort((a, b) => b.at - a.at);
  const items = all.slice(0, LIMIT).map((r) => ({ ...r, unread: r.at > (seen?.n ?? 0) }));
  return { items, unread: items.filter((i) => i.unread).length, more: all.length > LIMIT };
}

export async function markFeedRead(db: D1Database, staffId: string, now = Date.now()): Promise<void> {
  await db.prepare('UPDATE staff SET notif_seen_at = ? WHERE id = ?').bind(now, staffId).run();
}
