import { formatVnd } from '@toyoko/shared';
import { type AdminPost, type AdminPostCategory, type listPostsAdmin, MAX_POST_PRODUCTS, postState, type PostState, type PostTab } from '../data/admin-posts';
import { listOf, type promotionProducts } from '../data/promotions';
import { sanitizePostHtml } from '../lib/post-html';
import { VN_OFFSET } from '../lib/vn-time';
import { mediaUrl } from '../web/format';
import type { Staff } from './auth';
import { Ic } from './icons';
import { Pager } from './pager';
import { Choice, Picker } from './promo-views';
import { Thumb } from './thumb';
import { AdminLayout, EmptyList, FindBox, type Flash, FlashMsg, fmtTime, Label, PageHead } from './views';
import { raw } from 'hono/html';

const BASE = '/quan-tri/bai-viet';
const CATS = `${BASE}/danh-muc`;
const POSTS = { path: BASE, title: 'Bài viết' };
const Css = () => <><link rel="stylesheet" href="/assets/admin-promo.css?v=4" /><link rel="stylesheet" href="/assets/admin-post.css?v=1" /></>;
const STATE: Record<PostState, [label: string, cls: string]> = { live: ['Đã đăng', 'st-completed'], scheduled: ['Hẹn giờ', 'st-confirmed'], draft: ['Nháp', 'st-pending_confirm'] };
const State = ({ s }: { s: PostState }) => <span class={`st ${STATE[s][1]}`}>{STATE[s][0]}</span>;
export const shortTime = (ms: number | null) => (ms ? new Date(ms).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

// ───────────── Danh sách ─────────────
interface PostFilter { q?: string; tab?: PostTab; category?: string }
const TABS: [PostTab | undefined, string][] = [[undefined, 'Tất cả'], ['da-dang', 'Đã đăng'], ['hen-gio', 'Hẹn giờ'], ['nhap', 'Nháp']];
const params = (f: PostFilter) => Object.fromEntries(Object.entries({ loc: f.tab, dm: f.category }).filter((e): e is [string, string] => !!e[1]));

export function PostsPage({ staff, rows, counts, total, page, pages, filter, categories, now, flash }: Awaited<ReturnType<typeof listPostsAdmin>> & { staff: Staff; filter: PostFilter; categories: AdminPostCategory[]; now: number; flash?: Flash }) {
  const href = (tab?: PostTab) => { const s = new URLSearchParams({ ...params({ ...filter, tab }), ...(filter.q ? { q: filter.q } : {}) }).toString(); return s ? `${BASE}?${s}` : BASE; };
  const filtered = !!(filter.q || filter.tab || filter.category);
  return (
    <AdminLayout title="Bài viết" staff={staff} nav="posts">
      <Css />
      <PageHead title="Bài viết" count={`${counts.all} bài`} sub="Bài đã đăng hiện ở mục Bài viết trên website và tự vào sitemap cho Google."><a class="btn" href={CATS}>Danh mục bài</a><a class="btn primary" href={`${BASE}/moi`}><Label full="+ Viết bài mới" short="+ Viết bài" /></a></PageHead>
      <FlashMsg f={flash} />
      <nav class="tabs tabs-count" aria-label="Lọc bài viết">
        {TABS.map(([k, label]) => <a href={href(k)} class={filter.tab === k ? 'on' : ''} aria-current={filter.tab === k ? 'page' : undefined}>{label} <b>{counts[k ?? 'all']}</b></a>)}
      </nav>
      <form method="get" action={BASE} class="ad-card toolbar lt-filter post-filter" data-autosubmit>
        {filter.tab && <input type="hidden" name="loc" value={filter.tab} />}
        <div class="ad-search"><FindBox q={filter.q} placeholder="Tìm tiêu đề bài viết" /></div>
        <select name="dm" aria-label="Danh mục bài"><option value="">Mọi danh mục</option>{categories.map((c) => <option value={c.id} selected={c.id === filter.category}>{c.name}</option>)}</select>
      </form>
      {rows.length === 0 ? <EmptyList title={filtered ? 'Không có bài viết phù hợp' : 'Chưa có bài viết nào'} text={filtered ? 'Thử từ khác hoặc bỏ bộ lọc.' : 'Viết bài đầu tiên để khách tìm thấy website trên Google.'}>{filtered ? <a class="btn" href={BASE}>Xem tất cả</a> : <a class="btn primary" href={`${BASE}/moi`}>+ Viết bài mới</a>}</EmptyList> : (
        <div class="lt lt-posts">
          <div class="lt-head" aria-hidden="true"><span>Ảnh</span><span>Bài viết</span><span>Danh mục</span><span>Thời gian</span><span>Trạng thái</span></div>
          <ul>{rows.map((r) => {
            const s = postState(r, now);
            return (
              <li>
                <Thumb image={r.cover_r2_key} />
                <div class="lt-name"><a href={`${BASE}/${r.id}`}>{r.title}</a><small>/tin-tuc/{r.slug}</small></div>
                <div class="lt-cat">{r.category_name ?? 'Chưa phân loại'}</div>
                <div class="lt-on">{s === 'draft' ? `Sửa ${shortTime(r.updated_at)}` : shortTime(r.published_at)}</div>
                <div class="lt-st"><State s={s} /></div>
              </li>
            );
          })}</ul>
        </div>
      )}
      <Pager base={BASE} q={filter.q} extra={params(filter)} page={page} pages={pages} total={total} />
    </AdminLayout>
  );
}

// ───────────── Soạn bài ─────────────
export type PostValues = Record<string, unknown>;
const inputTime = (ms: number) => new Date(ms + VN_OFFSET).toISOString().slice(0, 16);
export const postValues = (p: AdminPost | undefined, now: number): PostValues => {
  if (!p) return { mode: 'draft', product: [] };
  const s = postState(p, now);
  return { ...p, cover_key: p.cover_r2_key, product: p.products, mode: s === 'live' ? 'now' : s === 'scheduled' ? 'later' : 'draft', publish_at: s === 'scheduled' ? inputTime(p.published_at!) : '' };
};

const TOOLS: [cmd: string, label: string, title: string][][] = [
  [['h2', 'Đề mục', 'Đề mục lớn'], ['h3', 'Đề mục nhỏ', 'Đề mục nhỏ'], ['p', 'Đoạn văn', 'Đoạn văn thường']],
  [['bold', 'B', 'In đậm (Ctrl+B)'], ['italic', 'I', 'In nghiêng (Ctrl+I)']],
  [['ul', '• Danh sách', 'Danh sách chấm đầu dòng'], ['ol', '1. Đánh số', 'Danh sách đánh số'], ['blockquote', '❝ Trích dẫn', 'Trích dẫn']],
  [['link', 'Chèn link', 'Chèn hoặc sửa link (Ctrl+K)'], ['image', 'Chèn ảnh', 'Chèn ảnh vào bài']],
  [['undo', '↶', 'Hoàn tác'], ['redo', '↷', 'Làm lại'], ['clear', 'Xoá định dạng', 'Xoá định dạng chữ đang chọn']],
];

export function PostFormPage({ staff, id, v, saved, categories, products, siteOrigin, flash }: {
  staff: Staff; id?: string; v: PostValues; saved?: { title: string; slug: string; state: PostState; at: number | null }; categories: AdminPostCategory[]; products: Awaited<ReturnType<typeof promotionProducts>>; siteOrigin?: string; flash?: Flash;
}) {
  const t = (k: string) => (v[k] == null ? '' : String(v[k]));
  const html = sanitizePostHtml(t('content_html'));
  const picked = listOf(v.product);
  // Sản phẩm đã chọn đứng đầu, đúng thứ tự đã lưu.
  const at = (x: string) => { const i = picked.indexOf(x); return i < 0 ? picked.length : i; };
  const rows = [...products].sort((a, b) => at(a.id) - at(b.id));
  const title = saved ? 'Sửa bài viết' : 'Viết bài mới';
  return (
    <AdminLayout title={saved?.title ?? title} staff={staff} nav="posts" parent={POSTS}>
      <Css />
      <PageHead title={title} back={POSTS} sub={saved && <><State s={saved.state} /> {saved.state === 'scheduled' ? `Tự đăng lúc ${shortTime(saved.at)}` : saved.state === 'live' ? `Đăng lúc ${shortTime(saved.at)}` : 'Khách chưa xem được bài này'}</>}>
        {saved && (saved.state === 'live' ? <a class="btn" href={`${siteOrigin ?? ''}/tin-tuc/${saved.slug}`} target="_blank" rel="noopener">Xem trên website</a> : <a class="btn" href={`${BASE}/${id}/xem`} target="_blank" rel="noopener">Xem trước</a>)}
        <button class="btn primary" form="post-form">Lưu bài</button>
      </PageHead>
      <FlashMsg f={flash} />
      <noscript><p class="alert">Trang soạn bài cần bật JavaScript trong trình duyệt.</p></noscript>
      <form method="post" action={id ? `${BASE}/${id}` : `${BASE}/moi`} id="post-form" class="pm pm-form post-form" data-pm-form data-new={saved ? undefined : ''}>
        <input type="hidden" name="_csrf" value={staff.csrf} />
        <div class="post-col">
          <section class="ad-card">
            <label>Tiêu đề bài viết<textarea name="title" rows={1} required minlength={5} maxlength={200} class="oneline post-title" placeholder="Ví dụ: Cách chọn máy khoan pin cho gia đình">{t('title')}</textarea></label>
            <span class="post-label" id="pe-label">Nội dung</span>
            <div class="pe" data-editor>
              <div class="pe-bar" role="toolbar" aria-label="Định dạng nội dung">
                {TOOLS.map((g) => <span>{g.map(([cmd, label, tip]) => <button type="button" data-cmd={cmd} title={tip} aria-label={tip} class={cmd === 'bold' ? 'pe-b' : cmd === 'italic' ? 'pe-i' : undefined}>{label}</button>)}</span>)}
              </div>
              <div class="pe-body" contenteditable role="textbox" aria-multiline="true" aria-labelledby="pe-label" data-body data-placeholder="Viết nội dung ở đây. Chép từ Word hoặc Google Docs vào vẫn giữ đề mục, chữ đậm, danh sách và bảng.">{raw(html)}</div>
              <textarea name="content_html" hidden data-content>{html}</textarea>
              <p class="pe-foot"><span data-words></span><span data-upload-state role="status"></span></p>
            </div>
          </section>
          <section class="ad-card">
            <label>Tóm tắt<textarea name="excerpt" rows={2} maxlength={300} placeholder="Một, hai câu nói bài này giúp gì cho khách">{t('excerpt')}</textarea><small>Hiện dưới tiêu đề và ở trang danh sách. Để trống thì danh sách lấy phần đầu của bài.</small></label>
          </section>
          <section class="ad-card" data-seo>
            <h2>Hiển thị trên Google</h2>
            <div class="g-prev"><small data-g-url></small><strong data-g-title></strong><span data-g-desc></span></div>
            <label>Tiêu đề cho Google<input name="meta_title" value={t('meta_title')} maxlength={160} placeholder="Để trống sẽ lấy tiêu đề bài viết" /></label>
            <p class="hint" data-count="meta_title" data-max="60"></p>
            <label>Mô tả cho Google<textarea name="meta_description" rows={3} maxlength={320} placeholder="Để trống sẽ lấy tóm tắt hoặc phần đầu của bài">{t('meta_description')}</textarea></label>
            <p class="hint" data-count="meta_description" data-max="160"></p>
            <label>Đường dẫn<input name="slug" value={t('slug')} maxlength={100} pattern="[a-z0-9]+(-[a-z0-9]+)*" title="Chữ thường không dấu, số và dấu gạch ngang" autocapitalize="none" autocomplete="off" placeholder="Tự tạo theo tiêu đề" /><small>{saved ? 'Đổi đường dẫn của bài đã đăng thì link cũ tự chuyển sang link mới.' : 'Tự tạo theo tiêu đề, bạn vẫn sửa lại được.'}</small></label>
          </section>
        </div>
        <div class="post-col">
          <section class="ad-card">
            <h2>Đăng bài</h2>
            <Choice legend="Khi lưu" name="mode" value={t('mode') || 'draft'} options={[['draft', 'Lưu nháp'], ['now', saved?.state === 'live' ? 'Đang đăng' : 'Đăng ngay'], ['later', 'Hẹn giờ']]} />
            <label data-show="mode=later">Đăng lúc (giờ Việt Nam)<input type="datetime-local" name="publish_at" value={t('publish_at')} /><small>Tới giờ bài tự hiện trên website, không cần mở trang quản trị.</small></label>
            <label>Danh mục bài<select name="category_id"><option value="">— Chưa phân loại —</option>{categories.map((c) => <option value={c.id} selected={c.id === t('category_id')}>{c.name}</option>)}</select></label>
            <p class="hint"><a href={CATS} target="_blank">Thêm, sửa danh mục bài</a></p>
          </section>
          <section class="ad-card" data-cover>
            <h2>Ảnh đại diện</h2>
            <input type="hidden" name="cover_key" value={t('cover_key')} />
            <div class="post-cover" data-cover-view>{t('cover_key') ? <img src={mediaUrl(t('cover_key'))} alt="" /> : <Ic name="box" size={28} />}</div>
            <div class="post-cover-acts"><label class="btn"><span data-cover-label>{t('cover_key') ? 'Đổi ảnh' : 'Chọn ảnh'}</span><input type="file" accept="image/png,image/jpeg,image/webp" data-cover-file /></label><button type="button" class="btn danger" data-cover-clear hidden={!t('cover_key')}>Bỏ ảnh</button></div>
            <p class="hint">Ảnh ngang, tỉ lệ 16:9, rộng từ 1200px là đẹp nhất khi chia sẻ Facebook, Zalo.</p>
            <label>Mô tả ảnh cho Google<input name="cover_alt" value={t('cover_alt')} maxlength={200} placeholder="Để trống sẽ lấy tiêu đề bài viết" /></label>
          </section>
          <section class="ad-card post-pick">
            <h2>Sản phẩm liên quan</h2>
            <p class="hint">Hiện ở cuối bài, chọn tối đa {MAX_POST_PRODUCTS} sản phẩm.</p>
            <Picker name="product" title="Chọn sản phẩm" picked={picked} rows={rows.map((p) => ({ id: p.id, label: p.name, sub: [p.skus, p.price ? formatVnd(p.price) : 'Liên hệ'].filter(Boolean).join(' · ') }))} />
          </section>
        </div>
      </form>
      {saved && (
        <details class="ad-card fold"><summary><h2>Xoá bài viết</h2></summary>
          <p class="muted">Bài và ảnh của bài sẽ mất hẳn. Muốn tạm ẩn khỏi website thì chọn Lưu nháp.</p>
          <form method="post" action={`${BASE}/${id}/xoa`} data-confirm={`Xoá bài "${saved.title}"? Hành động này không hoàn tác được.`}><input type="hidden" name="_csrf" value={staff.csrf} /><button class="btn danger">Xoá bài viết</button></form>
        </details>
      )}
      <div class="savebar" data-savebar><span data-save-state role="status">Có thay đổi chưa lưu</span><div><button class="btn primary" form="post-form">Lưu bài</button></div></div>

      <dialog id="pe-link" class="ad-dialog" aria-label="Chèn link">
        <div class="ad-dialog-head"><h2>Chèn link</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
        <form class="stack customer-form" data-link-form>
          <label>Chữ hiện trong bài<input name="text" maxlength={200} autocomplete="off" /></label>
          <label>Địa chỉ link<input name="href" required maxlength={1000} autocomplete="off" inputmode="url" placeholder="https://… hoặc /san-pham/…" /></label>
          <p class="err" role="alert" data-link-err></p>
          <div class="ad-dialog-foot post-dlg"><button type="button" class="btn danger" data-link-remove hidden>Bỏ link</button><button class="btn primary">Chèn link</button></div>
        </form>
      </dialog>
      <dialog id="pe-image" class="ad-dialog" aria-label="Ảnh trong bài">
        <div class="ad-dialog-head"><h2>Ảnh trong bài</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
        <form class="stack customer-form" data-image-form>
          <label data-image-pick>Chọn ảnh<input type="file" name="image" accept="image/png,image/jpeg,image/webp" /></label>
          <label>Mô tả ảnh<input name="alt" maxlength={200} autocomplete="off" placeholder="Ví dụ: Khoan tường gạch bằng máy T21100G" /><small>Google đọc dòng này để hiểu ảnh.</small></label>
          <p class="err" role="alert" data-image-err></p>
          <div class="ad-dialog-foot post-dlg"><button type="button" class="btn danger" data-image-remove hidden>Xoá ảnh</button><button class="btn primary" data-image-ok>Chèn ảnh</button></div>
        </form>
      </dialog>
      <script src="/assets/admin-promo.js?v=2" defer></script>
      <script src="/assets/post-form.js?v=1" defer></script>
    </AdminLayout>
  );
}

// ───────────── Danh mục bài ─────────────
export function PostCategoriesPage({ staff, rows, siteOrigin, flash, open }: { staff: Staff; rows: AdminPostCategory[]; siteOrigin?: string; flash?: Flash; open?: { id: string; values: Record<string, unknown> } }) {
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const dialog = (id: string, r?: AdminPostCategory) => {
    const typed = open?.id === id ? open.values : undefined;
    const val = (k: 'name' | 'slug' | 'description' | 'sort_order') => String((typed ? typed[k] : r?.[k]) ?? '');
    return (
      <dialog id={`pc-${id}`} class="ad-dialog pp-dialog" aria-label={r ? 'Sửa danh mục bài' : 'Tạo danh mục bài'} open={!!typed}>
        <div class="ad-dialog-head"><h2>{r ? 'Sửa danh mục bài' : 'Tạo danh mục bài'}</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
        {typed && <FlashMsg f={flash} />}
        <form method="post" action={r ? `${CATS}/${r.id}` : CATS} class="cat-form">{csrf}
          <label>Tên danh mục<input name="name" value={val('name')} required minlength={2} maxlength={100} placeholder="Ví dụ: Kinh nghiệm chọn máy" /></label>
          <label>Đường dẫn (để trống sẽ tự tạo theo tên)<input name="slug" value={val('slug')} maxlength={100} placeholder="kinh-nghiem-chon-may" autocapitalize="none" /></label>
          <label>Mô tả ngắn cho Google (tuỳ chọn)<textarea name="description" rows={2} maxlength={300}>{val('description')}</textarea></label>
          <label>Thứ tự hiển thị<input name="sort_order" type="number" min="0" value={val('sort_order') || '0'} /></label>
          <div class="cat-foot"><button type="button" class="btn" data-dialog-close>Huỷ</button><button class="btn primary">{r ? 'Lưu' : 'Tạo danh mục'}</button></div>
        </form>
      </dialog>
    );
  };
  return (
    <AdminLayout title="Danh mục bài" staff={staff} nav="posts" parent={POSTS}>
      <Css />
      <PageHead title="Danh mục bài" count={`${rows.length} danh mục`} back={POSTS} sub="Danh mục chỉ hiện trên website khi có bài đã đăng."><button type="button" class="btn primary" data-dialog="pc-new"><Label full="+ Tạo danh mục" short="+ Tạo" /></button></PageHead>
      {!open && <FlashMsg f={flash} />}
      {dialog('new')}
      {rows.length === 0 ? <EmptyList title="Chưa có danh mục bài nào" text="Ví dụ: Kinh nghiệm chọn máy, Hướng dẫn sử dụng, Tin tức."><button type="button" class="btn primary" data-dialog="pc-new">+ Tạo danh mục</button></EmptyList> : (
        <ul class="post-cats">
          {rows.map((r) => (
            <li>
              <div><strong>{r.name}</strong><small>{r.n} bài · <a href={`${siteOrigin ?? ''}/tin-tuc/danh-muc/${r.slug}`} target="_blank" rel="noopener">/tin-tuc/danh-muc/{r.slug}</a></small></div>
              <button type="button" class="btn sm" data-dialog={`pc-${r.id}`} aria-label={`Sửa ${r.name}`}>Sửa</button>
              <form method="post" action={`${CATS}/${r.id}/xoa`} class="inline" data-confirm={`Xoá danh mục "${r.name}"? ${r.n ? `${r.n} bài sẽ thành chưa phân loại. ` : ''}Hành động này không hoàn tác được.`}>{csrf}<button class="btn sm danger">Xoá</button></form>
              {dialog(r.id, r)}
            </li>
          ))}
        </ul>
      )}
    </AdminLayout>
  );
}
