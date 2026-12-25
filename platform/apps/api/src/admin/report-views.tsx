import { num, shortVnd } from './format';
import type { Child } from 'hono/jsx';
import { formatVnd } from '@toyoko/shared';
import type { Report } from '../data/reports';
import { can, type Staff } from './auth';
import { REPORT_TYPES } from '../data/report-export';
import { PageHead, AdminLayout, FlashMsg, PAY_LABEL } from './views';
import { DAY, vnDay, vnDayStart, vnMonthStart } from '../lib/vn-time';

const dm = (d: string) => `${d.slice(8)}/${d.slice(5, 7)}`;
const dmy = (d: string) => `${dm(d)}/${d.slice(0, 4)}`;
/** Đỉnh trục tròn số, để nửa trục cũng là số dễ đọc. */
export const niceTop = (max: number) => {
  if (max <= 0) return 0;
  const p = 10 ** Math.floor(Math.log10(max));
  return [1, 1.2, 1.6, 2, 3, 4, 5, 6, 8, 10].map((k) => k * p).find((v) => v >= max)!;
};

interface Bucket { label: string; title: string; orders: number; revenue: number }
/** Đến 31 ngày thì mỗi cột một ngày; đến 120 ngày thì gộp tuần (từ thứ Hai); dài hơn thì gộp tháng. */
export function bucketize(byDay: Report['byDay']): { unit: 'ngày' | 'tuần' | 'tháng'; rows: Bucket[] } {
  if (byDay.length <= 31) return { unit: 'ngày', rows: byDay.map((d) => ({ label: dm(d.day), title: dmy(d.day), orders: d.orders, revenue: d.revenue })) };
  const weekly = byDay.length <= 120;
  const groups: Report['byDay'][] = [];
  for (const d of byDay) {
    const start = weekly ? new Date(`${d.day}T00:00:00Z`).getUTCDay() === 1 : d.day.endsWith('-01');
    if (start || !groups.length) groups.push([]);
    groups.at(-1)!.push(d);
  }
  return {
    unit: weekly ? 'tuần' : 'tháng',
    rows: groups.map((g) => {
      const a = g[0]!.day; const b = g.at(-1)!.day;
      return { label: weekly ? dm(a) : `T${Number(a.slice(5, 7))}`, title: a === b ? dmy(a) : `${dm(a)} đến ${dmy(b)}`, orders: g.reduce((s, x) => s + x.orders, 0), revenue: g.reduce((s, x) => s + x.revenue, 0) };
    }),
  };
}

function reportPresets(now: number) {
  const today = vnDayStart(now); const d = vnDay;
  return [
    { label: 'Hôm nay', from: d(today), to: d(today) },
    { label: '7 ngày', from: d(today - 6 * DAY), to: d(today) },
    { label: '30 ngày', from: d(today - 29 * DAY), to: d(today) },
    { label: 'Tháng này', from: d(vnMonthStart(now)), to: d(today) },
    { label: 'Tháng trước', from: d(vnMonthStart(now, -1)), to: d(vnMonthStart(now) - DAY) },
  ];
}

const Delta = ({ now, before, show }: { now: number; before: number; show: (n: number) => string }) => {
  if (before <= 0) return <small>{now > 0 ? 'Kỳ trước chưa có' : 'Chưa có đơn đã giao'}</small>;
  const p = Math.round(((now - before) / before) * 100);
  return <small><b class={p > 0 ? 'up' : p < 0 ? 'down' : ''}>{p > 0 ? `▲ ${p}%` : p < 0 ? `▼ ${-p}%` : 'Bằng'}</b> kỳ trước {show(before)}</small>;
};

const Share = ({ rows, total }: { rows: { name: string; orders: number; revenue: number }[]; total: number }) => (
  <ul class="rp-list">
    {rows.map((r) => {
      const p = total > 0 ? (r.revenue / total) * 100 : 0;
      return <li><div class="rp-row"><span>{r.name}</span><strong>{formatVnd(r.revenue)}</strong></div><div class="rp-row sub"><span>{r.orders} đơn</span><span>{num(p)}%</span></div><i class="rp-meter"><b style={`width:${p.toFixed(1)}%`}></b></i></li>;
    })}
  </ul>
);

