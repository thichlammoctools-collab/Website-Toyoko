import { Hono } from 'hono';
import { raw } from 'hono/html';
import type { AppEnv } from '../env';
import { buildReport } from '../data/reports';
import { buildReportDoc, logReportExport, type ReportDoc } from '../data/report-export';
import { ApiError } from '../lib/errors';
import { buildXlsx, hasTotal, sumOf, type CellKind, type CellValue, type Table } from '../lib/xlsx';
import { can, requireStaff } from './auth';
import { exportTypesFor, ReportPage } from './report-views';
import { vnDay } from '../lib/vn-time';

const notesOf = (d: ReportDoc) => (d.type === 'ton-kho' ? d.notes : [...d.notes, 'Tiền tính bằng đồng.']);
const show = (v: CellValue | undefined, kind: CellKind) => {
  if (v == null || v === '') return '';
  if (typeof v === 'string' || kind === 'text') return String(v);
  return kind === 'date' ? vnDay(v).split('-').reverse().join('/') : v.toLocaleString('vi-VN');
};
const cls = (k: CellKind) => (k === 'num' ? 'n' : k === 'date' ? 'd' : undefined);

const PrintTable = ({ t }: { t: Table }) => (
  <>
    {t.title && <h2>{t.title}</h2>}
    <table>
      <thead><tr>{t.cols.map((c) => <th class={cls(c.kind)}>{c.label}</th>)}</tr></thead>
      <tbody>
        {t.rows.length === 0 && <tr><td colspan={t.cols.length}>Không có dữ liệu.</td></tr>}
        {t.rows.map((r) => <tr>{t.cols.map((c, i) => <td class={cls(c.kind)}>{show(r[i], c.kind)}</td>)}</tr>)}
        {hasTotal(t) && <tr class="total">{t.cols.map((c, i) => <td class={cls(c.kind)}>{c.sum ? show(sumOf(t, i), 'num') : i === 0 ? 'Cộng' : ''}</td>)}</tr>}
      </tbody>
    </table>
  </>
);

function ReportPrint({ d, back, excel }: { d: ReportDoc; back: string; excel: string }) {
  const tables = d.sheets.flatMap((s) => s.tables);
  const wide = Math.max(...tables.map((t) => t.cols.length)) > 7;
  return (
    <html lang="vi">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex, nofollow" />
        <title>{d.filename.replace(/\.xlsx$/, '')}</title>
        <link rel="stylesheet" href="/assets/order-print.css?v=2" />
        <style>{raw(`@page{size:A4 ${wide ? 'landscape' : 'portrait'};margin:12mm}`)}</style>
        <script src="/assets/order-print.js?v=1" defer></script>
      </head>
      <body>
        <nav class="bar" aria-label="Tuỳ chọn in"><a href={back}>← Báo cáo</a><a href={excel}>Tải Excel</a><button type="button" data-print>In hoặc lưu PDF</button></nav>
        {d.notice && <p class="warn" role="alert">{d.notice}</p>}
        <main class={wide ? 'sheet bao-cao ngang' : 'sheet bao-cao'}>
          <header class="top"><img src="/assets/logo.png" alt="" /><strong>Công ty TNHH Quang Phú</strong></header>
          <h1>{d.title}</h1>
          <p>{d.period}.</p>
          <p class="notes">{notesOf(d).join(' ')}</p>
          {tables.map((t) => <PrintTable t={t} />)}
        </main>
      </body>
    </html>
  );
}

export const reportExport = new Hono<AppEnv>();
reportExport.get('/bao-cao/xuat', requireStaff('reports.export'), async (c) => {
  const staff = c.get('staff'); const { loai, from, to, dang } = c.req.query();
  const page = async (err: string, status: 403 | 422) => c.html(<ReportPage staff={staff} r={await buildReport(c.env.DB, from, to)} exporting={{ type: loai, err }} />, status);
  const type = exportTypesFor(staff).find((t) => t.key === loai)?.key;
  if (!type) return page('Không có loại báo cáo này, hoặc vai trò của bạn chưa được xuất.', can(staff, '*') ? 422 : 403);
  try {
    const d = await buildReportDoc(c.env.DB, type, from, to);
    const print = dang === 'in';
    await logReportExport(c.env.DB, staff.id, type, { from, to, format: print ? 'print' : 'excel' });
    const q = new URLSearchParams({ from: from ?? '', to: to ?? '' });
    if (print) return c.html(<ReportPrint d={d} back={`/quan-tri/bao-cao?${q}`} excel={`/quan-tri/bao-cao/xuat?loai=${type}&dang=excel&${q}`} />);
    const file = await buildXlsx(d.sheets, [d.title, `${d.period}.`, ...(d.notice ? [d.notice] : []), ...notesOf(d)]);
    return c.body(file as Uint8Array<ArrayBuffer>, 200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${d.filename}"`, 'Cache-Control': 'private, no-store' });
  } catch (e) { if (e instanceof ApiError) return page(e.message, 422); throw e; }
});
