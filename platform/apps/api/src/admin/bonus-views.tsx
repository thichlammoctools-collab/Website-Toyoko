import { formatVnd } from '@toyoko/shared';
import { vnMonth } from '../lib/vn-time';
import { MY_SALES_PATH } from '../data/bonus-push';
import { amountText, BASES, BASIS_LABEL, bonusOf, byOrder, LEVEL_LABEL, monthLabel, orders, pct, planMonths, rateText, share, shareLeft, shiftMonth, TEAM_LABEL, teamOf, type Basis, type BonusBoard, type BonusEvent, type BonusRow, type Level, type MyBonus, type Plan, type Result } from '../data/bonus';
import { can, type Staff } from './auth';
import { SaleFace } from './sales-assign-views';
import { AdminLayout, EmptyList, FlashMsg, PageHead, type Flash } from './views';

export const BONUS_PATH = '/quan-tri/luong-thuong-sale';
export interface PlanForm { id: string; values: Record<string, unknown> }
const Css = () => <link rel="stylesheet" href="/assets/admin-bonus.css?v=2" />;

const STEPS = [['min', 'Tối thiểu'], ['hit', 'Đạt'], ['over', 'Vượt mức']] as const;
const LevelPill = ({ r }: { r: Result | null }) => <span class={`st lv-${r?.level ?? 'unset'}`}>{LEVEL_LABEL[r?.level ?? 'unset']}</span>;
const MonthNav = ({ base, month, first, also = '' }: { base: string; month: string; first: string; also?: string }) => (
  <div class="sb-month">
    {month > first ? <a class="btn" href={`${base}?thang=${shiftMonth(month, -1)}${also}`} aria-label="Tháng trước">‹</a> : <span class="btn off" title="Chưa có số liệu trước tháng này" aria-hidden="true">‹</span>}<b>Tháng {monthLabel(month)}</b>
    {month < vnMonth(Date.now()) ? <a class="btn" href={`${base}?thang=${shiftMonth(month, 1)}${also}`} aria-label="Tháng sau">›</a> : <span class="btn off" title="Đây là tháng mới nhất" aria-hidden="true">›</span>}
  </div>
);

// Ba mốc luôn cách đều để nhãn không đè nhau, dù mục tiêu đặt gần hay xa; giữa hai mốc thì chạy đúng tỷ lệ.
const TICKS = [30, 57.5, 85] as const;
function barWidth(p: Plan, value: number): number {
  const stops: [number, number][] = [[0, 0], [p.min_from, TICKS[0]], [p.hit_from, TICKS[1]], [p.over_from, TICKS[2]], [p.over_from * 1.25, 100]];
  if (value <= 0) return 0;
  const i = stops.findIndex(([v]) => v > value);
  if (i < 0) return 100;
  const [a, x] = stops[i - 1]!; const [b, y] = stops[i]!;
  return Math.round((x + ((value - a) / (b - a)) * (y - x)) * 10) / 10;
}
const Bar = ({ p, value, level }: { p: Plan; value: number; level: Level }) => (
  <div class={`sb-bar bar-${level}`} role="img" aria-label={p.basis === 'store' ? `Đạt ${share(p, value)}% mục tiêu` : `Kết quả ${amountText(p.basis, value)}, mục tiêu ${amountText(p.basis, p.hit_from)}`}><i style={`width:${barWidth(p, value)}%`} />{TICKS.map((t) => <u style={`left:${t}%`} />)}</div>
);
const signed = (n: number) => (n < 0 ? `−${formatVnd(-n)}` : `+${formatVnd(n)}`);

const Rules = () => (
  <section class="ad-card sb-rules"><h2>Cách tính, mọi nhân viên đều xem được</h2>
    <p>Sale: % doanh thu đã thu tiền. Giao hàng: số tiền cho mỗi đơn giao thành công. Kho hàng: số tiền cho mỗi đơn đóng gói xong.</p>
    <p>Admin, kế toán, Marketing: khoản thưởng cố định theo mức doanh thu chung của cửa hàng, vì cả nhóm cùng góp vào kết quả.</p>
    <p>Lên mức nào thì tính lại cả tháng theo mức đó. Đơn huỷ, trả hàng bị trừ lại. Lương thưởng của ai chỉ người đó và admin thấy.</p>
    <p>Doanh thu tính vào ngày ghi nhận tiền, không gồm phí ship. Thu một phần thì tính phần đã thu, đơn công nợ tính khi đại lý trả tiền, hoàn tiền thì trừ lại, đơn thử không tính. Vì vậy số này có thể khác trang Báo cáo, nơi tính theo ngày giao hàng.</p>
  </section>
);

