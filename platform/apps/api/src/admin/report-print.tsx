import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { buildReport } from '../data/reports';
import { buildReportDoc, logReportExport, type ReportDoc } from '../data/report-export';
import { ApiError } from '../lib/errors';
import { buildXlsx } from '../lib/xlsx';
import { can, requireStaff } from './auth';
import { exportTypesFor, ReportPage } from './report-views';
import { PrintDoc } from './print-doc';

const notesOf = (d: ReportDoc) => (d.type === 'ton-kho' ? d.notes : [...d.notes, 'Tiền tính bằng đồng.']);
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
    if (print) return c.html(<PrintDoc title={d.title} filename={d.filename} lines={[`${d.period}.`]} notes={notesOf(d).join(' ')} notice={d.notice} sheets={d.sheets} back={`/quan-tri/bao-cao?${q}`} backLabel="Báo cáo" excel={`/quan-tri/bao-cao/xuat?loai=${type}&dang=excel&${q}`} />);
    const file = await buildXlsx(d.sheets, [d.title, `${d.period}.`, ...(d.notice ? [d.notice] : []), ...notesOf(d)]);
    return c.body(file as Uint8Array<ArrayBuffer>, 200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="${d.filename}"`, 'Cache-Control': 'private, no-store' });
  } catch (e) { if (e instanceof ApiError) return page(e.message, 422); throw e; }
});
