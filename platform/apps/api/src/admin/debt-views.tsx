import { can, type Staff } from './auth';
import { Pager, paginate } from './pager';
import { formatVnd } from '@toyoko/shared';
import { AdminLayout, EmptyList, FindBox, type Flash, FlashMsg, fmtDay, Initial, InvoiceNo, PageHead } from './views';
import { METHOD_LABEL, PayDialog, PayList, type PayTarget } from './payment-views';
import { ZaloButton } from './zalo';
import type { Ledger } from '../data/groups';
import { OrderCode } from './refund-list-view';
import { DEBT_METHODS } from '../data/receipts';

const DEBTS = { path: '/quan-tri/cong-no', title: 'Công nợ' };

export type DebtRow = { id: string; email: string; name: string | null; company_name: string | null; owed: number; overdue: number; nextDue: number | null; overdueSince: number | null; dueSoon: number; committed: number; limit: number; zalo_phone: string | null };
const daysPast = (due: number) => Math.max(1, Math.ceil((Date.now() - due) / 86_400_000));
const daysLeft = (due: number) => Math.max(0, Math.ceil((due - Date.now()) / 86_400_000));
type Collections = Awaited<ReturnType<typeof import('../data/groups').debtCollections>>;
const dealerName = (r: { company_name: string | null; name: string | null; email: string }) => r.company_name || r.name || r.email;

