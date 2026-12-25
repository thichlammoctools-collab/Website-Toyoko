import { type GroupRow } from '../data/groups';
import { DEALER_TABS, type DealerFilter, type DealerRow, type DealerSale, type DealerTab, inTab, type RankResult, termOver, termSoon } from '../data/dealer-stats';
import { can, type Staff } from './auth';
import type { DebtRow } from './debt-views';
import { ExportLinks } from './list-tools';
import { AdminLayout, EmptyList, FindBox, type Flash, FlashMsg, fmtDay, fmtTime, Initial, InvoiceNo, PageHead } from './views';
import { activeParams, AddressField, DealerContactFields, DeleteAccount, FilterSelect, JOINED_FILTER } from './customer-views';
import { Pager, paginate, PER_PAGE } from './pager';
import { formatVnd, ORDER_STATUS_LABEL } from '@toyoko/shared';
import { ZaloButton } from './zalo';
import { SaleName } from './sales-assign-views';
import { shortVnd } from './format';
import { mediaUrl } from '../web/format';
import { Ic } from './icons';
import { OrderCode } from './refund-list-view';
import { vnDay } from '../lib/vn-time';

const DEALERS = { path: '/quan-tri/dai-ly', title: 'Đại lý' };

/** Ô chọn nhóm và thời hạn, dùng chung cho pop up thêm đại lý và đổi nhóm. */
const DealerGroupFields = ({ v, groups }: { v: (k: string) => string; groups: GroupRow[] }) => (
  <>
    <label>Nhóm khách<select name="group_id"><option value="">Không thuộc nhóm</option>{groups.filter((g) => g.is_active || g.id === v('group_id')).map((g) => <option value={g.id} selected={g.id === v('group_id')}>{g.name}</option>)}</select></label>
    <div class="two">
      <label>Vào nhóm từ<input type="date" name="starts_on" value={v('starts_on')} /></label>
      <label>Đến ngày<input type="date" name="ends_on" value={v('ends_on')} /></label>
    </div>
    <p class="muted">Để trống ngày kết thúc nếu không giới hạn.</p>
  </>
);

/** `form` là dữ liệu vừa gửi bị lỗi: mở lại đúng pop up (thêm mới, hoặc sửa hồ sơ của `editId`) và giữ nguyên chữ đã nhập. */
const DEALER_TAB_LABEL: Record<DealerTab, string> = { 'len-hang': 'Đủ lên hạng', 'sap-het-han': 'Sắp hết hạn nhóm', 'het-han': 'Đã hết hạn nhóm', 'chua-nhom': 'Chưa có nhóm', 'chua-don': 'Chưa có đơn' };
const titleOf = (r: DealerRow) => r.company_name || r.name || r.email;
/** Tên nhóm đặt giữa câu: "Hạng Vàng" thành "hạng Vàng", tên khác giữ nguyên. */
const tierName = (name: string) => name.replace(/^Hạng\s/, 'hạng ');

