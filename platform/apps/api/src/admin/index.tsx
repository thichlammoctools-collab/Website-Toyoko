import { Hono } from 'hono';
import { LOGO_192, LOGO_512 } from '../web/brand';
import type { Context } from 'hono';
import type { AppEnv } from '../env';
import { ApiError, errorResponse, isPageFault, logFault } from '../lib/errors';
import { APPLICATION_HANDLE, isCourier, PAY_RECORD } from './permissions';
import { can, requireStaff, loadStaff } from './auth';
import { filterText, sendList, urlOf } from './list-tools';
import { AuditPage, auditSheet } from './audit-views';
import { AUDIT_TYPES, listAudit } from '../data/audit-log';
import { shopConfig } from './shop-config';
import { storefrontConfig } from './storefront-config';
import { salesAssign } from './sales-assign';
import { bonusRoutes } from './bonus';
import { sendBonusPushes } from '../data/bonus-push';
import { getNotifyEmails, mailHealth, listNotifications, mailFilterOf, resendNotification, setNotifyEmails } from '../data/notifications';
import { adminEmails, emailEnabled, telegramEnabled } from '../lib/notify';
import { type Flash, MessagePage } from './views';
import { NotifyPage, NotifyPanel, type NotifyTab } from './notify-views';
import { markFeedRead, staffFeed } from '../data/staff-feed';
import { promo } from './promo';
import { flashOf, OWNER, pageNo, qOf } from './request';
import { loginRoutes } from './login';
import { dashboard } from './dashboard';
import { orders } from './orders';
import { deliveries } from './deliveries';
import { refundRoutes } from './refunds';
import { staffRoutes } from './staff';
import { products } from './products';
import { stock } from './stock';
import { customers } from './customers';
import { dealers } from './dealers';
import { dealerApplications } from './dealer-applications';
import { groups } from './groups';
import { debts } from './debts';
import { warranty } from './warranty';
import { reports } from './reports';
import { preorders } from './preorders';
import { posts } from './posts';

export const admin = new Hono<AppEnv>();

admin.use('*', async (c, next) => {
  await next();
  // Trang quản trị không được lưu đệm; riêng ảnh nhân viên tự đặt "private" để khỏi tải lại ở mỗi trang.
  if (!(c.req.path.startsWith('/quan-tri/anh-nhan-vien/') && c.res.status === 200)) c.header('Cache-Control', 'no-store');
  c.header('X-Robots-Tag', 'noindex, nofollow');
});
// Tiền vừa ghi nhận, huỷ hoặc hoàn: báo ngay cho sale phụ trách. Cron mỗi phút gửi nốt nếu lần này không chạy được.
admin.use('*', async (c, next) => {
  await next();
  if (c.req.method === 'POST' && c.res.status === 303 && /\/(thanh-toan|da-nhan-tien|hoan-xong|da-giao|da-dong-goi|huy|hoan-hang)(\/|$)/.test(c.req.path)) c.executionCtx.waitUntil(sendBonusPushes(c.env).catch((e) => console.error('sale push failed', e)));
});
admin.get('/manifest.webmanifest', (c) => c.json({
  id: '/quan-tri/', name: 'Toyoko Quản lý', short_name: 'Quản lý', start_url: '/quan-tri/tong-quan', scope: '/quan-tri/', display: 'standalone', background_color: '#ffffff', theme_color: '#d70000', lang: 'vi',
  icons: [{ src: LOGO_192, sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: LOGO_512, sizes: '512x512', type: 'image/png', purpose: 'any' }],
}, 200, { 'Content-Type': 'application/manifest+json' }));
admin.get('/', (c) => c.redirect('/quan-tri/tong-quan', 302));

// Mỗi mảng công việc có tệp riêng: <mảng>.tsx là đường dẫn và thao tác, <mảng>-views.tsx là giao diện.
admin.route('/', loginRoutes);
admin.route('/', dashboard);
admin.route('/', orders);
admin.route('/', deliveries);
admin.route('/', refundRoutes);
admin.route('/', staffRoutes);
admin.route('/', products);
admin.route('/', stock);
admin.route('/phan-cong-sale', salesAssign);
admin.route('/', bonusRoutes);
admin.route('/', promo);
admin.route('/', shopConfig);
admin.route('/', storefrontConfig);
admin.route('/', customers);
admin.route('/', dealers);
admin.route('/', dealerApplications);
admin.route('/', groups);
admin.route('/', debts);
admin.route('/', warranty);
admin.route('/', reports);
admin.route('/', preorders);
admin.route('/', posts);

