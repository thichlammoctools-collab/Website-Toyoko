import { Pager, paginate, PER_PAGE } from './pager';
import type { ApplicationRow, ApplicationStatus } from '../data/dealer-review';
import type { GroupRow } from '../data/groups';
import { can, type Staff } from './auth';
import { AdminLayout, EmptyList, FindBox, FlashMsg, PageHead, fmtTime, type Flash } from './views';

const LABEL: Record<ApplicationStatus, string> = { new: 'Mới', contacted: 'Đã liên hệ', approved: 'Đã duyệt', rejected: 'Đã từ chối' };
const PILL: Record<ApplicationStatus, string> = { new: 'st st-cancelled', contacted: 'st st-confirmed', approved: 'st st-completed', rejected: 'st' };
export const APP_TABS = { moi: 'new', 'da-lien-he': 'contacted', 'da-duyet': 'approved', 'tu-choi': 'rejected' } as const;
export interface FailedForm { id: string; action: 'duyet' | 'tu-choi'; values: Record<string, unknown> }

export function DealerApplicationsPage({ staff, rows, groups, tab, q, page, flash, failed }: { page: number; staff: Staff; rows: ApplicationRow[]; groups: GroupRow[]; tab?: keyof typeof APP_TABS; q?: string; flash?: Flash; failed?: FailedForm }) {
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const canEdit = can(staff, 'customers.write');
  const canApprove = can(staff, 'dealers.approve');
  const needle = q?.toLocaleLowerCase('vi');
  const found = rows.filter((a) => !needle || [a.name, a.phone, a.company_name, a.email].some((x) => x?.toLocaleLowerCase('vi').includes(needle)));
  const shown = found.filter((a) => !tab || a.status === APP_TABS[tab]);
  const fresh = rows.filter((a) => a.status === 'new').length;
  const href = (t?: string) => { const u = new URLSearchParams({ ...(t ? { loc: t } : {}), ...(q ? { q } : {}) }).toString(); return `/quan-tri/dang-ky-dai-ly${u ? '?' + u : ''}`; };
  // Pop up đang lỗi phải hiện được: nhảy tới trang chứa hồ sơ đó.
  const at = failed ? shown.findIndex((a) => a.id === failed.id) : -1;
  const pg = paginate(shown, at >= 0 ? Math.floor(at / PER_PAGE) + 1 : page);
  const inDialog = at >= 0;

  const dialogs = (a: ApplicationRow) => {
    const openOk = failed?.id === a.id && failed.action === 'duyet'; const openNo = failed?.id === a.id && failed.action === 'tu-choi';
    // Form bị lỗi thì giữ nguyên những gì người dùng vừa gõ.
    const val = (k: string, fallback: string | null) => (openOk ? String(failed!.values[k] ?? '') : fallback ?? '');
    const who = a.company_name || a.name;
    return (
      <>
        <dialog id={`ok-${a.id}`} class="ad-dialog group-dialog" aria-label={`Duyệt đại lý ${who}`} open={openOk}>
          <div class="ad-dialog-head"><h2>Duyệt đại lý</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
          {openOk && <FlashMsg f={flash} />}
          <form method="post" action={`/quan-tri/dang-ky-dai-ly/${a.id}/duyet`} class="stack group-form">{csrf}
            <p class="muted">Tạo tài khoản đại lý từ đăng ký này. Đại lý đăng nhập bằng email bên dưới.</p>
            <div class="two">
              <label>Email đăng nhập *<input name="email" type="email" required maxlength={255} value={val('email', a.email)} placeholder="daily@congty.vn" autocomplete="off" /></label>
              <label>Nhóm khách<select name="group_id"><option value="">Chưa xếp nhóm</option>{groups.filter((g) => g.is_active).map((g) => <option value={g.id} selected={val('group_id', null) === g.id}>{g.name}</option>)}</select></label>
              <label>Tên công ty / cửa hàng<input name="company_name" maxlength={200} value={val('company_name', a.company_name)} /></label>
              <label>Mã số thuế<input name="tax_code" maxlength={20} value={val('tax_code', null)} placeholder="Không bắt buộc" /></label>
              <label>Người liên hệ<input name="contact_name" maxlength={120} value={val('contact_name', a.name)} /></label>
              <label>Điện thoại<input name="contact_phone" maxlength={20} value={val('contact_phone', a.phone)} /></label>
            </div>
            <label>Địa chỉ<input name="address" maxlength={300} value={val('address', a.province)} /></label>
            <div class="group-foot"><button type="button" class="btn" data-dialog-close>Huỷ</button><button class="btn primary">Duyệt đại lý</button></div>
          </form>
        </dialog>
        <dialog id={`no-${a.id}`} class="ad-dialog" aria-label={`Từ chối đăng ký ${who}`} open={openNo}>
          <div class="ad-dialog-head"><h2>Từ chối đăng ký</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
          {openNo && <FlashMsg f={flash} />}
          <form method="post" action={`/quan-tri/dang-ky-dai-ly/${a.id}/tu-choi`} class="stack group-form">{csrf}
            <p><strong>{who} · {a.phone}</strong></p>
            <label>Lý do từ chối *<textarea name="reason" rows={3} required minlength={3} maxlength={300} placeholder="Ví dụ: Khu vực đã có đại lý phụ trách">{openNo ? String(failed!.values.reason ?? '') : ''}</textarea></label>
            <p class="muted">Lý do chỉ lưu trong quản trị, không gửi cho người đăng ký.</p>
            <div class="group-foot"><button type="button" class="btn" data-dialog-close>Huỷ</button><button class="btn primary">Từ chối đăng ký</button></div>
          </form>
        </dialog>
      </>
    );
  };

  return (
    <AdminLayout title="Đăng ký đại lý" staff={staff} nav="dealer-apps">
      <PageHead title="Đăng ký đại lý" count={fresh ? `${fresh} đăng ký mới` : undefined} sub="Khách gửi từ trang Đại lý trên website. Liên hệ rồi duyệt thành đại lý hoặc từ chối." />
      {!inDialog && <FlashMsg f={flash} />}
      {rows.length === 0 ? <EmptyList title="Chưa có đăng ký nào" text="Khách gửi đăng ký từ trang Đại lý thì sẽ hiện ở đây." /> : (
        <>
          <section class="ad-card toolbar">
            <form class="ad-search" method="get">
              {tab && <input type="hidden" name="loc" value={tab} />}
              <FindBox q={q} placeholder="Tìm tên, số điện thoại, công ty" />
            </form>
            <div class="tabs">
              {(Object.keys(APP_TABS) as (keyof typeof APP_TABS)[]).map((t) => <a href={href(t)} class={tab === t ? 'on' : ''}>{LABEL[APP_TABS[t]]} <b>{found.filter((a) => a.status === APP_TABS[t]).length}</b></a>)}
              <a href={href()} class={tab ? '' : 'on'}>Tất cả <b>{found.length}</b></a>
            </div>
          </section>
          {shown.length === 0 && <EmptyList title="Không có đăng ký phù hợp" text={q ? 'Thử tên, số điện thoại hoặc công ty khác.' : 'Chưa có đăng ký nào ở mục này.'}><a class="btn" href="/quan-tri/dang-ky-dai-ly">Xem tất cả</a></EmptyList>}
          <div class="group-cards app-cards">
            {pg.rows.map((a) => {
              const open = a.status === 'new' || a.status === 'contacted';
              return (
                <section class="ad-card">
                  <div class="list-h"><h2>{a.company_name || a.name}</h2><span class={PILL[a.status]}>{LABEL[a.status]}</span></div>
                  <p class="muted">Gửi lúc {fmtTime(a.created_at)}</p>
                  <dl class="lines sum-rows">
                    <div><dt>Người liên hệ</dt><dd>{a.name}</dd></div>
                    <div><dt>Điện thoại</dt><dd><a href={`tel:${a.phone}`}>{a.phone}</a></dd></div>
                    <div><dt>Email</dt><dd>{a.email || 'Chưa có email'}</dd></div>
                    <div><dt>Tỉnh/thành</dt><dd>{a.province || 'Chưa ghi'}</dd></div>
                  </dl>
                  {a.note && <p class="app-note">{a.note}</p>}
                  {a.reject_reason && <p class="app-note">Lý do từ chối: {a.reject_reason}</p>}
                  {a.status === 'approved' && <div class="group-foot"><a class="btn" href={`/quan-tri/dai-ly?q=${encodeURIComponent(a.company_name || a.name)}`}>Xem ở Đại lý</a></div>}
                  {open && (canApprove || (canEdit && a.status === 'new')) && (
                    <div class="group-foot">
                      {canApprove && <button type="button" class="btn danger" data-dialog={`no-${a.id}`}>Từ chối</button>}
                      {canEdit && a.status === 'new' && <form method="post" action={`/quan-tri/dang-ky-dai-ly/${a.id}/da-lien-he`}>{csrf}<button class="btn">Đã liên hệ</button></form>}
                      {canApprove && <button type="button" class="btn primary" data-dialog={`ok-${a.id}`}>Duyệt đại lý</button>}
                    </div>
                  )}
                  {open && canApprove && dialogs(a)}
                </section>
              );
            })}
          </div>
          <Pager base="/quan-tri/dang-ky-dai-ly" q={q} extra={tab ? { loc: tab } : undefined} page={pg.page} pages={pg.pages} total={pg.total} />
        </>
      )}
    </AdminLayout>
  );
}
