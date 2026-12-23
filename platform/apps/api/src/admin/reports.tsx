/** Báo cáo bán hàng và xuất file MISA. */
import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { requireStaff } from './auth';
import { ExportPage } from './export-views';
import { flashOf } from './request';
import { buildExport } from '../data/exports';
import { ApiError } from '../lib/errors';
import { reportExport } from './report-print';
import { ReportPage } from './report-views';
import { buildReport } from '../data/reports';

export const reports = new Hono<AppEnv>();

reports.get('/xuat-misa', requireStaff('exports.write'), (c) => c.html(<ExportPage staff={c.get('staff')} flash={flashOf(c)} />));
reports.get('/xuat-misa/tai', requireStaff('exports.write'), async (c) => {
  try {
    const f = await buildExport(c.env.DB, c.get('staff').id, c.req.query('type') as never, c.req.query('from') ?? '', c.req.query('to') ?? '');
    return c.body(f.csv, 200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${f.filename}"` });
  } catch (e) { if (e instanceof ApiError) return c.html(<ExportPage staff={c.get('staff')} flash={{ err: e.message }} />, 422); throw e; }
});

reports.route('/', reportExport);
reports.get('/bao-cao', requireStaff('reports.read'), async (c) => c.html(<ReportPage staff={c.get('staff')} r={await buildReport(c.env.DB, c.req.query('from'), c.req.query('to'))} />));
