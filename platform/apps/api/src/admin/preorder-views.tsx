import { formatVnd } from '@toyoko/shared';
import type { PreorderRow, PreorderStatus } from '../data/preorders';
import type { Staff } from './auth';
import { can } from './auth';
import { AdminLayout, FlashMsg, fmtTime, type Flash } from './views';

const LABEL: Record<PreorderStatus, string> = { new: 'Mới', contacted: 'Đã liên hệ', ordered: 'Đã lên đơn', closed: 'Đã đóng' };

/** Yêu cầu đặt trước khách gửi từ trang sản phẩm. Chưa phải đơn hàng: gọi khách, chốt rồi mới tạo đơn. */
export function PreordersPage({ staff, rows, flash }: { staff: Staff; rows: PreorderRow[]; flash?: Flash }) {
  const write = can(staff, 'orders.write');
  const open = rows.filter((r) => r.status === 'new' || r.status === 'contacted');
  const done = rows.filter((r) => r.status === 'ordered' || r.status === 'closed');
  const card = (r: PreorderRow) => (
    <section class="ad-card">
      <p><strong>{r.name}</strong> · <a href={`tel:${r.phone}`}>{r.phone}</a> <span class={`st ${r.status === 'new' ? 'st-pending_confirm' : r.status === 'contacted' ? 'st-confirmed' : r.status === 'ordered' ? 'st-completed' : 'st-cancelled'}`}>{LABEL[r.status]}</span></p>
      <p>{r.product_name} ({r.sku}) x{r.quantity}<br />Đơn giá {formatVnd(r.unit_price)} · Tiền sản phẩm <strong>{formatVnd(r.unit_price * r.quantity)}</strong></p>
      {r.note && <p>Ghi chú: {r.note}</p>}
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
      <h1>Yêu cầu đặt trước</h1>
      <p class="muted">Khách để lại số điện thoại ở sản phẩm đang hết hàng. Yêu cầu chưa giữ hàng và chưa phải đơn hàng.</p>
      <FlashMsg f={flash} />
      {write && <p class="right"><a class="btn" href="/quan-tri/don-hang/tao?loai=le">+ Tạo đơn lẻ</a></p>}
      {open.length ? open.map(card) : <p class="muted">Không có yêu cầu nào đang chờ.</p>}
      {done.length > 0 && <><h2>Đã xử lý</h2>{done.map(card)}</>}
    </AdminLayout>
  );
}
