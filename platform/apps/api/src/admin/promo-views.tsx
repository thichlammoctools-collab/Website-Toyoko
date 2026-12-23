import { Pager, paginate } from './pager';
import type { Child } from 'hono/jsx';
import { formatVnd } from '@toyoko/shared';
import type { AdminCategory } from '../data/admin-categories';
import type { CouponRow } from '../data/coupons';
import { listOf, type getPromotion, type promotionProducts, type PromotionListRow } from '../data/promotions';
import type { Staff } from './auth';
import { EmptyList, PageHead, AdminLayout, fmtDay, FlashMsg, type Flash } from './views';

export type FormValues = Record<string, unknown>;
const Csrf = ({ staff }: { staff: Staff }) => <input type="hidden" name="_csrf" value={staff.csrf} />;

/** Khung chung: tệp CSS và JS riêng của phần khuyến mãi. */
const Page = ({ title, staff, narrow, children }: { title: string; staff: Staff; narrow?: boolean; children: Child }) => (
  <AdminLayout title={title} staff={staff} nav="coupons">
    <link rel="stylesheet" href="/assets/admin-promo.css?v=3" />
    <script src="/assets/admin-promo.js?v=2" defer></script>
    <div class={narrow ? 'pm ad-mid ad-mid-form' : 'pm'}>{children}</div>
  </AdminLayout>
);

const Head = ({ tab, action, label }: { tab: 'coupon' | 'promo'; action: string; label: string }) => (
  <>
    <PageHead title="Khuyến mãi" sub={tab === 'coupon' ? 'Mã khách tự nhập ở trang thanh toán.' : 'Chương trình tự giảm giá trên website, khách không cần nhập mã.'}><a class="btn primary" href={action}>+ {label}</a></PageHead>
    <nav class="tabs" aria-label="Loại khuyến mãi">
      <a href="/quan-tri/ma-giam-gia" class={tab === 'coupon' ? 'on' : ''} aria-current={tab === 'coupon' ? 'page' : undefined}>Mã giảm giá</a>
      <a href="/quan-tri/khuyen-mai" class={tab === 'promo' ? 'on' : ''} aria-current={tab === 'promo' ? 'page' : undefined}>Chương trình</a>
    </nav>
  </>
);

// ───────────── Trạng thái ─────────────
type State = 'on' | 'soon' | 'full' | 'ended' | 'off';
const STATE: Record<State, string> = { on: 'Đang chạy', soon: 'Sắp diễn ra', full: 'Hết lượt', ended: 'Đã kết thúc', off: 'Đã tắt' };
const ORDER: State[] = ['on', 'soon', 'full', 'ended', 'off'];
function stateOf(r: { is_active: number; starts_at: number | null; ends_at: number | null; used_count?: number; usage_limit?: number | null }, now: number): State {
  if (!r.is_active) return 'off';
  if (r.ends_at != null && now > r.ends_at) return 'ended';
  if (r.usage_limit != null && (r.used_count ?? 0) >= r.usage_limit) return 'full';
  return r.starts_at != null && now < r.starts_at ? 'soon' : 'on';
}
const withState = <T extends Parameters<typeof stateOf>[0]>(rows: T[], now: number) =>
  rows.map((r) => ({ r, s: stateOf(r, now) })).sort((a, b) => ORDER.indexOf(a.s) - ORDER.indexOf(b.s));

const period = (from: number | null, to: number | null) =>
  from && to ? `${fmtDay(from)} đến ${fmtDay(to)}` : from ? `Từ ${fmtDay(from)}` : to ? `Đến hết ${fmtDay(to)}` : 'Không giới hạn thời gian';
const WHO: Record<string, string> = { retail: 'Khách lẻ', dealer: 'Đại lý' };
const whoOf = (t: string | null) => (t ? WHO[t] : 'Mọi khách');

function Item({ staff, base, id, state, title, copy, value, lines, active, canDelete, name }: {
  staff: Staff; base: string; id: string; state: State; title: string; copy?: boolean; value: string; lines: [string, string][]; active: boolean; canDelete: boolean; name: string;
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
        {canDelete && <form method="post" action={`${base}/${id}/xoa`} data-confirm={`Xoá ${name}? Không hoàn tác được.`}><Csrf staff={staff} /><button class="btn danger">Xoá</button></form>}
      </div>
    </li>
  );
}

const couponValue = (c: CouponRow) =>
  c.kind === 'percent' ? `Giảm ${c.value}%${c.max_discount ? `, tối đa ${formatVnd(c.max_discount)}` : ''}` : c.kind === 'amount' ? `Giảm ${formatVnd(c.value)}` : 'Miễn phí vận chuyển';

