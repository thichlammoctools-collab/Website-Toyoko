import type { Staff } from './auth';
import { AdminLayout, type Flash, FlashMsg, PageHead } from './views';

export function ExportPage({ staff, flash }: { staff: Staff; flash?: Flash }) {
  const day = (ms: number) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);
  const today = day(Date.now()); const first = today.slice(0, 8) + '01';
  return (
    <AdminLayout title="Xuất MISA" staff={staff} nav="export">
      <PageHead title="Xuất file cho MISA" sub="File CSV (mở được bằng Excel). Chỉ tính đơn đã giao hoặc hoàn tất theo ngày giao hàng." />
      <FlashMsg f={flash} />
      <section class="ad-card">
        <form method="get" action="/quan-tri/xuat-misa/tai" class="row-form">
          <label>Loại file<select name="type"><option value="ban-hang">Bán hàng (từng dòng hàng)</option><option value="khach-hang">Khách hàng</option><option value="hang-hoa">Danh mục hàng hoá</option></select></label>
          <label>Từ ngày<input name="from" type="date" value={first} required /></label>
          <label>Đến ngày<input name="to" type="date" value={today} required /></label>
          <button class="btn primary">Tải file</button>
        </form>
      </section>
    </AdminLayout>
  );
}
