/** Duyệt đăng ký đại lý. */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../env';
import type { Flash } from './views';
import { APP_TABS, DealerApplicationsPage, type FailedForm } from './dealer-app-views';
import { flashOf, pageNo, qOf } from './request';
import { approveApplication, listApplications, markContacted, rejectApplication } from '../data/dealer-review';
import { listGroups } from '../data/groups';
import { requireStaff } from './auth';
import { ApiError } from '../lib/errors';

export const dealerApplications = new Hono<AppEnv>();

const applicationsPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 404 | 409 | 422 = 200, failed?: FailedForm) => {
  const loc = c.req.query('loc');
  const [rows, groups] = await Promise.all([listApplications(c.env.DB), listGroups(c.env.DB)]);
  return c.html(<DealerApplicationsPage page={pageNo(c)} staff={c.get('staff')} rows={rows} groups={groups} tab={loc && loc in APP_TABS ? (loc as keyof typeof APP_TABS) : undefined} q={qOf(c)} flash={flash} failed={failed} />, status);
};
dealerApplications.get('/dang-ky-dai-ly', requireStaff('customers.read'), (c) => applicationsPage(c, flashOf(c)));
const applicationAction = (action: 'duyet' | 'tu-choi' | 'da-lien-he', ok: string) =>
  // "Đã liên hệ" chỉ là ghi chú theo dõi; duyệt và từ chối mới cần quyền duyệt.
  dealerApplications.post(`/dang-ky-dai-ly/:id/${action}`, requireStaff(action === 'da-lien-he' ? 'customers.write' : 'dealers.approve'), async (c) => {
    const f = await c.req.parseBody(); const id = c.req.param('id')!; const actor = c.get('staff').id;
    try {
      if (action === 'duyet') await approveApplication(c.env.DB, actor, id, f);
      else if (action === 'tu-choi') await rejectApplication(c.env.DB, actor, id, f.reason);
      else await markContacted(c.env.DB, actor, id);
      return c.redirect(`/quan-tri/dang-ky-dai-ly?ok=${encodeURIComponent(ok)}`, 303);
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      return applicationsPage(c, { err: e.message }, e.status === 409 ? 409 : e.status === 404 ? 404 : 422, action === 'da-lien-he' ? undefined : { id, action, values: f });
    }
  });
applicationAction('duyet', 'Đã duyệt và tạo đại lý');
applicationAction('tu-choi', 'Đã từ chối đăng ký');
applicationAction('da-lien-he', 'Đã đánh dấu đã liên hệ');
