import { Hono } from 'hono';
import type { Context, MiddlewareHandler } from 'hono';
import { deleteCookie } from 'hono/cookie';
import type { AppEnv } from '../env';
import { ApiError, errorResponse, isPageFault, logFault } from '../lib/errors';
import { clientIp } from '../lib/ratelimit';
import { INVOICE_EDIT, REFUND_VIEW } from './permissions';
import { safeEqual } from '../lib/payos';
import { can, sameOrigin, createFirstOwner, login, logout, requireStaff, setSessionCookie, loadStaff } from './auth';
import { addNote, getOrderDetail, listOrders, listRefundRequests, setInvoice, staffCancel, staffConfirm, staffMarkPaid, staffPacked, staffStartPacking } from '../data/admin-orders';
import { createAccount, listAccounts, parseAccountFilter, setAccountType } from '../data/dealers';
import { PAY_FILTERS } from '../data/pay-state';
import { buildRetail } from '../data/retail';
import { buildDashboard } from '../data/dashboard';
import { dealerBoard, dealerDetail, dealerCharts, chartRange, filterDealers, parseDealerFilter } from '../data/dealer-stats';
import { accountLedger, assignGroup, vnDay, debtSummary, debtCollections, listGroups, recordDebtPayment, saveGroup, undeliveredCredit, creditOrderState, voidDebtPayment, vnDayStart } from '../data/groups';
import { completeRefund } from '../data/payments';
import { recordOrderPayment, voidOrderPayment } from '../data/order-payments';
import { findReceipt, ORDER_METHODS, parsePayForm } from '../data/receipts';
import { canRequestRefund, cancelRefundRequest, createRefundRequest, getRefundable, searchRefundable } from '../data/refunds';
import { listPreorders, updatePreorder } from '../data/preorders';
import { PreordersPage } from './preorder-views';
import { RefundFormPage, RefundPickPage } from './refund-views';
import { ReportPage } from './report-views';
import { reportExport } from './report-print';
import { RolesPage, StaffPage, type OpenForm } from './staff-views';
import { AuditPage } from './audit-views';
import { listAudit } from '../data/audit-log';
import { setStaffLevel } from '../data/staff-level';
import { AvatarPage } from './avatar-views';
import { deleteStaffAvatar, getAvatarStaff, readAvatar, checkAvatarFile, setStaffAvatar } from '../data/staff-avatar';
import { listCouriers, parseCourier, setCourier } from '../data/courier';
import { createShipment, getShipments, markCompleted, markDelivered, markReturned, markReturning, markShipping } from '../data/shipments';
import { activeGhn } from '../data/integrations';
import { getShopSettings } from '../data/shop-config';
import { shopConfig } from './shop-config';
import { siteOrigin } from '../lib/site-origin';
import { salesAssign } from './sales-assign';
import { bonusRoutes } from './bonus';
import { sendBonusPushes } from '../data/bonus-push';
import { orderNew } from './order-new';
import { orderPrint } from './order-print';
import { orderCodeFromQr, orderPath, safeReturnPath } from '../data/order-link';
import { createRole, createStaff, deleteRole, listRoles, listStaff, resetStaffPassword, setStaffActive, setStaffRole, updateRole } from '../data/admin-staff';
import { addProductImage, addVariant, createCategory, createProduct, deleteCategory, deleteProduct, deleteProductImage, deleteVariant, getProductForEdit, listCategoriesAdmin, listProducts, listStock, makeFirstImage, receiveStock, setStock, STOCK_FILTERS, stockItem, type StockFilter, updateCategory, updateProduct, updateProductImageAlt, PRODUCT_SORTS, PRODUCT_TABS, type ProductSort } from '../data/admin-catalog';
import { activateWarranty, getWarrantyImage, countOpenClaims, listClaims, listDealerOptions, listWarranties, listWarrantySkus, updateClaim } from '../data/admin-extra';
import { approveWarrantyRequest, countWarrantyRequests, getRequestImage, listWarrantyRequests, rejectWarrantyRequest, resolveScan } from '../data/warranty-requests';
import { getNotifyEmails, recentNotifications, setNotifyEmails } from '../data/notifications';
import { adminEmails, emailEnabled, telegramEnabled } from '../lib/notify';
import { buildExport } from '../data/exports';
import { buildReport } from '../data/reports';
import { OrderDetailPage, OrdersPage, PackPage } from './order-views';
import { CategoriesPage, type CategoryForm, ClaimsPage, CustomersPage, DashboardPage, RetailPage, DealerDetailPage, DealersPage, DebtDetailPage, DebtsPage, GroupsPage, ExportPage, WarrantyPage, WarrantyRequestsPage, LoginPage, MessagePage, ProductEditPage, ProductNewPage, RefundsPage, SetupPage } from './views';
import { ProductsPage } from './product-list-view';
import { NotifyPage, NotifyPanel, type NotifyTab } from './notify-views';
import { markFeedRead, staffFeed } from '../data/staff-feed';
import { APP_TABS, DealerApplicationsPage, type FailedForm } from './dealer-app-views';
import { approveApplication, listApplications, markContacted, rejectApplication } from '../data/dealer-review';
import { promo } from './promo';
import { StockPage, stockQuery } from './stock-views';
import { StockItemPage, StockTracePage } from './stock-trace-views';
import { TRACE_KINDS, traceBalance, traceDays, traceStock, type TraceKind } from '../data/stock-trace';

export const admin = new Hono<AppEnv>();

admin.use('*', async (c, next) => {
  await next();
  // Trang quản trị không được lưu đệm; riêng ảnh nhân viên tự đặt "private" để khỏi tải lại ở mỗi trang.
  if (!(c.req.path.startsWith('/quan-tri/anh-nhan-vien/') && c.res.status === 200)) c.header('Cache-Control', 'no-store');
  c.header('X-Robots-Tag', 'noindex, nofollow');
});
// Tiền vừa ghi nhận, huỷ hoặc hoàn: báo ngay cho sale phụ trách. Cron mỗi phút gửi nốt nếu lần này không chạy được.
admin.use('*', async (c, next) => {
  await next();
  if (c.req.method === 'POST' && c.res.status === 303 && /\/(thanh-toan|da-nhan-tien|hoan-xong|da-giao|da-dong-goi|huy|hoan-hang)(\/|$)/.test(c.req.path)) c.executionCtx.waitUntil(sendBonusPushes(c.env).catch((e) => console.error('sale push failed', e)));
});
admin.get('/manifest.webmanifest', (c) => c.json({
  id: '/quan-tri/', name: 'Toyoko Quản lý', short_name: 'Quản lý', start_url: '/quan-tri/tong-quan', scope: '/quan-tri/', display: 'standalone', background_color: '#ffffff', theme_color: '#d70000', lang: 'vi',
  icons: [{ src: '/assets/logo.png', sizes: '192x192', type: 'image/png', purpose: 'any' }, { src: '/assets/logo-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' }],
}, 200, { 'Content-Type': 'application/manifest+json' }));
admin.get('/', (c) => c.redirect('/quan-tri/tong-quan', 302));

// ── Đăng nhập / thiết lập ──
admin.get('/dang-nhap', async (c) => ((await loadStaff(c)) ? c.redirect('/quan-tri/tong-quan', 302) : c.html(<LoginPage />)));
admin.post('/dang-nhap', async (c) => {
  if (!sameOrigin(c)) throw new ApiError(403, 'bad_origin', 'Yêu cầu không hợp lệ');
  const f = await c.req.parseBody();
  try {
    const token = await login(c.env.DB, String(f.email ?? ''), String(f.password ?? ''), clientIp(c.req.raw), c.req.header('user-agent') ?? '');
    if (!token) return c.html(<LoginPage error="Email hoặc mật khẩu không đúng" />, 401);
    setSessionCookie(c, token);
    return c.redirect(safeReturnPath(c.req.query('ve')) ?? '/quan-tri/tong-quan', 303);
  } catch (e) {
    if (e instanceof ApiError && e.status === 429) return c.html(<LoginPage error="Thử quá nhiều lần, vui lòng đợi 15 phút rồi thử lại" />, 429);
    throw e;
  }
});
admin.post('/dang-xuat', requireStaff(), async (c) => { await logout(c); return c.redirect('/quan-tri/dang-nhap', 303); });

