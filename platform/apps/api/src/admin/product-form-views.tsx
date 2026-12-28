import type { AdminCategory } from '../data/admin-categories';
import { AdminLayout, type Flash, FlashMsg, PageHead, STATUS_VI } from './views';
import { can, type Staff } from './auth';
import type { AdminProduct } from '../data/admin-catalog';
import { SpecsCard } from './product-spec-views';
import { STOCK_STATUS } from '../data/stock-status';
import { VideoCard } from './product-video-views';
import { formatVnd } from '@toyoko/shared';
import { DEFAULT_PHONE } from '../web/format';
import { autoDescription } from '../web/seo';

const PRODUCTS = { path: '/quan-tri/san-pham', title: 'Sản phẩm' };

/** Ô mã vạch kèm nút Quét (scan.js), đứng cùng hàng với ba ô giá. */
function BarcodeField({ id, name, value, form }: { id: string; name: string; value: string; form?: string }) {
  return (
    <div class="bc">
      <label for={id}>Mã vạch</label>
      <div class="scan-field"><input id={id} name={name} form={form} value={value} maxlength={64} autocomplete="off" placeholder="Để quét khi tạo đơn" /><button type="button" class="btn" data-scan-into={id}>Quét</button></div>
    </div>
  );
}
const ScanAssets = () => <><link rel="stylesheet" href="/assets/scan.css?v=2" /><script src="/assets/scan.js?v=1" defer></script></>;

/** Mã vạch và ba ô giá dùng chung cho thêm sản phẩm, thêm phiên bản và sửa từng phiên bản. */
function PriceFields({ names, retail, dealer, compare, form, lead }: { names: [string, string, string]; retail: string; dealer: string; compare: string; form?: string; lead: any }) {
  return (
    <div data-prices>
      <div class="f3 f4">
        {lead}
        <label>Giá bán lẻ (đ)<input name={names[0]} form={form} data-money="retail" inputmode="numeric" autocomplete="off" value={retail} placeholder="0 = Liên hệ" required /></label>
        <label>Giá đại lý (đ)<input name={names[1]} form={form} data-money="dealer" inputmode="numeric" autocomplete="off" value={dealer} placeholder="= giá lẻ" /></label>
        <label>Giá gạch (đ)<input name={names[2]} form={form} data-money="compare" inputmode="numeric" autocomplete="off" value={compare} placeholder="Không có" /></label>
      </div>
      <p class="hint" data-price-hint></p>
    </div>
  );
}

/** Tình trạng hàng của một phiên bản; ô tích đi kèm chỉ có tác dụng khi chọn "Còn hàng" nên CSS ẩn nó ở hai lựa chọn kia. */
const StockFields = ({ name, value, form, children }: { name: string; value: string; form?: string; children: any }) => (
  <div class="stock-set">
    <label>Tình trạng hàng<select name={name} form={form}>{Object.entries(STOCK_STATUS).map(([k, label]) => <option value={k} selected={k === value}>{label}</option>)}</select></label>
    {children}
  </div>
);

const CategoryOptions = ({ categories, value }: { categories: AdminCategory[]; value?: string | null }) => (
  <><option value="">— Chưa phân loại —</option>{categories.map((c) => <option value={c.id} selected={c.id === value}>{c.name}</option>)}</>
);
const StatusOptions = ({ value }: { value: string }) => <>{Object.entries(STATUS_VI).map(([k, label]) => <option value={k} selected={k === value}>{label}</option>)}</>;
const ProductScript = () => <script src="/assets/product-form.js?v=6" defer></script>;

