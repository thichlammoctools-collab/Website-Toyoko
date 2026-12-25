import { formatVnd } from '@toyoko/shared';
import { vnMonth } from '../lib/vn-time';
import { eventText, levelText, MY_SALES_PATH, worthTelling } from './bonus-push';
import { bonusEvents, monthStart } from './bonus';
import { myDeliveries } from './deliveries';
import { MAIL_TROUBLE } from './notifications';

/** Việc mới hiện ở chuông thông báo. Lấy thẳng từ dữ liệu nghiệp vụ nên việc xử lý xong thì tự biến mất. */
export interface FeedItem { kind: 'retail' | 'dealer' | 'warranty' | 'preorder' | 'refund' | 'application' | 'sale' | 'level' | 'delivery' | 'mail'; title: string; detail: string; note?: string; href: string; at: number; unread: boolean }
export interface FeedPerms { /** Ghi nhận tiền của đơn. */ pay: boolean; /** Xác nhận đơn, gọi khách đặt trước. */ confirm: boolean; pack: boolean; /** Đơn được giao cho chính người này. */ deliver: boolean; warranty: boolean; refunds: boolean; applications: boolean; /** Nhân viên này được tính thưởng: báo từng lần cộng, trừ và lúc lên mức. */ bonus?: boolean; /** Báo khi email hoặc Telegram gửi lỗi. */ mail?: boolean }
export interface Feed { items: FeedItem[]; unread: number; more: boolean }

const LIMIT = 50;
const WINDOW = 30 * 86_400_000;
const ORDER_STATE: Record<string, string> = { pending_payment: 'chờ thanh toán', pending_confirm: 'chờ xác nhận', confirmed: 'chờ đóng gói' };
type Row = Omit<FeedItem, 'unread'>;

export async function staffFeed(db: D1Database, p: FeedPerms, staffId: string, now = Date.now()): Promise<Feed> {
  const from = now - WINDOW;
  const list = async <T>(sql: string, map: (r: T) => Row): Promise<Row[]> => (await db.prepare(sql).bind(from, LIMIT + 1).all<T>()).results.map(map);
  const jobs: Promise<Row[]>[] = [];
  const states = [p.pay && 'pending_payment', p.confirm && 'pending_confirm', p.pack && 'confirmed'].filter(Boolean).map((s) => `'${s}'`).join(',');
  if (states) jobs.push(list<{ code: string; status: string; total: number; customer_name: string; customer_type: string; created_at: number }>(
      `SELECT code, status, total, customer_name, customer_type, created_at FROM orders WHERE status IN (${states}) AND created_at >= ? ORDER BY created_at DESC LIMIT ?`,
      (o) => ({ kind: o.customer_type === 'dealer' ? 'dealer' : 'retail', title: `${o.customer_type === 'dealer' ? 'Đơn đại lý' : 'Đơn lẻ'} mới, ${ORDER_STATE[o.status]}`, detail: `${o.code} · ${o.customer_name} · ${formatVnd(o.total)}`, href: `/quan-tri/don-hang/${o.code}`, at: o.created_at })));
  if (p.confirm) jobs.push(list<{ product_name: string; quantity: number; name: string; phone: string; created_at: number }>(
      "SELECT product_name, quantity, name, phone, created_at FROM preorder_requests WHERE status = 'new' AND created_at >= ? ORDER BY created_at DESC LIMIT ?",
      (r) => ({ kind: 'preorder', title: 'Yêu cầu đặt trước mới', detail: `${r.name} · ${r.phone} · ${r.quantity} × ${r.product_name}`, href: '/quan-tri/dat-truoc', at: r.created_at })));
  if (p.deliver) jobs.push(myDeliveries(db, staffId, LIMIT + 1).then((rows) => rows.filter((r) => r.assigned_at >= from).map((r): Row => ({ kind: 'delivery', title: 'Đơn cần giao', detail: `${r.code} · ${r.name} · ${r.address}`, href: `/quan-tri/don-toi-giao?don=${r.code}`, at: r.assigned_at }))));
  if (p.warranty) jobs.push(list<{ serial: string; phone: string; created_at: number }>(
    "SELECT serial, phone, created_at FROM warranty_requests WHERE status = 'pending' AND created_at >= ? ORDER BY created_at DESC LIMIT ?",
    (r) => ({ kind: 'warranty', title: 'Khách gửi yêu cầu kích hoạt bảo hành', detail: `Serial ${r.serial} · ${r.phone}`, href: '/quan-tri/bao-hanh/cho-duyet', at: r.created_at })));
  if (p.refunds) jobs.push(list<{ code: string; amount: number; created_at: number }>(
    "SELECT o.code, r.amount, r.created_at FROM refund_requests r JOIN orders o ON o.id = r.order_id WHERE r.status = 'pending' AND r.created_at >= ? ORDER BY r.created_at DESC LIMIT ?",
    (r) => ({ kind: 'refund', title: 'Yêu cầu hoàn tiền chờ duyệt', detail: `Đơn ${r.code} · ${formatVnd(r.amount)}`, href: '/quan-tri/hoan-tien', at: r.created_at })));
  if (p.applications) jobs.push(list<{ name: string; phone: string; company_name: string | null; created_at: number }>(
    "SELECT name, phone, company_name, created_at FROM dealer_applications WHERE status = 'new' AND created_at >= ? ORDER BY created_at DESC LIMIT ?",
    (r) => ({ kind: 'application', title: 'Đăng ký đại lý mới', detail: [r.name, r.phone, r.company_name].filter(Boolean).join(' · '), href: '/quan-tri/dang-ky-dai-ly?loc=moi', at: r.created_at })));

  if (p.mail) jobs.push(list<{ n: number; at: number; one: string }>(
    `SELECT COUNT(*) AS n, MAX(created_at) AS at, recipient AS one FROM notifications WHERE ${MAIL_TROUBLE} AND created_at >= ? HAVING n > 0 LIMIT ?`,
    (r) => ({ kind: 'mail', title: `${r.n} thư thông báo gửi lỗi`, detail: r.n === 1 ? `Người nhận ${r.one} chưa nhận được` : `Gần nhất: ${r.one}`, href: '/quan-tri/thong-bao?tab=email&loc=loi', at: r.at })));

  if (p.bonus) jobs.push(bonusEvents(db, staffId, monthStart(vnMonth(from))).then((list) => list.filter((e) => e.at >= from).flatMap((e): Row[] => [
    ...(e.levelUp ? [{ kind: 'level' as const, ...levelText(e), href: MY_SALES_PATH, at: e.at }] : []),
    ...(worthTelling(e) ? [{ kind: 'sale' as const, ...eventText(e), href: MY_SALES_PATH, at: e.at }] : []),
  ])));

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