const Chart = ({ r }: { r: Report }) => {
  const { unit, rows } = bucketize(r.byDay);
  const best = rows.reduce((m, x) => (x.revenue > m.revenue ? x : m), rows[0]!);
  const top = niceTop(best.revenue);
  const step = Math.ceil(rows.length / 6);
  return (
    <section class="ad-card">
      <h2>Doanh thu theo {unit}</h2>
      <div class="rp-chart">
        <p class="rp-read">{rows.length > 1 ? <>Cao nhất <strong>{formatVnd(best.revenue)}</strong>, {best.title}</> : <><strong>{formatVnd(best.revenue)}</strong>, {best.title}</>}</p>
        <div class="rp-plot">
          <span class="rp-line" style="grid-row:1"><em>{shortVnd(top)}</em></span>
          <span class="rp-line" style="grid-row:2"><em>{shortVnd(top / 2)}</em></span>
          <div class="rp-bars" role="img" aria-label={`Biểu đồ doanh thu theo ${unit}, số liệu có trong bảng bên dưới`}>
            {rows.map((x) => (
              <div class="rp-bar" tabindex={-1}>
                {x.revenue > 0 && <i style={`height:${Math.max(1, (x.revenue / top) * 100).toFixed(1)}%`}></i>}
                <span class="rp-tip"><strong>{formatVnd(x.revenue)}</strong>, {x.orders} đơn, {x.title}</span>
              </div>
            ))}
          </div>
        </div>
        <div class="rp-x" aria-hidden="true">{rows.map((x, i) => <span>{i % step === 0 ? <em>{x.label}</em> : null}</span>)}</div>
      </div>
      <details class="rp-more">
        <summary>Xem bảng số liệu</summary>
        <table class="rp-table">
          <thead><tr><th>{unit === 'ngày' ? 'Ngày' : unit === 'tuần' ? 'Tuần' : 'Tháng'}</th><th class="num">Số đơn</th><th class="num">Doanh thu</th></tr></thead>
          <tbody>{rows.map((x) => <tr><td>{x.title}</td><td class="num">{x.orders}</td><td class="num">{formatVnd(x.revenue)}</td></tr>)}</tbody>
          <tfoot><tr><td>Cộng</td><td class="num">{r.totals.orders}</td><td class="num">{formatVnd(r.totals.revenue)}</td></tr></tfoot>
        </table>
      </details>
    </section>
  );
};

const Line = ({ label, value, strong, minus }: { label: Child; value: number; strong?: boolean; minus?: boolean }) => (
  <div class={strong ? 'rp-row strong' : 'rp-row'}><span>{label}</span><span>{minus && value > 0 ? '−' : ''}{formatVnd(value)}</span></div>
);

/** Các loại báo cáo người này được xuất. */
export const exportTypesFor = (staff: Staff) => REPORT_TYPES.filter((t) => !('perm' in t) || can(staff, [t.perm].flat() as string[]));

function ExportDialog({ staff, r, now, exporting }: { staff: Staff; r: Report; now: number; exporting?: Exporting }) {
  const types = exportTypesFor(staff); const today = vnDay(now);
  const picked = types.find((t) => t.key === exporting?.type) ?? types[0]!;
  const Pick = ({ now: isNow }: { now: boolean }) => (
    <div class="xp-types">
      {types.filter((t) => 'now' in t === isNow).map((t) => (
        <label class="xp-type"><input type="radio" name="loai" value={t.key} checked={t === picked} data-now={isNow ? '' : undefined} /><span><strong>{t.label}</strong><small>{t.hint}</small></span></label>
      ))}
    </div>
  );
  return (
    <dialog id="xuat-bao-cao" class="ad-dialog xp" aria-labelledby="xuat-bao-cao-title" open={!!exporting}>
      <div class="ad-dialog-head"><h2 id="xuat-bao-cao-title">Xuất báo cáo</h2><button type="button" class="btn sm" data-dialog-close aria-label="Đóng">✕</button></div>
      <FlashMsg f={exporting?.err ? { err: exporting.err } : undefined} />
      <form method="get" action="/quan-tri/bao-cao/xuat">
        <h3>Theo khoảng ngày</h3>
        <Pick now={false} />
        <div class="xp-dates">
          <label>Từ ngày<input name="from" type="date" value={r.from} max={today} required /></label>
          <label>Đến ngày<input name="to" type="date" value={r.to} max={today} required /></label>
        </div>
        {types.some((t) => 'now' in t) && <><h3>Số liệu lúc này, không theo ngày</h3><Pick now={true} /></>}
        <div class="xp-foot"><button class="btn" name="dang" value="in" formtarget="_blank">In hoặc lưu PDF</button><button class="btn primary" name="dang" value="excel">Tải Excel</button></div>
      </form>
    </dialog>
  );
}
interface Exporting { type?: string; err?: string }

