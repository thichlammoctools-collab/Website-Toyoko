import type { Feed, FeedItem } from '../data/staff-feed';
import type { MailFilter, MailHealth, MailList, NotifRow } from '../data/notifications';
import { mailErrorText } from '../lib/mail-error';
import { DEFAULT_ADMIN_EMAIL } from '../lib/notify';
import type { Staff } from './auth';
import { Ic, type AdminIcon } from './icons';
import { AdminLayout, EmptyList, FindBox, FlashMsg, PageHead, fmtDay, fmtTime, type Flash } from './views';
import { Pager } from './pager';
import { vnDay } from '../lib/vn-time';

const ICON: Record<FeedItem['kind'], AdminIcon> = { retail: 'doc', dealer: 'store', warranty: 'shield', preorder: 'clock', refund: 'back', application: 'store', sale: 'card', level: 'chart', delivery: 'truck', mail: 'info' };

function timeAgo(at: number, now = Date.now()) {
  const m = Math.floor((now - at) / 60_000);
  if (m < 1) return 'Vừa xong';
  if (m < 60) return `${m} phút trước`;
  if (m < 24 * 60) return `${Math.floor(m / 60)} giờ trước`;
  return fmtDay(at);
}
const unreadLabel = (f: Feed) => (f.more && f.unread === f.items.length ? `${f.unread}+` : String(f.unread));

const Item = ({ i }: { i: FeedItem }) => (
  <a class={i.unread ? 'nf-item unread' : 'nf-item'} href={i.href}>
    <span class="nf-ico" aria-hidden="true"><Ic name={ICON[i.kind]} size={18} /></span>
    <span class="nf-text"><strong>{i.title}</strong><span>{i.detail}</span>{i.note && <b class="nf-note">{i.note}</b>}<small>{timeAgo(i.at)}</small></span>
    {i.unread && <i class="nf-dot" aria-label="Chưa đọc" />}
  </a>
);

const ReadAll = ({ staff, cls, label }: { staff: Staff; cls: string; label: string }) => (
  <form method="post" action="/quan-tri/thong-bao/da-doc" data-notif-read><input type="hidden" name="_csrf" value={staff.csrf} /><button class={cls}>{label}</button></form>
);

/** Mảnh HTML cho ô chuông, admin.js tải về và chèn vào mọi trang. */
export const NotifyPanel = ({ staff, feed }: { staff: Staff; feed: Feed }) => (
  <div data-unread={feed.unread} data-label={unreadLabel(feed)}>
    <div class="nf-head"><h2>Thông báo mới</h2>{feed.unread > 0 && <ReadAll staff={staff} cls="nf-link" label="Đánh dấu đã đọc" />}</div>
    <div class="nf-list">{feed.items.length ? feed.items.slice(0, 5).map((i) => <Item i={i} />) : <p class="nf-empty">Chưa có việc gì mới.</p>}</div>
    <a class="nf-all" href="/quan-tri/thong-bao">Xem tất cả thông báo →</a>
  </div>
);

export type NotifyTab = 'moi' | 'email' | 'cai-dat';
interface NotifyOwnerData { emails: string[]; mails: MailList; health: MailHealth; channels: { email: boolean; telegram: boolean }; envRecipient: boolean }

const MailAlert = ({ h }: { h: MailHealth }) => (h.failing === 0 ? null : (
  <a class="alert" role="alert" href="/quan-tri/thong-bao?tab=email&loc=loi">
    {h.failing} thư gửi lỗi trong 30 ngày qua, người nhận chưa nhận được. Bấm để xem lý do và gửi lại.
    {h.blockedAdmins.length > 0 && ` Email nhận đơn mới của cửa hàng (${h.blockedAdmins.join(', ')}) đang bị chặn gửi, nên đơn mới sẽ không được báo qua email.`}
  </a>
));
const MailRow = ({ r, staff, loc }: { r: NotifRow; staff: Staff; loc?: MailFilter }) => {
  const retrying = r.status === 'pending' && r.attempts > 0;
  const error = r.status !== 'sent' && r.last_error;
  return (
    <tr>
      <td>{fmtTime(r.created_at)}</td>
      <td>{r.audience === 'customer' ? 'Khách' : 'Admin'}: {r.recipient}</td>
      <td>{r.channel}</td>
      <td>{r.subject}{error && <div class="mail-err"><strong>{mailErrorText(error)}</strong><small>Lỗi gốc: {error} ({r.attempts} lần thử)</small></div>}</td>
      <td><span class={`st ${r.status === 'sent' ? 'st-completed' : r.status === 'failed' ? 'st-cancelled' : ''}`}>{retrying ? 'Đang thử lại' : MAIL_STATE[r.status]}</span></td>
      <td class="mail-act">{r.status === 'failed' && <form method="post" action={`/quan-tri/thong-bao/gui-lai/${r.id}${loc ? `?loc=${loc}` : ''}`}><input type="hidden" name="_csrf" value={staff.csrf} /><button class="btn sm">Gửi lại</button></form>}</td>
    </tr>
  );
};
const MAIL_STATE: Record<string, string> = { pending: 'Đang chờ', sent: 'Đã gửi', failed: 'Lỗi' };