async function setupAvailable(c: Context<AppEnv>) {
  if (!c.env.ADMIN_SETUP_TOKEN) return false;
  const n = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM staff').first<{ n: number }>();
  return (n?.n ?? 0) === 0;
}
admin.get('/thiet-lap', async (c) => ((await setupAvailable(c)) ? c.html(<SetupPage />) : c.notFound()));
admin.post('/thiet-lap', async (c) => {
  if (!(await setupAvailable(c))) return c.notFound();
  if (!sameOrigin(c)) throw new ApiError(403, 'bad_origin', 'Yêu cầu không hợp lệ');
  const f = await c.req.parseBody();
  if (!safeEqual(String(f.token ?? ''), c.env.ADMIN_SETUP_TOKEN!)) return c.html(<SetupPage error="Mã thiết lập không đúng" />, 403);
  try {
    await createFirstOwner(c.env.DB, { email: String(f.email ?? ''), name: String(f.name ?? ''), password: String(f.password ?? '') });
  } catch (e) {
    if (e instanceof ApiError) return c.html(<SetupPage error={e.message} />, e.status === 409 ? 409 : 422);
    throw e;
  }
  deleteCookie(c, 'qp_admin', { path: '/quan-tri' });
  return c.redirect('/quan-tri/dang-nhap', 303);
});

// ── Tổng quan ──
admin.get('/tong-quan', requireStaff(), async (c) => {
  const st = c.get('staff');
  const d = await buildDashboard(c.env.DB, { orders: can(st, 'orders.read'), reports: can(st, 'reports.read'), inventory: can(st, 'inventory.read'), warranty: can(st, 'warranty.read'), refunds: can(st, REFUND_VIEW), debts: can(st, 'debts.read'), customers: can(st, 'customers.read') });
  return c.html(<DashboardPage staff={st} d={d} />);
});

admin.get('/ban-le', requireStaff('reports.read'), async (c) => c.html(<RetailPage staff={c.get('staff')} r={await buildRetail(c.env.DB, Number(c.req.query('ngay')) || 30)} />));

// ── Đơn hàng ──
const ordersList = async (c: Context<AppEnv>, type?: 'retail' | 'dealer') => {
  // Máy quét cầm tay gõ cả địa chỉ trong mã QR vào ô tìm: mở thẳng đơn
  const scanned = orderCodeFromQr(c.req.query('q') ?? '');
  if (scanned) return c.redirect(orderPath(scanned), 302);
  const status = c.req.query('status') || undefined;
  const q = (c.req.query('q') ?? '').trim().slice(0, 60) || undefined;
  const page = Math.max(1, Math.min(1000, Number(c.req.query('page')) || 1));
  const pay = PAY_FILTERS.find((k) => k === c.req.query('pay'));
  const oldest = c.req.query('sap') === 'cu';
  const today = c.req.query('ngay') === 'hom-nay';
  const r = await listOrders(c.env.DB, { status, q, type, pay, page, oldest, since: today ? vnDayStart(Date.now()) : undefined, refunds: can(c.get('staff'), REFUND_VIEW) });
  return c.html(<OrdersPage staff={c.get('staff')} {...r} page={page} status={status} q={q} type={type} pay={pay} oldest={oldest} today={today} />);
};
admin.get('/don-le', requireStaff('orders.read'), (c) => ordersList(c, 'retail'));
admin.get('/don-dai-ly', requireStaff('orders.read'), (c) => ordersList(c, 'dealer'));
/** Gộp cả hai loại: các ô "Việc cần xử lý" ở Tổng quan mở trang này vì số đếm gồm cả đơn lẻ lẫn đơn đại lý. */
admin.get('/don-hang', requireStaff('orders.read'), (c) => ordersList(c));

// Phải đứng trước /don-hang/:code để "tao" không bị hiểu là mã đơn
admin.route('/don-hang/tao', orderNew);
admin.route('/don-hang', orderPrint);

const flashOf = (c: Context<AppEnv>): Flash | undefined => (c.req.query('ok') ? { ok: c.req.query('ok')! } : c.req.query('err') ? { err: c.req.query('err')! } : undefined);
const detail = async (c: Context<AppEnv>, flash?: { ok?: string; err?: string }, status: 200 | 409 | 422 = 200, payForm?: Record<string, unknown>) =>
  {
    const d = await getOrderDetail(c.env.DB, c.req.param('code')!);
    const credit = d.order.on_credit && can(c.get('staff'), 'debts.read') ? await creditOrderState(c.env.DB, d.order as { code: string; customer_email: string | null }) : null;
    return c.html(<OrderDetailPage staff={c.get('staff')} d={d} shipments={await getShipments(c.env.DB, d.order.id)} ghnEnabled={!!(await activeGhn(c.env))} storeEnabled={(await getShopSettings(c.env.DB)).shipping.store} couriers={can(c.get('staff'), 'shipments.write') ? await listCouriers(c.env.DB) : []} flash={flash} credit={credit} payForm={payForm} />, status);
  };

admin.get('/don-hang/:code', requireStaff('orders.read'), (c) => detail(c, flashOf(c)));
// Trang đóng gói của kho: chỉ mở khi đơn đang ở bước đóng gói, còn lại quay về trang đơn
admin.get('/don-hang/:code/dong-goi', requireStaff('shipments.write'), async (c) => {
  const d = await getOrderDetail(c.env.DB, c.req.param('code'));
  if (!['confirmed', 'packing'].includes(d.order.status)) return c.redirect(orderPath(d.order.code), 302);
  return c.html(<PackPage staff={c.get('staff')} d={d} flash={flashOf(c)} />);
});

const act = (name: string, ok: string, fn: (c: Context<AppEnv>, code: string, staffId: string) => Promise<unknown>, perm = 'orders.write', next = '') =>
  admin.post(`/don-hang/:code/${name}`, requireStaff(perm), async (c) => {
    const code = c.req.param('code');
    try {
      await fn(c, code, c.get('staff').id);
      return c.redirect(`/quan-tri/don-hang/${code}${next}?ok=${encodeURIComponent(ok)}`, 303);
    } catch (e) {
      if (e instanceof ApiError) return detail(c, { err: e.message }, e.status === 409 ? 409 : 422);
      throw e;
    }
  });
