import { type AdminIcon, Ic } from './icons';
import { can, type Staff } from './auth';
import { type Dashboard } from '../data/dashboard';
import { isCourier, PAY_RECORD } from './permissions';
import { DELIVERIES_PATH } from './delivery-views';
import { AdminLayout, Empty, fmtDay, fmtTime, PageHead, PAY_LABEL } from './views';
import { formatVnd, ORDER_STATUS_LABEL } from '@toyoko/shared';
import type { Retail } from '../data/retail';
import { vnDay, vnMonthStart } from '../lib/vn-time';

const pct = (now: number, before: number) => (before > 0 ? `${now >= before ? '+' : '−'}${Math.round((Math.abs(now - before) / before) * 100)}%` : now > 0 ? 'mới' : '—');

const Kpi = ({ label, icon, value, note, hot, bad, href }: { label: string; icon: AdminIcon; value: string; note: string; hot?: boolean; bad?: boolean; href?: string }) => {
  const body = <>
    <span>{label}<Ic name={icon} size={16} /></span>
    <strong class={value.length > 11 ? 'long' : ''}>{value}</strong>
    <small class={bad ? 'err' : ''}>{note}</small>
  </>;
  const cls = hot ? 'kpi hot' : 'kpi';
  return href ? <a class={cls} href={href}>{body}</a> : <div class={cls}>{body}</div>;
};