// ── Nhật ký và thông báo ──
const auditFilter = (c: Context<AppEnv>) => {
  const one = (k: string) => c.req.query(k)?.trim() || undefined;
  return { q: qOf(c), staff: one('staff'), type: one('type'), from: one('from'), to: one('to') };
};
admin.get('/nhat-ky/xuat', requireStaff('audit.read'), requireStaff('exports.write'), (c) => sendList(c, async () => {
  const f = auditFilter(c); const { rows, names, people } = await listAudit(c.env.DB, { ...f, page: 1 }, true);
  const who = people.find((p) => p.id === f.staff)?.name; const type = AUDIT_TYPES.find((t) => t.key === f.type)?.label;
  return { key: 'nhat-ky', title: 'Nhật ký thao tác', filter: [filterText(f), who && `người làm ${who}`, type && `loại ${type}`].filter(Boolean).join(', '), back: urlOf('/quan-tri/nhat-ky', f), excel: urlOf('/quan-tri/nhat-ky/xuat', { ...f, dang: 'excel' }), sheet: auditSheet(rows, names) };
}));
admin.get('/nhat-ky', requireStaff('audit.read'), async (c) => {
  const f = { ...auditFilter(c), page: pageNo(c) };
  return c.html(<AuditPage staff={c.get('staff')} {...(await listAudit(c.env.DB, f))} f={f} />);
});

/** Chuông chỉ báo việc người này làm được, không báo việc họ chỉ được xem. */
const feedFor = (c: Context<AppEnv>) => {
  const s = c.get('staff');
  return staffFeed(c.env.DB, { pay: can(s, PAY_RECORD), confirm: can(s, 'orders.write'), pack: can(s, 'shipments.write'), deliver: isCourier(s), warranty: can(s, 'warranty.write'), refunds: can(s, 'refunds.write'), applications: can(s, APPLICATION_HANDLE), bonus: !!s.bonus, mail: can(s, OWNER) }, s.id);
};
/** Ai cũng xem được việc mới thuộc phần mình; phần email chỉ chủ cửa hàng. */
const notifyPage = async (c: Context<AppEnv>, tab: NotifyTab, flash?: Flash, status: 200 | 422 = 200) => {
  const owner = can(c.get('staff'), OWNER)
    ? { emails: await getNotifyEmails(c.env.DB), mails: await listNotifications(c.env.DB, { q: qOf(c), loc: mailFilterOf(c.req.query('loc')), page: pageNo(c) }), health: await mailHealth(c.env.DB), channels: { email: emailEnabled(c.env), telegram: telegramEnabled(c.env) }, envRecipient: adminEmails(c.env).length > 0 }
    : undefined;
  return c.html(<NotifyPage staff={c.get('staff')} tab={owner ? tab : 'moi'} feed={await feedFor(c)} owner={owner} flash={flash} />, status);
};
admin.get('/thong-bao', requireStaff(), (c) => { const t = c.req.query('tab'); return notifyPage(c, t === 'email' || t === 'cai-dat' ? t : 'moi', flashOf(c)); });
admin.get('/thong-bao/moi', requireStaff(), async (c) => c.html(<NotifyPanel staff={c.get('staff')} feed={await feedFor(c)} />));
admin.post('/thong-bao/da-doc', requireStaff(), async (c) => { await markFeedRead(c.env.DB, c.get('staff').id); return c.redirect('/quan-tri/thong-bao', 303); });
admin.post('/thong-bao', requireStaff(OWNER), async (c) => {
  try { await setNotifyEmails(c.env.DB, c.get('staff').id, String((await c.req.parseBody()).emails ?? '')); return c.redirect(`/quan-tri/thong-bao?tab=cai-dat&ok=${encodeURIComponent('Đã lưu email nhận thông báo')}`, 303); }
  catch (e) { if (e instanceof ApiError) return notifyPage(c, 'cai-dat', { err: e.message }, 422); throw e; }
});
admin.post('/thong-bao/gui-lai/:id', requireStaff(OWNER), async (c) => {
  const loc = mailFilterOf(c.req.query('loc'));
  const back = `/quan-tri/thong-bao?tab=email${loc ? `&loc=${loc}` : ''}`;
  try { await resendNotification(c.env.DB, c.get('staff').id, c.req.param('id')); return c.redirect(`${back}&ok=${encodeURIComponent('Đã xếp thư vào hàng gửi lại, kết quả có trong khoảng một phút')}`, 303); }
  catch (e) { if (e instanceof ApiError) return c.redirect(`${back}&err=${encodeURIComponent(e.message)}`, 303); throw e; }
});

// ── Lỗi và đường dẫn lạ: hiện trang có menu thay vì chữ trơn hoặc JSON ──
admin.all('*', async (c) => c.html(<MessagePage staff={(await loadStaff(c)) ?? undefined} title="Không tìm thấy trang" message="Đường dẫn không đúng hoặc nội dung đã bị xoá." />, 404));
admin.onError(async (e, c) => {
  if (isPageFault(e, c)) {
    const code = logFault(e);
    const url = new URL(c.req.url);
    const staff = (await loadStaff(c).catch(() => null)) ?? undefined;
    return c.html(<MessagePage staff={staff} title="Trang đang gặp sự cố" message="Lỗi từ phía hệ thống, không phải do thao tác của anh chị. Vui lòng thử lại sau giây lát." fault={{ code, retry: url.pathname + url.search }} />, 500);
  }
  if (!(e instanceof ApiError)) return errorResponse(e, c);
  return c.html(<MessagePage staff={(await loadStaff(c)) ?? undefined} title="Không thực hiện được" message={e.message} />, e.status);
});
