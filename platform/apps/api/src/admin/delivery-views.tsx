import { formatVnd, ORDER_STATUS_LABEL } from '@toyoko/shared';
import type { Delivery } from '../data/deliveries';
import type { Staff } from './auth';
import { Ic } from './icons';
import { AdminLayout, EmptyList, FlashMsg, fmtTime, PageHead, type Flash } from './views';
import { ZaloButton } from './zalo';

export const DELIVERIES_PATH = '/quan-tri/don-toi-giao';

/** Trang làm việc của người giao hàng, chủ yếu mở trên điện thoại. `focus` là đơn vừa quét mã hoặc mở từ thông báo: đứng đầu danh sách. */
export function DeliveriesPage({ staff, todo, done, focus, flash }: { staff: Staff; todo: Delivery[]; done: Delivery[]; focus?: string; flash?: Flash }) {
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const act = (d: Delivery, name: string) => `${DELIVERIES_PATH}/${d.code}/${name}`;
  const collect = todo.reduce((n, d) => n + d.collect, 0);
  const card = (d: Delivery) => (
    <section class="ad-card" id={`d-${d.code}`}>
      <div class="list-h"><h2>{d.code}</h2><span class={`st st-${d.status}`}>{d.status === 'handed_over' ? 'Chờ đi giao' : ORDER_STATUS_LABEL[d.status]}</span></div>
      {d.collect > 0 ? <p class="tip"><Ic name="card" /><span>Thu của khách {formatVnd(d.collect)}</span></p> : <p class="note-ok"><Ic name="check" /><span>Không phải thu tiền</span></p>}
      <dl class="lines">
        <div><dt>Người nhận</dt><dd>{d.name}</dd></div>
        <div><dt>Số điện thoại</dt><dd><a href={`tel:${d.phone}`}>{d.phone}</a> <ZaloButton phone={d.phone} name={d.name} /></dd></div>
        <div><dt>Địa chỉ</dt><dd>{d.address} <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(d.address)}`} target="_blank" rel="noopener noreferrer">Mở bản đồ</a></dd></div>
        <div><dt>Hàng</dt><dd>{d.items.map((i) => <div>{i.quantity} × {i.name} <small class="muted">{i.sku}</small></div>)}</dd></div>
        {d.note && <div><dt>Khách ghi chú</dt><dd>{d.note}</dd></div>}
      </dl>
      <div class="todo-card">
        <form method="post" action={act(d, 'da-giao')} data-confirm={`Khách đã nhận đơn ${d.code}${d.collect > 0 ? ` và bạn đã thu ${formatVnd(d.collect)}` : ''}?`}>{csrf}<button class="btn primary block"><Ic name="check" size={15} />Giao thành công</button></form>
        <div class="two-btn">
          {d.status === 'handed_over' && <form method="post" action={act(d, 'dang-giao')}>{csrf}<button class="btn block">Bắt đầu giao</button></form>}
          <button type="button" class="btn danger" data-dialog={`that-bai-${d.code}`}>Giao thất bại</button>
        </div>
      </div>
      <dialog id={`that-bai-${d.code}`} class="ad-dialog" aria-label={`Giao thất bại đơn ${d.code}`}>
        <div class="ad-dialog-head"><h2>Đơn {d.code} giao thất bại?</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
        <form method="post" action={act(d, 'hoan-hang')} class="cancel-form">{csrf}
          <p>Đơn chuyển sang đang hoàn hàng. Mang hàng về kho để kho nhận lại.</p>
          <label>Lý do (khách có thể thấy)<input name="reason" required minlength={3} maxlength={200} placeholder="Ví dụ: gọi 3 lần không nghe máy" autocomplete="off" /></label>
          <div class="dlg-acts"><button type="button" class="btn" data-dialog-close>Quay lại</button><button class="btn primary">Báo thất bại</button></div>
        </form>
      </dialog>
    </section>
  );
  const sorted = focus ? [...todo].sort((a, b) => Number(b.code === focus) - Number(a.code === focus)) : todo;
  return (
    <AdminLayout title="Đơn tôi giao" staff={staff} nav="deliveries">
      <PageHead title="Đơn tôi giao" count={`${todo.length} đơn cần giao`} sub={collect > 0 ? `Tổng tiền cần thu của khách: ${formatVnd(collect)}.` : 'Các đơn được giao cho bạn.'} />
      <FlashMsg f={flash} />
      {todo.length === 0 ? <EmptyList title="Chưa có đơn nào cần giao" text="Kho bàn giao đơn cho bạn thì đơn sẽ hiện ở đây." /> : <div class="card-grid">{sorted.map(card)}</div>}
      {done.length > 0 && (
        <>
          <h2 class="sec">Đã xong trong 30 ngày</h2>
          <section class="ad-card"><dl class="lines">{done.map((d) => <div><dt>{d.code}</dt><dd><span class={`st st-${d.status}`}>{ORDER_STATUS_LABEL[d.status]}</span> {d.name} <small class="muted">{fmtTime(d.updated_at)}</small></dd></div>)}</dl></section>
        </>
      )}
    </AdminLayout>
  );
}
