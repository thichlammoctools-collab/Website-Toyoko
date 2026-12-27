import { Pager, paginate } from './pager';
import type { Child } from 'hono/jsx';
import { formatVnd } from '@toyoko/shared';
import type { AdminCategory } from '../data/admin-categories';
import type { CouponRow } from '../data/coupons';
import { listOf, type getPromotion, type promotionProducts, type PromotionListRow } from '../data/promotions';
import { can, type Staff } from './auth';
import { ExportLinks, urlOf } from './list-tools';
import { EmptyList, FindBox, PageHead, AdminLayout, fmtDay, FlashMsg, type Flash } from './views';

export type FormValues = Record<string, unknown>;
const Csrf = ({ staff }: { staff: Staff }) => <input type="hidden" name="_csrf" value={staff.csrf} />;

/** Khung chung: tệp CSS và JS riêng của phần khuyến mãi. */
const Page = ({ title, staff, narrow, children }: { title: string; staff: Staff; narrow?: boolean; children: Child }) => (
  <AdminLayout title={title} staff={staff} nav="coupons">
    <link rel="stylesheet" href="/assets/admin-promo.css?v=4" />
    <script src="/assets/admin-promo.js?v=2" defer></script>
    <div class={narrow ? 'pm ad-mid ad-mid-form' : 'pm'}>{children}</div>
  </AdminLayout>
);

const Head = ({ tab, action, label, staff, f, total }: { tab: 'coupon' | 'promo'; action: string; label: string; staff: Staff; f: PromoFilter; total: number }) => (
  <>
    <PageHead title="Khuyến mãi" sub={tab === 'coupon' ? 'Mã khách tự nhập ở trang thanh toán.' : 'Chương trình tự giảm giá trên website, khách không cần nhập mã.'}>{total > 0 && can(staff, 'exports.write') && <ExportLinks base={tab === 'coupon' ? '/quan-tri/ma-giam-gia' : '/quan-tri/khuyen-mai'} params={{ ...f }} />}<a class="btn primary" href={action}>+ {label}</a></PageHead>
    <nav class="tabs" aria-label="Loại khuyến mãi">
      <a href="/quan-tri/ma-giam-gia" class={tab === 'coupon' ? 'on' : ''} aria-current={tab === 'coupon' ? 'page' : undefined}>Mã giảm giá</a>
      <a href="/quan-tri/khuyen-mai" class={tab === 'promo' ? 'on' : ''} aria-current={tab === 'promo' ? 'page' : undefined}>Chương trình</a>
    </nav>
  </>
);

// ───────────── Trạng thái ─────────────
type State = 'on' | 'soon' | 'full' | 'ended' | 'off';
const STATE: Record<State, string> = { on: 'Đang chạy', soon: 'Sắp diễn ra', full: 'Hết lượt', ended: 'Đã kết thúc', off: 'Đang tắt' };
const ORDER: State[] = ['on', 'soon', 'full', 'ended', 'off'];
function stateOf(r: { is_active: number; starts_at: number | null; ends_at: number | null; used_count?: number; usage_limit?: number | null }, now: number): State {
  if (!r.is_active) return 'off';
  if (r.ends_at != null && now > r.ends_at) return 'ended';
  if (r.usage_limit != null && (r.used_count ?? 0) >= r.usage_limit) return 'full';
  return r.starts_at != null && now < r.starts_at ? 'soon' : 'on';
}
const withState = <T extends Parameters<typeof stateOf>[0]>(rows: T[], now: number) =>
  rows.map((r) => ({ r, s: stateOf(r, now) })).sort((a, b) => ORDER.indexOf(a.s) - ORDER.indexOf(b.s));

/** Bộ lọc danh sách: từ khoá (không phân biệt dấu) và trạng thái. */
export interface PromoFilter { q?: string; tt?: State }
export const stateFilter = (v: string | undefined) => ORDER.find((s) => s === v);
export const promoFilterText = (f: PromoFilter) => [f.q && `từ khoá “${f.q}”`, f.tt && STATE[f.tt].toLowerCase()].filter(Boolean).join(', ');
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
const pick = <T extends Parameters<typeof stateOf>[0]>(rows: T[], name: (r: T) => string, f: PromoFilter, now: number) =>
  withState(rows, now).filter(({ r, s }) => (!f.tt || s === f.tt) && (!f.q || plain(name(r)).includes(plain(f.q))));
