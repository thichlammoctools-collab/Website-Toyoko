import { formatVnd } from '@toyoko/shared';
import type { ListFilter } from '../data/list-filter';
import type { PreorderRow, PreorderStatus, PreorderTab } from '../data/preorders';
import type { Staff } from './auth';
import { can } from './auth';
import { ExportLinks, FilterBar, filterText, isFiltered, urlOf } from './list-tools';
import { Pager } from './pager';
import { AdminLayout, EmptyList, FlashMsg, fmtTime, PageHead, type Flash } from './views';

export const PREORDER_LABEL: Record<PreorderStatus, string> = { new: 'Mới', contacted: 'Đã liên hệ', ordered: 'Đã lên đơn', closed: 'Đã đóng' };

export const PREORDER_TABS: Record<PreorderTab, string> = { open: 'Đang chờ', ordered: 'Đã lên đơn', closed: 'Đã đóng' };
const BASE = '/quan-tri/dat-truoc';
const NONE: Record<PreorderTab, [string, string]> = {
  open: ['Không có yêu cầu đặt trước nào đang chờ', 'Khách để lại số điện thoại ở sản phẩm hết hàng thì sẽ hiện ở đây.'],
  ordered: ['Chưa có yêu cầu nào đã lên đơn', 'Yêu cầu được bấm “Đã lên đơn” sẽ nằm ở đây.'],
  closed: ['Chưa có yêu cầu nào đã đóng', 'Yêu cầu khách không mua nữa sẽ nằm ở đây.'],
};

/** Yêu cầu đặt trước khách gửi từ trang sản phẩm. Chưa phải đơn hàng: gọi khách, chốt rồi mới tạo đơn. */
export function PreordersPage({ staff, tab, f, page, rows, counts, total, pages, flash }: { staff: Staff; tab: PreorderTab; f: ListFilter; page: number; rows: PreorderRow[]; counts: Record<PreorderTab, number>; total: number; pages: number; flash?: Flash }) {
  const write = can(staff, 'orders.write');
  const href = (o: Record<string, string | number | undefined>) => urlOf(BASE, { tab, ...f, ...o });
  const card = (r: PreorderRow) => (
    <section class="ad-card">
      <div class="list-h"><h2>{r.name}</h2><span class={`st ${r.status === 'new' ? 'st-pending_confirm' : r.status === 'contacted' ? 'st-confirmed' : r.status === 'ordered' ? 'st-completed' : 'st-cancelled'}`}>{PREORDER_LABEL[r.status]}</span></div>
      <dl class="lines">
        <div><dt>Số điện thoại</dt><dd><a href={`tel:${r.phone}`}>{r.phone}</a></dd></div>
        <div><dt>Sản phẩm</dt><dd>{r.product_name}<small class="muted"> Mã {r.sku} · Số lượng {r.quantity}</small></dd></div>
        <div><dt>Tiền sản phẩm</dt><dd>{formatVnd(r.unit_price * r.quantity)}<small class="muted"> Đơn giá {formatVnd(r.unit_price)}</small></dd></div>
        {r.note && <div><dt>Ghi chú</dt><dd>{r.note}</dd></div>}
      </dl>
      <p class="muted">Gửi lúc {fmtTime(r.created_at)}{r.handled_by_name ? ` · ${r.handled_by_name} cập nhật ${fmtTime(r.updated_at)}` : ''}</p>
      {write && (r.status === 'new' || r.status === 'contacted') && (
        <form method="post" action={`/quan-tri/dat-truoc/${r.id}`} class="stack">
          <input type="hidden" name="_csrf" value={staff.csrf} />
          <label>Ghi chú<input name="note" maxlength={500} placeholder="Ví dụ: khách hẹn gọi lại chiều mai" autocomplete="off" /></label>
          <p class="right">
            <button class="btn danger" name="to" value="closed">Đóng yêu cầu</button>
            <button class="btn" name="to" value="ordered">Đã lên đơn</button>
            {r.status === 'new' && <button class="btn primary" name="to" value="contacted">Đã liên hệ</button>}
          </p>
        </form>
      )}
    </section>
  );
  return (
    <AdminLayout title="Đặt trước" staff={staff} nav="preorders">
      <PageHead title="Yêu cầu đặt trước" count={isFiltered(f) ? `${total} yêu cầu khớp bộ lọc` : `${counts.open} đang chờ`} sub="Khách để lại số điện thoại ở sản phẩm đang hết hàng. Yêu cầu chưa giữ hàng và chưa phải đơn hàng.">
        {can(staff, 'exports.write') && total > 0 && <ExportLinks base={BASE} params={{ tab, ...f }} />}
        {write && <a class="btn primary" href="/quan-tri/don-hang/tao?loai=le">+ Tạo đơn lẻ</a>}
      </PageHead>
      <FlashMsg f={flash} />
      <FilterBar base={BASE} f={f} placeholder="Tên khách, số điện thoại, sản phẩm, mã hàng" hidden={{ tab }} dateLabel="Ngày gửi">
        <nav class="tabs" aria-label="Trạng thái đặt trước">{(Object.keys(PREORDER_TABS) as PreorderTab[]).map((k) => <a href={href({ tab: k, page: 1 })} class={k === tab ? 'on' : ''} aria-current={k === tab ? 'page' : undefined}>{PREORDER_TABS[k]} <b>{counts[k]}</b></a>)}</nav>
      </FilterBar>
      {total === 0 && (isFiltered(f) ? <EmptyList title="Không tìm thấy yêu cầu nào" text={`Không có yêu cầu nào ở mục ${PREORDER_TABS[tab]} khớp ${filterText(f)}.`}><a class="btn" href={urlOf(BASE, { tab })}>Xoá bộ lọc</a></EmptyList> : <EmptyList title={NONE[tab][0]} text={NONE[tab][1]} />)}
      {rows.length > 0 && <div class="card-grid">{rows.map(card)}</div>}
      <Pager page={page} pages={pages} total={total} href={(n) => href({ page: n })} />
    </AdminLayout>
  );
}
