import { formatVnd } from '@toyoko/shared';
import type { Env } from '../env';
import { ApiError } from '../lib/errors';
import { allowedEndpoint, newVapid, sendPush, validKeys, type PushTarget, type Vapid } from '../lib/webpush';
import { vnMonth } from '../lib/vn-time';
import { amountText, bonusEvents, monthLabel, monthStart, orders, pct, rateText, type BonusEvent } from './bonus';

export const MY_SALES_PATH = '/quan-tri/doanh-thu-cua-toi';
const KEY = 'webpush';
const subjectOf = (env: Env) => `mailto:${env.MAIL_FROM ?? 'donhang@quangphugroup.com'}`;

/** Cặp khoá ký thông báo, tự tạo ở lần dùng đầu. Hai yêu cầu cùng tạo thì cả hai đều dùng cặp được lưu trước. */
export async function getVapid(db: D1Database, now = Date.now()): Promise<Vapid> {
  const read = async () => { const r = await db.prepare('SELECT value FROM settings WHERE key = ?').bind(KEY).first<{ value: string }>(); return r ? (JSON.parse(r.value) as Vapid) : null; };
  const old = await read();
  if (old) return old;
  await db.prepare('INSERT OR IGNORE INTO settings (key, value, updated_at) VALUES (?, ?, ?)').bind(KEY, JSON.stringify(await newVapid()), now).run();
  return (await read())!;
}

export async function subscribe(db: D1Database, staff: { id: string; sessionId: string }, f: Record<string, unknown>, now = Date.now()): Promise<void> {
  const t: PushTarget = { endpoint: String(f.endpoint ?? ''), p256dh: String(f.p256dh ?? ''), auth: String(f.auth ?? '') };
  if (t.endpoint.length > 1000 || !allowedEndpoint(t.endpoint) || !validKeys(t)) throw new ApiError(422, 'bad_subscription', 'Trình duyệt này chưa nhận được thông báo');
  await db.prepare(`INSERT INTO push_subscriptions (endpoint, staff_id, session_id, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET staff_id = excluded.staff_id, session_id = excluded.session_id, p256dh = excluded.p256dh, auth = excluded.auth`).bind(t.endpoint, staff.id, staff.sessionId, t.p256dh, t.auth, now).run();
}
export const unsubscribe = (db: D1Database, staffId: string, endpoint: string) => db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND staff_id = ?').bind(endpoint, staffId).run();

/** Gửi một thông báo mẫu tới đúng máy đang bấm, để nhân viên biết máy mình nhận được. */
export async function sendTestPush(env: Env, staffId: string, endpoint: string, now = Date.now()): Promise<void> {
  const db = env.DB;
  const s = await db.prepare('SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE endpoint = ? AND staff_id = ?').bind(endpoint, staffId).first<PushTarget>();
  if (!s) throw new ApiError(422, 'no_subscription', 'Máy này chưa bật thông báo');
  const r = await sendPush(await getVapid(db, now), s, { title: 'Thông báo thử của Toyoko', body: 'Máy này nhận được thông báo lương thưởng.', url: MY_SALES_PATH, tag: `thu-${now}` }, subjectOf(env), now).catch(() => 'failed' as const);
  if (r === 'gone') await db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(endpoint).run();
  if (r !== 'ok') throw new ApiError(422, 'push_failed', r === 'gone' ? 'Máy này đã gỡ quyền thông báo. Tải lại trang rồi bật lại.' : 'Chưa gửi được thông báo thử. Đợi một phút rồi bấm lại.');
}

