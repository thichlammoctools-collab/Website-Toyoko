import { formatVnd } from '@toyoko/shared';
import type { DealerRow } from '../data/dealer-stats';
import { needsSale, type RetailSale, type SaleLoad, type SaleOption } from '../data/sales-assign';
import { avatarUrl } from '../data/staff-avatar';
import { can, type Staff } from './auth';
import { paginate, Pager } from './pager';
import { AdminLayout, EmptyList, FindBox, FlashMsg, fmtDay, Initial, PageHead, type Flash } from './views';

export interface AssignQuery { q?: string; sale?: string; page: number }
const PATH = '/quan-tri/phan-cong-sale';

/** Ảnh hoặc chữ cái đầu của sale. */
export const SaleFace = ({ name, avatar }: { name: string; avatar: string | null }) => (avatar ? <img class="ini" src={avatarUrl(avatar)} alt="" width="36" height="36" /> : <Initial name={name} />);
/** Tên sale phụ trách ở trang khác; tài khoản đã khoá thì nhắc chọn người khác. */
export const SaleName = ({ r }: { r: Pick<DealerRow, 'sales_staff_id' | 'sales_name' | 'sales_avatar' | 'sales_active'> }) => (r.sales_staff_id
  ? <span class="sale-tag"><SaleFace name={r.sales_name!} avatar={r.sales_avatar} /><span>{r.sales_name}{!r.sales_active && <small class="warn">Đã khoá tài khoản</small>}</span></span>
  : <span class="st st-pending_payment">Chưa có sale</span>);

const Options = ({ options, value, gone }: { options: SaleOption[]; value?: string | null; gone?: string | null }) => (
  <>
    <option value="">Chưa có sale</option>
    {value && gone && !options.some((o) => o.id === value) && <option value={value} selected disabled>{gone} (không còn nhận việc)</option>}
    {options.map((o) => <option value={o.id} selected={o.id === value}>{o.name}</option>)}
  </>
);