export function DebtsPage({ staff, rows, pending, collected, q, loc, page }: { page: number; staff: Staff; rows: DebtRow[]; pending: { orders: number; total: number }; collected: Collections; q?: string; loc?: string }) {
  const sum = (k: 'owed' | 'overdue' | 'dueSoon') => rows.reduce((s, r) => s + r[k], 0);
  const total = sum('owed'); const over = sum('overdue'); const soon = sum('dueSoon');
  const late = rows.filter((r) => r.overdue > 0); const near = rows.filter((r) => r.dueSoon > 0);
  const only = loc === 'qua-han' || loc === 'sap-den-han' ? loc : undefined;
  const needle = q?.toLocaleLowerCase('vi');
  const shown = (only === 'qua-han' ? late : only === 'sap-den-han' ? near : rows).filter((r) => !needle || [r.company_name, r.name, r.email].some((x) => x?.toLocaleLowerCase('vi').includes(needle)));
  const href = (f?: string) => { const u = new URLSearchParams({ ...(f ? { loc: f } : {}), ...(q ? { q } : {}) }).toString(); return `/quan-tri/cong-no${u ? '?' + u : ''}`; };
  const pg = paginate(shown, page);
  const pay = can(staff, 'debts.write');
  const month = <div class="kpi"><span>Đã thu tháng này</span><strong>{formatVnd(collected.month.total)}</strong><small>{collected.month.count ? `${collected.month.count} khoản thu` : 'Chưa có lần thu nào'}</small></div>;
  const recent = collected.recent.length > 0 && (
    <section class="ad-card debt-recent">
      <h2>Thu gần đây</h2>
      {collected.recent.map((p) => (
        <a href={`/quan-tri/cong-no/${p.account_id}`}>
          <span class="muted">{fmtDay(p.paid_at)}</span><strong>{dealerName(p)}</strong>
          <span class="muted">{METHOD_LABEL[p.method] ?? p.method}{p.reference ? ` · ${p.reference}` : ''}</span><span class="muted">{p.staff_name}</span>
          <strong class="amt">{formatVnd(p.amount)}</strong>
        </a>
      ))}
    </section>
  );
  const waiting = pending.orders > 0 && <p class="muted">Còn {pending.orders} đơn ghi nợ chưa giao ({formatVnd(pending.total)}), giao xong mới tính vào công nợ.</p>;
  return (
    <AdminLayout title="Công nợ" staff={staff} nav="debts">
      <PageHead title="Công nợ đại lý" count={rows.length ? `${rows.length} đại lý đang nợ` : undefined} sub="Số tiền đại lý còn nợ, khoản quá hạn và các khoản đã thu.">
        {rows.length > 0 && can(staff, 'reports.export') && <a class="btn" href="/quan-tri/bao-cao/xuat?loai=cong-no&dang=excel">Xuất báo cáo công nợ</a>}
      </PageHead>
      {rows.length > 0 ? (
        <>
          <div class="kpis debt-kpis">
            <div class="kpi"><span>Phải thu</span><strong>{formatVnd(total)}</strong><small>{rows.length} đại lý đang nợ</small></div>
            <div class={over ? 'kpi bad' : 'kpi'}><span>Quá hạn</span><strong>{formatVnd(over)}</strong><small>{late.length ? `${late.length} đại lý cần nhắc` : 'Không có khoản trễ'}</small></div>
            <div class="kpi"><span>Đến hạn trong 7 ngày</span><strong>{formatVnd(soon)}</strong><small>{near.length ? `${near.length} đại lý` : 'Không có khoản nào'}</small></div>
            {month}
          </div>
          {waiting}
          <section class="ad-card toolbar">
            <form class="ad-search" method="get">
              {only && <input type="hidden" name="loc" value={only} />}
              <FindBox q={q} placeholder="Tìm tên, công ty, email" />
            </form>
            <div class="tabs">
              <a href={href()} class={only ? '' : 'on'}>Tất cả <b>{rows.length}</b></a>
              <a href={href('qua-han')} class={only === 'qua-han' ? 'on' : ''}>Quá hạn <b>{late.length}</b></a>
              <a href={href('sap-den-han')} class={only === 'sap-den-han' ? 'on' : ''}>Sắp đến hạn <b>{near.length}</b></a>
            </div>
          </section>
          {shown.length === 0 ? (
            <EmptyList title="Không có khách phù hợp" text={q ? 'Thử tên, công ty hoặc email khác.' : only === 'qua-han' ? 'Chưa có đại lý nào quá hạn.' : 'Không có khoản nào đến hạn trong 7 ngày tới.'}><a class="btn" href="/quan-tri/cong-no">Xem tất cả</a></EmptyList>
          ) : (
            <div class="debt-list">
              <div class="debt debt-head" aria-hidden="true"><span>Đại lý</span><span class="num">Còn nợ</span><span>Hạn mức đã dùng</span><span class="num">Quá hạn</span><span>Hạn gần nhất</span><span /></div>
              {pg.rows.map((r) => {
                const pct = r.limit > 0 ? Math.round((r.committed / r.limit) * 100) : null;
                return (
                  <div class={r.overdue ? 'debt late' : 'debt'}>
                    <a class="who-ava" href={`/quan-tri/cong-no/${r.id}`}><Initial name={dealerName(r)} /><span><strong>{dealerName(r)}</strong>{dealerName(r) !== r.email && <span class="muted c-mail">{r.email}</span>}</span></a>
                    <strong class="d-owed num">{formatVnd(r.owed)}</strong>
                    <span class="d-limit">{pct === null ? <span class="muted">Không giới hạn</span> : (
                      <><span class="muted">{pct}% của {formatVnd(r.limit)}</span><span class="meter" aria-hidden="true"><i class={pct >= 90 ? 'hot' : ''} style={`width:${Math.min(pct, 100)}%`} /></span></>
                    )}</span>
                    <span class={r.overdue ? 'd-over num err' : 'd-over num muted'}>{formatVnd(r.overdue)}</span>
                    <span class="d-due">{r.overdue > 0
                      ? <span class="st st-cancelled">Trễ {daysPast(r.overdueSince!)} ngày</span>
                      : r.nextDue ? <span class={r.dueSoon > 0 ? 'st st-pending_payment' : 'st'}>{r.dueSoon > 0 ? `Còn ${daysLeft(r.nextDue)} ngày` : fmtDay(r.nextDue)}</span> : null}</span>
                    <span class="d-act"><ZaloButton phone={r.zalo_phone} name={dealerName(r)} />{pay
                      ? <a class="btn sm" href={`/quan-tri/cong-no/${r.id}?thu=all`}>Ghi thu tiền</a>
                      : <a class="btn sm" href={`/quan-tri/cong-no/${r.id}`}>Xem</a>}</span>
                  </div>
                );
              })}
            </div>
          )}
          <Pager base="/quan-tri/cong-no" q={q} extra={only ? { loc: only } : undefined} page={pg.page} pages={pg.pages} total={pg.total} />
        </>
      ) : (
        <>
          <div class="kpis two">
            <div class="kpi"><span>Phải thu</span><strong>{formatVnd(0)}</strong><small>Chưa có đại lý nào nợ</small></div>
            {month}
          </div>
          {waiting}
          <section class="ad-card debt-empty">
            <span class="tick" aria-hidden="true">✓</span>
            <h2>Không đại lý nào đang nợ</h2>
            <p class="muted">Công nợ tự hiện ở đây sau 3 bước:</p>
            <ol>
              <li><strong>Chọn nhóm có công nợ</strong><span>Gán đại lý vào nhóm khách có số ngày công nợ lớn hơn 0.</span></li>
              <li><strong>Đặt đơn ghi nợ</strong><span>Đơn của đại lý chọn hình thức ghi nợ.</span></li>
              <li><strong>Giao thành công</strong><span>Đơn giao xong thì tính vào công nợ.</span></li>
            </ol>
            {can(staff, 'customers.read') && <p class="acts-mid"><a class="btn primary" href="/quan-tri/nhom-khach">Xem nhóm khách</a><a class="btn" href="/quan-tri/dai-ly">Xem đại lý</a></p>}
          </section>
        </>
      )}
      {recent}
    </AdminLayout>
  );
}

