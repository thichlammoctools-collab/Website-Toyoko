import type { Staff } from './auth';
import { can } from './auth';
import type { StockRow } from '../data/admin-catalog';
import { TRACE_KINDS, TRACE_PAGE, type traceStock, type TraceBalance, type TraceKind, type TraceRow } from '../data/stock-trace';
import { vnDay } from '../data/groups';
import { Ic } from './icons';
import { Pager, splitName } from './pager';
import { ActionButton, Assets, available, BASE, StockDialog, StockState, Thumb } from './stock-views';
import { AdminLayout, EmptyList, FlashMsg, PageHead, STATUS_VI, type Flash } from './views';

type Trace = Awaited<ReturnType<typeof traceStock>>;
interface View { q?: string; kind?: TraceKind; from?: string; to?: string; page: number }
const KIND_VI: Record<TraceKind, string> = { xuat: 'Xuất kho', nhap: 'Nhập kho', hoan: 'Hàng hoàn', 'kiem-ke': 'Kiểm kê' };
const KIND_SHORT: Record<TraceKind, string> = { xuat: 'Xuất', nhap: 'Nhập', hoan: 'Hoàn', 'kiem-ke': 'Kiểm' };
/** Nhãn đầy đủ, rút gọn trên điện thoại để cả hàng nằm vừa một dòng. */
const KindLabel = ({ k }: { k: TraceKind }) => <><span class="tr-l">{KIND_VI[k]}</span><span class="tr-s">{KIND_SHORT[k]}</span></>;
const CARRIER_VI: Record<string, string> = { store: 'Tự giao', ghn: 'GHN', ghtk: 'GHTK', viettelpost: 'Viettel Post' };
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');
const tone = (n: number) => (n > 0 ? 'up' : n < 0 ? 'down' : '');
const dmy = (day: string) => day.split('-').reverse().join('/');
const clock = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(11, 16);

const hrefOf = (path: string, v: Partial<View>) => {
  const u = new URLSearchParams();
  if (v.kind) u.set('loai', v.kind);
  if (v.q) u.set('q', v.q);
  if (v.from) u.set('tu', v.from);
  if (v.to) u.set('den', v.to);
  if (v.page && v.page > 1) u.set('page', String(v.page));
  const s = u.toString();
  return s ? `${path}?${s}` : path;
};

const Back = () => <p class="tr-back"><a href={BASE}>‹ Tồn kho</a></p>;

const Filter = ({ path, view, placeholder }: { path: string; view: View; placeholder?: string }) => (
  <form class="ad-card toolbar tr-filter" method="get" action={path}>
    {view.kind && <input type="hidden" name="loai" value={view.kind} />}
    {placeholder && <label class="find"><Ic name="search" /><input name="q" type="search" value={view.q ?? ''} placeholder={placeholder} aria-label={placeholder} /></label>}
    <label>Từ ngày<input name="tu" type="date" value={view.from ?? ''} /></label>
    <label>Đến ngày<input name="den" type="date" value={view.to ?? ''} /></label>
    <button class="btn primary">Lọc</button>
  </form>
);

const Tabs = ({ path, view, counts }: { path: string; view: View; counts: Trace['counts'] }) => (
  <nav class="tabs" aria-label="Loại thay đổi">
    {[undefined, ...TRACE_KINDS].map((k) => <a href={hrefOf(path, { ...view, kind: k, page: 1 })} class={view.kind === k ? 'on' : ''} aria-current={view.kind === k ? 'page' : undefined}>{k ? <KindLabel k={k} /> : 'Tất cả'} <b>{counts[k ?? 'all']}</b></a>)}
  </nav>
);

/** Dòng phụ dưới tên người nhận: loại khách, cách giao và mã vận đơn hoặc tên người giao. */
function delivery(r: TraceRow) {
  const who = r.customer_type === 'dealer' ? 'Đại lý' : 'Khách lẻ';
  if (r.kind === 'hoan') return [who, 'Nhận lại hàng hoàn'];
  if (r.pickup) return [who, 'Lấy tại cửa hàng'];
  return [who, r.carrier && (CARRIER_VI[r.carrier] ?? r.carrier), r.courier_name, r.tracking_code];
}
function note(r: TraceRow) {
  if (r.kind === 'nhap') return 'Nhập thêm hàng';
  if (r.kind !== 'kiem-ke') return KIND_VI[r.kind];
  if (r.first) return 'Nhập tồn ban đầu';
  return `Đếm được ${r.balance}, ${r.delta < 0 ? `thiếu ${-r.delta}` : r.delta > 0 ? `thừa ${r.delta}` : 'khớp'}`;
}