const MAIL_TABS: [MailFilter | undefined, string][] = [[undefined, 'Tất cả'], ['loi', 'Lỗi'], ['cho', 'Đang chờ'], ['gui', 'Đã gửi']];
const MailTab = ({ staff, m }: { staff: Staff; m: MailList }) => {
  const extra = { tab: 'email', ...(m.loc ? { loc: m.loc } : {}) };
  const link = (loc?: MailFilter) => `/quan-tri/thong-bao?${new URLSearchParams({ tab: 'email', ...(loc ? { loc } : {}), ...(m.q ? { q: m.q } : {}) })}`;
  return <>
    <section class="ad-card toolbar">
      <form class="ad-search" method="get" action="/quan-tri/thong-bao">{Object.entries(extra).map(([k, v]) => <input type="hidden" name={k} value={v} />)}<FindBox q={m.q} placeholder="Tìm email nhận, mã đơn, tiêu đề" /></form>
      <div class="tabs">{MAIL_TABS.map(([loc, label]) => <a href={link(loc)} class={m.loc === loc ? 'on' : ''}>{label}</a>)}</div>
    </section>
    {m.rows.length === 0 ? (m.q || m.loc ? <EmptyList title="Không có thư nào khớp" text="Thử đổi từ khoá hoặc bỏ lọc trạng thái." /> : <EmptyList title="Chưa có thông báo nào được gửi" text="Email báo đơn mới và thay đổi đơn sẽ được liệt kê ở đây." />) : <>
      <div class="table-wrap"><table class="mail-table">
        <thead><tr><th>Lúc</th><th>Gửi cho</th><th>Kênh</th><th>Nội dung</th><th>Trạng thái</th><th></th></tr></thead>
        <tbody>{m.rows.map((r) => <MailRow r={r} staff={staff} loc={m.loc} />)}</tbody>
      </table></div>
      <Pager base="/quan-tri/thong-bao" page={m.page} pages={m.pages} total={m.total} q={m.q} extra={extra} />
    </>}
  </>;
};

export function NotifyPage({ staff, tab, feed, owner, flash }: { staff: Staff; tab: NotifyTab; feed: Feed; owner?: NotifyOwnerData; flash?: Flash }) {
  const today = vnDay(Date.now()); const yesterday = vnDay(Date.now() - 86_400_000);
  const dayLabel = (at: number) => (vnDay(at) === today ? 'Hôm nay' : vnDay(at) === yesterday ? 'Hôm qua' : fmtDay(at));
  const days = new Map<string, FeedItem[]>();
  for (const i of feed.items) days.set(dayLabel(i.at), [...(days.get(dayLabel(i.at)) ?? []), i]);
  const tabLink = (key: NotifyTab, label: string, n?: number | string) => <a href={key === 'moi' ? '/quan-tri/thong-bao' : `/quan-tri/thong-bao?tab=${key}`} class={tab === key ? 'on' : ''}>{label}{n != null && <b>{n}</b>}</a>;
  return (
    <AdminLayout title="Thông báo" staff={staff} nav="notify">
      <div class={owner && tab === 'cai-dat' ? 'ad-mid' : undefined}>
      <PageHead title="Thông báo" count={feed.unread ? `${unreadLabel(feed)} chưa đọc` : undefined} sub="Việc mới cần xử lý, chỉ gồm những việc bạn được phân quyền xử lý.">
        {tab === 'moi' && feed.unread > 0 && <ReadAll staff={staff} cls="btn" label="Đánh dấu đã đọc hết" />}
      </PageHead>
      <FlashMsg f={flash} />
      {owner && <MailAlert h={owner.health} />}
      {owner && <div class="tabs">{tabLink('moi', 'Việc mới', feed.items.length)}{tabLink('email', 'Email đã gửi', owner.health.failing ? `${owner.health.failing} lỗi` : undefined)}{tabLink('cai-dat', 'Cài đặt email')}</div>}
      {tab === 'moi' && (feed.items.length === 0 ? <EmptyList title="Chưa có việc gì mới" text="Đơn mới và yêu cầu của khách sẽ hiện ở đây." /> : (
        <section class="ad-card nf-page">
          {[...days].map(([day, items]) => <><h2 class="nf-day">{day}</h2>{items.map((i) => <Item i={i} />)}</>)}
        </section>
      ))}
      {owner && tab === 'email' && <MailTab staff={staff} m={owner.mails} />}
      {owner && tab === 'cai-dat' && (
        <section class="ad-card nf-settings">
          <h2>Email nhận thông báo đơn mới và thay đổi đơn</h2>
          {owner.emails.length === 0 && !owner.envRecipient && <p class="alert" role="alert">Chưa cài email nhận thông báo đơn mới. Hệ thống đang gửi về địa chỉ mặc định {DEFAULT_ADMIN_EMAIL} cho tới khi anh chị thêm email ở ô bên dưới.</p>}
          <form method="post" action="/quan-tri/thong-bao"><input type="hidden" name="_csrf" value={staff.csrf} />
            <label>Các email (cách nhau bằng dấu phẩy hoặc xuống dòng)<textarea name="emails" rows={3}>{owner.emails.join(', ')}</textarea></label>
            <p class="muted">Email gửi cho khách: {owner.channels.email ? 'đang bật' : 'chưa bật (chưa cấu hình Cloudflare Email Sending)'}. Telegram cho quản trị: {owner.channels.telegram ? 'đang bật' : 'chưa bật'}.</p>
            <div class="right"><button class="btn primary">Lưu</button></div>
          </form>
        </section>
      )}
      </div>
    </AdminLayout>
  );
}