act('xac-nhan', 'Đã xác nhận đơn', (c, code, id) => staffConfirm(c.env.DB, code, id));
act('dong-goi', 'Đã chuyển sang đóng gói', (c, code, id) => staffStartPacking(c.env.DB, code, id), 'shipments.write', '/dong-goi');
act('da-dong-goi', 'Đã xác nhận đóng gói', async (c, code, id) => { const f = await c.req.parseBody(); await staffPacked(c.env.DB, code, id, [f.check1, f.check2, f.check3]); }, 'shipments.write', '/dong-goi');
act('da-nhan-tien', 'Đã ghi nhận nhận tiền', (c, code, id) => staffMarkPaid(c.env.DB, code, id));
const media = (c: Context<AppEnv>) => ({ bucket: c.env.MEDIA, images: c.env.IMAGES });
// Đơn thường: người xử lý đơn ghi nhận. Đơn công nợ: người thu công nợ ghi nhận, tiền vào sổ công nợ của đại lý.
admin.post('/don-hang/:code/thanh-toan', requireStaff(['orders.write', 'debts.write']), async (c) => {
  const code = c.req.param('code'); const st = c.get('staff');
  const f = await c.req.parseBody({ all: true });
  const o = await c.env.DB.prepare('SELECT code, on_credit, customer_email FROM orders WHERE code = ?').bind(code).first<{ code: string; on_credit: number; customer_email: string | null }>();
  if (!o) return c.notFound();
  if (!can(st, o.on_credit ? 'debts.write' : 'orders.write')) throw new ApiError(403, 'forbidden', 'Bạn không có quyền ghi nhận thanh toán cho đơn này');
  try {
    let ok = 'Đã ghi nhận thanh toán';
    if (o.on_credit) {
      const credit = await creditOrderState(c.env.DB, o);
      if (!credit) throw new ApiError(409, 'no_account', 'Không tìm thấy tài khoản đại lý của đơn này');
      await recordDebtPayment(c.env.DB, st.id, credit.accountId, { ...f, order_code: code }, media(c));
    } else if (await recordOrderPayment(c.env.DB, code, st.id, await parsePayForm(f, ORDER_METHODS), media(c)) === 'refund_requested') ok = 'Đơn đã huỷ trước đó nên hệ thống đã tạo yêu cầu hoàn tiền';
    return c.redirect(`/quan-tri/don-hang/${code}?ok=${encodeURIComponent(ok)}`, 303);
  } catch (e) {
    if (e instanceof ApiError) return detail(c, { err: e.message }, e.status === 409 ? 409 : 422, f);
    throw e;
  }
});
act('thanh-toan/:pid/huy', 'Đã huỷ ghi nhận thanh toán', (c, code, id) => voidOrderPayment(c.env.DB, code, c.req.param('pid')!, { id, canApprove: can(c.get('staff'), 'refunds.write') }));
// Chứng từ có thông tin tài khoản khách nên chỉ mở cho người được xem tiền, không đi qua /media công khai.
admin.get('/chung-tu/:id', requireStaff(), async (c) => {
  const r = await findReceipt(c.env.DB, c.req.param('id'));
  if (!can(c.get('staff'), r.kind === 'debt' ? 'debts.read' : REFUND_VIEW)) throw new ApiError(403, 'forbidden', 'Bạn không có quyền xem chứng từ này');
  const obj = await c.env.MEDIA.get(r.key);
  if (!obj) return c.notFound();
  return c.body(obj.body, 200, { 'Content-Type': obj.httpMetadata?.contentType ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': 'inline' });
});
act('huy', 'Đã huỷ đơn', async (c, code, id) => staffCancel(c.env.DB, code, id, String((await c.req.parseBody()).reason ?? '')));
act('ghi-chu', 'Đã thêm ghi chú', async (c, code, id) => addNote(c.env.DB, code, id, String((await c.req.parseBody()).body ?? '')));
// Nhập được từ trang đơn, trang đại lý và trang công nợ: `ve` cho biết trang cần quay lại.
admin.post('/don-hang/:code/hoa-don', requireStaff(INVOICE_EDIT), async (c) => {
  const code = c.req.param('code')!; const f = await c.req.parseBody();
  const back = /^(dai-ly|cong-no)\/[\w-]+$/.test(String(f.ve ?? '')) ? String(f.ve) : `don-hang/${encodeURIComponent(code)}`;
  let flash = 'ok=' + encodeURIComponent('Đã lưu số hóa đơn');
  try { await setInvoice(c.env.DB, code, c.get('staff').id, f); }
  catch (e) { if (!(e instanceof ApiError) || e.status === 404) throw e; flash = 'err=' + encodeURIComponent(e.message); }
  return c.redirect(`/quan-tri/${back}?${flash}`, 303);
});

const ship = (name: string, ok: string, fn: (c: Context<AppEnv>, code: string, staffId: string) => Promise<unknown>) => act(name, ok, fn, 'shipments.write');
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.floor(n) : undefined; };
ship('van-chuyen', 'Đã tạo vận đơn và chuyển đơn cho bên giao hàng', async (c, code, id) => {
  const f = await c.req.parseBody();
  const carrier = f.carrier === 'ghn' ? 'ghn' : 'store';
  await createShipment(c.env.DB, carrier === 'ghn' ? await activeGhn(c.env) : null, code, { carrier, trackingCode: String(f.trackingCode ?? ''), weightG: num(f.weightG), ghnDistrictId: num(f.ghnDistrictId), ghnWardCode: String(f.ghnWardCode ?? '').trim() || undefined, courier: carrier === 'store' ? await parseCourier(c.env.DB, f) : null, requireCourier: true }, { type: 'staff', id });
});
ship('nguoi-giao', 'Đã lưu người giao', async (c, code, id) => setCourier(c.env.DB, code, await parseCourier(c.env.DB, await c.req.parseBody()), id));
ship('dang-giao', 'Đã chuyển sang đang giao', (c, code, id) => markShipping(c.env.DB, code, { type: 'staff', id }));
ship('da-giao', 'Đã ghi nhận giao thành công', (c, code, id) => markDelivered(c.env.DB, code, { type: 'staff', id }));
ship('hoan-hang', 'Đã chuyển sang hoàn hàng', (c, code, id) => markReturning(c.env.DB, code, { type: 'staff', id }));
ship('da-nhan-hoan', 'Đã nhận lại hàng hoàn, kho được cộng lại', (c, code, id) => markReturned(c.env.DB, code, { type: 'staff', id }));
ship('hoan-tat', 'Đơn đã hoàn tất', (c, code, id) => markCompleted(c.env.DB, code, { type: 'staff', id }));

// ── Hoàn tiền ──
const refunds = async (c: Context<AppEnv>, flash?: { ok?: string; err?: string }, status: 200 | 409 | 422 = 200) =>
  c.html(<RefundsPage staff={c.get('staff')} pending={await listRefundRequests(c.env.DB, 'pending')} done={await listRefundRequests(c.env.DB, 'done')} flash={flash} />, status);
admin.get('/hoan-tien', requireStaff(REFUND_VIEW), (c) => refunds(c, c.req.query('ok') ? { ok: c.req.query('ok')! } : undefined));
admin.post('/hoan-tien/:id/hoan-xong', requireStaff('refunds.write'), async (c) => {
  const f = await c.req.parseBody();
  const method = ['bank_transfer', 'cash', 'payos'].includes(String(f.method)) ? String(f.method) : 'bank_transfer';
  try {
    await completeRefund(c.env.DB, c.req.param('id')!, { staffId: c.get('staff').id, method, note: String(f.note ?? '').slice(0, 300) || undefined });
    return c.redirect('/quan-tri/hoan-tien?ok=' + encodeURIComponent('Đã ghi nhận hoàn tiền'), 303);
  } catch (e) {
    if (e instanceof ApiError) return refunds(c, { err: e.message }, 409);
    throw e;
  }
});

// Nhân viên bán hàng (orders.write) hoặc người duyệt (refunds.write) đều tạo được yêu cầu; chỉ refunds.write ghi nhận "Đã hoàn".
const refundCreator: MiddlewareHandler<AppEnv> = async (c, next) => {
  if (!canRequestRefund(c.get('staff'))) return c.html('<p>Bạn không có quyền thực hiện thao tác này.</p>', 403);
  await next();
};
admin.get('/hoan-tien/tao', requireStaff('orders.read'), refundCreator, async (c) => {
  const staff = c.get('staff');
  const code = c.req.query('don');
  const q = (c.req.query('q') ?? '').trim().slice(0, 60) || undefined;
  if (!code) return c.html(<RefundPickPage staff={staff} rows={await searchRefundable(c.env.DB, q)} q={q} />);
  const order = await getRefundable(c.env.DB, code);
  return c.html(<RefundFormPage staff={staff} order={order} v={{ requestId: crypto.randomUUID(), amount: order.refundable.toLocaleString('vi-VN'), reason: '', bank: '', accountNo: '', accountName: '' }} />);
});
admin.post('/hoan-tien/tao', requireStaff('orders.read'), refundCreator, async (c) => {
  const f = await c.req.parseBody();
  const v = { requestId: String(f.requestId ?? ''), amount: String(f.amount ?? ''), reason: String(f.reason ?? ''), bank: String(f.bank ?? ''), accountNo: String(f.accountNo ?? ''), accountName: String(f.accountName ?? '') };
  const code = String(f.code ?? '');
  try {
    await createRefundRequest(c.env.DB, c.get('staff').id, { requestId: v.requestId, amount: v.amount, reason: v.reason, payee: v, code });
    return c.redirect('/quan-tri/hoan-tien?ok=' + encodeURIComponent(`Đã tạo yêu cầu hoàn tiền cho đơn ${code}`), 303);
  } catch (e) {
    if (e instanceof ApiError && e.status !== 404) return c.html(<RefundFormPage staff={c.get('staff')} order={await getRefundable(c.env.DB, code)} v={v} err={e.message} />, e.status === 409 ? 409 : 422);
    throw e;
  }
});
admin.post('/hoan-tien/:id/huy', requireStaff('orders.read'), refundCreator, async (c) => {
  const st = c.get('staff');
  try {
    await cancelRefundRequest(c.env.DB, c.req.param('id')!, { id: st.id, canApprove: can(st, 'refunds.write') });
    return c.redirect('/quan-tri/hoan-tien?ok=' + encodeURIComponent('Đã huỷ yêu cầu hoàn tiền'), 303);
  } catch (e) {
    if (e instanceof ApiError) return refunds(c, { err: e.message }, 409);
    throw e;
  }
});

// ── Nhân viên và phân quyền (chỉ chủ cửa hàng) ──
const OWNER = '*';
const staffPage = async (c: Context<AppEnv>, flash?: { ok?: string; err?: string }, status: 200 | 409 | 422 = 200, open?: OpenForm) =>
  c.html(<StaffPage staff={c.get('staff')} rows={await listStaff(c.env.DB)} roles={await listRoles(c.env.DB)} flash={flash} open={open} />, status);
const rolesPage = async (c: Context<AppEnv>, flash?: { ok?: string; err?: string }, status: 200 | 409 | 422 = 200, open?: OpenForm) =>
  c.html(<RolesPage staff={c.get('staff')} roles={await listRoles(c.env.DB)} people={await listStaff(c.env.DB)} flash={flash} open={open} />, status);

const run = (base: string, render: typeof staffPage, path: string, ok: string, fn: (c: Context<AppEnv>, f: Record<string, string | File | (string | File)[]>) => Promise<void>) =>
  admin.post(path, requireStaff(OWNER), async (c) => {
    const f = await c.req.parseBody({ all: true });
    try { await fn(c, f); return c.redirect(`${base}?ok=${encodeURIComponent(ok)}`, 303); }
    catch (e) {
      // Mở lại đúng pop up vừa gửi và giữ những gì đã gõ.
      if (e instanceof ApiError) return render(c, { err: e.message }, e.status === 409 ? 409 : 422, { id: c.req.param('id') ?? 'new', values: f });
      throw e;
    }
  });
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const strs = (v: unknown) => (Array.isArray(v) ? v.map(str) : v ? [str(v)] : []);

admin.get('/nhan-vien', requireStaff(OWNER), (c) => staffPage(c, flashOf(c)));
run('/quan-tri/nhan-vien', staffPage, '/nhan-vien', 'Đã tạo tài khoản nhân viên', async (c, f) => {
  const me = c.get('staff').id; const hasImage = await checkAvatarFile(f.image);
  const id = await createStaff(c.env.DB, me, { email: str(f.email), name: str(f.name), password: str(f.password), roleId: str(f.roleId), level: f.level, managerId: str(f.managerId) });
  if (!hasImage) return;
  try { await setStaffAvatar(c.env.DB, c.env.MEDIA, me, id, f.image, c.env.IMAGES); }
  catch (e) { console.error(e); throw new ApiError(422, 'avatar_failed', 'Đã tạo tài khoản nhưng chưa lưu được ảnh. Bấm Sửa ở nhân viên đó để thêm ảnh.'); }
});
// Pop up sửa lưu vai trò, cấp bậc và người quản lý một lần. Cấp bậc làm trước vì dễ bị từ chối hơn.
run('/quan-tri/nhan-vien', staffPage, '/nhan-vien/:id', 'Đã lưu thay đổi', async (c, f) => {
  const me = c.get('staff').id; const id = c.req.param('id')!;
  await setStaffLevel(c.env.DB, me, id, f.level, str(f.managerId));
  if (str(f.roleId)) await setStaffRole(c.env.DB, me, id, str(f.roleId));
});
run('/quan-tri/nhan-vien', staffPage, '/nhan-vien/:id/cap-bac', 'Đã lưu cấp bậc', (c, f) => setStaffLevel(c.env.DB, c.get('staff').id, c.req.param('id')!, f.level, str(f.managerId)));
run('/quan-tri/nhan-vien', staffPage, '/nhan-vien/:id/vai-tro', 'Đã đổi vai trò', (c, f) => setStaffRole(c.env.DB, c.get('staff').id, c.req.param('id')!, str(f.roleId)));
run('/quan-tri/nhan-vien', staffPage, '/nhan-vien/:id/khoa', 'Đã khoá tài khoản', (c) => setStaffActive(c.env.DB, c.get('staff').id, c.req.param('id')!, false));
run('/quan-tri/nhan-vien', staffPage, '/nhan-vien/:id/mo-khoa', 'Đã mở khoá tài khoản', (c) => setStaffActive(c.env.DB, c.get('staff').id, c.req.param('id')!, true));
run('/quan-tri/nhan-vien', staffPage, '/nhan-vien/:id/mat-khau', 'Đã đặt lại mật khẩu', (c, f) => resetStaffPassword(c.env.DB, c.get('staff').id, c.req.param('id')!, str(f.password)));

// Ảnh đại diện: ai cũng đổi được ảnh của mình, chủ cửa hàng đổi được ảnh của mọi nhân viên.
const avatarRoutes = (path: string, page: string, perm: string | undefined, idOf: (c: Context<AppEnv>) => string) => {
  const render = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 422 = 200) =>
    c.html(<AvatarPage staff={c.get('staff')} who={await getAvatarStaff(c.env.DB, idOf(c))} flash={flash} />, status);
  const act = (p: string, ok: string, fn: (c: Context<AppEnv>, f: Record<string, unknown>) => Promise<void>) =>
    admin.post(p, requireStaff(perm), async (c) => {
      try { await fn(c, await c.req.parseBody()); return c.redirect(`${page.replace(':id', idOf(c))}?ok=${encodeURIComponent(ok)}`, 303); }
      catch (e) { if (e instanceof ApiError && e.status === 422) return render(c, { err: e.message }, 422); throw e; }
    });
  act(path, 'Đã lưu ảnh đại diện', (c, f) => setStaffAvatar(c.env.DB, c.env.MEDIA, c.get('staff').id, idOf(c), f.image, c.env.IMAGES));
  act(`${path}/xoa`, 'Đã xoá ảnh đại diện', (c) => deleteStaffAvatar(c.env.DB, c.env.MEDIA, c.get('staff').id, idOf(c)));
  return render;
};
const myAvatar = avatarRoutes('/tai-khoan/anh', '/quan-tri/tai-khoan', undefined, (c) => c.get('staff').id);
const staffAvatar = avatarRoutes('/nhan-vien/:id/anh', '/quan-tri/nhan-vien/:id/anh', OWNER, (c) => c.req.param('id')!);
admin.get('/tai-khoan', requireStaff(), (c) => myAvatar(c, flashOf(c)));
admin.get('/nhan-vien/:id/anh', requireStaff(OWNER), (c) => staffAvatar(c, flashOf(c)));
admin.get('/anh-nhan-vien/:name', requireStaff(), async (c) => { const a = await readAvatar(c.env.MEDIA, c.req.param('name')!); return c.body(a.body, 200, a.headers); });

