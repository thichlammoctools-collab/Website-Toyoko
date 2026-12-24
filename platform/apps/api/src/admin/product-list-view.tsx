import { LOW_STOCK } from '../data/admin-stock';
import type { AdminCategory } from '../data/admin-categories';
import type { listProducts, ProductSort, ProductTab } from '../data/admin-catalog';
import { formatVnd } from '@toyoko/shared';
import { can, type Staff } from './auth';
import { Pager, splitName } from './pager';
import { Thumb } from './thumb';
import { AdminLayout, EmptyList, FindBox, FlashMsg, Label, PageHead, STATUS_VI, type Flash } from './views';

interface ProductFilter { q?: string; tab?: ProductTab; category?: string; sort?: ProductSort }
const BASE = '/quan-tri/san-pham';
const TABS: [ProductTab | undefined, string][] = [[undefined, 'Tất cả'], ['dang-ban', 'Đang bán'], ['nhap', 'Nháp'], ['an', 'Ẩn'], ['het-hang', 'Hết hàng']];
const SORTS: [ProductSort, string][] = [['', 'Mới cập nhật'], ['ten', 'Tên A đến Z'], ['gia-tang', 'Giá thấp trước'], ['gia-giam', 'Giá cao trước']];
const params = (f: ProductFilter) => Object.fromEntries(Object.entries({ loc: f.tab, dm: f.category, sap: f.sort }).filter((e): e is [string, string] => !!e[1]));

function Stock({ n }: { n: number | null }) {
  if (n == null) return <span class="muted none">Chưa theo dõi</span>;
  if (n <= 0) return <span class="out">Hết hàng</span>;
  return <span class={n <= LOW_STOCK ? 'warn' : undefined}>Còn {n}</span>;
}

export function ProductsPage({ staff, rows, counts, total, page, pages, filter, categories, flash }: Awaited<ReturnType<typeof listProducts>> & { staff: Staff; filter: ProductFilter; categories: AdminCategory[]; flash?: Flash }) {
  const canEdit = can(staff, 'products.write');
  const stock = can(staff, 'inventory.read');
  const href = (o: ProductFilter) => {
    const s = new URLSearchParams({ ...params({ ...filter, ...o }), ...(filter.q ? { q: filter.q } : {}) }).toString();
    return s ? `${BASE}?${s}` : BASE;
  };
  const tabs = TABS.filter(([k]) => stock || k !== 'het-hang');
  return (
    <AdminLayout title="Sản phẩm" staff={staff} nav="products">
      <PageHead title="Sản phẩm" count={`${counts.all} sản phẩm`}>{canEdit && <a href={`${BASE}/moi`} class="btn primary"><Label full="+ Thêm sản phẩm" short="+ Thêm" /></a>}</PageHead>
      <FlashMsg f={flash} />
      <nav class="tabs tabs-count" aria-label="Lọc sản phẩm">
        {tabs.map(([k, label]) => <a href={href({ tab: k })} class={filter.tab === k ? 'on' : ''} aria-current={filter.tab === k ? 'page' : undefined}>{label} <b>{counts[k ?? 'all']}</b></a>)}
      </nav>
      <form method="get" action={BASE} class="ad-card toolbar lt-filter" data-autosubmit>
        {filter.tab && <input type="hidden" name="loc" value={filter.tab} />}
        <div class="ad-search"><FindBox q={filter.q} placeholder="Tìm tên, mã SKU" /></div>
        <select name="dm" aria-label="Danh mục"><option value="">Mọi danh mục</option>{categories.map((c) => <option value={c.id} selected={c.id === filter.category}>{c.name}</option>)}</select>
        <select name="sap" aria-label="Sắp xếp">{SORTS.map(([k, label]) => <option value={k} selected={k === (filter.sort ?? '')}>{label}</option>)}</select>
      </form>
      {rows.length === 0 ? <EmptyList title={filter.q ? `Không có sản phẩm nào khớp “${filter.q}”` : filter.tab || filter.category ? 'Không có sản phẩm nào ở mục này' : 'Chưa có sản phẩm nào'} text={filter.q ? 'Thử tên hoặc mã SKU khác.' : undefined}>{(filter.q || filter.tab || filter.category) && <a class="btn" href={BASE}>Xem tất cả</a>}</EmptyList> : (
      <div class={stock ? 'lt lt-products' : 'lt lt-products no-stock'}>
        <div class="lt-head" aria-hidden="true"><span>Ảnh</span><span>Sản phẩm</span><span>Danh mục</span><span>SKU</span><span class="num">Giá bán lẻ</span>{stock && <span class="num">Tồn kho</span>}<span>Trạng thái</span></div>
        <ul>{rows.map((r) => {
          const [name, spec] = splitName(r.name);
          return (
            <li>
              <Thumb image={r.image_key} />
              <div class="lt-name"><a href={`${BASE}/${r.id}`}>{name}</a>{spec && <small>{spec}</small>}</div>
              <div class="lt-cat">{r.category_name ?? '—'}</div>
              <div class="lt-sku">{r.skus}</div>
              <div class="num lt-price"><strong>{r.price ? formatVnd(r.price) : 'Liên hệ'}</strong></div>
              {stock && <div class="num lt-stock"><Stock n={r.available} /></div>}
              <div class="lt-st"><span class={`st ${r.status === 'active' ? 'st-completed' : r.status === 'draft' ? 'st-pending_confirm' : ''}`}>{r.status === 'discontinued' ? 'Ngừng bán' : STATUS_VI[r.status] ?? r.status}</span></div>
            </li>
          );
        })}</ul>
      </div>
      )}
      <Pager base={BASE} q={filter.q} extra={params(filter)} page={page} pages={pages} total={total} />
    </AdminLayout>
  );
}
