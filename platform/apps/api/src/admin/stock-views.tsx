import type { Staff } from './auth';
import { can } from './auth';
import { LOW_STOCK, type listStock, type StockFilter, type StockMove, type StockRow } from '../data/admin-catalog';
import { Pager, splitName } from './pager';
import { EmptyList, PageHead, FindBox, AdminLayout, FlashMsg, fmtTime, STATUS_VI, type Flash } from './views';

interface View { q?: string; page: number; loc?: StockFilter }
const BASE = '/quan-tri/ton-kho';
export const stockQuery = (v: Partial<View> & { ok?: string }) => {
  const u = new URLSearchParams();
  if (v.loc) u.set('loc', v.loc);
  if (v.q) u.set('q', v.q);
  if (v.page && v.page > 1) u.set('page', String(v.page));
  if (v.ok) u.set('ok', v.ok);
  const s = u.toString();
  return s ? `?${s}` : '';
};

const FILTERS: [StockFilter | undefined, string][] = [[undefined, 'Tất cả'], ['can-nhap', 'Cần nhập'], ['du-hang', 'Đủ hàng'], ['chua-theo-doi', 'Chưa theo dõi'], ['an-sap-het', 'Đang ẩn, sắp hết']];
const available = (r: StockRow) => (r.on_hand ?? 0) - (r.reserved ?? 0);

function StockState({ r }: { r: StockRow }) {
  if (r.on_hand == null) return <span class="sk-tag">Chưa theo dõi</span>;
  const n = available(r);
  if (n <= 0) return <span class="sk-tag out">Hết hàng</span>;
  return n <= LOW_STOCK ? <span class="sk-tag low">Sắp hết</span> : <span class="sk-tag good">Đủ hàng</span>;
}
const Thumb = ({ r }: { r: StockRow }) => <img class="sk-img" src={r.image_key ? `/media/${r.image_key}` : '/assets/placeholder.svg'} alt="" loading="lazy" width="56" height="56" />;
const Assets = () => <><link rel="stylesheet" href="/assets/admin-stock.css?v=4" /><script src="/assets/admin-stock.js?v=2" defer></script></>;

/** Nút mở hộp nhập số ngay tại danh sách; không có JavaScript thì dẫn tới biểu mẫu ở trang chi tiết. */
const ActionButton = ({ r, mode, label, primary }: { r: StockRow; mode: 'nhap' | 'kiem-ke'; label: string; primary?: boolean }) => (
  <a class={primary ? 'btn sk-in' : 'btn'} href={`${BASE}/${r.variant_id}#${mode}`} data-stock={mode} data-id={r.variant_id} data-sku={r.sku} data-name={r.name} data-on-hand={r.on_hand ?? ''} data-reserved={r.reserved ?? 0} data-transit={r.in_transit} aria-label={`${label} ${r.sku}`}>{label}</a>
);