admin.get('/phan-quyen', requireStaff(OWNER), (c) => rolesPage(c, flashOf(c)));
run('/quan-tri/phan-quyen', rolesPage, '/phan-quyen', 'Đã tạo vai trò', (c, f) => createRole(c.env.DB, c.get('staff').id, str(f.name), strs(f.perm)));
run('/quan-tri/phan-quyen', rolesPage, '/phan-quyen/:id', 'Đã lưu vai trò', (c, f) => updateRole(c.env.DB, c.get('staff').id, c.req.param('id')!, str(f.name), strs(f.perm)));
run('/quan-tri/phan-quyen', rolesPage, '/phan-quyen/:id/xoa', 'Đã xoá vai trò', (c) => deleteRole(c.env.DB, c.get('staff').id, c.req.param('id')!));

// ── Sản phẩm, tồn kho, mã giảm giá ──
const pageNo = (c: Context<AppEnv>) => Math.max(1, Math.min(1000, Number(c.req.query('page')) || 1));
const qOf = (c: Context<AppEnv>) => (c.req.query('q') ?? '').trim().slice(0, 60) || undefined;
type Flash = { ok?: string; err?: string };

const siteOriginOf = (c: Context<AppEnv>) => siteOrigin(c.req.url, c.env);
const categoriesPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200, open?: CategoryForm) =>
  c.html(<CategoriesPage staff={c.get('staff')} rows={await listCategoriesAdmin(c.env.DB)} siteOrigin={siteOriginOf(c)} flash={flash} open={open} />, status);
