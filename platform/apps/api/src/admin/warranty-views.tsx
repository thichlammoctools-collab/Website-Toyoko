import { ExportLinks } from './list-tools';
import { finder } from '../lib/find-text';
import { type ClaimRow, type DealerOption, imageKeys, type SkuOption, type WarrantyRow } from '../data/admin-extra';
import { can, type Staff } from './auth';
import { AdminLayout, EmptyList, FindBox, type Flash, FlashMsg, Label, fmtDay, fmtTime, PageHead, Search } from './views';
import { Pager, paginate, splitName } from './pager';
import { Thumb } from './thumb';
import type { WarrantyRequestRow } from '../data/warranty-requests';

const WARRANTY = { path: '/quan-tri/bao-hanh', title: 'Bảo hành' };

/** Ảnh sản phẩm khi mua, bấm để xem lớn. */
const WarrantyPhotos = ({ base = '/quan-tri/bao-hanh', id, images }: { base?: string; id: string; images: string | null }) => (
  <span class="warranty-photos">{imageKeys(images).map((_, i) => (
    <a href={`${base}/${id}/anh/${i}`} target="_blank" rel="noopener"><img src={`${base}/${id}/anh/${i}`} alt={`Ảnh khi mua ${i + 1}`} loading="lazy" width="48" height="48" /></a>
  ))}</span>
);
/** Ba trang bảo hành đi cùng nhau. `waiting` là số khách tự kích hoạt đang chờ duyệt. */
const WarrantyTabs = ({ on, waiting, claims }: { on: 'all' | 'pending' | 'claims'; waiting: number; claims: number }) => (
  <nav class="tabs tabs-fit" aria-label="Bảo hành">
    <a href="/quan-tri/bao-hanh" class={on === 'all' ? 'on' : ''}><Label full="Phiếu bảo hành" short="Phiếu" /></a>
    <a href="/quan-tri/bao-hanh/cho-duyet" class={on === 'pending' ? 'on' : ''}><Label full="Khách kích hoạt chờ duyệt" short="Chờ duyệt" />{waiting ? <b>{waiting}</b> : null}</a>
    <a href="/quan-tri/bao-hanh/yeu-cau" class={on === 'claims' ? 'on' : ''}><Label full="Yêu cầu bảo hành" short="Yêu cầu" />{claims ? <b>{claims}</b> : null}</a>
  </nav>
);
export const WARRANTY_SOURCE: Record<string, string> = { store: 'Mua tại cửa hàng', dealer: 'Đại lý', online: 'Online' };
export function WarrantyPage({ staff, rows, total, page, pages, q, waiting, claims, dealers, skus, form, flash }: { staff: Staff; rows: WarrantyRow[]; total: number; page: number; pages: number; q?: string; waiting: number; claims: number; dealers: DealerOption[]; skus: SkuOption[]; form?: Record<string, unknown>; flash?: Flash }) {
  const v = (k: string) => (typeof form?.[k] === 'string' ? form[k] : '');
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const now = Date.now();
  return (
    <AdminLayout title="Bảo hành" staff={staff} nav="warranty">
      <PageHead title="Bảo hành" count={`${total} phiếu`}>{total > 0 && can(staff, 'exports.write') && <ExportLinks base="/quan-tri/bao-hanh" params={{ q }} />}{can(staff, 'warranty.write') && <button type="button" class="btn primary" data-dialog="warranty-new"><Label full="+ Kích hoạt bảo hành" short="+ Kích hoạt" /></button>}</PageHead>
      {!form && <FlashMsg f={flash} />}
      <WarrantyTabs on="all" waiting={waiting} claims={claims} />
      <link rel="stylesheet" href="/assets/scan.css?v=2" />
      <script src="/assets/scan.js?v=1" defer></script>
      <script src="/assets/warranty-scan.js?v=1" defer></script>
      {can(staff, 'warranty.write') && (
        <dialog id="warranty-new" class="ad-dialog" aria-labelledby="warranty-new-title" open={!!form}>
          <div class="ad-dialog-head"><h2 id="warranty-new-title">Kích hoạt bảo hành</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
          {form && <FlashMsg f={flash} />}
          <form method="post" action="/quan-tri/bao-hanh" class="stack warranty-form" enctype="multipart/form-data" data-webp="1280">{csrf}
            <button type="button" class="btn block" data-warranty-scan="/quan-tri/bao-hanh/doc-ma">Quét mã QR, mã vạch</button>
            <p data-scan-note role="status" hidden></p>
            <label>Số serial<input name="serial" value={v('serial')} required /></label>
            <label>Mã SKU sản phẩm<input name="sku" value={v('sku')} list="warranty-skus" autocomplete="off" placeholder="Gõ mã hoặc tên sản phẩm rồi chọn" required /></label>
            <datalist id="warranty-skus">{skus.map((s) => <option value={s.sku}>{s.name}</option>)}</datalist>
            <label>Số điện thoại khách<input name="phone" inputmode="tel" value={v('phone')} required /></label>
            <label>Nguồn<select name="source">{Object.entries(WARRANTY_SOURCE).map(([value, label]) => <option value={value} selected={v('source') === value}>{label}</option>)}</select></label>
            <div class="warranty-dealer">
              <label>Đại lý đã bán<select name="dealer_id"><option value="">Chọn đại lý</option>{dealers.map((d) => <option value={d.id} selected={v('dealer_id') === d.id}>{d.name}</option>)}</select></label>
              <p class="muted">{dealers.length === 0 ? 'Chưa có đại lý nào. ' : 'Không thấy đại lý cần tìm? '}{can(staff, 'customers.write') ? <a href="/quan-tri/dai-ly">Thêm ở trang Đại lý</a> : 'Nhờ quản lý thêm ở trang Đại lý.'}</p>
            </div>
            <label>Ảnh sản phẩm khi mua 1 (không bắt buộc)<input type="file" name="image1" accept="image/png,image/jpeg,image/webp" /></label>
            <label>Ảnh sản phẩm khi mua 2 (không bắt buộc)<input type="file" name="image2" accept="image/png,image/jpeg,image/webp" /></label>
            <p class="muted">Tối đa 2 ảnh, tự nén trước khi tải lên.{form ? ' Nếu đã chọn ảnh, vui lòng chọn lại.' : ''}</p>
            <div class="ad-dialog-foot"><button class="btn primary">Kích hoạt</button></div>
          </form>
        </dialog>
      )}
      <Search action="/quan-tri/bao-hanh" q={q} placeholder="Serial, SĐT, mã BH" />
      {rows.length === 0 ? <EmptyList title={q ? `Không có phiếu nào khớp “${q}”` : 'Chưa có phiếu bảo hành nào'} text={q ? 'Thử số điện thoại, mã bảo hành hoặc serial khác.' : 'Phiếu được tạo khi sản phẩm được kích hoạt bảo hành.'}>{q && <a class="btn" href="/quan-tri/bao-hanh">Xoá tìm kiếm</a>}</EmptyList> : (
      <div class="lt lt-warranty">
        <div class="lt-head" aria-hidden="true"><span>Ảnh</span><span>Sản phẩm</span><span>Mã BH · Serial</span><span>Khách · Nơi bán</span><span>Kích hoạt</span><span>Hết hạn</span><span>Trạng thái</span></div>
        <ul>{rows.map((w) => {
          const [name, spec] = splitName(w.product_name);
          const left = Math.ceil((w.expires_at - now) / 86_400_000);
          const state = w.expires_at < now ? 'out' : left <= 30 ? 'soon' : 'ok';
          return (
            <li class={state === 'out' ? 'off' : undefined}>
              <Thumb image={w.image_key} />
              <div class="lt-name"><strong>{name}</strong><small>{w.sku}{spec && <> · {spec}</>}</small></div>
              <div class="lt-code"><strong>{w.code}</strong><small>{w.serial}</small></div>
              <div class="lt-who" data-l="Khách"><a href={`tel:${w.phone}`}>{w.phone}</a><small>{w.dealer_name ? `Đại lý: ${w.dealer_name}` : WARRANTY_SOURCE[w.source]}</small>{w.images && <WarrantyPhotos id={w.id} images={w.images} />}</div>
              <div class="lt-on" data-l="Kích hoạt">{fmtDay(w.activated_at)}</div>
              <div class="lt-end" data-l="Hết hạn"><strong>{fmtDay(w.expires_at)}</strong>{state !== 'out' && <small class={state === 'soon' ? 'warn' : undefined}>còn {left} ngày</small>}</div>
              <div class="lt-st"><span class={`st ${state === 'ok' ? 'st-completed' : state === 'soon' ? 'st-pending_confirm' : ''}`}>{state === 'ok' ? 'Còn hạn' : state === 'soon' ? 'Sắp hết hạn' : 'Hết hạn'}</span></div>
            </li>
          );
        })}</ul>
      </div>
      )}
      <Pager base="/quan-tri/bao-hanh" page={page} pages={pages} total={total} q={q} />
    </AdminLayout>
  );
}