function Rows({ staff, trace, one, view, path }: { staff: Staff; trace: Trace; one?: boolean; view: View; path: string }) {
  const orders = can(staff, 'orders.read');
  const filtered = !!(view.q || view.from || view.to || view.kind);
  if (trace.rows.length === 0) return (
    <EmptyList title={filtered ? 'Không có thay đổi nào khớp' : 'Chưa có thay đổi nào'} text={filtered ? 'Thử đổi từ tìm, khoảng ngày hoặc loại thay đổi.' : 'Mỗi lần xuất, nhập, nhận hàng hoàn hoặc kiểm kê sẽ hiện ở đây.'}>
      {filtered && <a class="btn" href={path}>Bỏ lọc</a>}
    </EmptyList>
  );
  return (
    <div class="table-wrap">
      <table class={one ? 'tr-table one' : 'tr-table'}>
        <thead><tr><th>Thời gian</th>{!one && <th>Sản phẩm</th>}<th>Loại</th><th class="num">Số lượng</th><th class="num">Tồn sau</th><th>{orders ? 'Đơn hàng và người nhận' : 'Đơn hàng'}</th><th>Người thực hiện</th></tr></thead>
        <tbody>
          {trace.rows.map((r) => {
            const by = r.staff_name ?? 'Hệ thống';
            return (
              <tr>
                <td class="tr-time"><b>{clock(r.created_at)}</b><span>{dmy(vnDay(r.created_at))}</span></td>
                {!one && <td class="tr-prod"><a href={`${BASE}/${r.variant_id}`} title={r.product}>{splitName(r.product)[0]}</a><small>{r.sku}</small></td>}
                <td class="tr-kind"><span class={`tr-pill ${r.kind}`}>{KIND_VI[r.kind]}</span></td>
                <td class={`tr-qty num ${tone(r.delta)}`}>{signed(r.delta)}</td>
                <td class="tr-bal num"><i>Tồn sau </i>{r.balance ?? <span title="Mã chưa nhập tồn lúc này nên kho không bị trừ">—</span>}</td>
                <td class="tr-ref">
                  {r.order_code
                    ? <><p>{orders ? <><a href={`/quan-tri/don-hang/${r.order_code}`}>{r.order_code}</a> <b>{r.customer_name}</b></> : <b>{r.order_code}</b>}</p><small>{delivery(r).filter(Boolean).join(' · ')}<span class="tr-m"> · {by}</span></small></>
                    : <><p class="tr-note">{note(r)}</p><small class="tr-m">{by}</small></>}
                </td>
                <td class="tr-by">{by}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const Foot = ({ trace, view, path }: { trace: Trace; view: View; path: string }) => (
  <>
    {trace.rows.some((r) => r.balance == null) && <p class="muted">Dấu — ở cột Tồn sau: lúc đó mã chưa nhập tồn, hàng vẫn xuất theo đơn nhưng kho không bị trừ.</p>}
    <Pager page={trace.page} pages={trace.pages} total={trace.total} per={TRACE_PAGE} href={(page) => hrefOf(path, { ...view, page })} />
  </>
);

export function StockTracePage({ staff, trace, view }: { staff: Staff; trace: Trace; view: View }) {
  const path = `${BASE}/truy-vet`;
  return (
    <AdminLayout title="Truy vết xuất nhập kho" staff={staff} nav="stock" parent={{ path: BASE, title: 'Tồn kho' }}>
      <Assets />
      <Back />
      <PageHead title="Truy vết xuất nhập kho" count={`${trace.counts.all} lần thay đổi`} sub={trace.warehouse?.name ?? 'Chưa có kho nào đang hoạt động'} />
      <Tabs path={path} view={view} counts={trace.counts} />
      <Filter path={path} view={view} placeholder={can(staff, 'orders.read') ? 'Tìm mã SKU, tên máy, mã đơn, tên khách' : 'Tìm mã SKU, tên máy'} />
      <Rows staff={staff} trace={trace} view={view} path={path} />
      <Foot trace={trace} view={view} path={path} />
    </AdminLayout>
  );
}

const short = (day: string) => dmy(day).slice(0, 5);
const Balance = ({ b, view }: { b: TraceBalance; view: View }) => (
  <dl class="tr-sum" aria-label="Cân đối tồn kho trong kỳ">
    <div><dt>Tồn đầu{view.from && <span> {short(view.from)}</span>}</dt><dd>{b.opening}</dd></div>
    {(['nhap', 'xuat', 'hoan', 'kiem-ke'] as const).map((k) => <div><dt><KindLabel k={k} /></dt><dd class={tone(b.sums[k])}>{signed(b.sums[k])}</dd></div>)}
    <div class="eq" aria-hidden="true">=</div>
    <div><dt>{view.to ? <>Tồn cuối<span> {short(view.to)}</span></> : 'Hiện tại'}</dt><dd>{b.closing}</dd></div>
  </dl>
);

export function StockItemPage({ staff, stock: r, trace, balance, view, flash }: { staff: Staff; stock: StockRow; trace: Trace; balance: TraceBalance | null; view: View; flash?: Flash }) {
  const path = `${BASE}/${r.variant_id}`;
  const tracked = r.on_hand != null;
  const write = can(staff, 'inventory.write') && !!trace.warehouse;
  const orders = can(staff, 'orders.read');
  const [name, spec] = splitName(r.name);
  // Chỉ hiện khi trình duyệt tắt JavaScript: hộp nhập số không mở được.
  const form = (mode: 'nhap' | 'kiem-ke', title: string, min: number, max: number) => (
    <form method="post" action={`${path}/${mode}?ve=chi-tiet`} class="ad-card" id={mode}>
      <input type="hidden" name="_csrf" value={staff.csrf} />
      <h2>{title}</h2>
      <div class="sk-line"><input name="qty" type="number" inputmode="numeric" min={min} max={max} step="1" autocomplete="off" aria-label={title} required /><button class="btn primary">Lưu</button></div>
    </form>
  );
  return (
    <AdminLayout title={r.sku} staff={staff} nav="stock" parent={{ path: BASE, title: 'Tồn kho' }}>
      <Assets />
      <Back />
      <FlashMsg f={flash} />
      <div class="tr-head">
        <Thumb r={r} />
        <div><h1>{name}</h1>{spec && <p class="sk-spec">{spec}</p>}<div class="sk-meta"><strong>{r.sku}</strong>{r.variant_name && <span>{r.variant_name}</span>}<StockState r={r} />{r.status !== 'active' && <span class="sk-tag">{STATUS_VI[r.status] ?? r.status}</span>}</div></div>
        {write && <div class="actions">{tracked ? <><ActionButton r={r} mode="kiem-ke" label="Kiểm kê" /><ActionButton r={r} mode="nhap" label="+ Nhập kho" main /></> : <ActionButton r={r} mode="kiem-ke" label="Nhập tồn" main />}</div>}
      </div>
      <dl class="tr-stats">
        <div><dt>Tồn kho</dt><dd>{r.on_hand ?? <span class="none">Chưa nhập</span>}</dd></div>
        <div title="Hàng đã rời kho, đang giao cho khách hoặc đang hoàn về; đã trừ khỏi tồn kho"><dt>Luân chuyển</dt><dd>{r.in_transit}</dd></div>
        {tracked && <><div><dt>Đang giữ<span> cho đơn</span></dt><dd>{r.reserved}</dd></div><div><dt>Có thể bán</dt><dd>{available(r)}</dd></div></>}
      </dl>
      {!tracked && <p class="muted">Chưa nhập tồn, nên hệ thống không chặn bán và không trừ kho.</p>}
      <Filter path={path} view={view} placeholder={orders ? 'Tìm mã đơn, tên khách' : undefined} />
      {balance && !view.q && <Balance b={balance} view={view} />}
      <Tabs path={path} view={view} counts={trace.counts} />
      <Rows staff={staff} trace={trace} one view={view} path={path} />
      <Foot trace={trace} view={view} path={path} />
      {write && <StockDialog staff={staff} query="?ve=chi-tiet" />}
      {write && <noscript><div class="grid2">{tracked && form('nhap', 'Nhập kho', 1, 100000)}{form('kiem-ke', tracked ? 'Kiểm kê' : 'Nhập tồn', 0, 1000000)}</div></noscript>}
    </AdminLayout>
  );
}