const categoryMedia = (c: Context<AppEnv>) => ({ bucket: c.env.MEDIA, images: c.env.IMAGES });
admin.get('/danh-muc', requireStaff('products.read'), (c) => categoriesPage(c, flashOf(c)));
const catAct = (path: string, ok: string, fn: (c: Context<AppEnv>, f: Record<string, unknown>) => Promise<unknown>) =>
  admin.post(path, requireStaff('products.write'), async (c) => {
    const f = await c.req.parseBody();
    try { await fn(c, f); return c.redirect(`/quan-tri/danh-muc?ok=${encodeURIComponent(ok)}`, 303); }
    catch (e) {
      // Mở lại đúng pop up vừa gửi và giữ những gì đã gõ.
      if (e instanceof ApiError) return categoriesPage(c, { err: e.message }, e.status === 409 ? 409 : 422, path.endsWith('/xoa') ? undefined : { id: c.req.param('id') ?? 'new', values: f });
      throw e;
    }
  });
catAct('/danh-muc', 'Đã tạo danh mục', (c, f) => createCategory(c.env.DB, c.get('staff').id, f, categoryMedia(c)));
catAct('/danh-muc/:id', 'Đã lưu danh mục', (c, f) => updateCategory(c.env.DB, c.get('staff').id, c.req.param('id')!, f, categoryMedia(c)));
catAct('/danh-muc/:id/xoa', 'Đã xoá danh mục', (c) => deleteCategory(c.env.DB, c.get('staff').id, c.req.param('id')!, categoryMedia(c)));

admin.get('/san-pham', requireStaff('products.read'), async (c) => {
  const loc = c.req.query('loc'); const sap = c.req.query('sap') ?? '';
  const filter = {
    q: qOf(c),
    // Lọc "hết hàng" là số tồn kho nên chỉ dành cho người được xem kho.
    tab: PRODUCT_TABS.find((k) => k === loc && (k !== 'het-hang' || can(c.get('staff'), 'inventory.read'))),
    category: c.req.query('dm') || undefined,
    sort: Object.keys(PRODUCT_SORTS).includes(sap) ? (sap as ProductSort) : undefined,
  };
  const [list, categories] = await Promise.all([listProducts(c.env.DB, { ...filter, page: pageNo(c) }), listCategoriesAdmin(c.env.DB)]);
  return c.html(<ProductsPage staff={c.get('staff')} {...list} filter={filter} categories={categories} flash={flashOf(c)} />);
});
const productNewPage = async (c: Context<AppEnv>, values?: Record<string, unknown>, flash?: Flash, status: 200 | 409 | 422 = 200) =>
  c.html(<ProductNewPage staff={c.get('staff')} categories={await listCategoriesAdmin(c.env.DB)} values={values} flash={flash} />, status);
admin.get('/san-pham/moi', requireStaff('products.write'), (c) => productNewPage(c));
admin.post('/san-pham/moi', requireStaff('products.write'), async (c) => {
  const f = await c.req.parseBody();
  try {
    const { id } = await createProduct(c.env.DB, c.get('staff').id, f);
    return c.redirect(`/quan-tri/san-pham/${id}?ok=${encodeURIComponent('Đã tạo sản phẩm')}`, 303);
  } catch (e) {
    if (e instanceof ApiError) return productNewPage(c, f, { err: e.message }, e.status === 409 ? 409 : 422);
    throw e;
  }
});
const productPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200) => {
  return c.html(<ProductEditPage staff={c.get('staff')} p={await getProductForEdit(c.env.DB, c.req.param('id')!)} categories={await listCategoriesAdmin(c.env.DB)} flash={flash} siteOrigin={siteOriginOf(c)} />, status);
};
admin.get('/san-pham/:id', requireStaff('products.read'), (c) => productPage(c, flashOf(c)));
admin.post('/san-pham/:id', requireStaff('products.write'), async (c) => {
  try { await updateProduct(c.env.DB, c.get('staff').id, c.req.param('id')!, await c.req.parseBody()); return c.redirect(`/quan-tri/san-pham/${c.req.param('id')}?ok=${encodeURIComponent('Đã lưu sản phẩm')}`, 303); }
  catch (e) { if (e instanceof ApiError) return productPage(c, { err: e.message }, e.status === 409 ? 409 : 422); throw e; }
});
admin.post('/san-pham/:id/xoa', requireStaff('products.write'), async (c) => {
  try { await deleteProduct(c.env.DB, c.env.MEDIA, c.get('staff').id, c.req.param('id')!); return c.redirect(`/quan-tri/san-pham?ok=${encodeURIComponent('Đã xoá sản phẩm')}`, 303); }
  catch (e) { if (e instanceof ApiError) return productPage(c, { err: e.message }, e.status === 409 ? 409 : 422); throw e; }
});

const imgRoute = (path: string, ok: string, fn: (c: Context<AppEnv>, f: Record<string, unknown>) => Promise<void>) =>
  admin.post(path, requireStaff('products.write'), async (c) => {
    const f = await c.req.parseBody();
    try { await fn(c, f); return c.redirect(`/quan-tri/san-pham/${c.req.param('id')}?ok=${encodeURIComponent(ok)}`, 303); }
    catch (e) { if (e instanceof ApiError) return productPage(c, { err: e.message }, e.status === 409 ? 409 : 422); throw e; }
  });
imgRoute('/san-pham/:id/phien-ban', 'Đã thêm phiên bản', (c, f) => addVariant(c.env.DB, c.get('staff').id, c.req.param('id')!, f));
imgRoute('/san-pham/:id/phien-ban/:vid/xoa', 'Đã xoá phiên bản', (c) => deleteVariant(c.env.DB, c.get('staff').id, c.req.param('id')!, c.req.param('vid')!));
imgRoute('/san-pham/:id/anh', 'Đã thêm ảnh', (c, f) => addProductImage(c.env.DB, c.env.MEDIA, c.get('staff').id, c.req.param('id')!, f.image, str(f.alt), Date.now(), c.env.IMAGES));
imgRoute('/san-pham/:id/anh/:img/alt', 'Đã lưu mô tả ảnh', (c, f) => updateProductImageAlt(c.env.DB, c.get('staff').id, c.req.param('id')!, c.req.param('img')!, str(f.alt)));
imgRoute('/san-pham/:id/anh/:img/xoa', 'Đã xoá ảnh', (c) => deleteProductImage(c.env.DB, c.env.MEDIA, c.get('staff').id, c.req.param('id')!, c.req.param('img')!));
imgRoute('/san-pham/:id/anh/:img/dau', 'Đã đặt làm ảnh đại diện', (c) => makeFirstImage(c.env.DB, c.get('staff').id, c.req.param('id')!, c.req.param('img')!));