export function ProductNewPage({ staff, categories, values, flash }: { staff: Staff; categories: AdminCategory[]; values?: Record<string, unknown>; flash?: Flash }) {
  const vals = values ?? {};
  const v = (k: string, def = '') => (typeof vals[k] === 'string' ? vals[k] as string : def);
  return (
    <AdminLayout title="Thêm sản phẩm" staff={staff} nav="products" parent={PRODUCTS}>
      <PageHead title="Thêm sản phẩm mới" back={PRODUCTS} sub="Nhập thông tin chính và giá, thêm ảnh và bảng thông số ở bước sau."><button class="btn primary" form="pf">Tạo sản phẩm</button></PageHead>
      <FlashMsg f={flash} />
      <form method="post" action="/quan-tri/san-pham/moi" id="pf" data-new>
        <input type="hidden" name="_csrf" value={staff.csrf} />
        <section class="ad-card">
          <h2>Thông tin chính</h2>
          <label>Tên sản phẩm<input name="name" value={v('name')} required minlength={3} maxlength={200} placeholder="Máy khoan pin Toyoko T21100G – 21V" /></label>
          <p class="hint">Gõ tên có mã máy, hệ thống tự điền danh mục, mã SKU và đường dẫn. Bạn vẫn sửa lại được.</p>
          <div class="f2">
            <label>Danh mục<select name="category_id"><CategoryOptions categories={categories} value={v('category_id')} /></select></label>
            <label>Trạng thái<select name="status"><StatusOptions value={v('status', 'draft')} /></select></label>
          </div>
        </section>
        <section class="ad-card">
          <h2>Mã SKU và giá</h2>
          <div class="f2">
            <label>Mã SKU<input name="sku" value={v('sku')} required maxlength={60} placeholder="T21100G" autocapitalize="characters" autocomplete="off" /></label>
            <label>Tên phiên bản<input name="variant_name" value={v('variant_name')} maxlength={100} placeholder="Không bắt buộc" /></label>
          </div>
          <PriceFields names={['price_retail', 'price_dealer', 'price_compare']} retail={v('price_retail')} dealer={v('price_dealer')} compare={v('price_compare')}
            lead={<BarcodeField id="barcode_new" name="barcode" value={v('barcode')} />} />
          <StockFields name="stock_status" value={v('stock_status', 'in_stock')}><label class="radio"><input type="checkbox" name="allow_backorder" value="1" checked={values ? !!vals.allow_backorder : true} /> Cho đặt khi hết hàng</label></StockFields>
        </section>
        <details class="ad-card fold" open={!!(v('short_description') || v('description_html'))}>
          <summary><h2>Mô tả và chi tiết khác</h2><span class="muted">Không bắt buộc</span></summary>
          <label>Mô tả sản phẩm<textarea name="short_description" rows={8} maxlength={5000}>{v('short_description')}</textarea></label>
          <p class="hint">Mỗi ý một dòng. Dòng tiêu đề “Thông số kỹ thuật”, “Điểm nổi bật”, “Ứng dụng” sẽ tự tách thành từng mục trên trang sản phẩm.</p>
          <label>Mô tả chi tiết (HTML hoặc văn bản)<textarea name="description_html" rows={5} maxlength={20000}>{v('description_html')}</textarea></label>
          <div class="f2">
            <label>Thương hiệu<input name="brand" value={v('brand', 'Toyoko')} maxlength={100} /></label>
            <label>Bảo hành (tháng)<input name="warranty_months" type="number" inputmode="numeric" min="0" max="120" value={v('warranty_months', '6')} /></label>
          </div>
          <label>Đường dẫn (để trống sẽ tự tạo theo tên)<input name="slug" value={v('slug')} maxlength={100} placeholder="may-khoan-toyoko-12v" autocapitalize="none" /></label>
          <label class="radio"><input type="checkbox" name="is_featured" value="1" checked={!!vals.is_featured} /> Sản phẩm nổi bật</label>
        </details>
      </form>
      <div class="savebar" data-savebar><span>Tạo xong sẽ thêm ảnh và bảng thông số ở bước sau</span><div><button type="button" class="btn" data-discard>Nhập lại</button><button class="btn primary" form="pf">Tạo sản phẩm</button></div></div>
      <ScanAssets />
      <ProductScript />
    </AdminLayout>
  );
}