// ───────────── Chủ cửa hàng ─────────────
/** Chữ và đơn vị trên form theo cách tính; admin-bonus.js đọc lại từ đây khi đổi cách tính. */
const FORM: Record<Basis, { from: string; rate: string; fu: string; ru: string; note: string; phFrom: string[]; phRate: string[] }> = {
  sales: { from: 'Doanh thu tháng từ', rate: 'Thưởng (% doanh thu)', fu: 'đ', ru: '%', note: 'Dùng cho sale: doanh thu đã thu tiền của khách người đó phụ trách.', phFrom: ['150.000.000', '250.000.000', '350.000.000'], phRate: ['1', '1,5', '2'] },
  delivery: { from: 'Số đơn trong tháng từ', rate: 'Thưởng mỗi đơn', fu: 'đơn', ru: 'đ', note: 'Dùng cho nhân viên giao hàng: đơn tự giao, đã giao thành công.', phFrom: ['60', '90', '120'], phRate: ['10.000', '12.000', '15.000'] },
  packing: { from: 'Số đơn trong tháng từ', rate: 'Thưởng mỗi đơn', fu: 'đơn', ru: 'đ', note: 'Dùng cho kho: tính cho người bấm xác nhận đóng gói.', phFrom: ['100', '150', '200'], phRate: ['4.000', '5.000', '6.000'] },
  store: { from: 'Doanh thu cửa hàng từ', rate: 'Thưởng cả tháng', fu: 'đ', ru: 'đ', note: 'Dùng cho admin, kế toán, Marketing.', phFrom: ['450.000.000', '600.000.000', '750.000.000'], phRate: ['500.000', '1.000.000', '1.500.000'] },
};
function PlanDialog({ r, staff, month, team, form, flash }: { r: BonusRow; staff: Staff; month: string; team?: Basis; form?: PlanForm; flash?: Flash }) {
  const months = planMonths();
  const v = (k: string, d: string | number | undefined) => String(form?.values[k] ?? d ?? '');
  const p = r.plan; const at = v('month', months.includes(month) ? month : vnMonth(Date.now()));
  const basis = BASES.find((b) => b === form?.values.basis) ?? r.basis; const t = FORM[basis];
  return (
    <dialog id={`plan-${r.id}`} class="ad-dialog sb-dialog" aria-label={`Lương thưởng của ${r.name}`} open={!!form}>
      <div class="ad-dialog-head"><h2>Thiết lập lương thưởng</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
      {form && <FlashMsg f={flash} />}
      <form method="post" action={`${BONUS_PATH}/${r.id}`} data-plan>
        <input type="hidden" name="_csrf" value={staff.csrf} /><input type="hidden" name="xem" value={month} />{team && <input type="hidden" name="loai" value={team} />}
        <div class="who-ava"><SaleFace name={r.name} avatar={r.avatar_key} /><span><strong>{r.name}</strong><small class="muted">{teamOf(r)}</small></span></div>
        <div class="sb-f2">
          <label>Lương cứng mỗi tháng<span class="sb-in" data-u="đ"><input name="base_salary" data-money inputmode="numeric" required value={v('base_salary', p?.base_salary)} placeholder="8.000.000" /></span></label>
          <label>Áp dụng từ tháng<select name="month">{months.map((m) => <option value={m} selected={m === at}>{monthLabel(m)}</option>)}</select></label>
          <label class="wide">Cách tính thưởng<select name="basis">{BASES.map((b) => <option value={b} selected={b === basis} data-text={JSON.stringify(FORM[b])}>{BASIS_LABEL[b]}</option>)}</select></label>
        </div>
        <div class="sb-steps">
          <span>Mức</span><span data-t="from">{t.from}</span><span data-t="rate">{t.rate}</span>
          {STEPS.map(([k, label], i) => <>
            <span><i class={`st lv-${k}`}>{label}</i></span>
            <span class="sb-in" data-u={t.fu}><input name={`${k}_from`} data-money inputmode="numeric" required value={v(`${k}_from`, p?.[`${k}_from`])} placeholder={t.phFrom[i]} aria-label={`Mức ${label}: kết quả tháng từ`} /></span>
            <span class="sb-in" data-u={t.ru}><input name={`${k}_rate`} data-money={basis === 'sales' ? undefined : true} inputmode="decimal" required value={v(`${k}_rate`, p ? (p.basis === 'sales' ? String(p[`${k}_rate`] / 100).replace('.', ',') : p[`${k}_rate`]) : undefined)} placeholder={t.phRate[i]} aria-label={`Mức ${label}: mức thưởng`} /></span>
          </>)}
        </div>
        <p class="muted"><span data-t="note">{t.note}</span> Dưới mức tối thiểu thì chỉ nhận lương cứng.{r.later && ` Từ tháng ${monthLabel(r.later)} đã có thiết lập riêng, lần lưu này không đổi các tháng đó.`}</p>
        <div class="sb-eg" data-example hidden><strong /><span /></div>
        <div class="ad-dialog-foot"><button type="button" class="btn" data-dialog-close>Huỷ</button><button class="btn primary">Lưu thiết lập</button></div>
      </form>
    </dialog>
  );
}