export const pickCoupons = (rows: CouponRow[], f: PromoFilter, now: number) => pick(rows, (c) => c.code, f, now);
export const pickPromotions = (rows: PromotionListRow[], f: PromoFilter, now: number) => pick(rows, (p) => p.name, f, now);
export const stateLabel = (s: State) => STATE[s];

const Find = ({ base, f, placeholder, total }: { base: string; f: PromoFilter; placeholder: string; total: number }) => (
  <>
    <section class="ad-card toolbar">
      <form class="ad-search list-find" method="get" action={base} data-autosubmit>
        <select name="tt" aria-label="Trạng thái"><option value="">Mọi trạng thái</option>{ORDER.map((s) => <option value={s} selected={f.tt === s}>{STATE[s]}</option>)}</select>
        <FindBox q={f.q} placeholder={placeholder} />
        {(f.q || f.tt) && <a class="btn" href={base}>Xoá lọc</a>}
      </form>
    </section>
    {total === 0 && <EmptyList title="Không tìm thấy" text={`Không có mục nào khớp ${promoFilterText(f)}.`}><a class="btn" href={base}>Xoá bộ lọc</a></EmptyList>}
  </>
);

export const period = (from: number | null, to: number | null) =>
  from && to ? `${fmtDay(from)} đến ${fmtDay(to)}` : from ? `Từ ${fmtDay(from)}` : to ? `Đến hết ${fmtDay(to)}` : 'Không giới hạn thời gian';
const WHO: Record<string, string> = { retail: 'Khách lẻ', dealer: 'Đại lý' };
export const whoOf = (t: string | null) => (t ? WHO[t] : 'Mọi khách');

