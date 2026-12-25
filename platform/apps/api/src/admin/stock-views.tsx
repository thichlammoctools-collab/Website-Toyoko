import type { Staff } from './auth';
import { can } from './auth';
import { LOW_STOCK, type listStock, type StockFilter, type StockRow } from '../data/admin-stock';
import { Pager, splitName } from './pager';
import { EmptyList, PageHead, FindBox, AdminLayout, FlashMsg, Label, STATUS_VI, type Flash } from './views';

interface View { q?: string; page: number; loc?: StockFilter }
export const BASE = '/quan-tri/ton-kho';
export const stockQuery = (v: Partial<View> & { ok?: string }) => {
  const u = new URLSearchParams();
  if (v.loc) u.set('loc', v.loc);
  if (v.q) u.set('q', v.q);
  if (v.page && v.page > 1) u.set('page', String(v.page));
  if (v.ok) u.set('ok', v.ok);
  const s = u.toString();
  return s ? `?${s}` : '';
};

const FILTERS: [StockFilter | undefined, string, string?][] = [[undefined, 'Tất cả'], ['can-nhap', 'Cần nhập'], ['du-hang', 'Đủ hàng'], ['chua-theo-doi', 'Chưa theo dõi'], ['an-sap-het', 'Đang ẩn, sắp hết', 'Ẩn, sắp hết']];
/** Như splitName, thêm dạng "Tên (bộ gồm…)": phần trong ngoặc xuống dòng phụ để tên không bị cắt giữa chừng. */
const nameParts = (name: string): [string, string] => {
  const at = name.includes(' – ') || !name.endsWith(')') ? -1 : name.indexOf(' (');
  return at < 0 ? splitName(name) : [name.slice(0, at), name.slice(at + 2, -1)];
};
export const available = (r: StockRow) => (r.on_hand ?? 0) - (r.reserved ?? 0);

export function StockState({ r }: { r: StockRow }) {
  if (r.on_hand == null) return <span class="sk-tag">Chưa theo dõi</span>;
  const n = available(r);
  if (n <= 0) return <span class="sk-tag out">Hết hàng</span>;
  return n <= LOW_STOCK ? <span class="sk-tag low">Sắp hết</span> : <span class="sk-tag good">Đủ hàng</span>;
}
export const Thumb = ({ r }: { r: StockRow }) => <img class="sk-img" src={r.image_key ? `/media/${r.image_key}` : '/assets/placeholder.svg'} alt="" loading="lazy" width="56" height="56" />;
export const Assets = () => <><link rel="stylesheet" href="/assets/admin-stock.css?v=8" /><script src="/assets/admin-stock.js?v=2" defer></script></>;

/** Nút mở hộp nhập số ngay tại danh sách; không có JavaScript thì dẫn tới biểu mẫu ở trang chi tiết. */
export const ActionButton = ({ r, mode, label, primary, main }: { r: StockRow; mode: 'nhap' | 'kiem-ke'; label: string; primary?: boolean; /** Nút chính của trang chi tiết: nền đỏ. */ main?: boolean }) => (
  <a class={main ? 'btn primary' : primary ? 'btn sk-in' : 'btn'} href={`${BASE}/${r.variant_id}#${mode}`} data-stock={mode} data-id={r.variant_id} data-sku={r.sku} data-name={r.name} data-on-hand={r.on_hand ?? ''} data-reserved={r.reserved ?? 0} data-transit={r.in_transit} aria-label={`${label} ${r.sku}`}>{label}</a>
);

/** Hộp nhập số cho Nhập kho và Kiểm kê; `query` nối vào địa chỉ gửi để quay lại đúng chỗ cũ. */
export const StockDialog = ({ staff, query }: { staff: Staff; query: string }) => (
  <dialog class="sk-dialog" aria-labelledby="sk-dialog-title" data-base={BASE} data-query={query}>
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
);

