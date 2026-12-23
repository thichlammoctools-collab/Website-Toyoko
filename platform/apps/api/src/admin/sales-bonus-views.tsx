import { formatVnd } from '@toyoko/shared';
import { vnMonth } from '../data/groups';
import { MY_SALES_PATH } from '../data/sale-push';
import { careOf, LEVEL_LABEL, monthLabel, pct, planMonths, shiftMonth, type BonusBoard, type BonusRow, type Level, type MySales, type Plan, type Result, type SaleEvent } from '../data/sales-bonus';
import { can, type Staff } from './auth';
import { SaleFace } from './sales-assign-views';
import { AdminLayout, EmptyList, FlashMsg, PageHead, type Flash } from './views';

export const BONUS_PATH = '/quan-tri/luong-thuong-sale';
export interface PlanForm { id: string; values: Record<string, unknown> }
const Css = () => <link rel="stylesheet" href="/assets/admin-bonus.css?v=1" />;

const STEPS = [['min', 'Tối thiểu'], ['hit', 'Đạt'], ['over', 'Vượt mức']] as const;
const LevelPill = ({ r }: { r: Result | null }) => <span class={`st lv-${r?.level ?? 'unset'}`}>{LEVEL_LABEL[r?.level ?? 'unset']}</span>;
const MonthNav = ({ base, month, first }: { base: string; month: string; first: string }) => (
  <div class="sb-month">
    {month > first ? <a class="btn" href={`${base}?thang=${shiftMonth(month, -1)}`} aria-label="Tháng trước">‹</a> : <span class="btn off" aria-hidden="true">‹</span>}<b>Tháng {monthLabel(month)}</b>
    {month < vnMonth(Date.now()) ? <a class="btn" href={`${base}?thang=${shiftMonth(month, 1)}`} aria-label="Tháng sau">›</a> : <span class="btn off" aria-hidden="true">›</span>}
  </div>
);

// Ba mốc luôn cách đều để nhãn không đè nhau, dù mục tiêu đặt gần hay xa; giữa hai mốc thì chạy đúng tỷ lệ.
const TICKS = [30, 57.5, 85] as const;
function barWidth(p: Plan, revenue: number): number {
  const stops: [number, number][] = [[0, 0], [p.min_from, TICKS[0]], [p.hit_from, TICKS[1]], [p.over_from, TICKS[2]], [p.over_from * 1.25, 100]];
  if (revenue <= 0) return 0;
  const i = stops.findIndex(([v]) => v > revenue);
  if (i < 0) return 100;
  const [a, x] = stops[i - 1]!; const [b, y] = stops[i]!;
  return Math.round((x + ((revenue - a) / (b - a)) * (y - x)) * 10) / 10;
}
const Bar = ({ p, revenue, level }: { p: Plan; revenue: number; level: Level }) => (
  <div class={`sb-bar bar-${level}`} role="img" aria-label={`Doanh thu ${formatVnd(revenue)}, mục tiêu ${formatVnd(p.hit_from)}`}><i style={`width:${barWidth(p, revenue)}%`} />{TICKS.map((t) => <u style={`left:${t}%`} />)}</div>
);
const signed = (n: number) => (n < 0 ? `−${formatVnd(-n)}` : `+${formatVnd(n)}`);