function Item({ staff, base, id, state, title, copy, value, lines, active, canDelete, keep, name }: {
  staff: Staff; base: string; id: string; state: State; title: string; copy?: boolean; value: string; lines: [string, string][]; active: boolean; canDelete: boolean; /** Vì sao không có nút xoá. */ keep: string; name: string;
}) {
  return (
    <li class={`pm-item ${state}`}>
      <div class="pm-top">
        {copy ? <button type="button" class="pm-code" data-copy={title} title="Chép mã">{title}</button> : <strong class="pm-name">{title}</strong>}
        <span class={`pm-st ${state}`}>{STATE[state]}</span>
      </div>
      <p class="pm-value">{value}</p>
      <dl>{lines.map(([k, v]) => <div><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <div class="pm-acts">
        <a class="btn" href={`${base}/${id}`}>Sửa</a>
        <form method="post" action={`${base}/${id}/${active ? 'tat' : 'bat'}`}><Csrf staff={staff} /><button class="btn">{active ? 'Tắt' : 'Bật'}</button></form>
        {canDelete && <form method="post" action={`${base}/${id}/xoa`} data-confirm={`Xoá ${name}? Không hoàn tác được.`} data-confirm-ok="Xoá"><Csrf staff={staff} /><button class="btn danger">Xoá</button></form>}
      </div>
      {!canDelete && <p class="muted pm-keep">{keep}</p>}
    </li>
  );
}

export const promotionScope = (p: PromotionListRow) => p.scope === 'all' ? 'Toàn bộ sản phẩm' : p.targets === 1 && p.target_name ? p.target_name : `${p.targets} ${p.scope === 'category' ? 'danh mục' : 'sản phẩm'}`;
export const promotionValue = (p: PromotionListRow) => (p.kind === 'percent' ? `Giảm ${p.value}%` : `Giảm ${formatVnd(p.value)} mỗi sản phẩm`);
export const couponValue = (c: CouponRow) =>
  c.kind === 'percent' ? `Giảm ${c.value}%${c.max_discount ? `, tối đa ${formatVnd(c.max_discount)}` : ''}` : c.kind === 'amount' ? `Giảm ${formatVnd(c.value)}` : 'Miễn phí vận chuyển';

export function CouponsPage({ staff, rows, now, page, f, flash }: { page: number; staff: Staff; rows: CouponRow[]; now: number; f: PromoFilter; flash?: Flash }) {
  const pg = paginate(pickCoupons(rows, f, now), page);
  return (
    <Page title="Mã giảm giá" staff={staff}>
      <Head tab="coupon" action="/quan-tri/ma-giam-gia/moi" label="Tạo mã" staff={staff} f={f} total={pg.total} />
      <FlashMsg f={flash} />
      {rows.length > 0 && <Find base="/quan-tri/ma-giam-gia" f={f} placeholder="Tìm mã giảm giá" total={pg.total} />}
      {rows.length === 0 && <EmptyList title="Chưa có mã giảm giá nào" text="Tạo mã để khách nhập ở trang thanh toán."><a class="btn" href="/quan-tri/ma-giam-gia/moi">Tạo mã đầu tiên</a></EmptyList>}
      <ul class="pm-list">
        {pg.rows.map(({ r: c, s }) => (
          <Item staff={staff} base="/quan-tri/ma-giam-gia" id={c.id} state={s} title={c.code} copy value={couponValue(c)} active={!!c.is_active} canDelete={c.used_count === 0} keep="Đã có khách dùng nên không xoá được, chỉ tắt được." name={`mã ${c.code}`} lines={[
            ['Đơn tối thiểu', c.min_subtotal ? formatVnd(c.min_subtotal) : 'Không'],
            ['Dành cho', `${whoOf(c.customer_type)}${c.per_customer_limit ? `, ${c.per_customer_limit} lần mỗi khách` : ''}`],
            ['Đã dùng', `${c.used_count}${c.usage_limit ? ` / ${c.usage_limit}` : ''} lượt`],
            ['Thời gian', period(c.starts_at, c.ends_at)],
          ]} />
        ))}
      </ul>
      <Pager href={(n) => urlOf('/quan-tri/ma-giam-gia', { ...f, page: n })} page={pg.page} pages={pg.pages} total={pg.total} />
    </Page>
  );
}

export function PromotionsPage({ staff, rows, now, page, f, flash }: { page: number; staff: Staff; rows: PromotionListRow[]; now: number; f: PromoFilter; flash?: Flash }) {
  const pg = paginate(pickPromotions(rows, f, now), page);
  return (
    <Page title="Chương trình khuyến mãi" staff={staff}>
      <Head tab="promo" action="/quan-tri/khuyen-mai/moi" label="Tạo chương trình" staff={staff} f={f} total={pg.total} />
      <FlashMsg f={flash} />
      {rows.length > 0 && <Find base="/quan-tri/khuyen-mai" f={f} placeholder="Tìm tên chương trình" total={pg.total} />}
      {rows.length === 0 && <EmptyList title="Chưa có chương trình nào" text="Chương trình tự giảm giá trên website trong thời gian bạn đặt, khách không cần nhập mã."><a class="btn" href="/quan-tri/khuyen-mai/moi">Tạo chương trình đầu tiên</a></EmptyList>}
      <ul class="pm-list">
        {pg.rows.map(({ r: p, s }) => (
          <Item staff={staff} base="/quan-tri/khuyen-mai" id={p.id} state={s} title={p.name} value={promotionValue(p)} active={!!p.is_active} canDelete={p.orders === 0} keep="Đã có đơn hàng nên không xoá được, chỉ tắt được." name={`chương trình ${p.name}`} lines={[
            ['Áp dụng', promotionScope(p)],
            ['Dành cho', whoOf(p.customer_type)!],
            ['Đã bán', p.sold ? `${p.sold} sản phẩm, ${formatVnd(p.revenue)}` : 'Chưa có đơn'],
            ['Thời gian', period(p.starts_at, p.ends_at)],
          ]} />
        ))}
      </ul>
      <Pager href={(n) => urlOf('/quan-tri/khuyen-mai', { ...f, page: n })} page={pg.page} pages={pg.pages} total={pg.total} />
    </Page>
  );
}

// ───────────── Biểu mẫu ─────────────
const inputDay = (ms: number | null) => (ms ? new Date(ms + 7 * 3600_000).toISOString().slice(0, 10) : '');
export const couponValues = (c: CouponRow): FormValues => ({ ...c, starts: inputDay(c.starts_at), ends: inputDay(c.ends_at), value: c.kind === 'free_shipping' ? '' : c.value, min_subtotal: c.min_subtotal || '' });
export const promotionValues = (p: Awaited<ReturnType<typeof getPromotion>>): FormValues => ({
  ...p, value_percent: p.kind === 'percent' ? p.value : '', value_amount: p.kind === 'amount' ? p.value : '', starts: inputDay(p.starts_at), ends: inputDay(p.ends_at),
  allow_coupon: p.allow_coupon ? '1' : '', category: p.scope === 'category' ? p.targetIds : [], product: p.scope === 'product' ? p.targetIds : [],
});
const text = (v: FormValues, k: string) => (v[k] == null ? '' : String(v[k]));

/** Nhóm nút chọn một. Vẫn chạy khi không có JavaScript vì là radio thật. */
export const Choice = ({ legend, name, value, options, required }: { legend: string; name: string; value: string; options: [string, string][]; required?: boolean }) => (
  <fieldset class="pm-seg"><legend>{legend}</legend><div>
    {options.map(([k, label]) => <label><input type="radio" name={name} value={k} checked={value === k} required={required} /><span>{label}</span></label>)}
  </div></fieldset>
);
function Num({ label, name, v, unit, hint, show, money }: { label: string; name: string; v: FormValues; unit: string; hint?: string; show?: string; money?: boolean }) {
  return (
    <label data-show={show}>{label}
      <span class="pm-unit"><input name={name} inputmode="numeric" autocomplete="off" value={text(v, name)} data-money={money ? '' : undefined} /><i>{unit}</i></span>
      {hint && <small>{hint}</small>}
    </label>
  );
}
const Dates = ({ v }: { v: FormValues }) => (
  <>
    <div class="pm-two">
      <label>Từ ngày<input type="date" name="starts" value={text(v, 'starts')} /></label>
      <label>Đến hết ngày<input type="date" name="ends" value={text(v, 'ends')} /></label>
    </div>
    <small class="pm-hint">Bỏ trống nếu không giới hạn thời gian.</small>
  </>
);
const Who = ({ v }: { v: FormValues }) => <Choice legend="Dành cho" name="customer_type" value={text(v, 'customer_type')} options={[['', 'Mọi khách'], ['retail', 'Khách lẻ'], ['dealer', 'Đại lý']]} />;
const Start = ({ v }: { v: FormValues }) => (
  <section class="ad-card">
    <Choice legend="Sau khi tạo" name="active" value={text(v, 'active')} options={[['', 'Để tắt, bật sau'], ['1', 'Bật ngay']]} />
    <small class="pm-hint">Để tắt thì khách chưa thấy và chưa dùng được. Xem lại rồi bấm Bật ở danh sách.</small>
  </section>
);
const Save = ({ label, back }: { label: string; back: string }) => <div class="pm-save"><a class="btn" href={back}>Huỷ</a><button class="btn primary">{label}</button></div>;

export function CouponFormPage({ staff, v, edit, flash }: { staff: Staff; v: FormValues; edit?: CouponRow; flash?: Flash }) {
  const back = '/quan-tri/ma-giam-gia';
  return (
    <Page title={edit ? `Sửa mã ${edit.code}` : 'Tạo mã giảm giá'} staff={staff} narrow>
      <PageHead title={edit ? `Sửa mã ${edit.code}` : 'Tạo mã giảm giá'} back={{ path: back, title: 'Mã giảm giá' }} />
      <FlashMsg f={flash} />
      <form method="post" action={edit ? `${back}/${edit.id}` : back} class="pm-form" data-pm-form>
        <Csrf staff={staff} />
        <section class="ad-card">
          {edit && <p class="pm-fixed">Mã khách nhập: <strong>{edit.code}</strong><small>Không đổi được tên mã vì khách có thể đã nhận mã này. Mức giảm và điều kiện bên dưới vẫn sửa được. Cần tên khác thì tạo mã mới và tắt mã này.</small></p>}
          {!edit && (
            <label>Mã khách sẽ nhập
              <span class="pm-gen"><input name="code" value={text(v, 'code')} required pattern="[A-Za-z0-9_\-]{3,30}" title="3 đến 30 ký tự: chữ không dấu, số, gạch" autocapitalize="characters" autocomplete="off" spellcheck={false} placeholder="VD: TET2027" /><button type="button" class="btn" data-gen-code hidden>Tạo tự động</button></span>
              <small>3 đến 30 ký tự: chữ không dấu, số, gạch.</small>
            </label>
          )}
          <Choice legend="Cách giảm" name="kind" value={text(v, 'kind')} options={[['percent', 'Theo %'], ['amount', 'Số tiền'], ['free_shipping', 'Miễn phí ship']]} />
          <div data-show="kind=percent,amount" class="pm-two">
            <label><span data-show="kind=percent">Giảm bao nhiêu %</span><span data-show="kind=amount">Giảm bao nhiêu tiền</span>
              <span class="pm-unit"><input name="value" inputmode="numeric" autocomplete="off" value={text(v, 'value')} data-money /><i data-show="kind=percent">%</i><i data-show="kind=amount">đ</i></span>
            </label>
            <Num label="Giảm tối đa" name="max_discount" v={v} unit="đ" money show="kind=percent" />
          </div>
        </section>
        <section class="ad-card">
          <h2>Điều kiện</h2>
          <Num label="Đơn tối thiểu" name="min_subtotal" v={v} unit="đ" money />
          <div class="pm-two">
            <Num label="Tổng số lượt" name="usage_limit" v={v} unit="lượt" money />
            <Num label="Mỗi khách dùng" name="per_customer_limit" v={v} unit="lần" />
          </div>
          <small class="pm-hint">Bỏ trống ô nào thì không giới hạn ô đó.</small>
          <Who v={v} />
        </section>
        <section class="ad-card"><h2>Thời gian</h2><Dates v={v} /></section>
        {!edit && <Start v={v} />}
        <Save label={edit ? 'Lưu thay đổi' : 'Tạo mã'} back={back} />
      </form>
    </Page>
  );
}

export function Picker({ name, title, rows, picked, show }: { name: string; title: string; rows: { id: string; label: string; sub: string }[]; picked: string[]; show?: string }) {
  return (
    <fieldset class="pm-pick" data-show={show} data-pick>
      <legend>{title} <b data-pick-count></b></legend>
      {rows.length > 12 && <input type="search" placeholder="Tìm tên hoặc mã SKU" aria-label="Tìm sản phẩm" data-pick-search hidden />}
      <div class="pm-pick-list">
        {rows.map((r) => <label><input type="checkbox" name={name} value={r.id} checked={picked.includes(r.id)} /><span>{r.label}<small>{r.sub}</small></span></label>)}
        <p class="muted" data-pick-empty hidden>Không tìm thấy.</p>
      </div>
    </fieldset>
  );
}

export function PromotionFormPage({ staff, v, id, categories, products, flash }: { staff: Staff; v: FormValues; id?: string; categories: AdminCategory[]; products: Awaited<ReturnType<typeof promotionProducts>>; flash?: Flash }) {
  const back = '/quan-tri/khuyen-mai';
  const title = id ? 'Sửa chương trình' : 'Tạo chương trình khuyến mãi';
  return (
    <Page title={title} staff={staff} narrow>
      <PageHead title={title} back={{ path: back, title: 'Chương trình' }} />
      <FlashMsg f={flash} />
      <form method="post" action={id ? `${back}/${id}` : back} class="pm-form" data-pm-form>
        <Csrf staff={staff} />
        <section class="ad-card">
          <label>Tên chương trình<input name="name" value={text(v, 'name')} required minlength={2} maxlength={80} autocomplete="off" placeholder="VD: Khuyến mãi Tết 2027" /><small>Khách thấy tên này trên website.</small></label>
          <Choice legend="Cách giảm" name="kind" value={text(v, 'kind')} options={[['percent', 'Theo %'], ['amount', 'Số tiền']]} />
          <Num label="Giảm bao nhiêu %" name="value_percent" v={v} unit="%" show="kind=percent" />
          <Num label="Giảm bao nhiêu tiền mỗi sản phẩm" name="value_amount" v={v} unit="đ" money show="kind=amount" hint="Sản phẩm có giá thấp hơn hoặc bằng số này giữ nguyên giá." />
        </section>
        <section class="ad-card">
          <h2>Áp dụng cho</h2>
          <Choice legend="Sản phẩm" name="scope" value={text(v, 'scope')} required options={[['all', 'Tất cả sản phẩm'], ['category', 'Danh mục'], ['product', 'Chọn lẻ']]} />
          <Picker name="category" title="Danh mục" show="scope=category" picked={listOf(v.category)} rows={categories.map((c) => ({ id: c.id, label: c.name, sub: `${c.product_count} sản phẩm` }))} />
          <Picker name="product" title="Sản phẩm" show="scope=product" picked={listOf(v.product)} rows={products.map((p) => ({ id: p.id, label: p.name, sub: [p.skus, p.price ? formatVnd(p.price) : 'Liên hệ'].filter(Boolean).join(' · ') }))} />
          <Who v={v} />
          <label class="pm-check"><input type="checkbox" name="allow_coupon" value="1" checked={!!v.allow_coupon} /><span>Cho dùng thêm mã giảm giá</span></label>
          <small class="pm-hint">Một sản phẩm thuộc nhiều chương trình thì được tính mức giảm cao nhất, không cộng dồn.</small>
        </section>
        <section class="ad-card"><h2>Thời gian</h2><Dates v={v} /></section>
        {!id && <Start v={v} />}
        <Save label={id ? 'Lưu thay đổi' : 'Tạo chương trình'} back={back} />
      </form>
    </Page>
  );
}
