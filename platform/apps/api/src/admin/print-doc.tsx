/** Bản in A4 của một bảng số liệu, dùng chung cho báo cáo và các danh sách. */
import { LOGO } from '../web/brand';
import { raw } from 'hono/html';
import { hasTotal, sumOf, type CellKind, type CellValue, type Sheet, type Table } from '../lib/xlsx';
import { vnDay } from '../lib/vn-time';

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

export function PrintDoc({ title, filename, lines, notes, notice, sheets, back, backLabel, excel }: { title: string; filename: string; lines: string[]; notes?: string; notice?: string | null; sheets: Sheet[]; back: string; backLabel: string; excel: string }) {
  const tables = sheets.flatMap((s) => s.tables);
  const wide = Math.max(...tables.map((t) => t.cols.length)) > 7;
  return (
    <html lang="vi">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex, nofollow" />
        <title>{filename.replace(/\.xlsx$/, '')}</title>
        <link rel="stylesheet" href="/assets/order-print.css?v=2" />
        <style>{raw(`@page{size:A4 ${wide ? 'landscape' : 'portrait'};margin:12mm}`)}</style>
        <script src="/assets/order-print.js?v=1" defer></script>
      </head>
      <body>
        <nav class="bar" aria-label="Tuỳ chọn in"><a href={back}>← {backLabel}</a><a href={excel}>Tải Excel</a><button type="button" data-print>In hoặc lưu PDF</button></nav>
        {notice && <p class="warn" role="alert">{notice}</p>}
        <main class={wide ? 'sheet bao-cao ngang' : 'sheet bao-cao'}>
          <header class="top"><img src={LOGO} alt="" /><strong>Công ty TNHH Quang Phú</strong></header>
          <h1>{title}</h1>
          {lines.map((l) => <p>{l}</p>)}
          {notes && <p class="notes">{notes}</p>}
          {tables.map((t) => <PrintTable t={t} />)}
        </main>
      </body>
    </html>
  );
}