export function StockPage({ staff, rows, warehouse, counts, pages, view, flash }: Awaited<ReturnType<typeof listStock>> & { staff: Staff; view: View; flash?: Flash }) {
  const w = can(staff, 'inventory.write') && !!warehouse;
  const href = (o: Partial<View>) => BASE + stockQuery({ ...view, page: 1, ...o });
  return (
    <AdminLayout title="Tồn kho" staff={staff} nav="stock">
      <Assets />
      <PageHead title="Tồn kho" count={`${counts.all} mã`} sub={warehouse?.name ?? 'Chưa có kho nào đang hoạt động'} />
      <div class="sk-flash"><FlashMsg f={flash} /></div>
      <nav class="tabs" aria-label="Lọc tồn kho">
        {FILTERS.filter(([k]) => k !== 'an-sap-het' || counts['an-sap-het'] > 0).map(([k, label]) => <a href={href({ loc: k })} class={view.loc === k ? 'on' : ''} aria-current={view.loc === k ? 'page' : undefined}>{label} <b>{counts[k ?? 'all']}</b></a>)}
      </nav>
      <section class="ad-card toolbar">
      <form class="ad-search" method="get" action={BASE}>
        {view.loc && <input type="hidden" name="loc" value={view.loc} />}
        <FindBox q={view.q} placeholder="Tìm tên, mã SKU" />
      </form>
      </section>
      {view.loc === 'chua-theo-doi' && counts['chua-theo-doi'] > 0 && <p class="sk-note">Các mã này chưa nhập tồn, nên hệ thống không chặn bán và không trừ kho. Nhập số lượng đang có để bắt đầu theo dõi.</p>}
      {rows.length === 0 ? (
        <EmptyList title={view.q ? `Không tìm thấy mã nào khớp “${view.q}”` : view.loc === 'can-nhap' ? 'Không có mã nào cần nhập thêm' : 'Không có mã nào ở mục này'}>{(view.q || view.loc) && <a class="btn" href={BASE}>Xem tất cả</a>}</EmptyList>
      ) : (
        <div class="sk-table">
        <div class="sk-row sk-header" aria-hidden="true"><span class="sk-img">Ảnh</span><span class="sk-info">Sản phẩm</span><div class="sk-qty"><span>Tồn kho</span><span>Luân chuyển</span><span>Có thể bán</span></div><span class="sk-act"></span></div>
        <ul class="sk-list">
          {rows.map((r) => { const [name, spec] = splitName(r.name); return (
            <li class={r.on_hand == null ? 'sk-row none' : 'sk-row'} id={`v-${r.variant_id}`}>
              <Thumb r={r} />
              <div class="sk-info">
                <a class="sk-name" href={`${BASE}/${r.variant_id}`} title={r.name}>{name}</a>
                {spec && <p class="sk-spec">{spec}</p>}
                <div class="sk-meta"><strong>{r.sku}</strong>{r.variant_name && <span>{r.variant_name}</span>}<StockState r={r} />{r.status !== 'active' && <span class="sk-tag">{STATUS_VI[r.status] ?? r.status}</span>}</div>
              </div>
              <dl class="sk-qty">
                <div><dt>Tồn kho</dt><dd>{r.on_hand ?? <span class="none">—</span>}</dd></div>
                <div><dt>Luân chuyển</dt><dd>{r.in_transit}</dd></div>
                <div class={r.on_hand == null ? 'untracked' : undefined}><dt>Có thể bán</dt><dd class={r.on_hand != null && available(r) <= 0 ? 'out' : ''}>{r.on_hand == null ? '—' : available(r)}</dd>{!!r.reserved && <small>Đang giữ {r.reserved}</small>}</div>
              </dl>
              <div class="sk-act">
                {!w ? <a class="btn" href={`${BASE}/${r.variant_id}`} aria-label={`Lịch sử ${r.sku}`}>Lịch sử</a>
                  : r.on_hand == null ? <ActionButton r={r} mode="kiem-ke" label="Nhập tồn" />
                  : <><ActionButton r={r} mode="kiem-ke" label="Kiểm kê" /><ActionButton r={r} mode="nhap" label="Nhập kho" primary /></>}
              </div>
            </li>
          ); })}
        </ul>
        </div>
      )}
      <Pager page={view.page} pages={pages} total={counts[view.loc ?? 'all']} href={(p) => BASE + stockQuery({ ...view, page: p })} />
      {w && (
        <dialog class="sk-dialog" aria-labelledby="sk-dialog-title" data-base={BASE} data-query={stockQuery(view)}>
          <form method="post">
            <input type="hidden" name="_csrf" value={staff.csrf} />
            <h2 id="sk-dialog-title"></h2>
            <p class="sk-dialog-name"></p>
            <dl class="sk-now"><div><dt>Tồn kho</dt><dd data-now="onHand"></dd></div><div><dt>Đang giữ</dt><dd data-now="reserved"></dd></div><div><dt>Luân chuyển</dt><dd data-now="transit"></dd></div></dl>
            <label><span data-label></span><input name="qty" type="number" inputmode="numeric" step="1" autocomplete="off" required /></label>
            <div class="sk-quick" data-quick>{[5, 10, 20, 50].map((n) => <button type="button" class="btn" data-add={n}>+{n}</button>)}</div>
            <p class="sk-after" data-after aria-live="polite"></p>
            <div class="sk-dialog-act"><button type="button" class="btn" data-close>Huỷ</button><button class="btn primary" data-submit></button></div>
          </form>
        </dialog>
      )}
    </AdminLayout>
  );
}

const REASON_VI: Record<string, string> = { receipt: 'Nhập kho', stocktake: 'Kiểm kê', order_reserve: 'Giữ hàng cho đơn', order_release: 'Trả hàng giữ', order_deduct: 'Xuất bán', order_restock: 'Nhận hàng hoàn', adjustment: 'Điều chỉnh', issue: 'Xuất kho' };
const signed = (n: number) => (n > 0 ? `+${n}` : `−${Math.abs(n)}`);

