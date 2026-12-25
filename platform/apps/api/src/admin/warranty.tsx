/** Bảo hành: phiếu, yêu cầu kích hoạt chờ duyệt và yêu cầu sửa chữa. */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../env';
import type { Flash } from './views';
import { flashOf, pageNo, qOf } from './request';
import { filterText, sendList, urlOf } from './list-tools';
import { can, requireStaff } from './auth';
import { activateWarranty, countOpenClaims, getWarrantyImage, listClaims, listDealerOptions, listWarranties, listWarrantySkus, updateClaim } from '../data/admin-extra';
import { ClaimsPage, WARRANTY_SOURCE, WarrantyPage, WarrantyRequestsPage } from './warranty-views';
import { approveWarrantyRequest, countWarrantyRequests, getRequestImage, listWarrantyRequests, rejectWarrantyRequest, resolveScan } from '../data/warranty-requests';
import { ApiError } from '../lib/errors';

export const warranty = new Hono<AppEnv>();

const warrantyPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200, form?: Record<string, unknown>) => {
  const q = qOf(c); const page = pageNo(c);
  const canWrite = can(c.get('staff'), 'warranty.write');
  const [list, waiting, claims, dealers, skus] = await Promise.all([
    listWarranties(c.env.DB, { q, page }), countWarrantyRequests(c.env.DB), countOpenClaims(c.env.DB),
    canWrite ? listDealerOptions(c.env.DB) : [], canWrite ? listWarrantySkus(c.env.DB) : [],
  ]);
  return c.html(<WarrantyPage staff={c.get('staff')} {...list} page={page} q={q} waiting={waiting} claims={claims} dealers={dealers} skus={skus} form={form} flash={flash} />, status);
};
warranty.get('/bao-hanh', requireStaff('warranty.read'), (c) => warrantyPage(c, flashOf(c)));
warranty.get('/bao-hanh/xuat', requireStaff('warranty.read'), requireStaff('exports.write'), (c) => sendList(c, async () => {
  const q = qOf(c); const { rows } = await listWarranties(c.env.DB, { q, page: 1, all: true });
  return {
    key: 'bao-hanh', title: 'Danh sách phiếu bảo hành', filter: filterText({ q }), back: urlOf('/quan-tri/bao-hanh', { q }), excel: urlOf('/quan-tri/bao-hanh/xuat', { q, dang: 'excel' }),
    sheet: { name: 'Bảo hành', tables: [{
      cols: [{ label: 'Mã bảo hành', kind: 'text', width: 16 }, { label: 'Serial', kind: 'text', width: 18 }, { label: 'Mã SKU', kind: 'text', width: 16 }, { label: 'Sản phẩm', kind: 'text', width: 36 }, { label: 'Điện thoại khách', kind: 'text', width: 16 }, { label: 'Nơi bán', kind: 'text', width: 24 }, { label: 'Kích hoạt', kind: 'date' }, { label: 'Hết hạn', kind: 'date' }],
      rows: rows.map((w) => [w.code, w.serial, w.sku, w.product_name, w.phone, w.dealer_name ?? WARRANTY_SOURCE[w.source] ?? w.source, w.activated_at, w.expires_at]),
    }] },
  };
}));
warranty.post('/bao-hanh', requireStaff('warranty.write'), async (c) => {
  const f = await c.req.parseBody();
  try {
    const r = await activateWarranty(c.env.DB, c.get('staff').id, f, Date.now(), { bucket: c.env.MEDIA, images: c.env.IMAGES });
    return c.redirect(`/quan-tri/bao-hanh?ok=${encodeURIComponent('Đã kích hoạt bảo hành, mã ' + r.code)}`, 303);
  } catch (e) { if (e instanceof ApiError) return warrantyPage(c, { err: e.message }, e.status === 409 ? 409 : 422, f); throw e; }
});
warranty.get('/bao-hanh/doc-ma', requireStaff('warranty.write'), async (c) => c.json({ data: await resolveScan(c.env.DB, c.req.query('code')) }));
const requestsPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200) => {
  const [rows, claims, dealers, skus] = await Promise.all([listWarrantyRequests(c.env.DB), countOpenClaims(c.env.DB), listDealerOptions(c.env.DB), listWarrantySkus(c.env.DB)]);
  return c.html(<WarrantyRequestsPage q={qOf(c)} page={pageNo(c)} staff={c.get('staff')} rows={rows} claims={claims} dealers={dealers} skus={skus} flash={flash} />, status);
};
warranty.get('/bao-hanh/cho-duyet', requireStaff('warranty.read'), (c) => requestsPage(c, flashOf(c)));
warranty.post('/bao-hanh/cho-duyet/:id', requireStaff('warranty.write'), async (c) => {
  const f = await c.req.parseBody(); const id = c.req.param('id')!; const actor = c.get('staff').id;
  try {
    const ok = f.to === 'reject'
      ? (await rejectWarrantyRequest(c.env.DB, c.env.MEDIA, actor, id, f.reason), 'Đã từ chối yêu cầu')
      : 'Đã duyệt, mã bảo hành ' + (await approveWarrantyRequest(c.env.DB, actor, id, f)).code;
    return c.redirect(`/quan-tri/bao-hanh/cho-duyet?ok=${encodeURIComponent(ok)}`, 303);
  } catch (e) { if (e instanceof ApiError) return requestsPage(c, { err: e.message }, e.status === 409 ? 409 : 422); throw e; }
});
const photo = (c: Context<AppEnv>, obj: R2ObjectBody) => c.body(obj.body, 200, { 'Content-Type': obj.httpMetadata?.contentType ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' });
warranty.get('/bao-hanh/cho-duyet/:id/anh/:n{[01]}', requireStaff('warranty.read'), async (c) => photo(c, await getRequestImage(c.env.DB, c.env.MEDIA, c.req.param('id'), Number(c.req.param('n')))));
warranty.get('/bao-hanh/:id/anh/:n{[01]}', requireStaff('warranty.read'), async (c) => {
  return photo(c, await getWarrantyImage(c.env.DB, c.env.MEDIA, c.req.param('id'), Number(c.req.param('n'))));
});

const claimsPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200) => {
  const [rows, waiting] = await Promise.all([listClaims(c.env.DB), countWarrantyRequests(c.env.DB)]);
  return c.html(<ClaimsPage q={qOf(c)} state={c.req.query('loc')} page={pageNo(c)} staff={c.get('staff')} rows={rows} waiting={waiting} flash={flash} />, status);
};
warranty.get('/bao-hanh/yeu-cau', requireStaff('warranty.read'), (c) => claimsPage(c, flashOf(c)));
warranty.post('/bao-hanh/yeu-cau/:id', requireStaff('warranty.write'), async (c) => {
  const f = await c.req.parseBody();
  try { await updateClaim(c.env.DB, c.get('staff').id, c.req.param('id')!, String(f.to ?? ''), String(f.resolution ?? '')); return c.redirect(`/quan-tri/bao-hanh/yeu-cau?ok=${encodeURIComponent('Đã cập nhật yêu cầu bảo hành')}`, 303); }
  catch (e) { if (e instanceof ApiError) return claimsPage(c, { err: e.message }, e.status === 409 ? 409 : 422); throw e; }
});
