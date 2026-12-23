import { formatVnd } from '@toyoko/shared';
import type { Env } from '../env';
import { ApiError } from '../lib/errors';
import { allowedEndpoint, newVapid, sendPush, validKeys, type PushTarget, type Vapid } from '../lib/webpush';
import { vnMonth } from './groups';
import { monthLabel, monthStart, pct, saleEvents, type SaleEvent } from './sales-bonus';

export const MY_SALES_PATH = '/quan-tri/doanh-thu-cua-toi';
const KEY = 'webpush';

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

const signed = (n: number) => (n < 0 ? `−${formatVnd(-n)}` : `+${formatVnd(n)}`);
const noteOf = (e: SaleEvent) => (e.result && e.result.level !== 'none' ? `Thưởng dự kiến tháng ${monthLabel(e.month)}: ${formatVnd(e.result.bonus)}` : undefined);
const VERB: Record<SaleEvent['kind'], string> = { payment: 'đã thanh toán', debt: 'đã trả công nợ', refund: 'được hoàn tiền', void: 'huỷ khoản ghi nhầm' };
/** Lời báo một khoản thu, dùng chung cho chuông và thông báo trên điện thoại. */
export interface SaleText { title: string; detail: string; /** Dòng nổi bật về thưởng dự kiến. */ note?: string }
export function eventText(e: SaleEvent): SaleText {
  const title = e.kind === 'void' ? `Huỷ khoản ghi nhầm của ${e.who}: ${signed(e.amount)}` : `${e.who} ${VERB[e.kind]}: ${signed(e.amount)}`;
  const r = e.result;
  const bonus = !r ? 'Chưa thiết lập mức thưởng'
    : r.level === 'none' ? `Còn ${formatVnd(r.next!.missing)} nữa tới mức tối thiểu`
      : `${e.code ? 'thưởng' : 'Thưởng'} ${signed(e.gained)}`;
  return { title, detail: [e.code && `Đơn ${e.code}`, bonus].filter(Boolean).join(' · '), note: noteOf(e) };
}
const REACHED = { none: '', min: 'Bạn đã qua mức tối thiểu', hit: 'Bạn đã đạt mục tiêu', over: 'Bạn đã vượt mục tiêu' };
export const levelText = (e: SaleEvent): SaleText => ({ title: `${REACHED[e.result!.level]} tháng ${monthLabel(e.month)}`, detail: `Doanh thu ${formatVnd(e.revenue)} · mức thưởng ${pct(e.result!.rate)}`, note: noteOf(e) });

/** Báo các khoản mới ra điện thoại của sale. Mỗi khoản chỉ được nhận một lần nên gọi trùng cũng không báo hai lần. */
export async function sendSalePushes(env: Env, now = Date.now()): Promise<number> {
  const db = env.DB;
  const { results } = await db.prepare('UPDATE sales_credits SET pushed_at = ? WHERE pushed_at IS NULL RETURNING id, staff_id, created_at').bind(now).all<{ id: string; staff_id: string | null; created_at: number }>();
  const fresh = results.filter((r) => r.staff_id && r.created_at > now - 86_400_000);
  if (!fresh.length) return 0;
  const { results: subs } = await db.prepare('SELECT p.endpoint, p.p256dh, p.auth, p.staff_id FROM push_subscriptions p JOIN staff s ON s.id = p.staff_id WHERE s.is_active = 1 AND p.staff_id IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify([...new Set(fresh.map((r) => r.staff_id))])).all<PushTarget & { staff_id: string }>();
  if (!subs.length) return 0;
  const vapid = await getVapid(db, now);
  const ids = new Set(fresh.map((r) => r.id));
  const subject = `mailto:${env.MAIL_FROM ?? 'donhang@quangphugroup.com'}`;
  let sent = 0;
  for (const staffId of new Set(subs.map((s) => s.staff_id))) {
    const mine = fresh.filter((r) => r.staff_id === staffId);
    const events = (await saleEvents(db, staffId, monthStart(vnMonth(Math.min(...mine.map((r) => r.created_at)))))).filter((e) => ids.has(e.id));
    for (const e of events) {
      const { title, detail, note } = eventText(e);
      const body = [detail, note, e.levelUp && levelText(e).title].filter(Boolean).join('\n');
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
