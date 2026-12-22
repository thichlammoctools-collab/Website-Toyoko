import { formatVnd } from '@toyoko/shared';
import type { PreorderRow, PreorderStatus } from '../data/preorders';
import type { Staff } from './auth';
import { can } from './auth';
import { Pager, paginate } from './pager';
import { AdminLayout, EmptyList, FlashMsg, fmtTime, PageHead, type Flash } from './views';

const LABEL: Record<PreorderStatus, string> = { new: 'Mới', contacted: 'Đã liên hệ', ordered: 'Đã lên đơn', closed: 'Đã đóng' };

/** Yêu cầu đặt trước khách gửi từ trang sản phẩm. Chưa phải đơn hàng: gọi khách, chốt rồi mới tạo đơn. */
export function PreordersPage({ staff, rows, page, flash }: { page: number; staff: Staff; rows: PreorderRow[]; flash?: Flash }) {
  const write = can(staff, 'orders.write');
  const open = rows.filter((r) => r.status === 'new' || r.status === 'contacted');
  const done = rows.filter((r) => r.status === 'ordered' || r.status === 'closed');
  const card = (r: PreorderRow) => (
    <section class="ad-card">
      <div class="list-h"><h2>{r.name}</h2><span class={`st ${r.status === 'new' ? 'st-pending_confirm' : r.status === 'contacted' ? 'st-confirmed' : r.status === 'ordered' ? 'st-completed' : 'st-cancelled'}`}>{LABEL[r.status]}</span></div>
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
  // Đang chờ đứng trước, đã xử lý đứng sau; chia trang trên cùng một thứ tự đó.
  const pg = paginate([...open, ...done], page);
  const waiting = pg.rows.filter((r) => open.includes(r));
  const handled = pg.rows.filter((r) => done.includes(r));
  return (
    <AdminLayout title="Đặt trước" staff={staff} nav="preorders">
      <PageHead title="Yêu cầu đặt trước" count={`${open.length} đang chờ`} sub="Khách để lại số điện thoại ở sản phẩm đang hết hàng. Yêu cầu chưa giữ hàng và chưa phải đơn hàng.">{write && <a class="btn primary" href="/quan-tri/don-hang/tao?loai=le">+ Tạo đơn lẻ</a>}</PageHead>
      <FlashMsg f={flash} />
      {waiting.length > 0 && <div class="card-grid">{waiting.map(card)}</div>}
      {open.length === 0 && <EmptyList title="Không có yêu cầu đặt trước nào đang chờ" text="Khách để lại số điện thoại ở sản phẩm hết hàng thì sẽ hiện ở đây." />}
      {handled.length > 0 && <><h2 class="sec">Đã xử lý</h2><div class="card-grid">{handled.map(card)}</div></>}
      <Pager base="/quan-tri/dat-truoc" page={pg.page} pages={pg.pages} total={pg.total} />
    </AdminLayout>
  );
}