const stockView = (c: Context<AppEnv>) => {
  const loc = c.req.query('loc') as StockFilter;
  return { q: qOf(c), page: pageNo(c), loc: STOCK_FILTERS.includes(loc) ? loc : undefined };
};
const stockPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200) => {
  const v = stockView(c);
  let r = await listStock(c.env.DB, v);
  // Vừa nhập xong mã cuối của trang cuối thì danh sách lọc ngắn lại: lùi về trang còn dữ liệu.
  if (v.page > r.pages) { v.page = r.pages; r = await listStock(c.env.DB, v); }
  return c.html(<StockPage staff={c.get('staff')} {...r} view={v} flash={flash} />, status);
};
const traceView = (c: Context<AppEnv>) => {
  const kind = c.req.query('loai') as TraceKind;
  return { q: qOf(c), page: pageNo(c), kind: TRACE_KINDS.includes(kind) ? kind : undefined, ...traceDays(c.req.query('tu'), c.req.query('den')), orders: can(c.get('staff'), 'orders.read') };
};
const stockItemPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200) => {
  const id = c.req.param('id')!;
  const v = traceView(c);
  const stock = await stockItem(c.env.DB, id);
  const [trace, balance] = await Promise.all([traceStock(c.env.DB, { ...v, variantId: id }), traceBalance(c.env.DB, id, v)]);
  return c.html(<StockItemPage staff={c.get('staff')} stock={stock} trace={trace} balance={balance} view={v} flash={flash} />, status);
};
admin.get('/ton-kho', requireStaff('inventory.read'), (c) => stockPage(c, flashOf(c)));
admin.get('/ton-kho/truy-vet', requireStaff('inventory.read'), async (c) => {
  const v = traceView(c);
  return c.html(<StockTracePage staff={c.get('staff')} trace={await traceStock(c.env.DB, v)} view={v} />);
});
admin.get('/ton-kho/:id', requireStaff('inventory.read'), (c) => stockItemPage(c, flashOf(c)));
/** Gửi từ trang chi tiết (?ve=chi-tiet) thì quay lại đó; gửi từ danh sách thì giữ nguyên bộ lọc và vị trí dòng. */
const stockAct = (path: string, ok: (qty: number) => string, fn: (c: Context<AppEnv>, qty: number) => Promise<void>) =>
  admin.post(path, requireStaff('inventory.write'), async (c) => {
    const id = c.req.param('id')!;
    const detail = c.req.query('ve') === 'chi-tiet';
    const raw = String((await c.req.parseBody()).qty ?? '').trim();
    const qty = raw === '' ? NaN : Number(raw);
    try {
      await fn(c, qty);
      const stock = await stockItem(c.env.DB, id);
      const msg = `${stock.sku}: ${ok(qty)}, tồn hiện tại ${stock.on_hand}`;
      return c.redirect(detail ? `/quan-tri/ton-kho/${id}?ok=${encodeURIComponent(msg)}` : `/quan-tri/ton-kho${stockQuery({ ...stockView(c), ok: msg })}#v-${id}`, 303);
    } catch (e) {
      if (!(e instanceof ApiError) || e.status === 404) throw e;
      return (detail ? stockItemPage : stockPage)(c, { err: e.message }, e.status === 409 ? 409 : 422);
    }
  });
stockAct('/ton-kho/:id/nhap', (n) => `đã nhập thêm ${n}`, (c, qty) => receiveStock(c.env.DB, c.get('staff').id, c.req.param('id')!, qty));
stockAct('/ton-kho/:id/kiem-ke', () => 'đã lưu số kiểm kê', (c, qty) => setStock(c.env.DB, c.get('staff').id, c.req.param('id')!, qty));

admin.route('/phan-cong-sale', salesAssign);
admin.route('/', bonusRoutes);
admin.route('/', promo);
admin.route('/', shopConfig);

// ── Khách hàng (chỉ khách lẻ) ──
const customersPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200, form?: Record<string, unknown>, editId?: string) => {
  const q = qOf(c); const page = pageNo(c); const filter = parseAccountFilter((k) => c.req.query(k));
  return c.html(<CustomersPage staff={c.get('staff')} {...(await listAccounts(c.env.DB, { q, type: 'retail', page, ...filter }))} page={page} q={q} filter={filter} flash={flash} form={form} editId={editId} />, status);
};
admin.get('/khach-hang', requireStaff('customers.read'), (c) => {
  // Liên kết cũ tới tab Đại lý: chuyển sang trang Đại lý.
  if (c.req.query('type') === 'dealer') return c.redirect(`/quan-tri/dai-ly${c.req.query('q') ? `?q=${encodeURIComponent(c.req.query('q')!)}` : ''}`, 302);
  return customersPage(c, flashOf(c));
});
admin.post('/khach-hang', requireStaff('customers.write'), async (c) => {
  const f = await c.req.parseBody();
  try {
    await createAccount(c.env.DB, c.get('staff').id, { ...f, type: 'retail' });
    return c.redirect(`/quan-tri/khach-hang?ok=${encodeURIComponent('Đã tạo khách hàng')}`, 303);
  } catch (e) {
    if (e instanceof ApiError) return customersPage(c, { err: e.message }, e.status === 409 ? 409 : 422, f);
    throw e;
  }
});
const accountOf = (db: D1Database, id: string) => db.prepare('SELECT email, type FROM customer_accounts WHERE id = ?').bind(id).first<{ email: string; type: string }>();
admin.post('/khach-hang/:id', requireStaff('customers.write'), async (c) => {
  const f = await c.req.parseBody(); const id = c.req.param('id')!;
  // Đại lý chỉ sửa ở trang Đại lý, để form cũ còn mở không vô tình hạ đại lý thành khách lẻ.
  if ((await accountOf(c.env.DB, id))?.type === 'dealer') return customersPage(c, { err: 'Tài khoản này là đại lý, vui lòng sửa ở trang Đại lý' }, 422);
  try { await setAccountType(c.env.DB, c.get('staff').id, id, { ...f, type: 'retail' }); return c.redirect(`/quan-tri/khach-hang?ok=${encodeURIComponent('Đã cập nhật khách hàng')}`, 303); }
  catch (e) { if (e instanceof ApiError) return customersPage(c, { err: e.message }, 422, f, id); throw e; }
});
admin.post('/khach-hang/:id/thanh-dai-ly', requireStaff('customers.write'), async (c) => {
  const id = c.req.param('id')!;
  try {
    await setAccountType(c.env.DB, c.get('staff').id, id, { type: 'dealer' });
    const q = encodeURIComponent((await accountOf(c.env.DB, id))!.email);
    return c.redirect(`/quan-tri/dai-ly?q=${q}&ok=${encodeURIComponent('Đã chuyển thành đại lý')}`, 303);
  } catch (e) { if (e instanceof ApiError) return customersPage(c, { err: e.message }, 422); throw e; }
});

// ── Đại lý: hồ sơ, doanh số và hạng ──
const dealersPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200, form?: Record<string, unknown>, editId?: string) => {
  const q = qOf(c); const filter = parseDealerFilter((k) => c.req.query(k));
  const [all, groups, debts, waiting] = await Promise.all([
    dealerBoard(c.env.DB), listGroups(c.env.DB), can(c.get('staff'), 'debts.read') ? debtSummary(c.env.DB) : undefined,
    c.env.DB.prepare("SELECT COUNT(*) AS n FROM dealer_applications WHERE status = 'new'").first<{ n: number }>(),
  ]);
  return c.html(<DealersPage page={pageNo(c)} staff={c.get('staff')} rows={all} matched={filterDealers(all, { ...filter, q, tab: undefined })} debts={debts} waiting={waiting?.n ?? 0} groups={groups} q={q} filter={filter} flash={flash} form={form} editId={editId} />, status);
};
admin.get('/dai-ly', requireStaff('customers.read'), (c) => dealersPage(c, flashOf(c)));
admin.post('/dai-ly', requireStaff('customers.write'), async (c) => {
  const f = await c.req.parseBody();
  try {
    await createAccount(c.env.DB, c.get('staff').id, { ...f, type: 'dealer' });
    return c.redirect(`/quan-tri/dai-ly?ok=${encodeURIComponent('Đã tạo đại lý')}`, 303);
  } catch (e) {
    if (!(e instanceof ApiError)) throw e;
    const retail = e.code === 'duplicate_email' && await c.env.DB.prepare("SELECT 1 AS x FROM customer_accounts WHERE email = ? AND type = 'retail'").bind(str(f.email).trim().toLowerCase()).first();
    return dealersPage(c, { err: retail ? 'Email này đang là khách lẻ. Vào trang Khách hàng, bấm Sửa rồi chọn Chuyển thành đại lý.' : e.message }, e.status === 409 ? 409 : 422, f);
  }
});
admin.post('/dai-ly/:id', requireStaff('customers.write'), async (c) => {
  const f = await c.req.parseBody(); const id = c.req.param('id')!;
  try { await setAccountType(c.env.DB, c.get('staff').id, id, { ...f, type: 'dealer' }); return c.redirect(`/quan-tri/dai-ly?ok=${encodeURIComponent('Đã cập nhật đại lý')}`, 303); }
  catch (e) { if (e instanceof ApiError) return dealersPage(c, { err: e.message }, 422, f, id); throw e; }
});
admin.post('/dai-ly/:id/thanh-khach-le', requireStaff('customers.write'), async (c) => {
  try { await setAccountType(c.env.DB, c.get('staff').id, c.req.param('id')!, { type: 'retail', group_id: '' }); return c.redirect(`/quan-tri/dai-ly?ok=${encodeURIComponent('Đã chuyển về khách lẻ')}`, 303); }
  catch (e) { if (e instanceof ApiError) return dealersPage(c, { err: e.message }, 422); throw e; }
});
admin.get('/dai-ly/:id', requireStaff('customers.read'), async (c) => {
  const d = await dealerDetail(c.env.DB, c.req.param('id')!);
  if (!d) return c.notFound();
  const q = { ky: c.req.query('ky'), tu: c.req.query('tu'), den: c.req.query('den') };
  const charts = await dealerCharts(c.env.DB, d.acc.email, chartRange(q), c.req.query('theo') === 'so-luong' ? 'so-luong' : 'tien');
  return c.html(<DealerDetailPage staff={c.get('staff')} d={d} charts={charts} flash={flashOf(c)} />);
});
admin.post('/dai-ly/:id/ap-dung-hang', requireStaff('customers.write'), async (c) => {
  try { const f = await c.req.parseBody(); await assignGroup(c.env.DB, c.get('staff').id, c.req.param('id')!, { group_id: f.group_id, starts_on: vnDay(Date.now()) }); return c.redirect(`/quan-tri/dai-ly?ok=${encodeURIComponent('Đã áp dụng hạng cho đại lý')}`, 303); }
  catch (e) { if (e instanceof ApiError) return dealersPage(c, { err: e.message }, 422); throw e; }
});