export function CouponsPage({ staff, rows, now, page, flash }: { page: number; staff: Staff; rows: CouponRow[]; now: number; flash?: Flash }) {
  const pg = paginate(withState(rows, now), page);
  return (
    <Page title="Mã giảm giá" staff={staff}>
      <Head tab="coupon" action="/quan-tri/ma-giam-gia/moi" label="Tạo mã" />
      <FlashMsg f={flash} />
      {rows.length === 0 && <EmptyList title="Chưa có mã giảm giá nào" text="Tạo mã để khách nhập ở trang thanh toán."><a class="btn" href="/quan-tri/ma-giam-gia/moi">Tạo mã đầu tiên</a></EmptyList>}
      <ul class="pm-list">
        {pg.rows.map(({ r: c, s }) => (
          <Item staff={staff} base="/quan-tri/ma-giam-gia" id={c.id} state={s} title={c.code} copy value={couponValue(c)} active={!!c.is_active} canDelete={c.used_count === 0} name={`mã ${c.code}`} lines={[
            ['Đơn tối thiểu', c.min_subtotal ? formatVnd(c.min_subtotal) : 'Không'],
            ['Dành cho', `${whoOf(c.customer_type)}${c.per_customer_limit ? `, ${c.per_customer_limit} lần mỗi khách` : ''}`],
            ['Đã dùng', `${c.used_count}${c.usage_limit ? ` / ${c.usage_limit}` : ''} lượt`],
            ['Thời gian', period(c.starts_at, c.ends_at)],
          ]} />
        ))}
      </ul>
      <Pager base="/quan-tri/ma-giam-gia" page={pg.page} pages={pg.pages} total={pg.total} />
    </Page>
  );
}

export function PromotionsPage({ staff, rows, now, page, flash }: { page: number; staff: Staff; rows: PromotionListRow[]; now: number; flash?: Flash }) {
  const scope = (p: PromotionListRow) => p.scope === 'all' ? 'Toàn bộ sản phẩm' : p.targets === 1 && p.target_name ? p.target_name : `${p.targets} ${p.scope === 'category' ? 'danh mục' : 'sản phẩm'}`;
  const pg = paginate(withState(rows, now), page);
  return (
    <Page title="Chương trình khuyến mãi" staff={staff}>
      <Head tab="promo" action="/quan-tri/khuyen-mai/moi" label="Tạo chương trình" />
      <FlashMsg f={flash} />
      {rows.length === 0 && <EmptyList title="Chưa có chương trình nào" text="Chương trình tự giảm giá trên website trong thời gian bạn đặt, khách không cần nhập mã."><a class="btn" href="/quan-tri/khuyen-mai/moi">Tạo chương trình đầu tiên</a></EmptyList>}
      <ul class="pm-list">
        {pg.rows.map(({ r: p, s }) => (
          <Item staff={staff} base="/quan-tri/khuyen-mai" id={p.id} state={s} title={p.name} value={p.kind === 'percent' ? `Giảm ${p.value}%` : `Giảm ${formatVnd(p.value)} mỗi sản phẩm`} active={!!p.is_active} canDelete={p.sold === 0} name={`chương trình ${p.name}`} lines={[
            ['Áp dụng', scope(p)],
            ['Dành cho', whoOf(p.customer_type)!],
            ['Đã bán', p.sold ? `${p.sold} sản phẩm, ${formatVnd(p.revenue)}` : 'Chưa có đơn'],
            ['Thời gian', period(p.starts_at, p.ends_at)],
          ]} />
        ))}
      </ul>
      <Pager base="/quan-tri/khuyen-mai" page={pg.page} pages={pg.pages} total={pg.total} />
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
const Choice = ({ legend, name, value, options }: { legend: string; name: string; value: string; options: [string, string][] }) => (
  <fieldset class="pm-seg"><legend>{legend}</legend><div>
    {options.map(([k, label]) => <label><input type="radio" name={name} value={k} checked={value === k} /><span>{label}</span></label>)}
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
        <Save label={edit ? 'Lưu thay đổi' : 'Tạo mã'} back={back} />
      </form>
    </Page>
  );
}

function Picker({ name, title, rows, picked, show }: { name: string; title: string; rows: { id: string; label: string; sub: string }[]; picked: string[]; show: string }) {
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
          <Choice legend="Sản phẩm" name="scope" value={text(v, 'scope')} options={[['all', 'Tất cả'], ['category', 'Danh mục'], ['product', 'Chọn lẻ']]} />
          <Picker name="category" title="Danh mục" show="scope=category" picked={listOf(v.category)} rows={categories.map((c) => ({ id: c.id, label: c.name, sub: `${c.product_count} sản phẩm` }))} />
          <Picker name="product" title="Sản phẩm" show="scope=product" picked={listOf(v.product)} rows={products.map((p) => ({ id: p.id, label: p.name, sub: [p.skus, p.price ? formatVnd(p.price) : 'Liên hệ'].filter(Boolean).join(' · ') }))} />
          <Who v={v} />
          <label class="pm-check"><input type="checkbox" name="allow_coupon" value="1" checked={!!v.allow_coupon} /><span>Cho dùng thêm mã giảm giá</span></label>
          <small class="pm-hint">Một sản phẩm thuộc nhiều chương trình thì được tính mức giảm cao nhất, không cộng dồn.</small>
        </section>
        <section class="ad-card"><h2>Thời gian</h2><Dates v={v} /></section>
        <Save label={id ? 'Lưu thay đổi' : 'Tạo chương trình'} back={back} />
      </form>
    </Page>
  );
}