export function StockHistoryPage({ staff, h, flash }: { staff: Staff; h: { stock: StockRow; rows: StockMove[] }; flash?: Flash }) {
  const r = h.stock;
  const tracked = r.on_hand != null;
  const form = (mode: 'nhap' | 'kiem-ke', title: string, hint: string, label: string, min: number, max: number) => (
    <form method="post" action={`${BASE}/${r.variant_id}/${mode}?ve=chi-tiet`} class="ad-card" id={mode}>
      <input type="hidden" name="_csrf" value={staff.csrf} />
      <h2>{title}</h2>
      <p class="muted">{hint}</p>
      <div class="sk-line"><input name="qty" type="number" inputmode="numeric" min={min} max={max} step="1" autocomplete="off" aria-label={title} required /><button class="btn primary">{label}</button></div>
    </form>
  );
  return (
    <AdminLayout title={`Tồn kho ${r.sku}`} staff={staff} nav="stock" parent={{ path: BASE, title: 'Tồn kho' }}>
      <Assets />
      <p><a class="btn" href={BASE}>← Tồn kho</a></p>
      <FlashMsg f={flash} />
      <div class="sk-head"><Thumb r={r} /><div><h1>{r.name}</h1><div class="sk-meta"><strong>{r.sku}</strong>{r.variant_name && <span>{r.variant_name}</span>}<StockState r={r} />{r.status !== 'active' && <span class="sk-tag">{STATUS_VI[r.status] ?? r.status}</span>}</div></div></div>
      <dl class="sk-stats">
        <div><dt>Tồn kho</dt><dd>{r.on_hand ?? <span class="none">Chưa nhập</span>}</dd></div>
        <div><dt>Luân chuyển</dt><dd>{r.in_transit}</dd></div>
        {tracked && <><div><dt>Đang giữ cho đơn</dt><dd>{r.reserved}</dd></div><div><dt>Có thể bán</dt><dd>{available(r)}</dd></div></>}
      </dl>
      <p class="muted">Luân chuyển là hàng đã rời kho, đang giao cho khách hoặc đang hoàn về. Số này đã trừ khỏi tồn kho.</p>
      <p class="muted">{!tracked ? 'Chưa nhập tồn, nên hệ thống không chặn bán và không trừ kho.' : r.allow_backorder ? 'Khi hết hàng, khách vẫn đặt được mã này.' : 'Khi hết hàng, mã này ngừng nhận đơn.'}</p>
      {can(staff, 'inventory.write') && (
        <div class="grid2">
          {tracked && form('nhap', 'Nhập kho', 'Cộng thêm số hàng mới về vào tồn.', 'Nhập kho', 1, 100000)}
          {form('kiem-ke', tracked ? 'Kiểm kê' : 'Nhập tồn', tracked ? 'Đếm hàng thực có trong kho, gồm cả hàng đang giữ cho đơn, không tính hàng đang luân chuyển.' : 'Nhập số lượng đang có trong kho để bắt đầu theo dõi, không tính hàng đang luân chuyển.', 'Lưu số đếm', 0, 1000000)}
        </div>
      )}
      <section class="ad-card">
        <h2>Lịch sử</h2>
        {h.rows.length === 0 ? <p class="muted">Chưa có thay đổi nào.</p> : (
          <ul class="sk-moves">
            {h.rows.map((m) => (
              <li>
                <div>
                  {REASON_VI[m.reason] ?? m.reason}{m.order_code && <> {can(staff, 'orders.read') ? <a href={`/quan-tri/don-hang/${m.order_code}`}>{m.order_code}</a> : m.order_code}</>}
                  <small>{fmtTime(m.created_at)} · {m.staff_name ?? 'Hệ thống'}</small>
                </div>
                <div class="num">
                  {m.delta_on_hand !== 0 && <strong class={m.delta_on_hand > 0 ? 'up' : 'down'}>{signed(m.delta_on_hand)}</strong>}
                  {m.delta_reserved !== 0 && <small>Đang giữ {signed(m.delta_reserved)}</small>}
                </div>
              </li>
            ))}
          </ul>
        )}
        {h.rows.length === 30 && <p class="muted">Chỉ hiện 30 thay đổi gần nhất.</p>}
      </section>
    </AdminLayout>
  );
}