// ── Đăng ký đại lý ──
const applicationsPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 404 | 409 | 422 = 200, failed?: FailedForm) => {
  const loc = c.req.query('loc');
  return c.html(<DealerApplicationsPage page={pageNo(c)} staff={c.get('staff')} rows={await listApplications(c.env.DB)} groups={await listGroups(c.env.DB)} tab={loc && loc in APP_TABS ? (loc as keyof typeof APP_TABS) : undefined} q={qOf(c)} flash={flash} failed={failed} />, status);
};
admin.get('/dang-ky-dai-ly', requireStaff('customers.read'), (c) => applicationsPage(c, flashOf(c)));
const applicationAction = (action: 'duyet' | 'tu-choi' | 'da-lien-he', ok: string) =>
  // "Đã liên hệ" chỉ là ghi chú theo dõi; duyệt và từ chối mới cần quyền duyệt.
  admin.post(`/dang-ky-dai-ly/:id/${action}`, requireStaff(action === 'da-lien-he' ? 'customers.write' : 'dealers.approve'), async (c) => {
    const f = await c.req.parseBody(); const id = c.req.param('id')!; const actor = c.get('staff').id;
    try {
      if (action === 'duyet') await approveApplication(c.env.DB, actor, id, f);
      else if (action === 'tu-choi') await rejectApplication(c.env.DB, actor, id, f.reason);
      else await markContacted(c.env.DB, actor, id);
      return c.redirect(`/quan-tri/dang-ky-dai-ly?ok=${encodeURIComponent(ok)}`, 303);
    } catch (e) {
      if (!(e instanceof ApiError)) throw e;
      return applicationsPage(c, { err: e.message }, e.status === 409 ? 409 : e.status === 404 ? 404 : 422, action === 'da-lien-he' ? undefined : { id, action, values: f });
    }
  });
applicationAction('duyet', 'Đã duyệt và tạo đại lý');
applicationAction('tu-choi', 'Đã từ chối đăng ký');
applicationAction('da-lien-he', 'Đã đánh dấu đã liên hệ');

// ── Nhóm khách ──
const groupsPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200, form?: Record<string, unknown>, editId?: string) => {
  const loc = c.req.query('loc');
  return c.html(<GroupsPage staff={c.get('staff')} rows={await listGroups(c.env.DB)} flash={flash} q={c.req.query('q')?.trim() || undefined} state={loc === 'hoat-dong' ? 'on' : loc === 'da-tat' ? 'off' : undefined} form={form} editId={editId} />, status);
};
admin.get('/nhom-khach', requireStaff('customers.read'), (c) => groupsPage(c, flashOf(c)));
const groupSave = (path: string, idOf: (c: Context<AppEnv>) => string | null, ok: string) =>
  admin.post(path, requireStaff('groups.write'), async (c) => {
    const form = await c.req.parseBody();
    const id = idOf(c);
    try { await saveGroup(c.env.DB, c.get('staff').id, id, form); return c.redirect(`/quan-tri/nhom-khach?ok=${encodeURIComponent(ok)}`, 303); }
    catch (e) { if (e instanceof ApiError) return groupsPage(c, { err: e.message }, e.status === 409 ? 409 : 422, form, id ?? undefined); throw e; }
  });
groupSave('/nhom-khach', () => null, 'Đã tạo nhóm');
groupSave('/nhom-khach/:id', (c) => c.req.param('id')!, 'Đã lưu nhóm');

// ── Công nợ ──
admin.get('/cong-no', requireStaff('debts.read'), async (c) => c.html(<DebtsPage page={pageNo(c)} staff={c.get('staff')} rows={await debtSummary(c.env.DB)} pending={await undeliveredCredit(c.env.DB)} collected={await debtCollections(c.env.DB)} q={qOf(c)} loc={c.req.query('loc')} />));
const debtDetail = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200, payForm?: Record<string, unknown>) =>
  c.html(<DebtDetailPage staff={c.get('staff')} d={await accountLedger(c.env.DB, c.req.param('id')!)} flash={flash} prefill={c.req.query('thu') === 'all' ? 'all' : c.req.query('thu') === 'late' ? 'late' : undefined} payForm={payForm} />, status);
admin.get('/cong-no/:id', requireStaff('debts.read'), (c) => debtDetail(c, flashOf(c)));
admin.post('/cong-no/:id/thanh-toan', requireStaff('debts.write'), async (c) => {
  const f = await c.req.parseBody({ all: true });
  try { await recordDebtPayment(c.env.DB, c.get('staff').id, c.req.param('id')!, f, media(c)); return c.redirect(`/quan-tri/cong-no/${c.req.param('id')}?ok=${encodeURIComponent('Đã ghi nhận thanh toán')}`, 303); }
  catch (e) { if (e instanceof ApiError && e.status !== 404) return debtDetail(c, { err: e.message }, e.status === 409 ? 409 : 422, f); throw e; }
});
admin.post('/cong-no/:id/thanh-toan/:pid/huy', requireStaff('debts.write'), async (c) => {
  const id = c.req.param('id');
  try { await voidDebtPayment(c.env.DB, c.get('staff').id, id, c.req.param('pid')); return c.redirect(`/quan-tri/cong-no/${id}?ok=${encodeURIComponent('Đã huỷ ghi nhận, công nợ được cộng lại')}`, 303); }
  catch (e) { if (e instanceof ApiError) return debtDetail(c, { err: e.message }, 409); throw e; }
});