/** Tên sản phẩm ở đầu thẻ, thông số và ghi chú xuống dòng nhỏ để không bị bóp chữ trên điện thoại. */
const ProductTitle = ({ name, note }: { name: string; note?: string }) => {
  const [title, spec] = splitName(name);
  return <h2>{title}{spec && <small>{spec}</small>}{note && <small>{note}</small>}</h2>;
};

/** Khách tự quét mã và gửi: nhân viên xem ảnh, chọn đại lý rồi duyệt hoặc từ chối. */
export function WarrantyRequestsPage({ staff, rows: all, page: at, q, claims, dealers, skus, flash }: { page: number; q?: string; claims: number; staff: Staff; rows: WarrantyRequestRow[]; dealers: DealerOption[]; skus: SkuOption[]; flash?: Flash }) {
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const w = can(staff, 'warranty.write');
  const match = finder(q);
  const { rows, ...pg } = paginate(all.filter((r) => match(r.serial, r.phone, r.sku, r.product_name, r.shop_name)), at);
  return (
    <AdminLayout title="Kích hoạt chờ duyệt" staff={staff} nav="warranty" parent={WARRANTY}>
      <PageHead title="Chờ duyệt" count={`${all.length} yêu cầu`} sub="Xem ảnh khách gửi, chọn nơi bán rồi duyệt hoặc từ chối." />
      <WarrantyTabs on="pending" waiting={all.length} claims={claims} />
      <FlashMsg f={flash} />
      {all.length > 0 && <Search action="/quan-tri/bao-hanh/cho-duyet" q={q} placeholder="Serial, SĐT, SKU, nơi mua" />}
      {all.length > 0 && rows.length === 0 && <EmptyList title={`Không có yêu cầu nào khớp “${q}”`} text="Thử số điện thoại, serial hoặc mã SKU khác."><a class="btn" href="/quan-tri/bao-hanh/cho-duyet">Xem tất cả</a></EmptyList>}
      {all.length === 0 && <EmptyList title="Không có yêu cầu nào chờ duyệt" text="Khách quét mã trên sản phẩm và gửi thông tin thì sẽ hiện ở đây." />}
      <datalist id="warranty-skus">{skus.map((s) => <option value={s.sku}>{s.name}</option>)}</datalist>
      {rows.map((r) => (
        <section class="ad-card">
          <div class="list-h with-img"><Thumb image={r.image_key} /><ProductTitle name={r.product_name} note={`Gửi ngày ${fmtDay(r.created_at)}`} /></div>
          <dl class="facts facts-2">
            <div><dt>Mã SKU</dt><dd>{r.sku}</dd></div>
            <div><dt>Số serial</dt><dd>{r.serial}</dd></div>
            <div><dt>Điện thoại khách</dt><dd>{r.phone}</dd></div>
            <div><dt>Nơi mua khách ghi</dt><dd>{WARRANTY_SOURCE[r.source]}{r.shop_name ? `: ${r.shop_name}` : ''}</dd></div>
          </dl>
          {r.images ? <p>Ảnh: <WarrantyPhotos base="/quan-tri/bao-hanh/cho-duyet" id={r.id} images={r.images} /></p> : <p class="muted">Khách không gửi ảnh.</p>}
          {w && <>
            <form method="post" action={`/quan-tri/bao-hanh/cho-duyet/${r.id}`} class="row-form warranty-form">{csrf}
              <label>Mã SKU sản phẩm<input name="sku" value={r.sku} list="warranty-skus" autocomplete="off" required /></label>
              <label>Nguồn<select name="source">{Object.entries(WARRANTY_SOURCE).map(([value, label]) => <option value={value} selected={r.source === value}>{label}</option>)}</select></label>
              <label class="warranty-dealer">Đại lý đã bán<select name="dealer_id"><option value="">Chọn đại lý</option>{dealers.map((d) => <option value={d.id}>{d.name}</option>)}</select></label>
              <button class="btn primary" name="to" value="approve">Duyệt</button>
            </form>
            <details class="more reject"><summary>Từ chối</summary>
              <form method="post" action={`/quan-tri/bao-hanh/cho-duyet/${r.id}`} class="stack">{csrf}
                <label>Lý do (khách sẽ thấy)<input name="reason" maxlength={300} required /></label>
                <button class="btn danger" name="to" value="reject">Từ chối yêu cầu</button>
              </form>
            </details>
          </>}
        </section>
      ))}
      <Pager base="/quan-tri/bao-hanh/cho-duyet" {...pg} q={q} />
    </AdminLayout>
  );
}