const signed = (n: number) => (n < 0 ? `−${formatVnd(-n)}` : `+${formatVnd(n)}`);
const noteOf = (e: BonusEvent) => (e.result && e.result.level !== 'none' ? `Thưởng dự kiến tháng ${monthLabel(e.month)}: ${formatVnd(e.result.bonus)}` : undefined);
const VERB = { payment: 'đã thanh toán', debt: 'đã trả công nợ', refund: 'được hoàn tiền' };
const DONE = { delivery: 'giao', packing: 'đóng gói' };
/** Lời báo một lần cộng hoặc trừ, dùng chung cho chuông và thông báo trên điện thoại. */
export interface BonusText { title: string; detail: string; /** Dòng nổi bật về thưởng dự kiến. */ note?: string }
export function eventText(e: BonusEvent): BonusText {
  const title = e.basis === 'delivery' || e.basis === 'packing' ? (e.amount > 0 ? `Đã ${DONE[e.basis]} xong đơn của ${e.who}: +1 đơn` : `Đơn của ${e.who} bị huỷ hoặc trả hàng: −1 đơn`)
    : e.kind === 'payment' || e.kind === 'debt' || e.kind === 'refund' ? `${e.who} ${VERB[e.kind]}: ${signed(e.amount)}` : `Huỷ khoản ghi nhầm của ${e.who}: ${signed(e.amount)}`;
  const r = e.result;
  const bonus = !r ? 'Chưa thiết lập mức thưởng'
    : r.level === 'none' ? `Còn ${amountText(e.basis, r.next!.missing)} nữa tới mức tối thiểu`
      : `${e.code ? 'thưởng' : 'Thưởng'} ${signed(e.gained)}`;
  return { title, detail: [e.code && `Đơn ${e.code}`, bonus].filter(Boolean).join(' · '), note: noteOf(e) };
}
const REACHED = { none: '', min: 'đã qua mức tối thiểu', hit: 'đã đạt mục tiêu', over: 'đã vượt mục tiêu' };
export function levelText(e: BonusEvent): BonusText {
  const { level, rate } = e.result!;
  // Nhân viên văn phòng được biết mức của cửa hàng, không thấy doanh thu bằng tiền.
  return { title: `${e.basis === 'store' ? 'Cửa hàng' : 'Bạn'} ${REACHED[level]} tháng ${monthLabel(e.month)}`, detail: e.basis === 'store' ? `Thưởng ${rateText(e.basis, rate)}` : `${e.basis === 'sales' ? `Doanh thu ${formatVnd(e.value)}` : `${orders(e.value)} đã ${DONE[e.basis]} xong`} · mức thưởng ${e.basis === 'sales' ? pct(rate) : rateText(e.basis, rate)}`, note: noteOf(e) };
}
/** Lần nào đáng báo riêng. Người đóng gói tự bấm xong đơn nên không báo lại; văn phòng chỉ báo khi cửa hàng lên mức; chưa thiết lập thì chỉ sale được báo tiền về. */
export const worthTelling = (e: BonusEvent) => e.basis === 'sales' || (!!e.result && (e.basis === 'delivery' || (e.basis === 'packing' && e.amount < 0)));

/** Báo các lần cộng, trừ mới ra điện thoại của nhân viên. Mỗi lần chỉ được nhận một lần nên gọi trùng cũng không báo hai lần. */
export async function sendBonusPushes(env: Env, now = Date.now()): Promise<number> {
  const db = env.DB;
  const [money, work] = await db.batch<{ id: string; staff_id: string | null; created_at: number }>(['sales_credits', 'work_credits'].map((t) => db.prepare(`UPDATE ${t} SET pushed_at = ? WHERE pushed_at IS NULL RETURNING id, staff_id, created_at`).bind(now)));
  const recent = (r: { created_at: number }) => r.created_at > now - 86_400_000;
  const fresh = [...money!.results, ...work!.results].filter(recent);
  if (!fresh.length) return 0;
  // Tiền vào cửa hàng có thể đưa cả nhóm văn phòng lên mức, dù khoản đó thuộc sale nào.
  const { results: subs } = await db.prepare(`SELECT p.endpoint, p.p256dh, p.auth, p.staff_id FROM push_subscriptions p JOIN staff s ON s.id = p.staff_id
    WHERE s.is_active = 1 AND (p.staff_id IN (SELECT value FROM json_each(?1)) OR (?2 AND EXISTS (SELECT 1 FROM bonus_plans b WHERE b.staff_id = p.staff_id AND b.basis = 'store')))`)
    .bind(JSON.stringify([...new Set(fresh.map((r) => r.staff_id))]), money!.results.some(recent) ? 1 : 0).all<PushTarget & { staff_id: string }>();
  if (!subs.length) return 0;
  const vapid = await getVapid(db, now);
  const ids = new Set(fresh.map((r) => r.id));
  const since = monthStart(vnMonth(Math.min(...fresh.map((r) => r.created_at))));
  const subject = subjectOf(env);
  let sent = 0;
  for (const staffId of new Set(subs.map((s) => s.staff_id))) {
    const events = (await bonusEvents(db, staffId, since)).filter((e) => ids.has(e.id) && (e.levelUp || worthTelling(e)));
    for (const e of events) {
      const level = e.levelUp ? levelText(e) : null;
      const { title, detail, note } = worthTelling(e) ? eventText(e) : level!;
      const body = [detail, note, level && level.title !== title && level.title].filter(Boolean).join('\n');
      await Promise.all(subs.filter((s) => s.staff_id === staffId).map(async (s) => {
        try {
          const r = await sendPush(vapid, s, { title, body, url: MY_SALES_PATH, tag: e.id }, subject, now);
          if (r === 'gone') await db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(s.endpoint).run();
          if (r === 'ok') sent++;
        } catch (err) { console.error('push failed', err); }
      }));
    }
  }
  return sent;
}