export function DebtDetailPage({ staff, d, flash, prefill, payForm }: { staff: Staff; d: Awaited<ReturnType<typeof import('../data/groups').accountLedger>>; flash?: Flash; prefill?: 'all' | 'late'; payForm?: Record<string, unknown> }) {
  const write = can(staff, 'debts.write');
  const targets: PayTarget[] = [
    ...(d.ledger.owed > 0 ? [{ code: '', label: `Công nợ tổng, còn ${formatVnd(d.ledger.owed)}`, due: d.ledger.owed }] : []),
    ...d.ledger.lines.filter((l) => l.remaining > 0).map((l) => ({ code: l.code, label: `Đơn ${l.code}, còn ${formatVnd(l.remaining)}`, due: l.remaining })),
    ...d.waiting.filter((l) => l.remaining > 0).map((l) => ({ code: l.code, label: `Đơn ${l.code} (chưa giao), còn ${formatVnd(l.remaining)}`, due: l.remaining })),
  ];
  const canPay = write && targets.length > 0;
  const day = fmtDay;
  const { owed, overdue, lines } = d.ledger;
  const open = lines.filter((l) => l.remaining > 0); const settled = lines.filter((l) => l.remaining <= 0);
  const amount = prefill === 'all' ? owed : prefill === 'late' ? overdue : 0;
  const line = (l: Ledger['lines'][number]) => (
    <tr>
      <td><OrderCode staff={staff} code={l.code} /> {l.overdue ? <span class="st st-cancelled">Trễ {daysPast(l.due)} ngày</span> : l.remaining <= 0 ? <span class="st st-delivered">Đã trả đủ</span> : null}</td>
      <td data-l="Ngày giao">{day(l.delivered_at)}{l.statement ? ` · kỳ ${l.statement}` : ''}</td>
      <td data-l="Hạn trả">{day(l.due)}</td>
      <td class="num" data-l="Giá trị">{formatVnd(l.total)}</td>
      <td class="num" data-l="Đã trả">{formatVnd(l.paid)}</td>
      <td class="num" data-l="Còn nợ"><strong>{formatVnd(l.remaining)}</strong></td>
      <td data-l="Hóa đơn"><InvoiceNo staff={staff} o={l} ve={`cong-no/${d.account.id}`} /></td>
    </tr>
  );
  const table = (rows: Ledger['lines']) => (
    <div class="table-wrap cards"><table>
      <thead><tr><th>Đơn</th><th>Ngày giao</th><th>Hạn trả</th><th class="num">Giá trị</th><th class="num">Đã trả</th><th class="num">Còn nợ</th><th>Số hóa đơn</th></tr></thead>
      <tbody>{rows.map(line)}</tbody>
    </table></div>
  );
  return (
    <AdminLayout title="Công nợ khách" staff={staff} nav="debts" parent={DEBTS}>
      <PageHead title={d.account.company_name || d.account.name || d.account.email} back={DEBTS} sub={d.account.email} />
      {!(payForm && canPay) && <FlashMsg f={flash} />}
      <div class="kpis two">
        <div class="kpi"><span>Đang nợ</span><strong>{formatVnd(owed)}</strong><small>{d.committed > owed ? `Thêm ${formatVnd(d.committed - owed)} đơn chưa giao` : `${open.length} đơn chưa trả đủ`}</small></div>
        <div class={overdue ? 'kpi bad' : 'kpi'}><span>Quá hạn</span><strong>{formatVnd(overdue)}</strong><small>{overdue ? 'Cần nhắc thanh toán' : d.ledger.nextDue ? `Hạn gần nhất ${day(d.ledger.nextDue)}` : 'Không có khoản trễ'}</small></div>
      </div>
      {d.ledger.credit > 0 && <p>Trả dư <strong>{formatVnd(d.ledger.credit)}</strong>, tự trừ vào đơn sau.</p>}
      {canPay && (
        <div class="right">
          {owed > 0 && <a class="btn" href={`/quan-tri/cong-no/${d.account.id}?thu=all`}>Trả hết {formatVnd(owed)}</a>}
          {overdue > 0 && overdue < owed && <a class="btn" href={`/quan-tri/cong-no/${d.account.id}?thu=late`}>Trả phần trễ {formatVnd(overdue)}</a>}
          <button type="button" class="btn primary" data-dialog="pay">Ghi nhận thanh toán</button>
        </div>
      )}
      {canPay && (
        <PayDialog id="pay" action={`/quan-tri/cong-no/${d.account.id}/thanh-toan`} csrf={staff.csrf} due={targets[0]!.due} methods={DEBT_METHODS} targets={targets} form={payForm} err={flash?.err} prefill={amount || undefined} open={amount > 0}>
          <p class="muted">Chọn Công nợ tổng thì tiền trừ dần vào đơn đến hạn trước. Chọn một đơn thì chỉ trừ vào đơn đó.</p>
        </PayDialog>
      )}
      <h2 class="sec">Đơn còn nợ <small>{open.length} đơn</small></h2>
      {open.length === 0 ? <p class="ad-card muted">Không còn đơn nào đang nợ.</p> : table(open)}
      {settled.length > 0 && <details class="ad-card"><summary>Đơn đã trả đủ <small>{settled.length} đơn</small></summary>{table(settled)}</details>}
      <section class="ad-card">
        <h2>Lịch sử thanh toán</h2>
        {d.payments.length === 0 && <p class="muted">Chưa có thanh toán.</p>}
        <PayList csrf={staff.csrf} rows={d.payments.map((p) => ({
          id: p.id, label: METHOD_LABEL[p.method] ?? p.method, target: p.order_code ? `Đơn ${p.order_code}` : 'Công nợ tổng', amount: p.amount, when: day(p.paid_at), staff: p.staff_name, reference: p.reference, note: p.note, receipt: !!p.has_receipt, voided: !!p.voided_at,
          voidAction: write ? `/quan-tri/cong-no/${d.account.id}/thanh-toan/${p.id}/huy` : undefined,
        }))} />
      </section>
    </AdminLayout>
  );
}