export function StockPage({ staff, rows, warehouse, counts, pages, view, flash }: Awaited<ReturnType<typeof listStock>> & { staff: Staff; view: View; flash?: Flash }) {
  const w = can(staff, 'inventory.write') && !!warehouse;
  const href = (o: Partial<View>) => BASE + stockQuery({ ...view, page: 1, ...o });
  return (
    <AdminLayout title="Tồn kho" staff={staff} nav="stock">
      <Assets />
      <PageHead title="Tồn kho" count={`${counts.all} mã`} sub={warehouse?.name ?? 'Chưa có kho nào đang hoạt động'}>{w && counts['chua-theo-doi'] > 0 && <a class="btn primary" href={`${BASE}/nhap-ton-dau`}><Label full="Nhập tồn đầu nhiều mã" short="Nhập tồn đầu" /></a>}<a class="btn" href={`${BASE}/truy-vet`}><Label full="Truy vết xuất nhập kho" short="Truy vết" /></a></PageHead>
      <div class="sk-flash"><FlashMsg f={flash} /></div>
      <nav class="tabs tabs-count sk-tabs" aria-label="Lọc tồn kho">
        {FILTERS.filter(([k]) => k !== 'an-sap-het' || counts['an-sap-het'] > 0).map(([k, label, short]) => <a href={href({ loc: k })} class={view.loc === k ? 'on' : ''} aria-current={view.loc === k ? 'page' : undefined}>{short ? <Label full={label} short={short} /> : label} <b>{counts[k ?? 'all']}</b></a>)}
      </nav>
      <section class="ad-card toolbar">
      <form class="ad-search" method="get" action={BASE}>
        {view.loc && <input type="hidden" name="loc" value={view.loc} />}
        <FindBox q={view.q} placeholder="Tìm tên, mã SKU" />
      </form>
      </section>
      {view.loc === 'chua-theo-doi' && counts['chua-theo-doi'] > 0 && <p class="sk-note">Các mã này chưa nhập tồn, nên hệ thống không chặn bán và không trừ kho. Nhập số lượng đang có để bắt đầu theo dõi.{w && <> <a href={`${BASE}/nhap-ton-dau`}>Nhập nhiều mã một lần</a></>}</p>}
      {rows.length === 0 ? (
        <EmptyList title={view.q ? `Không tìm thấy mã nào khớp “${view.q}”` : view.loc === 'can-nhap' ? 'Không có mã nào cần nhập thêm' : 'Không có mã nào ở mục này'}>{(view.q || view.loc) && <a class="btn" href={BASE}>Xem tất cả</a>}</EmptyList>
      ) : (
        <div class="sk-table">
        <div class="sk-row sk-header" aria-hidden="true"><span class="sk-img">Ảnh</span><span class="sk-info">Sản phẩm</span><div class="sk-qty"><span>Tồn kho</span><span>Luân chuyển</span><span>Có thể bán</span></div><span class="sk-act"></span></div>
        <ul class="sk-list">
          {rows.map((r) => { const [name, spec] = nameParts(r.name); const more = [r.reserved && `Đang giữ ${r.reserved}`, r.in_transit && `Luân chuyển ${r.in_transit}`].filter(Boolean).join(' · '); return (
            <li class={r.on_hand == null ? 'sk-row none' : 'sk-row'} id={`v-${r.variant_id}`}>
              <Thumb r={r} />
              <div class="sk-info">
                <a class="sk-name" href={`${BASE}/${r.variant_id}`} title={r.name}>{name}</a>
                {spec && <p class="sk-spec">{spec}</p>}
                <div class="sk-meta"><strong>{r.sku}</strong>{r.variant_name && <span>{r.variant_name}</span>}<StockState r={r} />{r.status !== 'active' && <span class="sk-tag">{STATUS_VI[r.status] ?? r.status}</span>}{more && <span class="sk-more">{more}</span>}</div>
              </div>
              <dl class="sk-qty">
                <div><dt><Label full="Tồn kho" short="Tồn" /></dt><dd>{r.on_hand ?? <span class="none">—</span>}</dd></div>
                <div class="sk-transit"><dt>Luân chuyển</dt><dd class={r.in_transit ? undefined : 'zero'}>{r.in_transit}</dd></div>
                <div><dt><Label full="Có thể bán" short="Bán được" /></dt><dd class={r.on_hand != null && available(r) <= 0 ? 'out' : ''}>{r.on_hand == null ? '—' : available(r)}</dd>{!!r.reserved && <small>Đang giữ {r.reserved}</small>}</div>
              </dl>
              <div class="sk-act">
                <a class="btn sk-trace" href={`${BASE}/${r.variant_id}`} aria-label={`Truy vết ${r.sku}`}>Truy vết</a>
                {w && (r.on_hand == null ? <ActionButton r={r} mode="kiem-ke" label="Nhập tồn" />
                  : <><ActionButton r={r} mode="kiem-ke" label="Kiểm kê" /><ActionButton r={r} mode="nhap" label="Nhập kho" primary /></>)}
              </div>
            </li>
          ); })}
        </ul>
        </div>
      )}
      <Pager page={view.page} pages={pages} total={counts[view.loc ?? 'all']} href={(p) => BASE + stockQuery({ ...view, page: p })} />
      {w && <StockDialog staff={staff} query={stockQuery(view)} />}
    </AdminLayout>
  );
}