export function DealersPage({ staff, rows, matched, debts, waiting, groups, q, filter, page, flash, form, editId }: { page: number; staff: Staff; rows: DealerRow[]; matched: DealerRow[]; debts?: DebtRow[]; waiting: number; groups: GroupRow[]; q?: string; filter: DealerFilter; flash?: Flash; form?: Record<string, unknown>; editId?: string }) {
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const canEdit = can(staff, 'customers.write');
  const typed = (k: string) => (typeof form?.[k] === 'string' ? form[k] : '');
  const newOpen = !!form && !editId;
  const inDialog = newOpen || (!!form && rows.some((r) => r.id === editId));
  const total = rows.reduce((s, r) => s + r.sales, 0);
  const done = rows.reduce((s, r) => s + r.orders, 0);
  const never = rows.filter((r) => r.all_orders === 0).length;
  const buying = rows.filter((r) => r.orders > 0).length;
  const active = activeParams({ don: filter.orders, 'tham-gia': filter.joined, nhom: filter.group, sale: filter.sale, han: filter.term });
  // Mục lọc nhanh đếm theo từ khoá và ô chọn đang dùng, nên bấm vào luôn ra đúng số đã ghi.
  const shown = filter.tab ? matched.filter((r) => inTab(r, filter.tab!)) : matched;
  const tabs = DEALER_TABS.map((k) => ({ k, n: matched.filter((r) => inTab(r, k)).length })).filter((t) => t.k !== 'het-han' || t.n > 0 || filter.tab === 'het-han');
  const href = (tab?: string) => { const u = new URLSearchParams({ ...(tab ? { loc: tab } : {}), ...(q ? { q } : {}), ...active }).toString(); return `/quan-tri/dai-ly${u ? '?' + u : ''}`; };
  const sales = [...new Map(rows.filter((r) => r.sales_staff_id).map((r): [string, string] => [r.sales_staff_id!, r.sales_name!]))].sort((a, b) => a[1].localeCompare(b[1], 'vi'));
  const owes = new Map(debts?.map((d) => [d.id, d]));
  const owed = debts?.reduce((s, d) => s + d.owed, 0) ?? 0; const late = debts?.reduce((s, d) => s + d.overdue, 0) ?? 0;
  const at = form && editId ? shown.findIndex((r) => r.id === editId) : -1;
  const pg = paginate(shown, at >= 0 ? Math.floor(at / PER_PAGE) + 1 : page);
  return (
    <AdminLayout title="Đại lý" staff={staff} nav="dealers">
      <PageHead title="Đại lý" count={`${rows.length} đại lý`} sub={debts ? 'Nhóm giá, doanh số 12 tháng và công nợ của từng đại lý.' : 'Nhóm giá và doanh số 12 tháng của từng đại lý.'}>{rows.length > 0 && can(staff, 'exports.write') && <ExportLinks base="/quan-tri/dai-ly" params={{ q, loc: filter.tab, ...active }} />}{canEdit && <button type="button" class="btn primary" data-dialog="dealer-new">+ Thêm đại lý</button>}</PageHead>
      {!inDialog && <FlashMsg f={flash} />}
      {canEdit && (
        <dialog id="dealer-new" class="ad-dialog" aria-labelledby="dealer-new-title" open={newOpen}>
          <div class="ad-dialog-head"><h2 id="dealer-new-title">Thêm đại lý</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
          {newOpen && <FlashMsg f={flash} />}
          <form method="post" action="/quan-tri/dai-ly" class="stack customer-form">{csrf}
            <label>Email đăng nhập<input name="email" type="email" value={typed('email')} required placeholder="daily@congty.vn" maxlength={255} autocomplete="off" /></label>
            <label>Tên công ty / cửa hàng<input name="company_name" value={typed('company_name')} maxlength={200} autocomplete="off" /></label>
            <div class="two">
              <label>Người liên hệ<input name="contact_name" value={typed('contact_name')} maxlength={120} autocomplete="off" /></label>
              <label>Số điện thoại<input name="contact_phone" type="tel" value={typed('contact_phone')} maxlength={20} autocomplete="off" /></label>
            </div>
            <label>Địa chỉ<input name="address" value={typed('address')} maxlength={300} autocomplete="off" /></label>
            <label>Mã số thuế (không bắt buộc)<input name="tax_code" value={typed('tax_code')} inputmode="numeric" placeholder="10 hoặc 13 chữ số" maxlength={20} /></label>
            <DealerGroupFields v={typed} groups={groups} />
            <div class="ad-dialog-foot"><button class="btn primary">Tạo đại lý</button></div>
          </form>
        </dialog>
      )}
      <div class={debts ? 'kpis dlr-kpis' : 'kpis dlr-kpis no-debt'}>
        <div class="kpi"><span>Doanh số 12 tháng</span><strong>{formatVnd(total)}</strong><small>{done} đơn đã giao, chưa gồm phí ship</small></div>
        <div class={debts ? 'kpi wide-only' : 'kpi'}><span>Đang mua hàng</span><strong>{buying} / {rows.length}</strong><small>{never ? `${never} đại lý chưa có đơn` : 'Đại lý có đơn trong 12 tháng'}</small></div>
        {debts && <a class={late ? 'kpi late' : 'kpi'} href="/quan-tri/cong-no"><span>Còn nợ</span><strong>{formatVnd(owed)}</strong><small class={late ? 'err' : undefined}>{late ? `Quá hạn ${formatVnd(late)}` : 'Không có khoản quá hạn'}</small></a>}
        <a class="kpi wide-only" href="/quan-tri/dang-ky-dai-ly"><span>Đăng ký chờ duyệt</span><strong>{waiting}</strong><small>Xem đơn đăng ký ›</small></a>
      </div>
      {waiting > 0 && <a class="dlr-wait" href="/quan-tri/dang-ky-dai-ly"><span>{waiting} đăng ký đại lý chờ duyệt</span><span>Xem ›</span></a>}
      {rows.length > 0 && (
        <section class="ad-card toolbar dlr-bar">
          <form method="get" action="/quan-tri/dai-ly" data-autosubmit>
            {filter.tab && <input type="hidden" name="loc" value={filter.tab} />}
            <div class="ad-search"><FindBox q={q} placeholder="Tìm tên, SĐT, email, MST" /></div>
            <input type="checkbox" id="dlr-more" class="dlr-more" checked={Object.keys(active).length > 0} />
            <label for="dlr-more" class="btn">Bộ lọc</label>
            <div class="filters">
              <FilterSelect name="nhom" label="Nhóm" value={filter.group} options={[['none', 'Chưa có nhóm'], ...groups.map((g): [string, string] => [g.id, g.name])]} />
              <FilterSelect name="sale" label="Sale" value={filter.sale} options={[['none', 'Chưa có sale'], ...sales]} />
              <FilterSelect name="tham-gia" label="Tham gia" value={filter.joined} options={JOINED_FILTER} />
              {Object.keys(active).length > 0 && <a href={`/quan-tri/dai-ly${q ? `?q=${encodeURIComponent(q)}` : ''}`}>Xoá bộ lọc</a>}
            </div>
          </form>
          <div class="tabs">
            <a href={href()} class={filter.tab ? '' : 'on'}>Tất cả <b>{matched.length}</b></a>
            {tabs.map(({ k, n }) => <a href={href(k)} class={filter.tab === k ? 'on' : ''}>{DEALER_TAB_LABEL[k]} <b>{n}</b></a>)}
          </div>
        </section>
      )}
      {shown.length === 0 && (rows.length
        ? <EmptyList title="Không tìm thấy đại lý phù hợp" text="Thử tên, số điện thoại hoặc bộ lọc khác."><a class="btn" href="/quan-tri/dai-ly">Xoá tìm và lọc</a></EmptyList>
        : <EmptyList title="Chưa có đại lý" text={canEdit ? 'Bấm "+ Thêm đại lý" để tạo đại lý đầu tiên.' : undefined} />)}
      {shown.length > 0 && (
        <div class={debts ? 'dlr-list' : 'dlr-list no-debt'}>
          <div class="dlr dlr-head" aria-hidden="true"><span>Đại lý</span><span>Liên hệ</span><span>Nhóm giá</span><span>Doanh số 12 tháng</span>{debts && <span class="num">Còn nợ</span>}<span>Sale phụ trách</span><span /></div>
          {pg.rows.map((r) => {
            const title = titleOf(r);
            const person = r.contact_name || (title !== r.name ? r.name : null);
            const { current, next, missing } = r.rank;
            const debt = owes.get(r.id);
            return (
              <article class="dlr">
                <div class="who-ava"><Initial name={title} /><span><a class="d-name" href={`/quan-tri/dai-ly/${r.id}`}>{title}</a>{title !== r.email && <span class="muted c-mail">{r.email}</span>}</span></div>
                <div class="d-contact">{person && <span>{person}</span>}{r.contact_phone && <a class="c-call" href={`tel:${r.contact_phone}`} aria-label={`Gọi ${person || title}: ${r.contact_phone}`}>{r.contact_phone}</a>}{!person && !r.contact_phone && <span class="muted">Chưa có liên hệ</span>}<ZaloButton phone={r.zalo_phone} name={title} /></div>
                <div class="d-group"><span class={r.group_name ? 'st st-confirmed' : 'st st-pending_payment'}>{r.group_name ?? 'Chưa có nhóm'}</span>
                  {r.group_name && (r.group_ends_at ? <small class={termOver(r) ? 'err' : termSoon(r) ? 'warn' : 'muted'}>{termOver(r) ? 'đã hết hạn' : termSoon(r) ? 'hết hạn' : 'đến'} {fmtDay(r.group_ends_at)}</small> : <small class="muted">không thời hạn</small>)}</div>
                <div class="d-sales"><span><strong class={r.sales ? undefined : 'muted'}>{formatVnd(r.sales)}</strong> <small class="muted">{r.all_orders === 0 ? 'Chưa có đơn' : `${r.orders} đơn`}</small></span>
                  {r.promote ? <><span class="meter" aria-hidden="true"><i style="width:100%" /></span><small class="up">Đã đủ mức {tierName(r.suggest!.name)}</small></>
                    : next ? <><span class="meter" aria-hidden="true"><i style={`width:${Math.floor((r.sales / (r.sales + missing)) * 100)}%`} /></span><small class="muted">Còn {formatVnd(missing)} lên {next.name}</small></>
                    : current && <small class="muted">Đang ở hạng cao nhất</small>}</div>
                {debts && <div class="d-debt">{debt ? <a href={`/quan-tri/cong-no/${r.id}`} aria-label={`Công nợ của ${title}: ${formatVnd(debt.owed)}`}><span class="narrow-only">Nợ </span>{formatVnd(debt.owed)}</a> : <span class="muted">Không nợ</span>}{debt && debt.overdue > 0 && <small class="err">Quá hạn {formatVnd(debt.overdue)}</small>}</div>}
                <div class="d-sale"><span class="narrow-only muted">Sale phụ trách</span><SaleName r={r} /></div>
                <div class="d-act">
                  {r.contact_phone && <a class="btn narrow-only" href={`tel:${r.contact_phone}`} aria-label={`Gọi ${person || title}`}>Gọi</a>}
                  <span class="narrow-only"><ZaloButton phone={r.zalo_phone} name={title} /></span>
                  {canEdit && r.suggest && <form method="post" action={`/quan-tri/dai-ly/${r.id}/ap-dung-hang`} data-confirm={`${r.promote ? 'Đưa' : 'Chuyển'} ${title} ${r.promote ? 'lên' : 'sang'} ${tierName(r.suggest.name)}? Giá đại lý sẽ đổi theo nhóm này từ hôm nay.`}>{csrf}<input type="hidden" name="group_id" value={r.suggest.id} /><button class={r.promote ? 'btn primary' : 'btn'}>{r.promote ? `Lên ${tierName(r.suggest.name)}` : `Đổi sang ${tierName(r.suggest.name)}`}</button></form>}
                  {canEdit ? <button type="button" class="btn" data-dialog={`dealer-${r.id}`}>{r.group_id || r.suggest ? 'Sửa hồ sơ' : 'Chọn nhóm'}</button> : <a class="btn" href={`/quan-tri/dai-ly/${r.id}`}>Chi tiết</a>}
                </div>
              </article>
            );
          })}
        </div>
      )}
      {canEdit && pg.rows.map((r) => {
        const title = titleOf(r);
        const editing = !!form && r.id === editId;
        const saved: Record<string, string> = { company_name: r.company_name ?? '', contact_name: r.contact_name ?? '', contact_phone: r.contact_phone ?? '', address: r.address ?? '', tax_code: r.tax_code ?? '', group_id: r.group_id ?? '', starts_on: r.group_starts_at ? vnDay(r.group_starts_at) : '', ends_on: r.group_ends_at ? vnDay(r.group_ends_at) : '' };
        return (
        <dialog id={`dealer-${r.id}`} class="ad-dialog" aria-label={`Sửa hồ sơ ${title}`} open={editing}>
          <div class="ad-dialog-head"><h2>{title}</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
          {editing && <FlashMsg f={flash} />}
          <form method="post" action={`/quan-tri/dai-ly/${r.id}`} class="stack customer-form">{csrf}
            <label>Tên công ty / cửa hàng<input name="company_name" value={editing ? typed('company_name') : saved.company_name} maxlength={200} autocomplete="off" /></label>
            <DealerContactFields v={(k) => (editing ? typed(k) : saved[k] ?? '')} />
            <AddressField v={(k) => (editing ? typed(k) : saved[k] ?? '')} />
            <label>Mã số thuế (không bắt buộc)<input name="tax_code" value={editing ? typed('tax_code') : saved.tax_code} inputmode="numeric" placeholder="10 hoặc 13 chữ số" maxlength={20} /></label>
            <DealerGroupFields v={(k) => (editing ? typed(k) : saved[k] ?? '')} groups={groups} />
            <div class="ad-dialog-foot"><button class="btn primary">Lưu</button></div>
          </form>
          <form method="post" action={`/quan-tri/dai-ly/${r.id}/thanh-khach-le`} class="switch-type" data-confirm={`Chuyển ${title} về khách lẻ? Đại lý sẽ mất nhóm và giá đại lý.`}>{csrf}<button class="btn">Chuyển về khách lẻ</button></form>
          {r.all_orders === 0 && <DeleteAccount action={`/quan-tri/dai-ly/${r.id}/xoa`} title={title} csrf={staff.csrf} label="Xoá đại lý" />}
        </dialog>
        );
      })}
      <Pager base="/quan-tri/dai-ly" q={q} extra={{ ...(filter.tab ? { loc: filter.tab } : {}), ...active }} page={pg.page} pages={pg.pages} total={pg.total} />
    </AdminLayout>
  );
}