const Kpi = ({ label, value, note, cls }: { label: string; value: number; note: string; cls?: string }) => <div class="kpi"><span>{label}</span><strong class={cls}>{formatVnd(value)}</strong><small>{note}</small></div>;
const RESULT: Record<Basis, (r: BonusRow) => [string, string]> = {
  sales: (r) => [formatVnd(r.value), `Mục tiêu ${formatVnd(r.plan!.hit_from)}`],
  delivery: (r) => [`${orders(r.value)} giao xong`, `Mục tiêu ${orders(r.plan!.hit_from)}`],
  packing: (r) => [`${orders(r.value)} đóng gói`, `Mục tiêu ${orders(r.plan!.hit_from)}`],
  store: (r) => [`${share(r.plan!, r.value)}% mục tiêu`, `Cửa hàng ${formatVnd(r.plan!.hit_from)}`],
};
const missing = (p: Plan, n: number) => (p.basis === 'store' ? `${shareLeft(p, n)}%` : amountText(p.basis, n));

export function BonusPage({ staff, b, team, flash, form }: { staff: Staff; b: BonusBoard; team?: Basis; flash?: Flash; form?: PlanForm }) {
  const now = b.month === vnMonth(Date.now());
  const guess = now ? ' dự kiến' : ''; const also = team ? `&loai=${team}` : '';
  const rows = team ? b.rows.filter((r) => r.basis === team) : b.rows;
  const Tab = ({ k, label }: { k?: Basis; label: string }) => <a class={k === team ? 'on' : ''} aria-current={k === team ? 'page' : undefined} href={`${BONUS_PATH}?thang=${b.month}${k ? `&loai=${k}` : ''}`}>{label} <b>{k ? b.rows.filter((r) => r.basis === k).length : b.rows.length}</b></a>;
  return (
    <AdminLayout title="Lương thưởng" staff={staff} nav="bonus">
      <Css /><script src="/assets/admin-bonus.js?v=2" defer></script>
      <PageHead title="Lương thưởng" count={b.unset ? `${b.unset} người chưa thiết lập` : undefined} countCls="lv-unset" sub="Lương cứng cộng thưởng theo kết quả của từng bộ phận trong tháng.">
        <MonthNav base={BONUS_PATH} month={b.month} first={b.first} also={also} /><a class="btn" href={`${BONUS_PATH}/xuat?thang=${b.month}`}>Xuất Excel</a>
      </PageHead>
      {!form && <FlashMsg f={flash} />}
      <div class="kpis dlr-kpis">
        <Kpi label="Doanh thu cửa hàng đã thu" value={b.store} note={`${now ? `Từ 01/${b.month.slice(5)} đến nay` : `Cả tháng ${b.month.slice(5)}`}, theo ngày thu tiền, đã trừ hoàn tiền và đơn thử`} />
        <Kpi label="Lương cứng" value={b.total.base} note={`${b.rows.length - b.unset} người đã thiết lập`} />
        <Kpi label={`Thưởng${guess}`} value={b.total.bonus} note={b.store > 0 ? `Bằng ${pct(Math.round((b.total.bonus * 10_000) / b.store))} doanh thu cửa hàng` : now ? 'Chốt khi hết tháng' : 'Đã hết tháng'} />
        <Kpi label={`Tổng phải trả${guess}`} value={b.total.base + b.total.bonus} note="Lương cứng + thưởng" cls="sb-red" />
      </div>
      {b.unassigned > 0 && <p class="alert">Có {formatVnd(b.unassigned)} đã thu trong tháng chưa tính cho sale nào, vì lúc ghi nhận tiền chưa có sale phụ trách. {can(staff, 'sales.assign') && <a href="/quan-tri/phan-cong-sale">Phân công sale</a>}</p>}
      <nav class="tabs" aria-label="Bộ phận"><Tab label="Tất cả" />{BASES.map((k) => <Tab k={k} label={TEAM_LABEL[k]} />)}</nav>
      {rows.length === 0 ? <EmptyList title="Chưa có nhân viên nào" text={team ? 'Bộ phận theo cách tính thưởng đã chọn cho từng người. Bấm Sửa ở một nhân viên để đổi cách tính.' : 'Tạo tài khoản nhân viên, rồi thiết lập lương thưởng tại đây.'} /> : (
        <div class="sb-box">
          <div class="sb-row sb-head"><span>Nhân viên</span><span class="num">Lương cứng</span><span>Kết quả so với mục tiêu</span><span>Mức đang đạt</span><span class="num">Thưởng{guess}</span><span class="num">Tổng nhận</span><span /></div>
          {rows.map((r) => (
            <article class="sb-row">
              <div class="who-ava"><SaleFace name={r.name} avatar={r.avatar_key} /><span><a href={`${BONUS_PATH}/${r.id}?thang=${b.month}`}>{r.name}</a><small class={r.is_active ? 'muted' : 'warn'}>{r.is_active ? teamOf(r) : 'Đã khoá tài khoản'}</small></span></div>
              <div class="num sb-base"><span class="m-lab">Lương cứng </span>{r.plan ? <b>{formatVnd(r.plan.base_salary)}</b> : <span class="muted">Chưa có</span>}</div>
              <div class="sb-prog">{r.plan ? <><p><b>{RESULT[r.basis](r)[0]}</b><small class="muted">{RESULT[r.basis](r)[1]}</small></p><Bar p={r.plan} value={r.value} level={r.result!.level} /></> : <>{r.value !== 0 && r.basis !== 'store' && <b>{amountText(r.basis, r.value)}</b>}<span class="muted">Chưa đặt mục tiêu nên chưa tính thưởng</span></>}</div>
              <div class="sb-lv"><LevelPill r={r.result} />{r.result && <small class="muted">{r.result.level === 'none' ? `Còn ${missing(r.plan!, r.result.next!.missing)} nữa` : r.basis === 'store' ? 'Thưởng cố định' : rateText(r.basis, r.result.rate)}</small>}</div>
              <div class="num sb-bonus"><span class="m-lab">Thưởng </span><b class={r.result?.bonus ? 'sb-green' : 'muted'}>{formatVnd(r.result?.bonus ?? 0)}</b></div>
              <div class="num sb-total"><span class="m-lab">Tổng nhận </span><b>{formatVnd((r.plan?.base_salary ?? 0) + (r.result?.bonus ?? 0))}</b></div>
              <div class="sb-act"><button type="button" class={r.plan ? 'btn' : 'btn primary'} data-dialog={`plan-${r.id}`} aria-label={`${r.plan ? 'Sửa' : 'Thiết lập'} lương thưởng của ${r.name}`}>{r.plan ? 'Sửa' : 'Thiết lập'}</button></div>
            </article>
          ))}
        </div>
      )}
      {rows.map((r) => <PlanDialog r={r} staff={staff} month={b.month} team={team} form={form?.id === r.id ? form : undefined} flash={flash} />)}
      <Rules />
    </AdminLayout>
  );
}