// ───────────── Chủ cửa hàng ─────────────
function PlanDialog({ r, staff, month, form, flash }: { r: BonusRow; staff: Staff; month: string; form?: PlanForm; flash?: Flash }) {
  const months = planMonths();
  const v = (k: string, d: string | number | undefined) => String(form?.values[k] ?? d ?? '');
  const p = r.plan; const at = v('month', months.includes(month) ? month : vnMonth(Date.now()));
  return (
    <dialog id={`plan-${r.id}`} class="ad-dialog sb-dialog" aria-label={`Lương thưởng của ${r.name}`} open={!!form}>
      <div class="ad-dialog-head"><h2>Thiết lập lương thưởng</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
      {form && <FlashMsg f={flash} />}
      <form method="post" action={`${BONUS_PATH}/${r.id}`} data-plan>
        <input type="hidden" name="_csrf" value={staff.csrf} /><input type="hidden" name="xem" value={month} />
        <div class="who-ava"><SaleFace name={r.name} avatar={r.avatar_key} /><span><strong>{r.name}</strong><small class="muted">{r.role_name} · {careOf(r)}</small></span></div>
        <div class="sb-f2">
          <label>Lương cứng mỗi tháng<span class="sb-in" data-u="đ"><input name="base_salary" data-money inputmode="numeric" required value={v('base_salary', p?.base_salary)} placeholder="8.000.000" /></span></label>
          <label>Áp dụng từ tháng<select name="month">{months.map((m) => <option value={m} selected={m === at}>{monthLabel(m)}</option>)}</select></label>
        </div>
        <div class="sb-steps">
          <span>Mức</span><span>Doanh thu tháng từ</span><span>Thưởng (% doanh thu)</span>
          {STEPS.map(([k, label], i) => <>
            <span><i class={`st lv-${k}`}>{label}</i></span>
            <span class="sb-in" data-u="đ"><input name={`${k}_from`} data-money inputmode="numeric" required value={v(`${k}_from`, p?.[`${k}_from`])} placeholder={['150.000.000', '250.000.000', '350.000.000'][i]} aria-label={`Mức ${label}: doanh thu tháng từ`} /></span>
            <span class="sb-in" data-u="%"><input name={`${k}_rate`} inputmode="decimal" required value={v(`${k}_rate`, p ? String(p[`${k}_rate`] / 100).replace('.', ',') : undefined)} placeholder={['1', '1,5', '2'][i]} aria-label={`Mức ${label}: phần trăm thưởng`} /></span>
          </>)}
        </div>
        <p class="muted">Dưới mức tối thiểu thì chỉ nhận lương cứng, không có thưởng.{r.later && ` Từ tháng ${monthLabel(r.later)} đã có thiết lập riêng, lần lưu này không đổi các tháng đó.`}</p>
        <div class="sb-eg" data-example hidden><strong /><span /></div>
        <div class="ad-dialog-foot"><button type="button" class="btn" data-dialog-close>Huỷ</button><button class="btn primary">Lưu thiết lập</button></div>
      </form>
    </dialog>
  );
}

const Kpi = ({ label, value, note, cls }: { label: string; value: number; note: string; cls?: string }) => <div class="kpi"><span>{label}</span><strong class={cls}>{formatVnd(value)}</strong><small>{note}</small></div>;