type DealerChartData = Awaited<ReturnType<typeof import('../data/dealer-stats').dealerCharts>>;
const monthName = (m: string) => `T${Number(m.slice(5))}/${m.slice(0, 4)}`;

function DealerCharts({ id, c }: { id: string; c: DealerChartData }) {
  const { range, months } = c;
  const first = months[0]!.month; const last = months[months.length - 1]!.month;
  const period: Record<string, string> = range.preset ? (range.preset === 12 ? {} : { ky: String(range.preset) }) : { tu: first, den: last };
  const href = (q: Record<string, string>) => { const u = new URLSearchParams(q).toString(); return `/quan-tri/dai-ly/${id}${u ? '?' + u : ''}#bieu-do`; };
  const sortQ: Record<string, string> = c.sort === 'so-luong' ? { theo: 'so-luong' } : {};
  const max = Math.max(1, ...months.map((m) => m.sales));
  const best = months.reduce((a, m) => (m.sales > a.sales ? m : a), months[0]!);
  const value = (p: DealerChartData['top'][number]) => (c.sort === 'so-luong' ? p.quantity : p.amount);
  const topMax = Math.max(1, ...c.top.map(value));
  const years = new Set(months.map((m) => m.month.slice(0, 4))).size;
  const step = Math.ceil(months.length / 12);
  return (
    <div class="dc" id="bieu-do">
      <section class="ad-card dc-sales">
        <div class="dc-head">
          <div><h2>Doanh số theo thời gian</h2><p class="muted">Đơn đã giao, không gồm phí ship</p></div>
          <nav class="dc-pick" aria-label="Khoảng thời gian">
            {([3, 6, 12] as const).map((n) => <a href={href({ ...(n === 12 ? {} : { ky: String(n) }), ...sortQ })} class={range.preset === n ? 'on' : ''}>{n} tháng</a>)}
            <details class={range.preset ? '' : 'on'}>
              <summary>Tuỳ chọn</summary>
              <form method="get" action={`/quan-tri/dai-ly/${id}#bieu-do`}>
                {c.sort === 'so-luong' && <input type="hidden" name="theo" value="so-luong" />}
                <label>Từ tháng<input type="month" name="tu" value={first} required /></label>
                <label>Đến tháng<input type="month" name="den" value={last} required /></label>
                <button class="btn primary">Xem</button>
              </form>
            </details>
          </nav>
        </div>
        {c.orders === 0 ? (
          <div class="dc-none"><strong>Chưa có đơn đã giao</strong><span>Biểu đồ sẽ hiện khi đại lý có đơn giao xong trong khoảng này.</span></div>
        ) : (
          <>
            <p class="dc-sum">Tổng {formatVnd(c.sales)} · {c.orders} đơn · <span>cao nhất {monthName(best.month)}: {formatVnd(best.sales)}</span></p>
            <div class="dc-bars" role="img" aria-label="Biểu đồ doanh số theo tháng, số liệu có trong bảng bên dưới">
              {months.map((m, i) => (
                <div class={m === best ? 'best' : ''} title={`${monthName(m.month)}: ${formatVnd(m.sales)} (${m.orders} đơn)`}>
                  <span class="dc-col">{m === best && <em>{shortVnd(m.sales)}</em>}{m.sales > 0 && <i style={`height:${Math.max(2, (m.sales / max) * 100).toFixed(1)}%`} />}</span>
                  <small>{i % step === 0 ? `T${Number(m.month.slice(5))}${years > 1 && (i === 0 || m.month.endsWith('-01')) ? `/${m.month.slice(2, 4)}` : ''}` : ''}</small>
                </div>
              ))}
            </div>
          </>
        )}
        <details class="dc-more">
          <summary>Xem bảng số</summary>
          <table><thead><tr><th>Tháng</th><th class="num">Số đơn</th><th class="num">Doanh số</th></tr></thead>
            <tbody>{[...months].reverse().map((m) => <tr><td>{monthName(m.month)}</td><td class="num">{m.orders}</td><td class="num">{formatVnd(m.sales)}</td></tr>)}</tbody></table>
        </details>
      </section>
      <section class="ad-card dc-top">
        <h2>Sản phẩm đại lý mua nhiều nhất</h2>
        <p class="muted">Cùng khoảng thời gian với biểu đồ doanh số</p>
        <nav class="dc-pick" aria-label="Xếp theo">
          <a href={href(period)} class={c.sort === 'tien' ? 'on' : ''}>Theo tiền</a>
          <a href={href({ ...period, theo: 'so-luong' })} class={c.sort === 'so-luong' ? 'on' : ''}>Theo số lượng</a>
        </nav>
        {c.top.length === 0 ? <div class="dc-none"><strong>Chưa mua sản phẩm nào</strong></div> : (
          <ol>
            {c.top.map((p) => (
              <li>
                {p.image_key ? <img src={mediaUrl(p.image_key)} alt="" loading="lazy" width="42" height="42" /> : <span class="none" aria-hidden="true"><Ic name="box" size={18} /></span>}
                <div>
                  <div class="dc-line"><strong>{p.name}</strong><b>{c.sort === 'so-luong' ? `${p.quantity} cái` : shortVnd(p.amount)}</b></div>
                  <span class="dc-meter"><i style={`width:${((value(p) / topMax) * 100).toFixed(1)}%`} /></span>
                  <small class="muted">{p.sku} · {c.sort === 'so-luong' ? formatVnd(p.amount) : `${p.quantity} cái`}</small>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

export function DealerDetailPage({ staff, d, charts, flash }: { charts: DealerChartData; staff: Staff; d: { acc: DealerSale & { id: string; email: string; name: string | null; company_name: string | null; tax_code: string | null; contact_name: string | null; contact_phone: string | null; address: string | null; group_name: string | null; group_starts_at: number | null; group_ends_at: number | null; zalo_phone?: string | null }; sales: number; orders: number; byMonth: { month: string; sales: number; orders: number }[]; rank: RankResult; orders_list: { code: string; status: string; total: number; on_credit: number; created_at: number; invoice_no: string | null; invoice_date: number | null }[]; debt: { owed: number; overdue: number } }; flash?: Flash }) {
  return (
    <AdminLayout title="Chi tiết đại lý" staff={staff} nav="dealers" parent={DEALERS}>
      <PageHead title={d.acc.company_name || d.acc.name || d.acc.email} back={DEALERS} sub={d.acc.email}><ZaloButton phone={d.acc.zalo_phone} name={d.acc.company_name || d.acc.name || d.acc.email} />{can(staff, 'customers.write') && <a class="btn" href={`/quan-tri/dai-ly?q=${encodeURIComponent(d.acc.email)}`}>Sửa hồ sơ</a>}</PageHead>
      <FlashMsg f={flash} />
      <div class="kpis">
        <div class="kpi"><span>Doanh số 12 tháng</span><strong>{formatVnd(d.sales)}</strong><small>{d.orders} đơn đã giao</small></div>
        <div class="kpi"><span>Hạng đạt được</span><strong>{d.rank.current?.name ?? '—'}</strong><small>{d.rank.next ? `Còn thiếu ${formatVnd(d.rank.missing)} để lên ${d.rank.next.name}` : 'Không còn hạng cao hơn'}</small></div>
        {can(staff, 'debts.read') && <div class={d.debt.overdue ? 'kpi bad' : 'kpi'}><span>Đang nợ</span><strong>{formatVnd(d.debt.owed)}</strong><small>{d.debt.overdue ? `Quá hạn ${formatVnd(d.debt.overdue)} · ` : ''}<a href={`/quan-tri/cong-no/${d.acc.id}`}>Xem công nợ</a></small></div>}
      </div>
      <DealerCharts id={d.acc.id} c={charts} />
      <section class="ad-card">
        <h2>Thông tin đại lý</h2>
        <dl class="facts">
          <div><dt>Nhóm</dt><dd>{d.acc.group_name ?? 'Chưa có'}{d.acc.group_starts_at ? <small class="muted"> từ {vnDay(d.acc.group_starts_at)}{d.acc.group_ends_at ? ` đến ${vnDay(d.acc.group_ends_at)}` : ', không giới hạn'}</small> : null}</dd></div>
          <div><dt>Sale phụ trách</dt><dd><SaleName r={d.acc} /></dd></div>
          {(d.acc.contact_name || d.acc.contact_phone) && <div><dt>Người liên hệ</dt><dd>{d.acc.contact_name}{d.acc.contact_name && d.acc.contact_phone && ' · '}{d.acc.contact_phone && <a href={`tel:${d.acc.contact_phone}`}>{d.acc.contact_phone}</a>}</dd></div>}
          {d.acc.address && <div><dt>Địa chỉ</dt><dd>{d.acc.address}</dd></div>}
          {d.acc.tax_code && <div><dt>Mã số thuế</dt><dd>{d.acc.tax_code}</dd></div>}
        </dl>
      </section>
      <h2 class="sec">Đơn hàng gần đây</h2>
      <div class="table-wrap cards"><table>
        <thead><tr><th>Mã đơn</th><th>Thời gian</th><th>Trạng thái</th><th class="num">Tổng tiền</th><th>Số hóa đơn</th></tr></thead>
        <tbody>
          {d.orders_list.length === 0 && <tr><td colspan={5} class="muted">Chưa có đơn.</td></tr>}
          {d.orders_list.map((o) => (
            <tr>
              <td><OrderCode staff={staff} code={o.code} />{o.on_credit ? ' (công nợ)' : ''}</td>
              <td data-l="Thời gian">{fmtTime(o.created_at)}</td>
              <td data-l="Trạng thái"><span class={`st st-${o.status}`}>{ORDER_STATUS_LABEL[o.status as keyof typeof ORDER_STATUS_LABEL] ?? o.status}</span></td>
              <td class="num" data-l="Tổng tiền">{formatVnd(o.total)}</td>
              <td data-l="Hóa đơn"><InvoiceNo staff={staff} o={o} ve={`dai-ly/${d.acc.id}`} /></td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </AdminLayout>
  );
}