/** Nhập tồn đầu cho mọi mã chưa theo dõi trong một lần lưu. */
export function OpeningStockPage({ staff, rows, values, flash }: { staff: Staff; rows: Omit<StockRow, 'in_transit'>[]; values?: Record<string, unknown>; flash?: Flash }) {
  return (
    <AdminLayout title="Nhập tồn đầu" staff={staff} nav="stock" parent={{ path: BASE, title: 'Tồn kho' }}>
      <Assets />
      <PageHead title="Nhập tồn đầu" count={`${rows.length} mã`} back={{ path: BASE, title: 'Tồn kho' }} sub="Đếm hàng thật trong kho rồi ghi vào đây. Ô để trống thì mã đó vẫn chưa được theo dõi." />
      <FlashMsg f={flash} />
      {rows.length === 0 ? <EmptyList title="Mọi mã đã được theo dõi tồn"><a class="btn" href={BASE}>Về Tồn kho</a></EmptyList> : (
        <form method="post" action={`${BASE}/nhap-ton-dau`}>
          <input type="hidden" name="_csrf" value={staff.csrf} />
          <p class="sk-note">Từ lúc lưu, hệ thống trừ kho theo đơn và chặn bán khi hết hàng, trừ mã có tích "Cho đặt khi hết hàng".</p>
          <ul class="sk-open">
            {rows.map((r) => (
              <li>
                <img class="sk-img" src={r.image_key ? `/media/${r.image_key}` : '/assets/placeholder.svg'} alt="" loading="lazy" width="48" height="48" />
                <label for={`q-${r.variant_id}`}><strong>{r.name}</strong><small>{r.sku}{r.variant_name ? ` · ${r.variant_name}` : ''}{r.status !== 'active' ? ` · ${STATUS_VI[r.status] ?? r.status}` : ''}</small></label>
                <input id={`q-${r.variant_id}`} name={`qty_${r.variant_id}`} type="number" inputmode="numeric" min="0" max="1000000" step="1" value={String(values?.[`qty_${r.variant_id}`] ?? '')} placeholder="SL" aria-label={`Số lượng ${r.sku}`} autocomplete="off" />
              </li>
            ))}
          </ul>
          <div class="sk-open-foot"><a class="btn" href={BASE}>Huỷ</a><button class="btn primary">Lưu tồn đầu</button></div>
        </form>
      )}
    </AdminLayout>
  );
}
