import type { GroupRow } from '../data/groups';
import { can, type Staff } from './auth';
import { AdminLayout, EmptyList, FindBox, type Flash, FlashMsg, PageHead } from './views';
import { Pager, paginate } from './pager';
import { finder } from '../lib/find-text';
import { formatVnd } from '@toyoko/shared';

const groupDebt = (g: GroupRow) => (g.debt_days ? `${g.debt_days} ngày, ${g.debt_mode === 'monthly' ? 'chốt cuối tháng' : 'theo từng đơn'}` : 'Không ghi nợ');

export function GroupsPage({ staff, rows, flash, q, state, form, editId, page = 1 }: { staff: Staff; rows: GroupRow[]; flash?: Flash; q?: string; state?: 'on' | 'off'; form?: Record<string, unknown>; editId?: string; page?: number }) {
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const canEdit = can(staff, 'groups.write');
  const match = finder(q);
  const found = rows.filter((g) => match(g.name, g.note));
  const on = found.filter((g) => g.is_active).length;
  const { rows: shown, ...pg } = paginate(found.filter((g) => !state || !!g.is_active === (state === 'on')), page, 12);
  const href = (s?: 'on' | 'off') => { const u = new URLSearchParams({ ...(s ? { loc: s === 'on' ? 'hoat-dong' : 'da-tat' } : {}), ...(q ? { q } : {}) }).toString(); return `/quan-tri/nhom-khach${u ? '?' + u : ''}`; };
  const newOpen = !!form && !editId;
  // Lỗi hiện trong pop up đang mở; nhóm đang sửa không còn trên trang thì hiện đầu trang.
  const inDialog = newOpen || shown.some((g) => g.id === editId);

  const dialog = (id: string, heading: string, open: boolean, g?: GroupRow) => {
    // Form bị lỗi thì giữ nguyên những gì người dùng vừa gõ.
    const val = (k: keyof GroupRow & string) => (open && form ? String(form[k] ?? '') : g?.[k] == null ? '' : String(g[k]));
    const active = open && form ? !!form.is_active : g ? !!g.is_active : true;
    return (
      <dialog id={id} class="ad-dialog group-dialog" aria-label={heading} open={open}>
        <div class="ad-dialog-head"><h2>{heading}</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
        {open && <FlashMsg f={flash} />}
        <form method="post" action={g ? `/quan-tri/nhom-khach/${g.id}` : '/quan-tri/nhom-khach'} class="stack group-form">{csrf}
          <h3>Thông tin nhóm</h3>
          <div class="two">
            <label>Tên nhóm *<input name="name" value={val('name')} required minlength={2} maxlength={60} placeholder="Ví dụ: Đại lý cấp 1" autocomplete="off" /></label>
            <label>Chiết khấu trên giá đang áp dụng (%)<input name="discount_percent" type="number" min="0" max="50" value={val('discount_percent')} placeholder="0" /></label>
          </div>
          <h3>Công nợ</h3>
          <div class="two">
            <label>Số ngày công nợ (0 = không ghi nợ)<input name="debt_days" type="number" min="0" max="365" value={val('debt_days')} placeholder="0" /></label>
            <label>Cách tính hạn trả<select name="debt_mode"><option value="per_order" selected={val('debt_mode') !== 'monthly'}>Theo từng đơn</option><option value="monthly" selected={val('debt_mode') === 'monthly'}>Theo tháng (chốt cuối tháng)</option></select></label>
          </div>
          <p class="muted">Theo từng đơn: hạn trả = ngày giao + số ngày. Theo tháng: hạn trả = ngày chốt + số ngày.</p>
          <label>Hạn mức công nợ (đ, 0 = không giới hạn)<input name="credit_limit" data-money inputmode="numeric" value={val('credit_limit')} placeholder="0" /></label>
          <h3>Ưu đãi và xếp hạng</h3>
          <div class="two">
            <label>Miễn phí ship từ (đ)<input name="free_ship_threshold" data-money inputmode="numeric" value={val('free_ship_threshold')} placeholder="Để trống = theo cài đặt chung" /></label>
            <label>Doanh số 12 tháng để đạt hạng (đ)<input name="rank_min_sales" data-money inputmode="numeric" value={val('rank_min_sales')} placeholder="Để trống = không xét hạng" /></label>
          </div>
          <label>Ghi chú<input name="note" value={val('note')} maxlength={300} placeholder="Không bắt buộc" /></label>
          <label class="radio"><input type="checkbox" name="is_active" checked={active} /> Đang hoạt động</label>
          <div class="group-foot"><button type="button" class="btn" data-dialog-close>Huỷ</button><button class="btn primary">{g ? 'Lưu nhóm' : 'Tạo nhóm'}</button></div>
        </form>
      </dialog>
    );
  };

  return (
    <AdminLayout title="Nhóm khách" staff={staff} nav="groups">
      <PageHead title="Nhóm khách hàng" count={`${rows.length} nhóm`} back={{ path: '/quan-tri/dai-ly', title: 'Đại lý' }}
        sub="Chiết khấu, công nợ và ưu đãi dùng chung cho các đại lý trong cùng nhóm. Điều khoản được chốt vào từng đơn lúc đặt hàng.">
        {canEdit && <button type="button" class="btn primary" data-dialog="group-new">+ Tạo nhóm</button>}
      </PageHead>
      {!inDialog && <FlashMsg f={flash} />}
      {canEdit && dialog('group-new', 'Tạo nhóm mới', newOpen)}
      {rows.length === 0 ? (
        <EmptyList title="Chưa có nhóm nào" text="Tạo nhóm để áp chiết khấu và công nợ cho đại lý.">{canEdit && <button type="button" class="btn primary" data-dialog="group-new">+ Tạo nhóm</button>}</EmptyList>
      ) : (
        <>
          <section class="ad-card toolbar">
            <form class="ad-search" method="get">
              {state && <input type="hidden" name="loc" value={state === 'on' ? 'hoat-dong' : 'da-tat'} />}
              <FindBox q={q} placeholder="Tên nhóm hoặc ghi chú" />
            </form>
            <div class="tabs">
              <a href={href()} class={state ? '' : 'on'}>Tất cả <b>{found.length}</b></a>
              <a href={href('on')} class={state === 'on' ? 'on' : ''}>Đang hoạt động <b>{on}</b></a>
              <a href={href('off')} class={state === 'off' ? 'on' : ''}>Đã tắt <b>{found.length - on}</b></a>
            </div>
          </section>
          {shown.length === 0 && (
            <EmptyList title="Không có nhóm phù hợp" text={q ? 'Thử tên khác hoặc bỏ bộ lọc.' : 'Chưa có nhóm nào ở mục này.'}><a class="btn" href="/quan-tri/nhom-khach">Xem tất cả</a></EmptyList>
          )}
          <div class="group-cards">
            {shown.map((g) => (
              <section class="ad-card">
                <div class="list-h"><h2>{g.name}</h2><span class={g.is_active ? 'st st-completed' : 'st'}>{g.is_active ? 'Đang hoạt động' : 'Đã tắt'}</span></div>
                <p class="muted">{g.members} đại lý trong nhóm{g.note ? ` · ${g.note}` : ''}</p>
                <dl class="lines sum-rows">
                  <div><dt>Chiết khấu</dt><dd>{g.discount_percent}%</dd></div>
                  <div><dt>Công nợ</dt><dd>{groupDebt(g)}</dd></div>
                  <div><dt>Hạn mức nợ</dt><dd>{g.credit_limit ? formatVnd(g.credit_limit) : 'Không giới hạn'}</dd></div>
                  <div><dt>Miễn phí ship từ</dt><dd>{g.free_ship_threshold != null ? formatVnd(g.free_ship_threshold) : 'Theo cài đặt chung'}</dd></div>
                  <div><dt>Doanh số xét hạng</dt><dd>{g.rank_min_sales != null ? formatVnd(g.rank_min_sales) : 'Không xét hạng'}</dd></div>
                </dl>
                {canEdit && <div class="group-foot">
                  {g.members === 0 && <form method="post" action={`/quan-tri/nhom-khach/${g.id}/xoa`} data-confirm={`Xoá nhóm "${g.name}"? Hành động này không hoàn tác được.`}>{csrf}<button class="btn danger" aria-label={`Xoá nhóm ${g.name}`}>Xoá</button></form>}
                  <button type="button" class="btn" data-dialog={`group-${g.id}`} aria-label={`Sửa nhóm ${g.name}`}>Sửa nhóm</button></div>}
                {canEdit && dialog(`group-${g.id}`, 'Sửa nhóm', editId === g.id, g)}
              </section>
            ))}
          </div>
          <Pager base="/quan-tri/nhom-khach" {...pg} q={q} extra={state ? { loc: state === 'on' ? 'hoat-dong' : 'da-tat' } : undefined} />
        </>
      )}
    </AdminLayout>
  );
}