export function BonusPage({ staff, b, flash, form }: { staff: Staff; b: BonusBoard; flash?: Flash; form?: PlanForm }) {
  const now = b.month === vnMonth(Date.now());
  const guess = now ? ' dự kiến' : '';
  return (
    <AdminLayout title="Lương thưởng sale" staff={staff} nav="bonus">
      <Css /><script src="/assets/admin-bonus.js?v=1" defer></script>
      <PageHead title="Lương thưởng sale" count={b.unset ? `${b.unset} sale chưa thiết lập` : undefined} countCls="lv-unset" sub="Lương cứng cộng thưởng theo doanh thu đã thu tiền trong tháng.">
        <MonthNav base={BONUS_PATH} month={b.month} first={b.first} /><a class="btn" href={`${BONUS_PATH}/xuat?thang=${b.month}`}>Xuất Excel</a>
      </PageHead>
      {!form && <FlashMsg f={flash} />}
      <div class="kpis dlr-kpis">
        <Kpi label="Doanh thu đã thu" value={b.total.revenue} note={`${b.rows.length} sale, ${now ? `từ 01/${b.month.slice(5)} đến nay` : `cả tháng ${b.month.slice(5)}`}`} />
        <Kpi label="Lương cứng" value={b.total.base} note={`Theo thiết lập tháng ${b.month.slice(5)}`} />
        <Kpi label={`Thưởng${guess}`} value={b.total.bonus} note={now ? 'Chốt khi hết tháng' : 'Đã hết tháng'} />
        <Kpi label={`Tổng phải trả${guess}`} value={b.total.base + b.total.bonus} note="Lương cứng + thưởng" cls="sb-red" />
      </div>
      {b.unassigned > 0 && <p class="alert">Có {formatVnd(b.unassigned)} đã thu trong tháng chưa tính cho sale nào, vì lúc ghi nhận tiền chưa có sale phụ trách. {can(staff, 'customers.read') && <a href="/quan-tri/phan-cong-sale">Phân công sale</a>}</p>}
      {b.rows.length === 0 ? <EmptyList title="Chưa có sale nào" text="Tạo nhân viên kinh doanh hoặc phân công sale cho đại lý, rồi thiết lập lương thưởng tại đây." /> : (
        <div class="sb-box">
          <div class="sb-row sb-head"><span>Sale</span><span class="num">Lương cứng</span><span>Doanh thu đã thu so với mục tiêu</span><span>Mức đang đạt</span><span class="num">Thưởng{guess}</span><span class="num">Tổng nhận</span><span /></div>
          {b.rows.map((r) => (
            <article class="sb-row">
              <div class="who-ava"><SaleFace name={r.name} avatar={r.avatar_key} /><span><a href={`${BONUS_PATH}/${r.id}?thang=${b.month}`}>{r.name}</a><small class={r.is_active ? 'muted' : 'warn'}>{r.is_active ? careOf(r) : 'Đã khoá tài khoản'}</small></span></div>
              <div class="num sb-base"><span class="m-lab">Lương cứng </span>{r.plan ? <b>{formatVnd(r.plan.base_salary)}</b> : <span class="muted">Chưa có</span>}</div>
              <div class="sb-prog">{r.plan ? <><p><b>{formatVnd(r.revenue)}</b><small class="muted">Mục tiêu {formatVnd(r.plan.hit_from)}</small></p><Bar p={r.plan} revenue={r.revenue} level={r.result!.level} /></> : <>{r.revenue !== 0 && <b>{formatVnd(r.revenue)}</b>}<span class="muted">Chưa đặt mục tiêu nên chưa tính thưởng</span></>}</div>
              <div class="sb-lv"><LevelPill r={r.result} />{r.result && <small class="muted">{r.result.level === 'none' ? `Còn ${formatVnd(r.result.next!.missing)} nữa` : `${pct(r.result.rate)} doanh thu`}</small>}</div>
              <div class="num sb-bonus"><span class="m-lab">Thưởng </span><b class={r.result?.bonus ? 'sb-green' : 'muted'}>{formatVnd(r.result?.bonus ?? 0)}</b></div>
              <div class="num sb-total"><span class="m-lab">Tổng nhận </span><b>{formatVnd((r.plan?.base_salary ?? 0) + (r.result?.bonus ?? 0))}</b></div>
              <div class="sb-act"><button type="button" class={r.plan ? 'btn' : 'btn primary'} data-dialog={`plan-${r.id}`} aria-label={`${r.plan ? 'Sửa' : 'Thiết lập'} lương thưởng của ${r.name}`}>{r.plan ? 'Sửa' : 'Thiết lập'}</button></div>
            </article>
          ))}
        </div>
      )}
      {b.rows.map((r) => <PlanDialog r={r} staff={staff} month={b.month} form={form?.id === r.id ? form : undefined} flash={flash} />)}
      <section class="ad-card sb-rules"><h2>Cách tính doanh thu và thưởng</h2>
        <p>Tính vào ngày ghi nhận tiền. Thu một phần thì tính phần đã thu. Đơn công nợ chỉ tính khi đại lý trả tiền. Không tính phí ship. Vì vậy số này có thể khác trang Báo cáo, nơi tính theo ngày giao hàng.</p>
        <p>Hoàn tiền hoặc huỷ khoản ghi nhầm thì trừ lại doanh thu. Đạt mức nào thì % của mức đó áp dụng cho toàn bộ doanh thu tháng.</p>
        <p>Doanh thu tính cho sale đang phụ trách đại lý, hoặc phụ trách kênh bán lẻ, lúc ghi nhận tiền. Đổi sale sau đó không đổi số cũ.</p>
      </section>
    </AdminLayout>
  );
}

// ───────────── Từng sale ─────────────
const KIND = (e: SaleEvent) => (e.kind === 'debt' ? 'trả công nợ' : e.kind === 'refund' ? 'hoàn tiền' : e.kind === 'void' ? 'huỷ khoản ghi nhầm' : e.is_full ? 'thu đủ' : 'thu một phần');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const NEXT = { none: '', min: 'tối thiểu', hit: 'Đạt', over: 'Vượt' };
const SHOW = 10;
const at = (ms: number) => { const d = new Date(ms + 7 * 3_600_000).toISOString(); return `${d.slice(8, 10)}/${d.slice(5, 7)} ${d.slice(11, 16)}`; };