// ── Nhật ký và bảo hành ──
admin.get('/nhat-ky', requireStaff('audit.read'), async (c) => {
  const one = (k: string) => c.req.query(k)?.trim() || undefined;
  const f = { q: qOf(c), staff: one('staff'), type: one('type'), from: one('from'), to: one('to'), page: pageNo(c) };
  return c.html(<AuditPage staff={c.get('staff')} {...(await listAudit(c.env.DB, f))} f={f} />);
});
const warrantyPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200, form?: Record<string, unknown>) => {
  const q = qOf(c); const page = pageNo(c);
  const [dealers, skus] = can(c.get('staff'), 'warranty.write') ? await Promise.all([listDealerOptions(c.env.DB), listWarrantySkus(c.env.DB)]) : [[], []];
  return c.html(<WarrantyPage staff={c.get('staff')} {...(await listWarranties(c.env.DB, { q, page }))} page={page} q={q} waiting={await countWarrantyRequests(c.env.DB)} claims={await countOpenClaims(c.env.DB)} dealers={dealers} skus={skus} form={form} flash={flash} />, status);
};
admin.get('/bao-hanh', requireStaff('warranty.read'), (c) => warrantyPage(c, flashOf(c)));
admin.post('/bao-hanh', requireStaff('warranty.write'), async (c) => {
  const f = await c.req.parseBody();
  try {
    const r = await activateWarranty(c.env.DB, c.get('staff').id, f, Date.now(), { bucket: c.env.MEDIA, images: c.env.IMAGES });
    return c.redirect(`/quan-tri/bao-hanh?ok=${encodeURIComponent('Đã kích hoạt bảo hành, mã ' + r.code)}`, 303);
  } catch (e) { if (e instanceof ApiError) return warrantyPage(c, { err: e.message }, e.status === 409 ? 409 : 422, f); throw e; }
});
admin.get('/bao-hanh/doc-ma', requireStaff('warranty.write'), async (c) => c.json({ data: await resolveScan(c.env.DB, c.req.query('code')) }));
const requestsPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200) => {
  const [rows, dealers, skus] = await Promise.all([listWarrantyRequests(c.env.DB), listDealerOptions(c.env.DB), listWarrantySkus(c.env.DB)]);
  return c.html(<WarrantyRequestsPage page={pageNo(c)} staff={c.get('staff')} rows={rows} dealers={dealers} skus={skus} flash={flash} />, status);
};
admin.get('/bao-hanh/cho-duyet', requireStaff('warranty.read'), (c) => requestsPage(c, flashOf(c)));
admin.post('/bao-hanh/cho-duyet/:id', requireStaff('warranty.write'), async (c) => {
  const f = await c.req.parseBody(); const id = c.req.param('id')!; const actor = c.get('staff').id;
  try {
    const ok = f.to === 'reject'
      ? (await rejectWarrantyRequest(c.env.DB, c.env.MEDIA, actor, id, f.reason), 'Đã từ chối yêu cầu')
      : 'Đã duyệt, mã bảo hành ' + (await approveWarrantyRequest(c.env.DB, actor, id, f)).code;
    return c.redirect(`/quan-tri/bao-hanh/cho-duyet?ok=${encodeURIComponent(ok)}`, 303);
  } catch (e) { if (e instanceof ApiError) return requestsPage(c, { err: e.message }, e.status === 409 ? 409 : 422); throw e; }
});
const photo = (c: Context<AppEnv>, obj: R2ObjectBody) => c.body(obj.body, 200, { 'Content-Type': obj.httpMetadata?.contentType ?? 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' });
admin.get('/bao-hanh/cho-duyet/:id/anh/:n{[01]}', requireStaff('warranty.read'), async (c) => photo(c, await getRequestImage(c.env.DB, c.env.MEDIA, c.req.param('id'), Number(c.req.param('n')))));
admin.get('/bao-hanh/:id/anh/:n{[01]}', requireStaff('warranty.read'), async (c) => {
  return photo(c, await getWarrantyImage(c.env.DB, c.env.MEDIA, c.req.param('id'), Number(c.req.param('n'))));
});

const feedFor = (c: Context<AppEnv>) => {
  const s = c.get('staff');
  return staffFeed(c.env.DB, { orders: can(s, 'orders.read'), warranty: can(s, 'warranty.read'), refunds: can(s, REFUND_VIEW), customers: can(s, 'customers.read'), bonus: !!s.bonus }, s.id);
};
/** Ai cũng xem được việc mới thuộc phần mình; phần email chỉ chủ cửa hàng. */
const notifyPage = async (c: Context<AppEnv>, tab: NotifyTab, flash?: Flash, status: 200 | 422 = 200) => {
  const owner = can(c.get('staff'), OWNER)
    ? { emails: await getNotifyEmails(c.env.DB), rows: await recentNotifications(c.env.DB), channels: { email: emailEnabled(c.env), telegram: telegramEnabled(c.env) }, envRecipient: adminEmails(c.env).length > 0 }
    : undefined;
  return c.html(<NotifyPage staff={c.get('staff')} tab={owner ? tab : 'moi'} feed={await feedFor(c)} owner={owner} flash={flash} />, status);
};
admin.get('/thong-bao', requireStaff(), (c) => { const t = c.req.query('tab'); return notifyPage(c, t === 'email' || t === 'cai-dat' ? t : 'moi', flashOf(c)); });
admin.get('/thong-bao/moi', requireStaff(), async (c) => c.html(<NotifyPanel staff={c.get('staff')} feed={await feedFor(c)} />));
admin.post('/thong-bao/da-doc', requireStaff(), async (c) => { await markFeedRead(c.env.DB, c.get('staff').id); return c.redirect('/quan-tri/thong-bao', 303); });
admin.post('/thong-bao', requireStaff(OWNER), async (c) => {
  try { await setNotifyEmails(c.env.DB, c.get('staff').id, String((await c.req.parseBody()).emails ?? '')); return c.redirect(`/quan-tri/thong-bao?tab=cai-dat&ok=${encodeURIComponent('Đã lưu email nhận thông báo')}`, 303); }
  catch (e) { if (e instanceof ApiError) return notifyPage(c, 'cai-dat', { err: e.message }, 422); throw e; }
});

admin.get('/xuat-misa', requireStaff('exports.write'), (c) => c.html(<ExportPage staff={c.get('staff')} flash={flashOf(c)} />));
admin.get('/xuat-misa/tai', requireStaff('exports.write'), async (c) => {
  try {
    const f = await buildExport(c.env.DB, c.get('staff').id, c.req.query('type') as never, c.req.query('from') ?? '', c.req.query('to') ?? '');
    return c.body(f.csv, 200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${f.filename}"` });
  } catch (e) { if (e instanceof ApiError) return c.html(<ExportPage staff={c.get('staff')} flash={{ err: e.message }} />, 422); throw e; }
});

admin.route('/', reportExport);
admin.get('/bao-cao', requireStaff('reports.read'), async (c) => c.html(<ReportPage staff={c.get('staff')} r={await buildReport(c.env.DB, c.req.query('from'), c.req.query('to'))} />));

const claimsPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200) =>
  c.html(<ClaimsPage page={pageNo(c)} staff={c.get('staff')} rows={await listClaims(c.env.DB)} flash={flash} />, status);
admin.get('/bao-hanh/yeu-cau', requireStaff('warranty.read'), (c) => claimsPage(c, flashOf(c)));
admin.post('/bao-hanh/yeu-cau/:id', requireStaff('warranty.write'), async (c) => {
  const f = await c.req.parseBody();
  try { await updateClaim(c.env.DB, c.get('staff').id, c.req.param('id')!, String(f.to ?? ''), String(f.resolution ?? '')); return c.redirect(`/quan-tri/bao-hanh/yeu-cau?ok=${encodeURIComponent('Đã cập nhật yêu cầu bảo hành')}`, 303); }
  catch (e) { if (e instanceof ApiError) return claimsPage(c, { err: e.message }, e.status === 409 ? 409 : 422); throw e; }
});

const preordersPage = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 409 | 422 = 200) =>
  c.html(<PreordersPage page={pageNo(c)} staff={c.get('staff')} rows={await listPreorders(c.env.DB)} flash={flash} />, status);
admin.get('/dat-truoc', requireStaff('orders.read'), (c) => preordersPage(c, flashOf(c)));
admin.post('/dat-truoc/:id', requireStaff('orders.write'), async (c) => {
  const f = await c.req.parseBody();
  try { await updatePreorder(c.env.DB, c.get('staff').id, c.req.param('id')!, String(f.to ?? ''), String(f.note ?? '')); return c.redirect(`/quan-tri/dat-truoc?ok=${encodeURIComponent('Đã cập nhật yêu cầu đặt trước')}`, 303); }
  catch (e) { if (e instanceof ApiError) return preordersPage(c, { err: e.message }, e.status === 409 ? 409 : 422); throw e; }
});

// ── Lỗi và đường dẫn lạ: hiện trang có menu thay vì chữ trơn hoặc JSON ──
admin.all('*', async (c) => c.html(<MessagePage staff={(await loadStaff(c)) ?? undefined} title="Không tìm thấy trang" message="Đường dẫn không đúng hoặc nội dung đã bị xoá." />, 404));
admin.onError(async (e, c) => {
  if (isPageFault(e, c)) {
    const code = logFault(e);
    const url = new URL(c.req.url);
    const staff = (await loadStaff(c).catch(() => null)) ?? undefined;
    return c.html(<MessagePage staff={staff} title="Trang đang gặp sự cố" message="Lỗi từ phía hệ thống, không phải do thao tác của anh chị. Vui lòng thử lại sau giây lát." fault={{ code, retry: url.pathname + url.search }} />, 500);
  }
  if (!(e instanceof ApiError)) return errorResponse(e, c);
  return c.html(<MessagePage staff={(await loadStaff(c)) ?? undefined} title="Không thực hiện được" message={e.message} />, e.status);
});
