import { can, type Staff } from './auth';
import type { AdminCategory } from '../data/admin-categories';
import { AdminLayout, EmptyList, FindBox, type Flash, FlashMsg, Label, PageHead } from './views';
import { mediaUrl } from '../web/format';
import { Ic } from './icons';
import { finder } from '../lib/find-text';

export interface CategoryForm { id: string; values: Record<string, unknown> }
const VIEWS: { key: string; label: string; has: (r: AdminCategory) => boolean }[] = [
  { key: '', label: 'Tất cả', has: () => true },
  { key: 'dang-hien', label: 'Đang hiện', has: (r) => !!r.is_visible },
  { key: 'dang-an', label: 'Đang ẩn', has: (r) => !r.is_visible },
  { key: 'trong', label: 'Chưa có sản phẩm', has: (r) => !r.product_count },
];
export function CategoriesPage({ staff, rows: all, flash, siteOrigin, open, q, state }: { staff: Staff; rows: AdminCategory[]; flash?: Flash; siteOrigin?: string; open?: CategoryForm; q?: string; state?: string }) {
  const view = VIEWS.find((v) => v.key === state) ?? VIEWS[0]!;
  const match = finder(q);
  const found = all.filter((r) => match(r.name, r.slug, r.description));
  const rows = found.filter(view.has);
  const href = (key: string) => { const u = new URLSearchParams({ ...(key ? { loc: key } : {}), ...(q ? { q } : {}) }).toString(); return `/quan-tri/danh-muc${u ? '?' + u : ''}`; };
  const w = can(staff, 'products.write');
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const inDialog = !!open && (open.id === 'new' || rows.some((r) => r.id === open.id));
  const Thumb = ({ r }: { r: AdminCategory }) => (r.image_key || r.cover_key
    ? <img class="cat-img" src={mediaUrl(r.image_key || r.cover_key)} alt="" loading="lazy" width="56" height="56" />
    : <span class="cat-img none" aria-hidden="true"><Ic name="box" size={20} /></span>);
  const dialog = (id: string, title: string, r?: AdminCategory) => {
    const typed = open?.id === id ? open.values : undefined;
    const val = (k: 'name' | 'slug' | 'sort_order' | 'description') => (typed ? String(typed[k] ?? '') : String(r?.[k] ?? (k === 'sort_order' ? 0 : '')));
    const visible = typed ? !!typed.is_visible : r ? !!r.is_visible : true;
    const shown = r?.image_key || r?.cover_key;
    return (
      <dialog id={`cat-${id}`} class="ad-dialog pp-dialog" aria-label={title} open={open?.id === id}>
        <div class="ad-dialog-head"><h2>{title}</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
        {open?.id === id && <FlashMsg f={flash} />}
        <form method="post" action={r ? `/quan-tri/danh-muc/${r.id}` : '/quan-tri/danh-muc'} enctype="multipart/form-data" class="cat-form" data-img-field>{csrf}
          <span class="cat-label">Ảnh danh mục (không bắt buộc)</span>
          <div class="cat-photo">
            <span class="cat-preview" data-img-preview data-fallback={r?.cover_key ? mediaUrl(r.cover_key) : ''}>{shown ? <img src={mediaUrl(shown)} alt="" /> : <Ic name="box" size={28} />}</span>
            <div>
              <span class="cat-photo-btns">
                <label class="btn sm cat-pick"><span data-img-label>{r?.image_key ? 'Đổi ảnh' : 'Chọn ảnh'}</span><input type="file" name="image" accept="image/png,image/jpeg,image/webp" /></label>
                <button type="button" class="btn sm danger" data-img-clear hidden={!r?.image_key}>Bỏ ảnh</button>
              </span>
              <input type="hidden" name="remove_image" value="" data-img-remove />
              <span class="hint">JPG, PNG, WebP, tối đa 5 MB. Nên dùng ảnh nền trắng.</span>
              <span class="hint">Chưa chọn thì web lấy ảnh sản phẩm mới nhất trong danh mục.</span>
            </div>
          </div>
          <label>Tên danh mục<input name="name" value={val('name')} required minlength={2} maxlength={100} placeholder="Ví dụ: Máy khoan pin" /></label>
          <label>Đường dẫn (để trống sẽ tự tạo theo tên)<input name="slug" value={val('slug')} maxlength={100} placeholder="may-khoan-pin" /></label>
          <label>Thứ tự hiển thị<input name="sort_order" type="number" value={val('sort_order')} /></label>
          <label>Mô tả ngắn (tuỳ chọn)<textarea name="description" rows={2} maxlength={500}>{val('description')}</textarea></label>
          <label class="radio"><input type="checkbox" name="is_visible" value="1" checked={visible} /> Hiển thị trên website</label>
          <div class="cat-foot"><button type="button" class="btn" data-dialog-close>Huỷ</button><button class="btn primary">{r ? 'Lưu' : 'Tạo danh mục'}</button></div>
        </form>
      </dialog>
    );
  };
  return (
    <AdminLayout title="Danh mục" staff={staff} nav="categories">
      <PageHead title="Danh mục" count={`${all.length} danh mục`} sub="Ảnh, tên và thứ tự hiển thị trên website.">
        {w && <button type="button" class="btn primary" data-dialog="cat-new"><Label full="+ Tạo danh mục" short="+ Tạo" /></button>}
      </PageHead>
      {!inDialog && <FlashMsg f={flash} />}
      {w && dialog('new', 'Tạo danh mục mới')}
      {all.length > 0 && (
        <section class="ad-card toolbar">
          <form class="ad-search" method="get" action="/quan-tri/danh-muc">{view.key && <input type="hidden" name="loc" value={view.key} />}<FindBox q={q} placeholder="Tên hoặc đường dẫn danh mục" /></form>
          <div class="tabs">{VIEWS.map((v) => <a href={href(v.key)} class={v === view ? 'on' : ''} aria-current={v === view ? 'page' : undefined}>{v.label} <b>{found.filter(v.has).length}</b></a>)}</div>
        </section>
      )}
      {all.length > 0 && rows.length === 0 ? <EmptyList title="Không có danh mục phù hợp" text="Thử từ khác hoặc bỏ bộ lọc."><a class="btn" href="/quan-tri/danh-muc">Xem tất cả</a></EmptyList>
        : rows.length === 0 ? <EmptyList title="Chưa có danh mục nào" text="Thêm danh mục để nhóm sản phẩm trên website.">{w && <button type="button" class="btn primary" data-dialog="cat-new">+ Tạo danh mục</button>}</EmptyList> : (
        <div class="cat-list">
          <div class="cat-row cat-head" aria-hidden="true"><span>Ảnh</span><span>Tên danh mục</span><span>Đường dẫn</span><span class="num">Thứ tự</span><span class="num">Sản phẩm</span><span>Hiển thị</span><span /></div>
          {rows.map((r) => (
            <div class="cat-row">
              <Thumb r={r} />
              <div class="cat-name"><strong>{r.name}</strong>{r.description && <div class="muted cat-desc">{r.description}</div>}<small class={r.image_key || r.cover_key ? 'cat-src' : 'warn'}>{r.image_key ? 'Ảnh riêng' : r.cover_key ? 'Ảnh lấy từ sản phẩm' : 'Chưa có ảnh'}</small></div>
              <a class="cat-slug" href={`${siteOrigin ?? ''}/danh-muc/${r.slug}`} target="_blank" rel="noopener" aria-label={`Xem ${r.name} trên website`}><span class="full">{r.slug}</span><span class="short">Xem web ↗</span></a>
              <span class="cat-order num"><i>Thứ tự </i>{r.sort_order}</span>
              <span class="cat-qty num">{r.product_count}<i> sản phẩm</i></span>
              <span class="cat-state">{r.is_visible ? <span class="st st-completed">Đang hiện</span> : <span class="st">Đang ẩn</span>}</span>
              {w && (
                <div class="cat-act">
                  <button type="button" class="btn sm" data-dialog={`cat-${r.id}`} aria-label={`Sửa ${r.name}`}>Sửa</button>
                  <form method="post" action={`/quan-tri/danh-muc/${r.id}/xoa`} class="cat-del" data-confirm={`Xoá danh mục "${r.name}"? ${r.product_count ? `${r.product_count} sản phẩm sẽ không còn thuộc danh mục nào. ` : ''}Hành động này không hoàn tác được.`}>{csrf}<button class="btn sm danger">Xoá</button></form>
                </div>
              )}
              {w && dialog(r.id, 'Sửa danh mục', r)}
            </div>
          ))}
        </div>
      )}
    </AdminLayout>
  );
}
