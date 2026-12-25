import { can, type Staff } from './auth';
import type { ListFilter } from '../data/list-filter';
import type { RefundRow, RefundStatus } from '../data/refund-list';
import { ExportLinks, FilterBar, filterText, isFiltered, urlOf } from './list-tools';
import { Pager } from './pager';
import { METHOD_LABEL } from './payment-views';
import { AdminLayout, EmptyList, FlashMsg, fmtTime, PageHead, type Flash } from './views';
import { canRequestRefund } from '../data/refunds';
import { formatVnd } from '@toyoko/shared';

/** Mã đơn; chỉ là liên kết khi nhân viên mở được trang đơn hàng. */
export const OrderCode = ({ staff, code }: { staff: Staff; code: string }) => (can(staff, 'orders.read') ? <a href={`/quan-tri/don-hang/${code}`}><strong>{code}</strong></a> : <strong>{code}</strong>);

export const REFUND_TABS: Record<RefundStatus, string> = { pending: 'Chờ xử lý', done: 'Đã hoàn', rejected: 'Đã huỷ' };
const BASE = '/quan-tri/hoan-tien';
const NONE: Record<RefundStatus, [string, string]> = {
  pending: ['Không có yêu cầu hoàn tiền nào đang chờ', 'Đơn huỷ đã nhận tiền sẽ có yêu cầu ở đây.'],
  done: ['Chưa hoàn tiền cho đơn nào', 'Yêu cầu đã ghi nhận hoàn xong sẽ nằm ở đây.'],
  rejected: ['Chưa có yêu cầu nào bị huỷ', 'Yêu cầu tạo nhầm và đã huỷ sẽ nằm ở đây.'],
};

export function RefundsPage({ staff, tab, f, page, rows, counts, total, pages, flash }: { staff: Staff; tab: RefundStatus; f: ListFilter; page: number; rows: RefundRow[]; counts: Record<RefundStatus, number>; total: number; pages: number; flash?: Flash }) {
  const canDo = can(staff, 'refunds.write');
  const href = (o: Record<string, string | number | undefined>) => urlOf(BASE, { tab, ...f, ...o });
  return (
    <AdminLayout title="Hoàn tiền" staff={staff} nav="refunds">
      <PageHead title="Hoàn tiền" count={isFiltered(f) ? `${total} yêu cầu khớp bộ lọc` : `${counts.pending} chờ xử lý`} sub={'Chuyển tiền lại cho khách bằng ngân hàng của công ty, sau đó bấm "Đã hoàn" để ghi nhận. Mỗi yêu cầu chỉ ghi nhận một lần.'}>
        {can(staff, 'exports.write') && total > 0 && <ExportLinks base={BASE} params={{ tab, ...f }} />}
        {canRequestRefund(staff) && <a class="btn primary" href="/quan-tri/hoan-tien/tao">+ Tạo yêu cầu hoàn tiền</a>}
      </PageHead>
      <FlashMsg f={flash} />
      <FilterBar base={BASE} f={f} placeholder="Mã đơn, tên khách, số điện thoại" hidden={{ tab }} dateLabel={tab === 'pending' ? 'Ngày tạo' : 'Ngày xử lý'}>
        <nav class="tabs" aria-label="Trạng thái hoàn tiền">{(Object.keys(REFUND_TABS) as RefundStatus[]).map((k) => <a href={href({ tab: k, page: 1 })} class={k === tab ? 'on' : ''} aria-current={k === tab ? 'page' : undefined}>{REFUND_TABS[k]} <b>{counts[k]}</b></a>)}</nav>
      </FilterBar>
      {total === 0 && (isFiltered(f) ? <EmptyList title="Không tìm thấy yêu cầu nào" text={`Không có yêu cầu nào ở mục ${REFUND_TABS[tab]} khớp ${filterText(f)}.`}><a class="btn" href={urlOf(BASE, { tab })}>Xoá bộ lọc</a></EmptyList> : <EmptyList title={NONE[tab][0]} text={NONE[tab][1]} />)}
      {tab === 'pending' && rows.map((r) => (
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
              {r.returnable > 0 && can(staff, 'inventory.write') && <label class="radio refund-goods"><input type="checkbox" name="restock" value="1" /> Khách đã trả đủ hàng, nhập lại {r.returnable} sản phẩm vào kho</label>}
              <button class="btn primary">Đã hoàn</button>
            </form>
          ) : <p class="muted">Bạn không có quyền duyệt hoàn tiền.</p>}
          {r.created_by && (
            <div class="right muted"><span class="grow">Người tạo: {r.created_by_name}</span>{(canDo || r.created_by === staff.id) && <form method="post" action={`/quan-tri/hoan-tien/${r.id}/huy`} class="inline" data-confirm={`Huỷ yêu cầu hoàn ${formatVnd(r.amount)} của đơn ${r.code}?`} data-confirm-ok="Huỷ yêu cầu"><input type="hidden" name="_csrf" value={staff.csrf} /><button class="btn sm danger">Huỷ yêu cầu</button></form>}</div>
          )}
        </section>
      ))}
      {tab !== 'pending' && rows.length > 0 && (
        <section class="ad-card list-card">
          <div class="list-h"><h2>{REFUND_TABS[tab]}</h2><span>{total} yêu cầu</span></div>
          <div class="table-wrap cards"><table>
            <thead><tr><th>Đơn</th><th>Khách</th><th>Lý do</th><th class="num">Số tiền</th><th>{tab === 'done' ? 'Lúc hoàn' : 'Lúc huỷ'}</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr>
                <td><OrderCode staff={staff} code={r.code} />{r.returnable > 0 && can(staff, 'inventory.write') && can(staff, 'orders.read') && <small><a href={`/quan-tri/don-hang/${r.code}#nhap-lai`}>Chưa nhập lại kho</a></small>}</td>
                <td>{r.customer_name}<small>{r.customer_phone}</small></td>
                <td data-l="Lý do">{r.reason}</td>
                <td class="num" data-l="Số tiền"><strong>{formatVnd(r.amount)}</strong></td>
                <td data-l={tab === 'done' ? 'Lúc hoàn' : 'Lúc huỷ'}>{fmtTime(r.resolved_at)}<small>{[r.resolved_by_name, r.method && (r.method === 'payos' ? 'Qua PayOS' : METHOD_LABEL[r.method] ?? r.method), r.note].filter(Boolean).join(' · ')}</small></td>
              </tr>
            ))}</tbody>
          </table></div>
        </section>
      )}
      <Pager page={page} pages={pages} total={total} href={(n) => href({ page: n })} />
    </AdminLayout>
  );
}