/** `of`: chủ cửa hàng đang xem số của một sale; không có thì là sale xem số của chính mình. */
export function MySalesPage({ staff, of, d, all }: { staff: Staff; of?: { id: string; name: string }; d: MySales; all: boolean }) {
  const base = of ? `${BONUS_PATH}/${of.id}` : MY_SALES_PATH;
  const now = d.month === vnMonth(Date.now()); const guess = now ? ' dự kiến' : '';
  const { plan: p, result: r } = d; const rate = r?.rate ?? 0;
  const title = of ? of.name : 'Doanh thu của tôi';
  return (
    <AdminLayout title={title} staff={staff} nav={of ? 'bonus' : 'my-sales'} parent={of && { path: BONUS_PATH, title: 'Lương thưởng sale' }}>
      <Css />
      <PageHead title={title} count={LEVEL_LABEL[r?.level ?? 'unset']} countCls={`lv-${r?.level ?? 'unset'}`} sub={of ? 'Doanh thu đã thu tiền và thưởng trong tháng.' : 'Doanh thu tính theo tiền đã thu của khách bạn phụ trách.'}><MonthNav base={base} month={d.month} first={d.first} /></PageHead>
      {!of && (
        <section class="ad-card sb-push" data-push hidden>
          <div><h2>Nhận thông báo trên điện thoại</h2><p class="muted" data-push-text>Khi khách thanh toán, màn hình hiện ngay số tiền và thưởng dự kiến, kể cả lúc đang tắt ứng dụng.</p></div>
          <button type="button" class="btn primary" data-push-on>Bật thông báo</button><button type="button" class="btn" data-push-off hidden>Tắt thông báo</button>
        </section>
      )}
      <section class="ad-card sb-hero">
        <div class="sb-now"><div><span>Doanh thu đã thu {now ? 'tháng này' : `tháng ${monthLabel(d.month)}`}</span><strong>{formatVnd(d.revenue)}</strong></div>
          <p>{!r ? <><b>Chưa có mục tiêu tháng này</b><span>{of ? 'Bấm Thiết lập ở trang Lương thưởng sale để đặt mục tiêu.' : 'Quản lý đặt mục tiêu xong thì thưởng dự kiến hiện ở đây.'}</span></>
            : r.next ? <><b>Còn {formatVnd(r.next.missing)} nữa để lên mức {NEXT[r.next.level]}</b><span>Khi đó thưởng {pct(r.next.rate)} trên toàn bộ doanh thu, từ {formatVnd(Math.round((r.next.from * r.next.rate) / 10_000))}</span></>
              : <><b>Đã ở mức cao nhất</b><span>Thưởng {pct(rate)} trên toàn bộ doanh thu</span></>}</p></div>
        {p && <><Bar p={p} revenue={d.revenue} level={r!.level} />
          <div class="sb-marks">{([['Tối thiểu', p.min_from, p.min_rate], ['Đạt', p.hit_from, p.hit_rate], ['Vượt', p.over_from, p.over_rate]] as const).map(([l, from, x], i) => <span style={`left:${TICKS[i]}%`}><b>{l} · {pct(x)}</b><small>{formatVnd(from)}</small></span>)}</div></>}
      </section>
      <div class="kpis sb-kpis">
        <Kpi label="Lương cứng" value={p?.base_salary ?? 0} note={p ? 'Mỗi tháng' : 'Chưa thiết lập'} />
        <Kpi label={`Thưởng${guess}`} value={r?.bonus ?? 0} note={rate ? `${pct(rate)} × ${formatVnd(d.revenue)}` : r ? 'Chưa tới mức tối thiểu' : 'Chưa thiết lập'} cls="sb-green" />
        <Kpi label={`Tổng nhận${guess}`} value={(p?.base_salary ?? 0) + (r?.bonus ?? 0)} note={now ? 'Chốt khi hết tháng' : 'Đã hết tháng'} cls="sb-red" />
      </div>
      <section class="sb-box sb-list">
        <div class="sb-lh"><h2>{all ? 'Tất cả khoản thu' : 'Khoản thu gần đây'}</h2>{!all && d.events.length > SHOW && <a href={`${base}?thang=${d.month}&tat-ca=1`}>Xem tất cả →</a>}</div>
        {d.events.length === 0 ? <p class="muted sb-none">Chưa có khoản thu nào trong tháng {monthLabel(d.month)}.</p> : <>
          <div class="sb-ev sb-head"><span>Khách và đơn</span><span>Ngày ghi nhận</span><span class="num">Doanh thu</span><span class="num">Thưởng theo mức hiện tại</span></div>
          {(all ? d.events : d.events.slice(0, SHOW)).map((e) => {
            const gain = Math.round((e.amount * rate) / 10_000);
            return (
              <div class="sb-ev"><div><b>{e.who || 'Khách'}</b><small class="muted">{e.code ? (can(staff, 'orders.read') ? <><a href={`/quan-tri/don-hang/${e.code}`}>{e.code}</a> · {KIND(e)}</> : `${e.code} · ${KIND(e)}`) : cap(KIND(e))}</small></div>
                <span class="muted sb-at">{at(e.at)}</span><b class={e.amount < 0 ? 'num sb-red' : 'num'}>{signed(e.amount)}</b><span class={`num ${e.amount < 0 ? 'sb-red' : 'sb-green'}`}><span class="m-lab">Thưởng </span>{gain ? signed(gain) : '0đ'}</span></div>
            );
          })}</>}
      </section>
    </AdminLayout>
  );
}