/** Bản chỉ xem cho nhân viên không có quyền sửa: đủ để tư vấn và lấy hàng, không có ô nhập. Giá đại lý chỉ hiện với người được xem khách hàng. */
function ProductViewPage({ staff, p, category, siteOrigin }: { staff: Staff; p: AdminProduct; category?: string; siteOrigin?: string }) {
  const dealer = can(staff, 'customers.read');
  return (
    <AdminLayout title={p.name} staff={staff} nav="products" parent={PRODUCTS}>
      <PageHead title={p.name} back={PRODUCTS}><a class="btn" href={`${siteOrigin ?? ''}/san-pham/${p.slug}`} target="_blank" rel="noopener">Xem trên website</a></PageHead>
      <p class="muted">{[category, p.brand, STATUS_VI[p.status] ?? p.status, `Bảo hành ${p.warranty_months} tháng`].filter(Boolean).join(' · ')}</p>
      {p.images.length > 0 && <div class="imgs">{p.images.map((im) => <div class="img-item"><img src={`/media/${im.r2_key}`} alt={im.alt ?? ''} loading="lazy" width="120" height="120" /></div>)}</div>}
      {p.short_description && <p>{p.short_description}</p>}
      <div class="table-wrap cards"><table>
        <thead><tr><th>SKU</th><th class="num">Giá bán lẻ</th>{dealer && <th class="num">Giá đại lý</th>}<th>Tình trạng hàng</th><th>Trạng thái</th></tr></thead>
        <tbody>{p.variants.map((v) => (
          <tr class={v.is_active ? '' : 'off'}>
            <td><strong>{v.sku}</strong>{v.name && <div class="muted">{v.name}</div>}</td>
            <td class="num" data-l="Giá bán lẻ">{v.price_retail ? formatVnd(v.price_retail) : 'Liên hệ'}</td>
            {dealer && <td class="num" data-l="Giá đại lý">{v.price_dealer == null ? 'Như giá lẻ' : formatVnd(v.price_dealer)}</td>}
            <td data-l="Tình trạng hàng">{STOCK_STATUS[v.stock_status]}</td>
            <td data-l="Trạng thái">{v.is_active ? 'Đang bán' : 'Ngừng bán'}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </AdminLayout>
  );
}

export function ProductEditPage({ staff, p, categories, flash, siteOrigin }: { staff: Staff; p: AdminProduct; categories: AdminCategory[]; flash?: Flash; siteOrigin?: string }) {
  if (!can(staff, 'products.write')) return <ProductViewPage staff={staff} p={p} category={categories.find((c) => c.id === p.category_id)?.name} siteOrigin={siteOrigin} />;
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const base = `/quan-tri/san-pham/${p.id}`;
  const money = (n: number | null) => (n == null ? '' : String(n));
  const first = p.variants[0];
  return (
    <AdminLayout title={p.name} staff={staff} nav="products" parent={PRODUCTS}>
      <PageHead title="Sửa sản phẩm" back={PRODUCTS} sub={p.name}><a class="btn" href={`${siteOrigin ?? ''}/san-pham/${p.slug}`} target="_blank" rel="noopener">Xem trên website</a><button class="btn primary" form="pf">Lưu thay đổi</button></PageHead>
      <FlashMsg f={flash} />

      <section class="ad-card" id="anh">
        <h2>Ảnh sản phẩm <small>{p.images.length}/12</small></h2>
        <div class="pics">
          {p.images.map((im, i) => (
            <details class="pic">
              <summary aria-label={`Ảnh ${i + 1}: sửa mô tả, đặt đại diện hoặc xoá`}>
                <img src={`/media/${im.r2_key}`} alt={im.alt ?? ''} loading="lazy" width="120" height="120" />
                {i === 0 && <span class="badge">Ảnh đại diện</span>}
              </summary>
              <div class="pic-edit">
                <form method="post" action={`${base}/anh/${im.id}/alt`} data-partial="Đã lưu mô tả ảnh">{csrf}
                  <label>Mô tả ảnh cho Google<input name="alt" value={im.alt ?? ''} maxlength={200} placeholder="Để trống sẽ lấy tên sản phẩm" /></label>
                  <button class="btn">Lưu mô tả</button>
                </form>
                {i > 0 && <form method="post" action={`${base}/anh/${im.id}/dau`} data-partial="Đã đặt làm ảnh đại diện">{csrf}<button class="btn">Làm đại diện</button></form>}
                <form method="post" action={`${base}/anh/${im.id}/xoa`} data-partial="Đã xoá ảnh" data-confirm="Xoá ảnh này? Hành động này không hoàn tác được.">{csrf}<button class="btn danger">Xoá ảnh</button></form>
              </div>
            </details>
          ))}
          {p.images.length < 12 && (
            <form method="post" action={`${base}/anh`} enctype="multipart/form-data" class="pic-add">{csrf}
              <label><span aria-hidden="true">+</span><span data-upload-state>Thêm ảnh</span><input type="file" name="image" accept="image/png,image/jpeg,image/webp" multiple data-upload={12 - p.images.length} required /></label>
              <button class="btn primary no-js">Tải lên</button>
            </form>
          )}
        </div>
        <p class="hint">{p.images.length ? 'Chạm vào ảnh để sửa mô tả, đặt làm đại diện hoặc xoá.' : 'Chưa có ảnh. Chọn được nhiều ảnh một lần, ảnh tự nén khi tải lên.'}</p>
      </section>

      <VideoCard base={base} csrf={staff.csrf} videos={p.videos} />

      <form method="post" action={base} id="pf">
        {csrf}
        <section class="ad-card">
          <h2>Thông tin chính</h2>
          <label>Tên sản phẩm<textarea name="name" rows={2} required minlength={3} maxlength={200} class="oneline">{p.name}</textarea></label>
          <div class="f2">
            <label>Danh mục<select name="category_id"><CategoryOptions categories={categories} value={p.category_id} /></select></label>
            <label>Trạng thái<select name="status"><StatusOptions value={p.status} /></select></label>
            <label>Thương hiệu<input name="brand" value={p.brand} maxlength={100} /></label>
            <label>Bảo hành (tháng)<input name="warranty_months" type="number" inputmode="numeric" min="0" max="120" value={p.warranty_months} /></label>
          </div>
          <label class="radio"><input type="checkbox" name="is_featured" checked={!!p.is_featured} /> Sản phẩm nổi bật</label>
        </section>

        <section class="ad-card">
          <h2>Phiên bản và giá</h2>
          <ScanAssets />
          <div class={p.variants.length > 1 ? 'many' : ''} data-variants>
            {p.variants.map((v) => (
              <div class={v.is_active ? 'variant' : 'variant off'} id={`v-${v.id}`} data-variant>
                <div class="variant-head">
                  <div><strong>{v.sku}</strong>{v.name && <div class="muted">{v.name}</div>}</div>
                  <label class="radio"><input type="checkbox" name={`active_${v.id}`} checked={!!v.is_active} /> Đang bán</label>
                </div>
                <PriceFields names={[`price_${v.id}`, `dealer_${v.id}`, `compare_${v.id}`]} retail={money(v.price_retail)} dealer={money(v.price_dealer)} compare={money(v.price_compare)}
                  lead={<BarcodeField id={`barcode_${v.id}`} name={`barcode_${v.id}`} value={v.barcode ?? ''} />} />
                <div class="variant-foot">
                  <StockFields name={`stock_${v.id}`} value={v.stock_status}><label class="radio"><input type="checkbox" name={`backorder_${v.id}`} checked={!!v.allow_backorder} /> Cho đặt khi hết hàng</label></StockFields>
                  <button class="btn sm danger" form={`xoa-${v.id}`} aria-label={`Xoá phiên bản ${v.sku}`}>Xoá</button>
                </div>
              </div>
            ))}
          </div>
          <details class="variant-new" id="them-phien-ban">
            <summary class="btn block">+ Thêm phiên bản</summary>
            <div class="f2">
              <label>Mã SKU mới<input name="sku" form="vf" required maxlength={60} placeholder={first ? `${first.sku}-2` : 'TYK-002'} autocapitalize="characters" autocomplete="off" /></label>
              <label>Tên phiên bản<input name="variant_name" form="vf" maxlength={100} placeholder="Ví dụ: Kèm 2 pin" /></label>
            </div>
            <PriceFields form="vf" names={['price_retail', 'price_dealer', 'price_compare']} retail={money(first?.price_retail ?? null)} dealer={money(first?.price_dealer ?? null)} compare={money(first?.price_compare ?? null)}
              lead={<BarcodeField form="vf" id="barcode_vf" name="barcode" value="" />} />
            <StockFields name="stock_status" form="vf" value="in_stock"><label class="radio"><input type="checkbox" name="allow_backorder" value="1" form="vf" checked={first ? !!first.allow_backorder : true} /> Cho đặt khi hết hàng</label></StockFields>
            <button class="btn primary" form="vf">Thêm phiên bản này</button>
          </details>
          <p class="hint">Tình trạng hàng hiện trên web và gửi cho Google. Nếu đã nhập tồn kho, khi bán hết số tồn web tự đổi "Còn hàng" thành "Hàng đặt", hoặc "Tạm hết hàng" nếu bỏ tích "Cho đặt khi hết hàng".</p>
        </section>

        <SpecsCard specs={p.specs} description={p.short_description} />

        <details class="ad-card fold" open={!p.short_description && !p.description_html}>
          <summary><h2>Mô tả</h2><span class="muted">{p.short_description || p.description_html ? 'Đã có' : 'Chưa có'}</span></summary>
          <label>Mô tả sản phẩm<textarea name="short_description" rows={8} maxlength={5000}>{p.short_description ?? ''}</textarea></label>
          <p class="hint">Mỗi ý một dòng. Dòng tiêu đề “Thông số kỹ thuật”, “Điểm nổi bật”, “Ứng dụng” sẽ tự tách thành từng mục trên trang sản phẩm.</p>
          <label>Mô tả chi tiết (HTML hoặc văn bản)<textarea name="description_html" rows={6} maxlength={20000}>{p.description_html ?? ''}</textarea></label>
        </details>

        <details class="ad-card fold" data-seo data-phone={DEFAULT_PHONE}>
          <summary><h2>Hiển thị trên Google</h2><span class="muted">{p.meta_title || p.meta_description ? 'Tự đặt' : 'Tự động'}</span></summary>
          <div class="g-prev"><small data-g-url>{`/san-pham/${p.slug}`}</small><strong data-g-title>{p.meta_title || p.name}</strong><span data-g-desc>{p.meta_description || autoDescription(p, DEFAULT_PHONE)}</span></div>
          <label>Tiêu đề<input name="meta_title" value={p.meta_title ?? ''} maxlength={160} placeholder={`${p.name} | Toyoko Quang Phú`} /></label>
          <p class="hint" data-count="meta_title" data-max="60">Nên 50–60 ký tự; để trống sẽ tự tạo.</p>
          <label>Mô tả<textarea name="meta_description" rows={3} maxlength={320}>{p.meta_description ?? ''}</textarea></label>
          <p class="hint" data-count="meta_description" data-max="160">Nên 120–160 ký tự; để trống sẽ tự tạo.</p>
          <label>Đường dẫn<input name="slug" value={p.slug} required minlength={2} maxlength={120} pattern="[a-z0-9]+(-[a-z0-9]+)*" autocapitalize="none" title="Chữ thường không dấu, số và dấu gạch ngang" /></label>
          <p class="hint">Chữ thường không dấu, số và dấu gạch ngang. Đổi đường dẫn thì link cũ tự chuyển sang link mới.</p>
        </details>
      </form>

      <form method="post" action={`${base}/phien-ban`} id="vf" data-partial="Đã thêm phiên bản">{csrf}</form>
      <div id="xoa-phien-ban">
        {p.variants.map((v) => <form method="post" action={`${base}/phien-ban/${v.id}/xoa`} class="inline" data-confirm={`Xoá phiên bản ${v.sku}? Hành động này không hoàn tác được.`} data-partial="Đã xoá phiên bản" id={`xoa-${v.id}`}>{csrf}</form>)}
      </div>

      <details class="ad-card fold">
        <summary><h2>Xoá sản phẩm</h2></summary>
        <p class="muted">Chỉ xoá được sản phẩm chưa có đơn hàng, tồn kho hoặc bảo hành. Nếu sản phẩm đã phát sinh dữ liệu, hãy đổi trạng thái sang Ẩn hoặc Ngừng kinh doanh.</p>
        <form method="post" action={`${base}/xoa`} data-confirm={`Xoá sản phẩm "${p.name}"? Hành động này không hoàn tác được.`}>{csrf}<button class="btn danger">Xoá sản phẩm</button></form>
      </details>
      <div class="savebar" data-savebar><span data-save-state role="status"></span><div><button type="button" class="btn" data-discard>Huỷ thay đổi</button><button class="btn primary" form="pf">Lưu thay đổi</button></div></div>
      <ProductScript />
    </AdminLayout>
  );
}