export function ReportPage({ staff, r, now = Date.now(), exporting }: { staff: Staff; r: Report; now?: number; exporting?: Exporting }) {
  const presets = reportPresets(now);
  const on = presets.find((p) => p.from === r.from && p.to === r.to);
  const t = r.totals; const empty = t.orders === 0 && t.refundedOrders === 0;
  const maxTop = Math.max(1, ...r.top.map((x) => x.revenue));
  return (
    <AdminLayout title="Báo cáo" staff={staff} nav="report">
      <link rel="stylesheet" href="/assets/admin-report.css?v=3" />
      <div class="rp">
        <PageHead title="Báo cáo bán hàng" sub="Đơn đã giao hoặc hoàn tất, tính theo ngày giao.">{can(staff, 'reports.export') && <button type="button" class="btn primary" data-dialog="xuat-bao-cao">Xuất báo cáo</button>}</PageHead>
        <ExportDialog staff={staff} r={r} now={now} exporting={exporting} />
        <nav class="tabs" aria-label="Chọn nhanh khoảng ngày">
          {presets.map((p) => <a href={`/quan-tri/bao-cao?from=${p.from}&to=${p.to}`} class={p === on ? 'on' : ''} aria-current={p === on ? 'true' : undefined}>{p.label}</a>)}
        </nav>
        <details class="rp-range" open={!on}>
          <summary><span>{r.from === r.to ? `Ngày ${dmy(r.from)}` : `${dmy(r.from)} đến ${dmy(r.to)}`}</span><span class="act">Chọn ngày</span></summary>
          <form method="get" action="/quan-tri/bao-cao">
            <label>Từ ngày<input name="from" type="date" value={r.from} max={vnDay(now)} required /></label>
            <label>Đến ngày<input name="to" type="date" value={r.to} max={vnDay(now)} required /></label>
            <button class="btn primary">Xem</button>
          </form>
        </details>
        {r.notice && <p class="alert">{r.notice}</p>}

        <div class="kpis">
          <div class="kpi wide"><span>Doanh thu thuần</span><strong>{formatVnd(t.revenue)}</strong><Delta now={t.revenue} before={r.prev.revenue} show={formatVnd} /></div>
          <div class="kpi"><span>Đơn đã giao</span><strong>{t.orders}</strong>{t.orders === 0 && t.refundedOrders > 0 ? <small>{t.refundedOrders} đơn đã hoàn toàn bộ, không tính</small> : <Delta now={t.orders} before={r.prev.orders} show={(n) => `${n} đơn`} />}</div>
          <div class="kpi"><span>Trung bình mỗi đơn</span><strong>{formatVnd(t.avgOrder)}</strong><Delta now={t.avgOrder} before={r.prev.avgOrder} show={formatVnd} /></div>
        </div>
        <p class="hint">Tính đơn đã giao hoặc hoàn tất, theo ngày giao. Doanh thu là tiền hàng sau giảm giá, đã trừ tiền hoàn cho khách, không gồm phí giao hàng. Không tính đơn thử. Kỳ trước là {r.prevFrom === r.prevTo ? `ngày ${dmy(r.prevFrom)}` : `${dmy(r.prevFrom)} đến ${dmy(r.prevTo)}`}.</p>

        {empty ? (
          <section class="ad-card rp-empty"><strong>Chưa có đơn nào giao trong khoảng này</strong><p>Đơn được tính vào báo cáo sau khi chuyển sang trạng thái đã giao.{t.cancelled > 0 ? ` Có ${t.cancelled} đơn đã huỷ trong khoảng này.` : ''}</p></section>
        ) : (
          <>
            {t.orders > 0 && <Chart r={r} />}
            <div class="grid2">
              <div class="rp-col">
                <section class="ad-card rp-sum">
                  <h2>Từ giá bán đến doanh thu thuần</h2>
                  <Line label="Tiền hàng theo giá bán" value={t.subtotal} />
                  <Line label="Giảm giá" value={t.discount} minus />
                  <Line label="Doanh thu gộp" value={t.gross} strong />
                  <Line label={t.refundedOrders ? `Đã hoàn cho khách (${t.refundedOrders} đơn hoàn toàn bộ)` : 'Đã hoàn cho khách'} value={t.refunded} minus />
                  <Line label="Doanh thu thuần" value={t.revenue} strong />
                  <Line label="Phí giao hàng" value={t.shipping} />
                  <Line label="Khách trả trước khi hoàn" value={t.collected} />
                  <div class="rp-row"><span>Đơn đã huỷ trong kỳ</span><span>{t.cancelled} đơn</span></div>
                </section>
                {t.orders > 0 && <>
                <section class="ad-card">
                  <h2>Khách lẻ và đại lý</h2>
                  <Share total={t.revenue} rows={r.byType.map((x) => ({ ...x, name: x.type === 'dealer' ? 'Đại lý' : 'Khách lẻ' }))} />
                </section>
                <section class="ad-card">
                  <h2>Hình thức thanh toán</h2>
                  <Share total={t.revenue} rows={r.byPayment.map((x) => ({ ...x, name: PAY_LABEL[x.method] ?? x.method }))} />
                </section>
                </>}
              </div>
              {t.orders > 0 && <section class="ad-card">
                <h2>Bán chạy nhất</h2>
                <p class="hint">Xếp theo tiền hàng ở giá bán, chưa trừ giảm giá của đơn. Không tính đơn đã hoàn toàn bộ tiền.</p>
                <ol class="rp-list">
                  {r.top.map((x) => <li><div class="rp-row"><span class="clamp">{x.name}</span><strong>{formatVnd(x.revenue)}</strong></div><div class="rp-row sub"><span>{x.sku}</span><span>Bán {x.quantity}</span></div><i class="rp-meter"><b style={`width:${((x.revenue / maxTop) * 100).toFixed(1)}%`}></b></i></li>)}
                </ol>
              </section>}
            </div>
          </>
        )}

        <section class="ad-card">
          <h2>Sắp hết hàng</h2>
          <p class="hint">Tồn kho hiện tại, còn bán được từ 3 trở xuống. Không phụ thuộc khoảng ngày.</p>
          {r.lowStock.length === 0 ? <p class="muted">Không có mã nào sắp hết trong số các mã đã nhập tồn kho.</p> : (
            <ul class="rp-list">
              {r.lowStock.map((l) => {
                const left = l.on_hand - l.reserved;
                const name = <span class="clamp">{l.name}</span>;
                return <li><div class="rp-row">{can(staff, 'inventory.read') ? <a href={`/quan-tri/ton-kho?q=${encodeURIComponent(l.sku)}`}>{name}</a> : name}<strong class={left <= 0 ? 'out' : ''}>{left <= 0 ? 'Hết hàng' : `Còn ${left}`}</strong></div><div class="rp-row sub"><span>{l.sku}</span><span>Tồn {l.on_hand}, đang giữ {l.reserved}</span></div></li>;
              })}
            </ul>
          )}
          {r.lowStockTotal > r.lowStock.length && <p class="hint">Đang hiện {r.lowStock.length} trong {r.lowStockTotal} mã.</p>}
        </section>
      </div>
    </AdminLayout>
  );
}