export function SalesAssignPage({ staff, rows, total, waiting, debts, loads, options, retail, revenue, f, flash }: {
  staff: Staff; rows: DealerRow[]; total: number; waiting: number; debts?: { id: string; owed: number; overdue: number }[]; loads: SaleLoad[]; options: SaleOption[]; retail: RetailSale | null; revenue?: number; f: AssignQuery; flash?: Flash;
}) {
  const canEdit = can(staff, 'sales.assign');
  const pg = paginate(rows, f.page);
  const href = (sale?: string) => { const u = new URLSearchParams({ ...(sale ? { sale } : {}), ...(f.q ? { q: f.q } : {}) }).toString(); return PATH + (u ? `?${u}` : ''); };
  const back = new URLSearchParams({ ...(f.sale ? { sale: f.sale } : {}), ...(f.q ? { q: f.q } : {}), ...(pg.page > 1 ? { page: String(pg.page) } : {}) }).toString();
  const hidden = <><input type="hidden" name="_csrf" value={staff.csrf} /><input type="hidden" name="ve" value={back} /></>;
  const owes = new Map(debts?.map((d) => [d.id, d]));
  const care = new Map(loads.map((l) => [l.id, l.dealers]));
  return (
    <AdminLayout title="Phân công sale" staff={staff} nav="sales">
      <link rel="stylesheet" href="/assets/admin-sales.css?v=1" />
      {canEdit && <script src="/assets/admin-sales.js?v=1" defer></script>}
      <PageHead title="Phân công sale" count={waiting ? `${waiting} đại lý chưa có sale` : undefined} sub="Mỗi đại lý có một sale chăm sóc. Kênh bán lẻ có một sale phụ trách chung cho mọi khách lẻ." />
      <FlashMsg f={flash} />
      <section class="ad-card sa-retail">
        <div><h2>Kênh bán lẻ</h2><p class="muted">Toàn bộ khách lẻ và đơn lẻ</p></div>
        <div class="who-ava">{retail ? <><SaleFace name={retail.name} avatar={retail.avatar_key} /><span><strong>{retail.name}</strong><small class={retail.is_active ? 'muted' : 'warn'}>{retail.is_active ? `Phụ trách từ ${fmtDay(retail.since)}` : 'Đã khoá tài khoản, hãy chọn người khác'}</small></span></> : <span class="st st-pending_payment">Chưa có sale</span>}</div>
        {revenue !== undefined && <div class="sa-rev"><strong>{formatVnd(revenue)}</strong><small class="muted">Doanh thu thuần bán lẻ 30 ngày</small></div>}
        {canEdit && <button type="button" class="btn" data-dialog="retail-sale">{retail ? 'Đổi sale' : 'Chọn sale'}</button>}
      </section>
      {canEdit && (
        <dialog id="retail-sale" class="ad-dialog" aria-labelledby="retail-sale-title">
          <div class="ad-dialog-head"><h2 id="retail-sale-title">Đổi sale kênh bán lẻ</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
          <form method="post" action={`${PATH}/ban-le`} class="sa-pick">{hidden}
            {options.map((o) => {
              const n = care.get(o.id) ?? 0;
              return (
                <label><input type="radio" name="staff" value={o.id} checked={o.id === retail?.id} required /><SaleFace name={o.name} avatar={o.avatar_key} />
                  <span><strong>{o.name}</strong><small class="muted">{[o.role_name, o.id === retail?.id && 'đang phụ trách kênh bán lẻ', n > 0 && `đang chăm sóc ${n} đại lý`].filter(Boolean).join(' · ')}</small></span></label>
              );
            })}
            {retail && <label><input type="radio" name="staff" value="" /><span><strong>Để trống</strong><small class="muted">Kênh bán lẻ chưa có sale phụ trách</small></span></label>}
            <p class="muted">Người được chọn phụ trách mọi khách lẻ và đơn lẻ từ lúc lưu. Đại lý đang chăm sóc giữ nguyên.</p>
            <div class="ad-dialog-foot"><button type="button" class="btn" data-dialog-close>Huỷ</button><button class="btn primary">Lưu</button></div>
          </form>
        </dialog>
      )}
      {total > 0 && (loads.length > 0 || waiting > 0) && (
        <div class="sa-loads">
          {loads.map((l) => (
            <a class={f.sale === l.id ? 'on' : ''} href={href(f.sale === l.id ? undefined : l.id)} aria-current={f.sale === l.id ? 'true' : undefined}>
              <SaleFace name={l.name} avatar={l.avatar_key} />
              <span><b>{l.name} <i>{l.dealers} đại lý</i></b><small class="muted">Doanh số 12 tháng {formatVnd(l.sales)}</small>{l.overdue > 0 && <small class="err">Nợ quá hạn {formatVnd(l.overdue)}</small>}{!l.active && <small class="warn">Đã khoá tài khoản</small>}</span>
            </a>
          ))}
          {waiting > 0 && <a class={f.sale === 'none' ? 'wait on' : 'wait'} href={href(f.sale === 'none' ? undefined : 'none')} aria-current={f.sale === 'none' ? 'true' : undefined}><span class="ini" aria-hidden="true">?</span><span><b>Chưa có sale <i>{waiting} đại lý</i></b><small>Cần chọn sale chăm sóc</small></span></a>}
        </div>
      )}
      {total === 0 ? <EmptyList title="Chưa có đại lý" text="Có đại lý rồi thì phân công sale tại đây." /> : (
        <div class="sa-box">
          <div class="sa-bar">
            <div class="tabs"><a href={href()} class={f.sale ? '' : 'on'}>Tất cả <b>{total}</b></a><a href={href('none')} class={f.sale === 'none' ? 'on' : ''}>Chưa có sale <b>{waiting}</b></a></div>
            <form method="get" action={PATH} data-autosubmit>
              <div class="filters"><select name="sale" aria-label="Sale" class={f.sale ? 'on' : ''}><option value="">Sale: tất cả</option><option value="none" selected={f.sale === 'none'}>Chưa có sale</option>{loads.map((l) => <option value={l.id} selected={f.sale === l.id}>{l.name}</option>)}</select></div>
              <div class="ad-search"><FindBox q={f.q} placeholder="Tìm tên, SĐT, email, MST" /></div>
            </form>
          </div>
          {canEdit && rows.length > 0 && (
            <form method="post" action={PATH} id="sa-many" class="sa-many">{hidden}
              <p><strong data-picked>Đã chọn đại lý</strong><button type="reset" class="lnk">Bỏ chọn</button></p>
              <div><label for="sa-to">Giao cho</label><select id="sa-to" name="staff" required><option value="">Chọn sale</option>{options.map((o) => <option value={o.id}>{o.name} · {o.role_name}</option>)}</select><button class="btn primary">Gán</button></div>
            </form>
          )}
          {rows.length === 0 ? <div class="empty"><p>Không tìm thấy đại lý phù hợp.</p><a class="btn" href={PATH}>Xoá tìm và lọc</a></div> : (
            <div class={`sa-rows${canEdit ? ' edit' : ''}${debts ? '' : ' no-debt'}`}>
              <div class="sa-row sa-head">{canEdit && <label class="sa-ck js-only"><input type="checkbox" data-all form="sa-none" aria-label="Chọn tất cả đại lý ở trang này" /></label>}<span>Đại lý</span><span>Nhóm giá</span><span>Doanh số 12 tháng</span>{debts && <span class="num">Còn nợ</span>}<span>Sale phụ trách</span></div>
              {pg.rows.map((r) => {
                const title = r.company_name || r.name || r.email; const debt = owes.get(r.id);
                return (
                  <article class="sa-row">
                    {canEdit && <label class="sa-ck"><input type="checkbox" name="id" value={r.id} form="sa-many" aria-label={`Chọn ${title}`} /></label>}
                    <div class="who-ava"><Initial name={title} /><span><a href={`/quan-tri/dai-ly/${r.id}`}>{title}</a>{title !== r.email && <span class="muted c-mail">{r.email}</span>}</span></div>
                    <div class="sa-group"><span class={r.group_name ? 'st st-confirmed' : 'st st-pending_payment'}>{r.group_name ?? 'Chưa có nhóm'}</span></div>
                    <div class="sa-sum"><strong class={r.sales ? undefined : 'muted'}>{formatVnd(r.sales)}</strong><small class="muted">{r.all_orders === 0 ? 'Chưa có đơn' : `${r.orders} đơn`}</small></div>
                    {debts && <div class="sa-debt">{debt ? <><strong><span class="m-lab">Nợ </span>{formatVnd(debt.owed)}</strong>{debt.overdue > 0 && <small class="err">Quá hạn {formatVnd(debt.overdue)}</small>}</> : <span class="muted">Không nợ</span>}</div>}
                    {canEdit ? (
                      <form method="post" action={PATH} data-autosubmit class={needsSale(r) ? 'sa-one wait' : 'sa-one'}>{hidden}<input type="hidden" name="id" value={r.id} />
                        <span class="m-lab">Sale phụ trách</span>
                        <span class="sa-sel">{r.sales_staff_id && <SaleFace name={r.sales_name!} avatar={r.sales_avatar} />}<select name="staff" aria-label={`Sale phụ trách ${title}`}><Options options={options} value={r.sales_staff_id} gone={r.sales_name} /></select></span>
                        <noscript><button class="btn sm">Lưu</button></noscript>
                      </form>
                    ) : <div class="sa-one"><span class="m-lab">Sale phụ trách</span><SaleName r={r} /></div>}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
      <Pager base={PATH} q={f.q} extra={f.sale ? { sale: f.sale } : {}} page={pg.page} pages={pg.pages} total={pg.total} />
      {canEdit && total > 0 && <p class="muted sa-tip">Đổi sale ngay trên từng dòng, hoặc tích nhiều đại lý để giao một lần. Mỗi lần đổi được ghi vào nhật ký.</p>}
    </AdminLayout>
  );
}
