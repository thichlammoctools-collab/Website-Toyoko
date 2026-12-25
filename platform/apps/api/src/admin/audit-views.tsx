import { AUDIT_TYPES, type AuditFilter, type AuditRow } from '../data/audit-log';
import { actionLabel, changesOf, objectName } from './audit-format';
import { can, type Staff } from './auth';
import { ExportLinks } from './list-tools';
import type { Sheet } from '../lib/xlsx';
import { Pager } from './pager';
import { AdminLayout, EmptyList, fmtDay, PageHead } from './views';

const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false, hour: '2-digit', minute: '2-digit' });

const Row = ({ r, names }: { r: AuditRow; names: Record<string, string> }) => {
  const changes = changesOf(r, names);
  return (
    <details class="au-row">
      <summary><time>{hhmm(r.created_at)}</time><b class="au-who">{r.staff_name ?? 'Hệ thống'}</b><span class="au-what">{actionLabel(r.action)} <b>{objectName(r, names)}</b></span><span class="au-more">Chi tiết</span></summary>
      {changes.length === 0 ? <p class="au-none">Không có thông tin thay đổi kèm theo.</p> : (
        <table class="au-diff">
          <thead><tr><th>Mục</th><th>Trước</th><th>Sau</th></tr></thead>
          <tbody>{changes.map((c) => <tr><td>{c.label}</td><td>{c.before}</td><td><b>{c.after}</b></td></tr>)}</tbody>
        </table>
      )}
    </details>
  );
};

/** Bảng xuất tệp: mỗi thao tác một dòng, các mục đã đổi gộp vào một ô. */
export const auditSheet = (rows: AuditRow[], names: Record<string, string>): Sheet => ({ name: 'Nhật ký', tables: [{
  cols: [{ label: 'Ngày', kind: 'date' }, { label: 'Giờ', kind: 'text', width: 8 }, { label: 'Người làm', kind: 'text', width: 22 }, { label: 'Thao tác', kind: 'text', width: 28 }, { label: 'Đối tượng', kind: 'text', width: 30 }, { label: 'Chi tiết', kind: 'text', width: 70 }],
  rows: rows.map((r) => [r.created_at, hhmm(r.created_at), r.staff_name ?? 'Hệ thống', actionLabel(r.action), objectName(r, names), changesOf(r, names).map((c) => `${c.label}: ${c.before} → ${c.after}`).join('; ').slice(0, 2000)]),
}] });

export function AuditPage({ staff, rows, total, pages, people, names, f }: { staff: Staff; rows: AuditRow[]; total: number; pages: number; people: { id: string; name: string }[]; names: Record<string, string>; f: AuditFilter }) {
  const extra = Object.fromEntries(Object.entries({ staff: f.staff, type: f.type, from: f.from, to: f.to }).filter((e): e is [string, string] => !!e[1]));
  const filtered = !!f.q || Object.keys(extra).length > 0;
  const today = fmtDay(Date.now()); const yesterday = fmtDay(Date.now() - 86_400_000);
  const days: { day: string; rows: AuditRow[] }[] = [];
  for (const r of rows) {
    const day = fmtDay(r.created_at);
    if (days.at(-1)?.day !== day) days.push({ day, rows: [] });
    days.at(-1)!.rows.push(r);
  }
  return (
    <AdminLayout title="Nhật ký thao tác" staff={staff} nav="audit">
      <link rel="stylesheet" href="/assets/admin-staff.css?v=6" />
      <PageHead title="Nhật ký thao tác" count={`${total} dòng`} sub="Ai đã làm gì trong trang quản trị, mới nhất ở trên.">{total > 0 && can(staff, 'exports.write') && <ExportLinks base="/quan-tri/nhat-ky" params={{ q: f.q, ...extra }} />}</PageHead>
      <form class="ad-card au-filter" method="get" action="/quan-tri/nhat-ky">
        <label>Tìm<input name="q" type="search" value={f.q ?? ''} placeholder="Tên sản phẩm, mã đơn, khách..." /></label>
        <label>Người làm<select name="staff"><option value="">Tất cả</option>{people.map((p) => <option value={p.id} selected={p.id === f.staff}>{p.name}</option>)}</select></label>
        <label>Loại thao tác<select name="type"><option value="">Tất cả</option>{AUDIT_TYPES.map((t) => <option value={t.key} selected={t.key === f.type}>{t.label}</option>)}</select></label>
        <label>Từ ngày<input name="from" type="date" value={f.from ?? ''} /></label>
        <label>Đến ngày<input name="to" type="date" value={f.to ?? ''} /></label>
        <button class="btn primary">Lọc</button>
        {filtered && <a class="btn" href="/quan-tri/nhat-ky">Bỏ lọc</a>}
      </form>
      {rows.length === 0 ? <EmptyList title={filtered ? 'Không có thao tác nào khớp' : 'Chưa có thao tác nào'} text={filtered ? 'Thử đổi từ tìm hoặc bỏ bớt điều kiện lọc.' : 'Việc nhân viên làm trong trang quản trị được ghi lại ở đây.'}>{filtered && <a class="btn" href="/quan-tri/nhat-ky">Bỏ lọc</a>}</EmptyList> : (
        <section class="ad-card au-list">
          {days.map((d) => (
            <>
              <h2 class="au-day">{d.day === today ? `Hôm nay, ${d.day}` : d.day === yesterday ? `Hôm qua, ${d.day}` : d.day}</h2>
              {d.rows.map((r) => <Row r={r} names={names} />)}
            </>
          ))}
        </section>
      )}
      <Pager base="/quan-tri/nhat-ky" page={f.page} pages={pages} total={total} q={f.q} extra={extra} />
    </AdminLayout>
  );
}