export function DashboardPage({ staff, d }: { staff: Staff; d: Dashboard }) {
  const todo = d.todo;
  /** `icon` là việc cửa hàng phải làm: có việc thì lên hàng nổi bật. Không có `icon` chỉ là số để theo dõi. */
  interface Todo { label: string; n: number; href: string; icon?: AdminIcon }
  // Chỉ liệt kê việc người này được quyền làm; đơn hay phiếu chỉ được xem thì không nhắc.
  const items: Todo[] = todo ? [
    ...(isCourier(staff) ? [{ label: 'Đơn tôi cần giao', n: todo.deliveries, href: DELIVERIES_PATH, icon: 'truck' } satisfies Todo] : []),
    ...(can(staff, 'orders.write') ? [{ label: 'Chờ xác nhận', n: todo.pendingConfirm, href: '/quan-tri/don-hang?status=pending_confirm', icon: 'clock' } satisfies Todo] : []),
    ...(can(staff, 'shipments.write') ? [{ label: 'Cần đóng gói', n: todo.packing, href: '/quan-tri/don-hang?status=confirmed,packing', icon: 'box' } satisfies Todo] : []),
    ...(can(staff, 'orders.write') ? [{ label: 'Yêu cầu đặt trước', n: todo.preorders, href: '/quan-tri/dat-truoc', icon: 'bag' } satisfies Todo] : []),
    ...(can(staff, PAY_RECORD) ? [{ label: 'Mới đặt, chờ tiền về', n: todo.pendingPayment, href: '/quan-tri/don-hang?status=pending_payment' } satisfies Todo] : []),
    ...(can(staff, 'shipments.write') ? [
      { label: 'Đang giao', n: todo.inTransit, href: '/quan-tri/don-hang?status=handed_over,shipping' },
      { label: 'Đang hoàn hàng', n: todo.returning, href: '/quan-tri/don-hang?status=returning' },
    ] satisfies Todo[] : []),
    ...(can(staff, 'refunds.write') ? [{ label: 'Yêu cầu hoàn tiền', n: todo.refunds, href: '/quan-tri/hoan-tien', icon: 'back' } satisfies Todo] : []),
    ...(can(staff, 'warranty.write') ? [
      { label: 'Kích hoạt bảo hành chờ duyệt', n: todo.activations, href: '/quan-tri/bao-hanh/cho-duyet', icon: 'shield' },
      { label: 'Yêu cầu bảo hành', n: todo.claims, href: '/quan-tri/bao-hanh/yeu-cau', icon: 'shield' },
    ] satisfies Todo[] : []),
    ...(can(staff, 'inventory.write') ? [{ label: 'Sắp hết hàng', n: todo.lowStock, href: '/quan-tri/ton-kho?loc=can-nhap' } satisfies Todo] : []),
  ] : [];
  const hot = items.filter((i) => i.icon && i.n > 0);
  const rest = items.filter((i) => !hot.includes(i));
  const days = d.sales?.days ?? [];
  const total = days.reduce((n, x) => n + x.revenue, 0);
  const max = Math.max(1, ...days.map((x) => x.revenue));
  // Thẻ chỉ có khi nhân viên được xem số liệu đó, nên trang đích cũng mở được. Khoảng ngày khớp cách tính ở thẻ.
  const today = vnDay(Date.now());
  const monthStart = `${today.slice(0, 8)}01`;
  const lastMonthEnd = vnDay(vnMonthStart(Date.now()) - 1);
  const report = (from: string, to: string) => `/quan-tri/bao-cao?from=${from}&to=${to}`;
  const newOrders = d.orders && <Kpi href="/quan-tri/don-hang?ngay=hom-nay" label="Đơn mới hôm nay" icon="bag" value={String(d.orders.today)} note={`Tháng này ${d.orders.month} đơn`} hot={d.orders.today > 0} />;
  return (
    <AdminLayout title="Tổng quan" staff={staff} nav="home">
      <div class="dash">
        <header>
          <h1>Tổng quan</h1>
          <p>{d.sales ? 'Theo dõi doanh thu, đơn hàng và các việc cần xử lý.' : 'Các việc cần bạn xử lý.'}</p>
        </header>
        {items.length === 0 && !d.sales && !d.orders && !d.debts && !d.dealers && <p class="muted">Trang này chưa có số liệu hay việc nào thuộc phần của bạn. Mở menu để vào phần việc của bạn.</p>}
        {(d.sales || d.orders || d.debts) && (
          <div class="kpis">
            {d.sales && <Kpi href={report(today, today)} label="Doanh thu hôm nay" icon="chart" value={formatVnd(d.sales.today)} note={`Tính theo ngày giao · Hôm qua ${formatVnd(d.sales.yesterday)} (${pct(d.sales.today, d.sales.yesterday)})`} />}
            {d.sales && <Kpi href={report(monthStart, today)} label="Doanh thu tháng này" icon="calendar" value={formatVnd(d.sales.month)} note={`Cùng kỳ tháng trước ${formatVnd(d.sales.lastMonthSamePeriod)} (${pct(d.sales.month, d.sales.lastMonthSamePeriod)})`} />}
            {d.sales && <Kpi href={report(`${lastMonthEnd.slice(0, 8)}01`, lastMonthEnd)} label="Cả tháng trước" icon="chart" value={formatVnd(d.sales.lastMonth)} note="Theo ngày giao, đã trừ hoàn tiền" />}
            {newOrders}
            {d.debts && <Kpi href="/quan-tri/cong-no" label="Công nợ phải thu" icon="card" value={formatVnd(d.debts.owed)} bad={d.debts.overdue > 0} note={d.debts.overdue ? `Quá hạn ${formatVnd(d.debts.overdue)} (${d.debts.overdueCustomers} khách)` : `${d.debts.customers} khách đang nợ, chưa quá hạn`} />}
          </div>
        )}
        {items.length > 0 && (
          <section class="ad-card">
            <div class="dash-h"><h2>Việc cần xử lý</h2>{hot.length > 0 && <span class="pill">{hot.length} việc ưu tiên</span>}</div>
            {hot.length > 0 && <div class="todo-hot">{hot.map((i) => <a href={i.href}><i><Ic name={i.icon!} /></i><strong>{i.n}</strong><span>{i.label}</span><Ic name="arr" size={16} /></a>)}</div>}
            <div class="todo-rest">{rest.map((i) => <a href={i.href}><strong>{i.n}</strong><span>{i.label}</span></a>)}</div>
          </section>
        )}
        {(d.sales || d.orders) && (
          <div class={d.sales && d.orders ? 'dash-2 wide' : 'dash-2 one'}>
            {d.sales && (
              <section class="ad-card">
                <h2>Doanh thu 14 ngày gần nhất</h2>
                <p class="dash-sum"><strong>{formatVnd(total)}</strong><span>Theo ngày giao · Đã trừ hoàn tiền, không gồm ship</span></p>
                <div class={total > 0 ? 'days' : 'days none'}>
                  {total === 0 && <p>Chưa ghi nhận doanh thu trong giai đoạn này.</p>}
                  <div>{days.map((x) => <a href={report(x.day, x.day)} title={`${x.day}: ${formatVnd(x.revenue)} (${x.orders} đơn)`} aria-label={`Báo cáo ngày ${x.day}: ${formatVnd(x.revenue)}`}>{total > 0 && <i style={`height:${Math.round((x.revenue / max) * 100)}%`}></i>}</a>)}</div>
                  <div class="axis">{days.map((x) => <span>{x.day.slice(8)}</span>)}</div>
                </div>
              </section>
            )}
            {d.orders && (
              <section class="ad-card">
                <div class="dash-h"><h2>Đơn mới nhất</h2>{can(staff, 'orders.read') && <a href="/quan-tri/don-hang">Xem tất cả đơn →</a>}</div>
                {d.orders.latest.length === 0 ? <Empty icon="doc" text="Chưa có đơn." /> : (
                  <>
                    <p class="dash-cols"><span>Mã đơn / Khách hàng</span><span>Giá trị / Trạng thái</span></p>
                    <ul>{d.orders.latest.map((o) => (
                      <li>
                        <div><a href={`/quan-tri/don-hang/${o.code}`}><b>{o.code}</b></a>{o.customer_type === 'dealer' && <em> · Đại lý</em>}<small>{o.customer_name} · {fmtTime(o.created_at)}</small></div>
                        <div><b>{formatVnd(o.total)}</b><span class={`st st-${o.status}`}>{ORDER_STATUS_LABEL[o.status as keyof typeof ORDER_STATUS_LABEL] ?? o.status}</span></div>
                      </li>
                    ))}</ul>
                  </>
                )}
              </section>
            )}
          </div>
        )}
        {(d.sales || d.dealers) && (
          <div class={d.sales && d.dealers ? 'dash-2' : 'dash-2 one'}>
            {d.sales && (
              <section class="ad-card">
                <h2>Bán chạy tháng này</h2>
                {d.sales.top.length === 0 ? <Empty icon="chart" text="Chưa có đơn đã giao trong tháng." /> : (
                  <ul>{d.sales.top.map((t) => <li><div>{can(staff, 'products.read') ? <a href={`/quan-tri/san-pham?q=${encodeURIComponent(t.sku)}`}>{t.name}</a> : t.name}<small>{t.sku} · {t.quantity} cái</small></div><div><b>{formatVnd(t.revenue)}</b></div></li>)}</ul>
                )}
              </section>
            )}
            {d.dealers && (
              <section class="ad-card">
                <div class="dash-h"><h2>Đại lý nổi bật (12 tháng)</h2><a href="/quan-tri/dai-ly">Xem tất cả đại lý →</a></div>
                {d.dealers.length === 0 ? <Empty icon="store" text="Chưa có doanh số đại lý." /> : (
                  <ul>{d.dealers.map((x) => <li><div><a href={`/quan-tri/dai-ly/${x.id}`}>{x.label}</a><small>{x.group ?? 'Chưa có nhóm'}</small></div><div><b>{formatVnd(x.sales)}</b></div></li>)}</ul>
                )}
              </section>
            )}
          </div>
        )}
      </div>
    </AdminLayout>
  );
}