// ───────────── Từng nhân viên ─────────────
const KIND = (e: BonusEvent) => (e.kind === 'work' ? (e.amount < 0 ? 'huỷ hoặc trả hàng' : e.basis === 'delivery' ? 'giao xong' : 'đóng gói xong') : e.kind === 'debt' ? 'trả công nợ' : e.kind === 'refund' ? 'hoàn tiền' : e.kind === 'void' ? 'huỷ khoản ghi nhầm' : e.is_full ? 'thu đủ' : 'thu một phần');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const NEXT = { none: '', min: 'Tối thiểu', hit: 'Đạt', over: 'Vượt' };
const SHOW = 10;
const at = (ms: number) => { const d = new Date(ms + 7 * 3_600_000).toISOString(); return `${d.slice(8, 10)}/${d.slice(5, 7)} ${d.slice(11, 16)}`; };
const MINE: Record<Basis, { title: string; sub: string; value: string; list: string; push: string }> = {
  sales: { title: 'Doanh thu của tôi', sub: 'Doanh thu tính theo tiền đã thu của khách bạn phụ trách.', value: 'Doanh thu đã thu', list: 'Khoản thu gần đây', push: 'Khi khách thanh toán, màn hình hiện ngay số tiền và thưởng dự kiến, kể cả lúc đang tắt ứng dụng.' },
  delivery: { title: 'Thưởng của tôi', sub: 'Thưởng tính theo số đơn bạn giao thành công trong tháng.', value: 'Đơn giao thành công', list: 'Đơn giao gần đây', push: 'Khi đơn bạn giao được ghi nhận thành công, màn hình hiện ngay thưởng dự kiến, kể cả lúc đang tắt ứng dụng.' },
  packing: { title: 'Thưởng của tôi', sub: 'Thưởng tính theo số đơn bạn đóng gói xong trong tháng.', value: 'Đơn đóng gói xong', list: 'Đơn đóng gói gần đây', push: 'Khi bạn lên mức thưởng mới hoặc có đơn bị trừ lại, màn hình báo ngay, kể cả lúc đang tắt ứng dụng.' },
  store: { title: 'Thưởng của tôi', sub: 'Thưởng tính theo kết quả chung của cả cửa hàng trong tháng.', value: 'Cửa hàng đạt so với mục tiêu', list: 'Mức thưởng của bạn', push: 'Khi cửa hàng lên mức thưởng mới, màn hình báo ngay, kể cả lúc đang tắt ứng dụng.' },
};
const then = (p: Plan, next: NonNullable<Result['next']>) => (p.basis === 'sales' ? `Khi đó thưởng ${pct(next.rate)} trên toàn bộ doanh thu, từ ${formatVnd(bonusOf('sales', next.rate, next.from))}` : p.basis === 'store' ? `Khi đó bạn được thưởng ${formatVnd(next.rate)}` : `Khi đó thưởng ${formatVnd(next.rate)} cho mọi đơn trong tháng`);
const RATE_NOW = { sales: (x: number) => `Thưởng ${pct(x)} trên toàn bộ doanh thu`, delivery: (x: number) => `Thưởng ${formatVnd(x)} cho mọi đơn trong tháng`, packing: (x: number) => `Thưởng ${formatVnd(x)} cho mọi đơn trong tháng`, store: (x: number) => `Bạn được thưởng ${formatVnd(x)}` };