const CLAIM_ST: Record<string, string> = { received: 'st-pending_confirm', repairing: 'st-confirmed', done: 'st-completed', rejected: 'st-cancelled' };
const CLAIM_LABEL: Record<string, string> = { received: 'Mới nhận', repairing: 'Đang sửa', done: 'Đã xong', rejected: 'Từ chối' };
const CLAIM_VIEWS: Record<string, string> = { 'moi-nhan': 'received', 'dang-sua': 'repairing', 'da-xong': 'done', 'tu-choi': 'rejected' };
export function ClaimsPage({ staff, rows: all, page: at, waiting, flash, q, state }: { page: number; q?: string; state?: string; waiting: number; staff: Staff; rows: ClaimRow[]; flash?: Flash }) {
  const csrf = <input type="hidden" name="_csrf" value={staff.csrf} />;
  const w = can(staff, 'warranty.write');
  const view = CLAIM_VIEWS[state ?? ''] ? state! : undefined;
  const match = finder(q);
  const found = all.filter((c) => match(c.phone, c.code, c.serial, c.sku, c.product_name, c.description));
  const { rows, ...pg } = paginate(found.filter((c) => !view || c.status === CLAIM_VIEWS[view]), at);
  const href = (key?: string) => { const u = new URLSearchParams({ ...(key ? { loc: key } : {}), ...(q ? { q } : {}) }).toString(); return `/quan-tri/bao-hanh/yeu-cau${u ? '?' + u : ''}`; };
  return (
    <AdminLayout title="Yêu cầu bảo hành" staff={staff} nav="warranty" parent={WARRANTY}>
      <PageHead title="Yêu cầu bảo hành" count={`${all.length} yêu cầu`} sub="Khách báo lỗi trên website. Cập nhật tình trạng để khách theo dõi." />
      <WarrantyTabs on="claims" waiting={waiting} claims={all.filter((c) => c.status === 'received' || c.status === 'repairing').length} />
      <FlashMsg f={flash} />
      {all.length > 0 && (
        <section class="ad-card toolbar">
          <form class="ad-search" method="get" action="/quan-tri/bao-hanh/yeu-cau">{view && <input type="hidden" name="loc" value={view} />}<FindBox q={q} placeholder="SĐT, mã BH, serial, SKU" /></form>
          <div class="tabs">
            <a href={href()} class={view ? '' : 'on'}>Tất cả <b>{found.length}</b></a>
            {Object.entries(CLAIM_VIEWS).map(([key, st]) => <a href={href(key)} class={view === key ? 'on' : ''}>{CLAIM_LABEL[st]} <b>{found.filter((c) => c.status === st).length}</b></a>)}
          </div>
        </section>
      )}
      {all.length > 0 && rows.length === 0 && <EmptyList title="Không có yêu cầu phù hợp" text="Thử từ khác hoặc bỏ bộ lọc."><a class="btn" href="/quan-tri/bao-hanh/yeu-cau">Xem tất cả</a></EmptyList>}
      {all.length === 0 && <EmptyList title="Chưa có yêu cầu bảo hành nào" text="Khách báo lỗi trên website thì sẽ hiện ở đây." />}
      {rows.map((c) => (
        <section class="ad-card">
          <div class="list-h with-img"><Thumb image={c.image_key} /><ProductTitle name={c.product_name} /><span class={`st ${CLAIM_ST[c.status] ?? ''}`}>{CLAIM_LABEL[c.status]}</span></div>
          <dl class="facts facts-2">
            <div class="full"><dt>Khách báo</dt><dd>{c.description}</dd></div>
            <div><dt>Điện thoại khách</dt><dd>{c.phone}</dd></div>
            <div><dt>Mã bảo hành</dt><dd>{c.code}</dd></div>
            <div><dt>Mã SKU</dt><dd>{c.sku}</dd></div>
            <div><dt>Số serial</dt><dd>{c.serial}</dd></div>
          </dl>
          {c.images && <p>Ảnh khi mua: <WarrantyPhotos id={c.warranty_id} images={c.images} /></p>}
          <p class="muted">Gửi lúc {fmtTime(c.created_at)}{c.resolution ? ` · Kết quả: ${c.resolution}` : ''}</p>
          {w && (c.status === 'received' || c.status === 'repairing') && (
            <form method="post" action={`/quan-tri/bao-hanh/yeu-cau/${c.id}`} class="stack">{csrf}
              <label>Kết quả xử lý hoặc lý do từ chối<input name="resolution" maxlength={500} /></label>
              <div class="right">
                <button class="btn danger" name="to" value="rejected">Từ chối</button>
                {c.status === 'received' ? <button class="btn primary" name="to" value="repairing">Nhận sửa</button> : <button class="btn primary" name="to" value="done">Đã xong</button>}
              </div>
            </form>
          )}
        </section>
      ))}
      <Pager base="/quan-tri/bao-hanh/yeu-cau" {...pg} q={q} extra={view ? { loc: view } : undefined} />
    </AdminLayout>
  );
}