export function RetailPage({ staff, r }: { staff: Staff; r: Retail }) {
  const max = Math.max(1, ...r.byDay.map((x) => x.revenue));
  const step = r.days > 30 ? 7 : r.days > 7 ? 2 : 1;
  const f = r.funnel;
  const pctOf = (n: number) => (f.created ? `${Math.round((n / f.created) * 100)}%` : '—');
  return (
    <AdminLayout title="Bán lẻ" staff={staff} nav="retail">
      <PageHead title="Bán lẻ" sub={<>Chỉ tính khách lẻ (không gồm đại lý). Kỳ {fmtDay(r.from)} đến {fmtDay(r.to - 1)}, so với {r.days} ngày liền trước. Doanh thu là tiền hàng của đơn đã giao, đã trừ tiền hoàn, không gồm phí ship. Không tính đơn thử.</>} />
      <div class="tabs">{[7, 30, 90].map((d) => <a href={`/quan-tri/ban-le?ngay=${d}`} class={r.days === d ? 'on' : ''}>{d} ngày</a>)}</div>
      <div class="kpis">
        <div class="kpi"><span>Doanh thu</span><strong>{formatVnd(r.cur.revenue)}</strong><small>Kỳ trước {formatVnd(r.prev.revenue)} ({pct(r.cur.revenue, r.prev.revenue)})</small></div>
        <div class="kpi"><span>Đơn đã giao</span><strong>{r.cur.orders}</strong><small>Kỳ trước {r.prev.orders} ({pct(r.cur.orders, r.prev.orders)})</small></div>
        <div class="kpi"><span>Giá trị đơn trung bình</span><strong>{formatVnd(r.cur.avgOrder)}</strong><small>Kỳ trước {formatVnd(r.prev.avgOrder)}</small></div>
        <div class="kpi"><span>Tỷ lệ huỷ</span><strong>{f.cancelRate}%</strong><small>{f.cancelled}/{f.created} đơn tạo trong kỳ</small></div>
        <div class="kpi"><span>Khách mới</span><strong>{r.customers.newCustomers}</strong><small>{r.customers.buyers} khách mua, {r.customers.repeat} khách mua từ 2 đơn</small></div>
      </div>
      <section class="ad-card">
        <h2>Doanh thu theo ngày</h2>
        <div class="bars">{r.byDay.map((x, i) => <div class="bar" title={`${x.day}: ${formatVnd(x.revenue)} (${x.orders} đơn)`}><i style={`height:${Math.round((x.revenue / max) * 100)}%`}></i><span>{i % step === 0 ? x.day.slice(8) : ''}</span></div>)}</div>
      </section>
      <div class="grid2">
        <section class="ad-card">
          <h2>Từ lúc đặt đến khi giao</h2>
          <div class="table-wrap"><table><tbody>
            <tr><td>Đơn đặt trong kỳ</td><td class="num">{f.created}</td><td class="num">100%</td></tr>
            <tr><td>Đã được xác nhận</td><td class="num">{f.confirmed}</td><td class="num">{pctOf(f.confirmed)}</td></tr>
            <tr><td>Đã giao thành công</td><td class="num">{f.delivered}</td><td class="num">{pctOf(f.delivered)}</td></tr>
            <tr><td>Bị huỷ</td><td class="num">{f.cancelled}</td><td class="num">{pctOf(f.cancelled)}</td></tr>
            <tr><td>Trả hàng hoặc hoàn đủ tiền</td><td class="num">{f.returned}</td><td class="num">{pctOf(f.returned)}</td></tr>
          </tbody></table></div>
        </section>
        <section class="ad-card">
          <h2>Theo hình thức thanh toán</h2>
          <div class="table-wrap"><table><tbody>{r.byPayment.length === 0 && <tr><td class="muted">Chưa có đơn đã giao.</td></tr>}{r.byPayment.map((p) => <tr><td>{PAY_LABEL[p.method] ?? p.method}</td><td class="num">{p.orders} đơn</td><td class="num">{formatVnd(p.revenue)}</td></tr>)}</tbody></table></div>
        </section>
        <section class="ad-card">
          <h2>Theo tỉnh thành</h2>
          <div class="table-wrap"><table><tbody>{r.byProvince.length === 0 && <tr><td class="muted">Chưa có đơn đã giao.</td></tr>}{r.byProvince.map((p) => <tr><td>{p.province}</td><td class="num">{p.orders} đơn</td><td class="num">{formatVnd(p.revenue)}</td></tr>)}</tbody></table></div>
        </section>
        <section class="ad-card">
          <h2>Mã giảm giá được dùng</h2>
          <div class="table-wrap"><table><tbody>{r.coupons.length === 0 && <tr><td class="muted">Không có đơn dùng mã trong kỳ.</td></tr>}{r.coupons.map((c) => <tr><td>{c.code}</td><td class="num">{c.uses} lượt</td><td class="num">giảm {formatVnd(c.discount)}</td></tr>)}</tbody></table></div>
        </section>
      </div>
      <section class="ad-card">
        <h2>Sản phẩm bán chạy</h2>
        <div class="table-wrap"><table>
          <thead><tr><th>Mã</th><th>Sản phẩm</th><th class="num">Số lượng</th><th class="num">Doanh thu</th></tr></thead>
          <tbody>{r.top.length === 0 && <tr><td colspan={4} class="muted">Chưa có đơn đã giao trong kỳ.</td></tr>}{r.top.map((t) => <tr><td>{t.sku}</td><td>{t.name}</td><td class="num">{t.quantity}</td><td class="num">{formatVnd(t.revenue)}</td></tr>)}</tbody>
        </table></div>
      </section>
    </AdminLayout>
  );
}
