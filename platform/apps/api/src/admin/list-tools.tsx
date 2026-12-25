/** Phần dùng chung của các danh sách trong mục Bán hàng: ô lọc ngày, nút xuất, tệp Excel và bản in. */
import type { Context } from 'hono';
import type { Child } from 'hono/jsx';
import type { AppEnv } from '../env';
import type { ListFilter } from '../data/list-filter';
import { audit } from '../data/admin-form';
import { ApiError } from '../lib/errors';
import { dayRange, vnDay } from '../lib/vn-time';
import { buildXlsx, type Sheet } from '../lib/xlsx';
import { PrintDoc } from './print-doc';
import { qOf } from './request';
import { FindBox, MessagePage } from './views';

const day = (v: string | undefined) => (v && dayRange(v) ? v : undefined);
export const filterOf = (c: Context<AppEnv>): ListFilter => ({ q: qOf(c), from: day(c.req.query('from')), to: day(c.req.query('to')) });
export const isFiltered = (f: ListFilter) => !!(f.q || f.from || f.to);
const dmy = (d: string) => d.split('-').reverse().join('/');
/** Lời tả bộ lọc đang áp dụng, dùng trên trang trống và ở đầu tệp xuất. */
export const filterText = (f: ListFilter) => [f.q && `từ khoá “${f.q}”`, f.from && `từ ${dmy(f.from)}`, f.to && `đến ${dmy(f.to)}`].filter(Boolean).join(', ');
/** Đường dẫn giữ nguyên bộ lọc; giá trị rỗng thì bỏ khỏi địa chỉ. */
export const urlOf = (base: string, params: Record<string, string | number | undefined>) => {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '' && !(k === 'page' && Number(v) === 1)) u.set(k, String(v));
  return u.size ? `${base}?${u}` : base;
};

/** Khung tìm và lọc ngày. `hidden` giữ lại tab đang xem, `children` là hàng tab. */
export const FilterBar = ({ base, f, placeholder, hidden, dateLabel, children }: { base: string; f: ListFilter; placeholder: string; hidden?: Record<string, string>; dateLabel: string; children?: Child }) => (
  <section class="ad-card toolbar">
    <form class="ad-search list-find" method="get" action={base}>
      {Object.entries(hidden ?? {}).map(([k, v]) => <input type="hidden" name={k} value={v} />)}
      <div class="find-dates" role="group" aria-label={dateLabel}><label>{dateLabel} từ<input type="date" name="from" value={f.from ?? ''} /></label><label>đến<input type="date" name="to" value={f.to ?? ''} /></label></div>
      <FindBox q={f.q} placeholder={placeholder} />
      {isFiltered(f) && <a class="btn" href={urlOf(base, hidden ?? {})}>Xoá lọc</a>}
    </form>
    {children}
  </section>
);

/** Hai nút xuất đúng danh sách đang lọc. */
export const ExportLinks = ({ base, params }: { base: string; params: Record<string, string | number | undefined> }) => (
  <>
    <a class="btn" href={urlOf(`${base}/xuat`, { ...params, dang: 'excel' })}>Xuất Excel</a>
    <a class="btn" href={urlOf(`${base}/xuat`, { ...params, dang: 'in' })} target="_blank" rel="noopener">In danh sách</a>
  </>
);

export interface ListDoc { key: string; title: string; filter: string; notes?: string[]; sheet: Sheet; back: string; excel: string }
/** Trả tệp Excel, hoặc trang in khi `dang=in`. Lần xuất nào cũng ghi nhật ký. */
export async function sendList(c: Context<AppEnv>, build: () => Promise<ListDoc>): Promise<Response> {
  try {
    const d = await build(); const now = Date.now(); const print = c.req.query('dang') === 'in';
    const count = d.sheet.tables.reduce((n, t) => n + t.rows.length, 0);
    await audit(c.env.DB, c.get('staff').id, 'export.list', 'export', d.key, null, { format: print ? 'print' : 'excel', rows: count, filter: d.filter || null }, now);
    const filename = `${d.key}-${vnDay(now)}.xlsx`;
    const lines = [`Ngày xuất ${dmy(vnDay(now))}. ${count} dòng.${d.filter ? ` Bộ lọc: ${d.filter}.` : ''}`, ...(d.notes ?? [])];
    if (print) return await c.html(<PrintDoc title={d.title} filename={filename} lines={lines} sheets={[d.sheet]} back={d.back} backLabel="Về danh sách" excel={d.excel} />);
    const file = await buildXlsx([d.sheet], [d.title, ...lines]);
    return c.body(file as Uint8Array<ArrayBuffer>, 200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${filename}"`, 'Cache-Control': 'private, no-store' });
  } catch (e) {
    if (e instanceof ApiError) return c.html(<MessagePage staff={c.get('staff')} title="Chưa xuất được danh sách" message={e.message} />, 422);
    throw e;
  }
}