/** Văn phòng: chỉ thấy phần trăm mục tiêu, không thấy doanh thu bằng tiền. */
const StoreLevels = ({ p, r }: { p: Plan; r: Result }) => (
  <>{[...STEPS].reverse().map(([k, label]) => {
    const from = p[`${k}_from`]; const need = STEPS.findIndex(([x]) => x === k) - STEPS.findIndex(([x]) => x === r.level);
    return <div class="sb-ev sb-step"><div><b>{k === 'hit' ? 'Đạt mục tiêu' : label}</b><small class="muted">Cửa hàng đạt từ {share(p, from)}%</small></div><b class="num">{formatVnd(p[`${k}_rate`])}</b><span class={need === 0 ? 'num sb-green' : 'num muted'}>{need === 0 ? 'Đang ở mức này' : need < 0 ? 'Đã qua' : 'Chưa tới'}</span></div>;
  })}</>
);

/** `of`: chủ cửa hàng đang xem số của một người; không có thì là nhân viên xem số của chính mình. */
export function MyBonusPage({ staff, of, d, all }: { staff: Staff; of?: { id: string; name: string }; d: MyBonus; all: boolean }) {
  const base = of ? `${BONUS_PATH}/${of.id}` : MY_SALES_PATH;
  const now = d.month === vnMonth(Date.now()); const guess = now ? ' dự kiến' : '';
  const { plan: p, result: r, basis } = d; const rate = r?.rate ?? 0; const t = MINE[basis]; const count = byOrder(basis);
  const title = of ? of.name : t.title;
  const kpiNote = !r ? 'Chưa thiết lập' : r.level === 'none' ? 'Chưa tới mức tối thiểu' : basis === 'sales' ? `${pct(rate)} × ${formatVnd(d.value)}` : count ? `${formatVnd(rate)} × ${orders(d.value)}` : 'Theo mức của cửa hàng';
  return (
    <AdminLayout title={title} staff={staff} nav={of ? 'bonus' : 'my-sales'} parent={of && { path: BONUS_PATH, title: 'Lương thưởng' }}>
      <Css />
      <PageHead title={title} count={LEVEL_LABEL[r?.level ?? 'unset']} countCls={`lv-${r?.level ?? 'unset'}`} sub={of ? `${BASIS_LABEL[basis]}.` : t.sub}><MonthNav base={base} month={d.month} first={d.first} /></PageHead>
      {!of && (
        <section class="ad-card sb-push" data-push hidden>
          <div><h2>Nhận thông báo trên điện thoại</h2><p class="muted" data-push-text={t.push}>{t.push}</p></div>
          <button type="button" class="btn primary" data-push-on>Bật thông báo</button><button type="button" class="btn" data-push-test hidden>Gửi thử</button><button type="button" class="btn" data-push-off hidden>Tắt thông báo</button>
        </section>
      )}
      <section class="ad-card sb-hero">
        <div class="sb-now"><div><span>{t.value} {now ? 'tháng này' : `tháng ${monthLabel(d.month)}`}</span><strong>{basis !== 'store' ? amountText(basis, d.value) : p ? `${share(p, d.value)}%` : '—'}</strong></div>
          <p>{!r ? <><b>Chưa có mục tiêu tháng này</b><span>{of ? 'Bấm Thiết lập ở trang Lương thưởng để đặt mục tiêu.' : 'Quản lý đặt mục tiêu xong thì thưởng dự kiến hiện ở đây.'}</span></>
            : r.next ? <><b>Còn {missing(p!, r.next.missing)} nữa {basis === 'store' ? 'cửa hàng lên' : 'để lên'} mức {NEXT[r.next.level]}</b><span>{then(p!, r.next)}</span></>
              : <><b>Đã ở mức cao nhất</b><span>{RATE_NOW[basis](rate)}</span></>}</p></div>
        {p && <><Bar p={p} value={d.value} level={r!.level} />
          <div class="sb-marks">{([['Tối thiểu', p.min_from, p.min_rate], ['Đạt', p.hit_from, p.hit_rate], ['Vượt', p.over_from, p.over_rate]] as const).map(([l, from, x], i) => <span style={`left:${TICKS[i]}%`}><b>{basis === 'sales' ? `${l} · ${pct(x)}` : l}</b><small>{basis === 'store' ? `${share(p, from)}%` : amountText(basis, from)}</small></span>)}</div></>}
      </section>
      <div class="kpis sb-kpis">
        <Kpi label="Lương cứng" value={p?.base_salary ?? 0} note={p ? 'Mỗi tháng' : 'Chưa thiết lập'} />
        <Kpi label={`Thưởng${guess}`} value={r?.bonus ?? 0} note={kpiNote} cls="sb-green" />
        <Kpi label={`Tổng nhận${guess}`} value={(p?.base_salary ?? 0) + (r?.bonus ?? 0)} note={now ? 'Chốt khi hết tháng' : 'Đã hết tháng'} cls="sb-red" />
      </div>
      {(basis !== 'store' || p) && <section class="sb-box sb-list">
        <div class="sb-lh"><h2>{all && basis !== 'store' ? 'Tất cả trong tháng' : t.list}</h2>{!all && d.events.length > SHOW && <a href={`${base}?thang=${d.month}&tat-ca=1`}>Xem tất cả →</a>}</div>
        {basis === 'store' ? <StoreLevels p={p!} r={r!} /> : d.events.length === 0 ? <p class="muted sb-none">Chưa có {count ? 'đơn' : 'khoản thu'} nào trong tháng {monthLabel(d.month)}.</p> : <>
          <div class="sb-ev sb-head"><span>Khách và đơn</span><span>Ngày ghi nhận</span><span class="num">{count ? 'Số đơn' : 'Doanh thu'}</span><span class="num">Thưởng theo mức hiện tại</span></div>
          {(all ? d.events : d.events.slice(0, SHOW)).map((e) => {
            const gain = bonusOf(basis, rate, e.amount);
            return (
              <div class="sb-ev"><div><b>{e.who || 'Khách'}</b><small class="muted">{e.code ? (can(staff, 'orders.read') ? <><a href={`/quan-tri/don-hang/${e.code}`}>{e.code}</a> · {KIND(e)}</> : `${e.code} · ${KIND(e)}`) : cap(KIND(e))}</small></div>
                <span class="muted sb-at">{at(e.at)}</span><b class={e.amount < 0 ? 'num sb-red' : 'num'}>{count ? (e.amount < 0 ? '−1 đơn' : '+1 đơn') : signed(e.amount)}</b><span class={`num ${e.amount < 0 ? 'sb-red' : 'sb-green'}`}><span class="m-lab">Thưởng </span>{gain ? signed(gain) : '0đ'}</span></div>
            );
          })}</>}
      </section>}
      {!of && <Rules />}
    </AdminLayout>
  );
}
