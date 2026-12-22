import { ORDER_STATUS_LABEL, formatVnd, type OrderStatus } from '@toyoko/shared';
import { BANKS } from '../lib/banks';
import type { Staff } from './auth';
import type { RefundableOrder, getRefundable } from '../data/refunds';
import { AdminLayout, EmptyList, FindBox, fmtTime, PageHead } from './views';

const REFUNDS = { path: '/quan-tri/hoan-tien', title: 'Hoàn tiền' };

/** Bước 1: chọn đơn. */
export function RefundPickPage({ staff, rows, q, err }: { staff: Staff; rows: RefundableOrder[]; q?: string; err?: string }) {
  return (
    <AdminLayout title="Tạo yêu cầu hoàn tiền" staff={staff} nav="refunds" parent={REFUNDS}>
      <PageHead title="Tạo yêu cầu hoàn tiền" back={REFUNDS} sub="Chọn đơn cần hoàn. Danh sách chỉ gồm đơn đã nhận tiền và còn tiền để hoàn." />
      {err && <p class="err" role="alert">{err}</p>}
      <section class="ad-card toolbar"><form class="ad-search" method="get"><FindBox q={q} placeholder="Mã đơn, số điện thoại hoặc tên khách" /></form></section>
      {rows.length === 0 && <EmptyList title={q ? `Không có đơn nào khớp “${q}”` : 'Chưa có đơn nào đã nhận tiền'} text={q ? 'Chỉ tìm trong đơn đã nhận tiền và còn tiền để hoàn.' : 'Đơn đã nhận tiền sẽ hiện ở đây.'}>{q && <a class="btn" href="/quan-tri/hoan-tien/tao">Xoá tìm kiếm</a>}</EmptyList>}
      {rows.map((r) => (
        <section class="ad-card">
          <p><strong>{r.code}</strong> · {r.customer_name} · {r.customer_phone}<br /><span class="muted">Đặt lúc {fmtTime(r.created_at)} · Tổng đơn {formatVnd(r.total)}</span><br />Còn hoàn được <strong>{formatVnd(r.refundable)}</strong></p>
          <p class="right"><a class="btn primary" href={`/quan-tri/hoan-tien/tao?don=${r.code}`}>Chọn đơn này</a></p>
        </section>
      ))}
    </AdminLayout>
  );
}

export interface RefundFormValues { requestId: string; amount: string; reason: string; bank: string; accountNo: string; accountName: string }

/** Bước 2: nhập số tiền và lý do. */
export function RefundFormPage({ staff, order: o, v, err }: { staff: Staff; order: Awaited<ReturnType<typeof getRefundable>>; v: RefundFormValues; err?: string }) {
  return (
    <AdminLayout title="Tạo yêu cầu hoàn tiền" staff={staff} nav="refunds" parent={REFUNDS}>
      <PageHead title="Tạo yêu cầu hoàn tiền" back={{ path: '/quan-tri/hoan-tien/tao', title: 'Chọn đơn khác' }} sub="Nhập số tiền và lý do hoàn cho khách." />
      {err && <p class="err" role="alert">{err}</p>}
      <section class="ad-card">
        <p><a href={`/quan-tri/don-hang/${o.code}`}><strong>{o.code}</strong></a> <span class={`st st-${o.status}`}>{ORDER_STATUS_LABEL[o.status as OrderStatus]}</span><br />{o.customer_name} · {o.customer_phone}<br />Tổng đơn {formatVnd(o.total)} · Còn hoàn được <strong>{formatVnd(Math.max(0, o.refundable))}</strong></p>
        {o.refundable > 0 ? (
          <form method="post" action="/quan-tri/hoan-tien/tao" class="stack">
            <input type="hidden" name="_csrf" value={staff.csrf} />
            <input type="hidden" name="requestId" value={v.requestId} />
            <input type="hidden" name="code" value={o.code} />
            <label>Số tiền hoàn (đồng)<input name="amount" data-money inputmode="numeric" autocomplete="off" value={v.amount} required /></label>
            <label>Lý do<input name="reason" value={v.reason} placeholder="Ví dụ: khách trả hàng, giao thiếu hàng" required minlength={3} maxlength={300} /></label>
            <h2>Tài khoản nhận tiền của khách</h2>
            <p class="muted">Không bắt buộc. Nếu nhập thì cần có ngân hàng và số tài khoản.</p>
            <label>Ngân hàng<input name="bank" list="refund-banks" value={v.bank} placeholder="Gõ để tìm, ví dụ Vietcombank" autocomplete="off" maxlength={60} /></label>
            <datalist id="refund-banks">{BANKS.map(([name, full, ...aliases]) => <option value={name}>{[full, ...aliases].join(' · ')}</option>)}</datalist>
            <label>Số tài khoản<input name="accountNo" value={v.accountNo} inputmode="numeric" autocomplete="off" maxlength={40} /></label>
            <label>Tên chủ tài khoản<input name="accountName" value={v.accountName} placeholder="Như trên tài khoản ngân hàng" autocomplete="off" maxlength={100} /></label>
            <p class="right"><button class="btn primary">Tạo yêu cầu</button></p>
            <p class="muted">Tạo yêu cầu chưa chuyển tiền và không đổi trạng thái đơn hay tồn kho. Người có quyền duyệt sẽ chuyển tiền rồi bấm "Đã hoàn".</p>
          </form>
        ) : o.on_credit ? <p>Đơn này bán công nợ, chưa thu tiền theo đơn nên không tạo yêu cầu hoàn tiền được. Vui lòng điều chỉnh ở mục Công nợ.</p> : <p>Đơn này không còn khoản tiền nào để hoàn: chưa nhận tiền, đã hoàn hết, hoặc đang có yêu cầu chờ xử lý.</p>}
      </section>
    </AdminLayout>
  );
}
