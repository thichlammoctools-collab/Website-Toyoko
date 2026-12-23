import { can, type Staff } from './auth';
import { AdminLayout, EmptyList, fmtTime, PageHead } from './views';
import { canRequestRefund } from '../data/refunds';
import { formatVnd } from '@toyoko/shared';

/** Mã đơn; chỉ là liên kết khi nhân viên mở được trang đơn hàng. */
export const OrderCode = ({ staff, code }: { staff: Staff; code: string }) => (can(staff, 'orders.read') ? <a href={`/quan-tri/don-hang/${code}`}><strong>{code}</strong></a> : <strong>{code}</strong>);

export function RefundsPage({ staff, pending, done, flash }: { staff: Staff; pending: Awaited<ReturnType<typeof import('../data/admin-orders').listRefundRequests>>; done: Awaited<ReturnType<typeof import('../data/admin-orders').listRefundRequests>>; flash?: { ok?: string; err?: string } }) {
  const canDo = can(staff, 'refunds.write');
  return (
    <AdminLayout title="Hoàn tiền" staff={staff} nav="refunds">
      {flash?.ok && <p class="ok" role="status">{flash.ok}</p>}
      {flash?.err && <p class="err" role="alert">{flash.err}</p>}
      <PageHead title="Hoàn tiền" count={`${pending.length} chờ xử lý`} sub={'Chuyển tiền lại cho khách bằng ngân hàng của công ty, sau đó bấm "Đã hoàn" để ghi nhận. Mỗi yêu cầu chỉ ghi nhận một lần.'}>{canRequestRefund(staff) && <a class="btn primary" href="/quan-tri/hoan-tien/tao">+ Tạo yêu cầu hoàn tiền</a>}</PageHead>
      {pending.length === 0 && <EmptyList title="Không có yêu cầu hoàn tiền nào đang chờ" text="Đơn huỷ đã nhận tiền sẽ có yêu cầu ở đây." />}
      {pending.map((r) => (
        <section class="ad-card">
          <div class="list-h"><h2><OrderCode staff={staff} code={r.code} /></h2><span>{fmtTime(r.created_at)}</span></div>
          <dl class="facts">
            <div><dt>Khách hàng</dt><dd>{r.customer_name} · {r.customer_phone}</dd></div>
            <div><dt>Cần hoàn</dt><dd>{formatVnd(r.amount)}</dd></div>
            <div><dt>Lý do</dt><dd>{r.reason}</dd></div>
            {r.payee_bank && <>
              <div><dt>Ngân hàng</dt><dd>{r.payee_bank}</dd></div>
              <div><dt>Số tài khoản</dt><dd>{r.payee_account_no}</dd></div>
              <div><dt>Chủ tài khoản</dt><dd>{r.payee_account_name ?? 'Chưa nhập'}</dd></div>
            </>}
          </dl>
          {canDo ? (
            <form method="post" action={`/quan-tri/hoan-tien/${r.id}/hoan-xong`} class="inline refund-done">
              <input type="hidden" name="_csrf" value={staff.csrf} />
              <select name="method"><option value="bank_transfer">Chuyển khoản</option><option value="cash">Tiền mặt</option><option value="payos">Qua PayOS</option></select>
              <input name="note" placeholder="Ghi chú (mã giao dịch hoàn…)" maxlength={300} />
              <button class="btn primary">Đã hoàn</button>
            </form>
          ) : <p class="muted">Bạn không có quyền duyệt hoàn tiền.</p>}
          {r.created_by && (
            <div class="right muted"><span class="grow">Người tạo: {r.created_by_name}</span>{(canDo || r.created_by === staff.id) && <form method="post" action={`/quan-tri/hoan-tien/${r.id}/huy`} class="inline"><input type="hidden" name="_csrf" value={staff.csrf} /><button class="btn sm danger">Huỷ yêu cầu</button></form>}</div>
          )}
        </section>
      ))}
      <section class="ad-card list-card">
        <div class="list-h"><h2>Đã hoàn gần đây</h2><span>{done.length} yêu cầu</span></div>
        <div class="table-wrap cards"><table>
          <thead><tr><th>Đơn</th><th>Khách</th><th class="num">Số tiền</th><th>Lúc hoàn</th></tr></thead>
          <tbody>{done.length === 0 && <tr><td colspan={4} class="muted">Chưa hoàn tiền cho đơn nào.</td></tr>}{done.map((r) => <tr><td><OrderCode staff={staff} code={r.code} /></td><td>{r.customer_name}</td><td class="num" data-l="Số tiền"><strong>{formatVnd(r.amount)}</strong></td><td data-l="Lúc hoàn">{fmtTime(r.resolved_at)}</td></tr>)}</tbody>
        </table></div>
      </section>
    </AdminLayout>
  );
}
