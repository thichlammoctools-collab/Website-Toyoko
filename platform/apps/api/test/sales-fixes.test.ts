import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { createStaff } from '../src/data/admin-staff';
import { createCoupon, listCoupons } from '../src/data/coupons';
import { buildDashboard } from '../src/data/dashboard';
import { outstandingFor } from '../src/data/groups';
import { createOrder } from '../src/data/orders';
import { completeRefund } from '../src/data/payments';
import { listPromotions, savePromotion } from '../src/data/promotions';
import { buildRetail } from '../src/data/retail';
import { buildReport } from '../src/data/reports';

const now = Date.now(); const PW = 'mat-khau-dai-123';
const today = new Date(now + 7 * 3600_000).toISOString().slice(0, 10);
const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
const ck: Record<string, { cookie: string; csrf: string }> = {};
const post = (path: string, f: Record<string, string> = {}, who = 'chu') => call(path, { method: 'POST', headers: { cookie: ck[who]!.cookie, origin: 'https://shop.test' }, body: new URLSearchParams({ _csrf: ck[who]!.csrf, ...f }) });
const html = async (path: string, who = 'chu') => { const r = await call(path, { headers: { cookie: ck[who]!.cookie } }); expect(r.status).toBe(200); return r.text(); };
const act = (code: string, name: string, f?: Record<string, string>, who?: string) => post(`/quan-tri/don-hang/${code}/${name}`, f, who);
const one = <T,>(sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a).first<T>();
let seq = 0;
const mk = async (qty = 1) => (await createOrder(env.DB, { items: [{ variantId: 'sfv', quantity: qty }], customer: { name: `Khách ${++seq}`, phone: '09388' + String(10000 + seq) }, shippingAddress: { recipientName: 'K', phone: '0938895934', provinceCode: 'hcm', ward: 'Phường 10', street: '1 Bình Thới' }, shippingOption: { carrier: 'store' }, paymentMethod: 'cod' })).code;
const payAll = async (code: string) => { const o = (await one<{ total: number }>('SELECT total FROM orders WHERE code = ?', code))!; expect((await act(code, 'thanh-toan', { requestId: crypto.randomUUID(), method: 'cash', amount: String(o.total), reference: '' })).status).toBe(303); return o.total; };
/** Đi hết các bước bằng đúng những nút nhân viên bấm. */
const deliver = async (code: string) => {
  for (const [name, f] of [['xac-nhan', {}], ['dong-goi', {}], ['da-dong-goi', { check1: '1', check2: '1', check3: '1' }], ['van-chuyen', { carrier: 'store', courier: 'ext', courierName: 'Shipper', courierPhone: '0901112223' }], ['da-giao', {}]] as const) expect((await act(code, name, f)).status, name).toBe(303);
};
const refund = async (code: string, amount: number) => {
  const id = crypto.randomUUID(); const o = (await one<{ id: string }>('SELECT id FROM orders WHERE code = ?', code))!;
  await env.DB.prepare('INSERT INTO refund_requests (id, order_id, amount, reason, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, o.id, amount, 'Khách trả hàng', now).run();
  await completeRefund(env.DB, id, { staffId: (await one<{ id: string }>("SELECT id FROM staff WHERE email = 'chu@sf.vn'"))!.id, method: 'cash' });
};
const revenue = async () => { const [r, d] = await Promise.all([buildReport(env.DB, today, today), buildDashboard(env.DB, { orders: true, reports: true, inventory: false, warranty: false, refunds: false, debts: false, customers: false }, Date.now())]); expect(d.sales!.today).toBe(r.totals.revenue); return r.totals; };
const credits = async (code: string) => (await one<{ n: number }>('SELECT COALESCE(SUM(amount), 0) AS n FROM sales_credits WHERE order_id = (SELECT id FROM orders WHERE code = ?)', code))!.n;

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO warehouses (id, code, name, is_default, created_at) VALUES ('sfw','SFW','Kho',1,?)").bind(now),
    env.DB.prepare("INSERT INTO products (id, slug, name, status, created_at, updated_at) VALUES ('sfp','may-sf','Máy SF','active',?,?)").bind(now, now),
    env.DB.prepare("INSERT INTO product_variants (id, product_id, sku, price_retail, allow_backorder, created_at, updated_at) VALUES ('sfv','sfp','SF-1',2000000,1,?,?)").bind(now, now),
    env.DB.prepare("INSERT INTO inventory (variant_id, warehouse_id, on_hand, reserved, updated_at) VALUES ('sfv','sfw',500,0,?)").bind(now),
    env.DB.prepare("INSERT INTO customer_accounts (id, email, name, type, created_at) VALUES ('sfa','dl@sf.vn','Đại lý SF','dealer',?)").bind(now),
    env.DB.prepare(`INSERT INTO orders (id, code, channel, status, payment_method, subtotal, total, customer_name, customer_phone, customer_email, customer_type, on_credit, debt_days, debt_mode, shipping_address, delivered_at, created_at, updated_at)
      VALUES ('sfno', 'SFNO1', 'web', 'delivered', 'cod', 700000, 700000, 'ĐL', '0938895799', 'dl@sf.vn', 'dealer', 1, 30, 'per_order', '{}', ?1, ?1, ?1)`).bind(now - 40 * 86_400_000),
  ]);
  await createFirstOwner(env.DB, { email: 'chu@sf.vn', name: 'Chủ SF', password: PW });
  await createStaff(env.DB, 'x', { email: 'sales@sf.vn', name: 'Sale SF', password: PW, roleId: 'role_sales' });
  for (const k of ['chu', 'sales']) {
    const cookie = `qp_admin=${await login(env.DB, `${k}@sf.vn`, PW, '8.8.8.8', 't')}`;
    ck[k] = { cookie, csrf: /name="_csrf" value="([^"]+)"/.exec(await (await call('/quan-tri/tong-quan', { headers: { cookie } })).text())![1]! };
  }
  const sid = (await one<{ id: string }>("SELECT id FROM staff WHERE email = 'sales@sf.vn'"))!.id;
  await env.DB.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('retail_sales', ?, ?)").bind(JSON.stringify({ staffId: sid }), now).run();
});

describe('doanh thu thuần và đơn thử', () => {
  it('đơn hoàn toàn bộ không còn trong doanh thu; hoàn một phần thì trừ đúng phần đó', async () => {
    const before = await revenue();
    const a = await mk(); await payAll(a); await deliver(a);
    const b = await mk(); const total = await payAll(b); await deliver(b);
    const mid = await revenue();
    expect([mid.orders - before.orders, mid.revenue - before.revenue]).toEqual([2, 4_000_000]);
    await refund(a, 500_000);
    expect((await revenue()).revenue - before.revenue).toBe(3_500_000);
    await refund(b, total);
    const after = await revenue();
    expect(after).toMatchObject({ orders: before.orders + 1, refundedOrders: before.refundedOrders + 1, gross: before.gross + 4_000_000, revenue: before.revenue + 1_500_000 });
    expect((await buildReport(env.DB, today, today)).top.find((t) => t.sku === 'SF-1')!.quantity).toBe(1);
    // Bản in khớp với chi tiết đơn
    const print = await html(`/quan-tri/don-hang/${b}/in?mau=don`);
    expect(print).toContain('Đã hoàn tiền'); expect(print).toContain('Thực thu sau hoàn'); expect(print).toContain('Đơn này đã hoàn');
    expect(await html(`/quan-tri/don-hang/${a}/in?mau=don`)).toContain('-500.000');
  });

  it('chỉ chủ cửa hàng đánh dấu được đơn thử; đơn thử rời doanh thu, lương thưởng và trở lại khi bỏ đánh dấu', async () => {
    const before = await revenue();
    const code = await mk(); await payAll(code); await deliver(code);
    expect(await credits(code)).toBe(2_000_000);
    expect((await act(code, 'don-thu', { reason: 'Đơn kiểm tra' }, 'sales')).status).toBe(403);
    expect((await act(code, 'don-thu', { reason: '' })).status).toBe(422);
    expect((await act(code, 'don-thu', { reason: 'Đơn kiểm tra' })).status).toBe(303);
    expect((await act(code, 'don-thu', { reason: 'Bấm lại' })).status).toBe(409);
    expect((await revenue()).revenue).toBe(before.revenue);
    expect(await credits(code)).toBe(0);
    const page = await html(`/quan-tri/don-hang/${code}`);
    expect(page).toContain('Đây là đơn thử'); expect(page).toContain('Đánh dấu đơn thử: Đơn kiểm tra');
    expect(await html(`/quan-tri/don-le?q=${code}`)).toContain('Đơn thử');
    expect(await html(`/quan-tri/don-hang/${code}`, 'sales')).not.toContain('Bỏ đánh dấu đơn thử');
    expect((await act(code, 'bo-don-thu', { reason: 'Đánh dấu nhầm' })).status).toBe(303);
    expect((await revenue()).revenue).toBe(before.revenue + 2_000_000);
    expect(await credits(code)).toBe(2_000_000);
    expect(await one("SELECT COUNT(*) AS n FROM audit_logs WHERE action LIKE 'order.test_%'")).toEqual({ n: 2 });
  });

  it('công đóng gói bị trừ khi là đơn thử và được cộng lại khi bỏ', async () => {
    const code = await mk(); await payAll(code); await deliver(code);
    const work = async () => (await one<{ n: number }>("SELECT COALESCE(SUM(amount), 0) AS n FROM work_credits WHERE work = 'packing' AND order_id = (SELECT id FROM orders WHERE code = ?)", code))!.n;
    expect(await work()).toBe(1);
    await act(code, 'don-thu', { reason: 'Đơn kiểm tra' }); expect(await work()).toBe(0);
    await act(code, 'bo-don-thu', { reason: 'Nhầm đơn' }); expect(await work()).toBe(1);
  });

  it('đơn thử ghi công nợ không còn trong sổ nợ; đơn có khoản thu nợ thì không cho đánh dấu', async () => {
    expect(await outstandingFor(env.DB, 'dl@sf.vn')).toBe(700_000);
    await act('SFNO1', 'don-thu', { reason: 'Đơn kiểm tra' });
    expect(await outstandingFor(env.DB, 'dl@sf.vn')).toBe(0);
    await html('/quan-tri/don-hang/SFNO1');
    await act('SFNO1', 'bo-don-thu', { reason: 'Nhầm đơn' });
    expect((await act('SFNO1', 'thanh-toan', { requestId: crypto.randomUUID(), method: 'cash', amount: '100000', reference: '' })).status).toBe(303);
    expect((await act('SFNO1', 'don-thu', { reason: 'Đơn kiểm tra' })).status).toBe(409);
  });
});

describe('phễu bán lẻ', () => {
  it('đơn nhân viên tạo vẫn tính là đã xác nhận; đơn hoàn đủ tiền vào dòng trả hàng; khách chỉ có đơn thử không phải khách mới', async () => {
    const read = async () => { const r = await buildRetail(env.DB, 7, Date.now()); return { ...r.funnel, news: r.customers.newCustomers }; };
    const before = await read();
    const back = await mk(); const trial = await mk();
    await env.DB.prepare('UPDATE orders SET confirmed_at = NULL WHERE code IN (?, ?)').bind(back, trial).run();
    await payAll(back); await deliver(back); await env.DB.prepare('UPDATE orders SET confirmed_at = NULL WHERE code = ?').bind(back).run();
    await env.DB.prepare("INSERT INTO customers (id, phone, name, type, created_at, updated_at) SELECT 'pk-' || code, customer_phone, customer_name, 'retail', ?1, ?1 FROM orders WHERE code IN (?2, ?3) ON CONFLICT(phone) DO UPDATE SET created_at = ?1").bind(Date.now(), back, trial).run();
    const mid = await read();
    expect(mid.delivered).toBe(before.delivered + 1); expect(mid.confirmed).toBeGreaterThan(before.confirmed); expect(mid.returned).toBe(before.returned);
    await refund(back, (await one<{ total: number }>('SELECT total FROM orders WHERE code = ?', back))!.total);
    expect((await act(trial, 'don-thu', { reason: 'Đơn kiểm tra' })).status).toBe(303);
    const after = await read();
    expect(after.returned).toBe(before.returned + 1); expect(after.delivered).toBe(mid.delivered); expect(after.confirmed).toBeGreaterThanOrEqual(after.delivered);
    expect(after.created).toBe(mid.created - 1); expect(after.news).toBe(mid.news - 1);
  });
});

describe('khoá đơn hoàn tất', () => {
  it('đơn đã hoàn tất: không còn nút và máy chủ từ chối huỷ ghi nhận; hoàn tiền vẫn làm được ở mục Hoàn tiền', async () => {
    const code = await mk(); await payAll(code); await deliver(code);
    const pid = (await one<{ id: string }>("SELECT p.id FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.code = ? AND p.status = 'succeeded'", code))!.id;
    const open = await html(`/quan-tri/don-hang/${code}`);
    expect(open).toContain(`/thanh-toan/${pid}/huy`); expect(open).toContain('data-confirm-reason="Lý do huỷ ghi nhận"');
    expect((await act(code, 'hoan-tat')).status).toBe(303);
    const done = await html(`/quan-tri/don-hang/${code}`);
    expect(done).not.toContain(`/thanh-toan/${pid}/huy`); expect(done).not.toContain(`/hoan-tien/tao?don=${code}`); expect(done).toContain('đã khoá');
    const r = await act(code, `thanh-toan/${pid}/huy`, { reason: 'Ghi nhầm' });
    expect(r.status).toBe(409); expect(await r.text()).toContain('đã khoá');
    expect(await one('SELECT payment_status FROM orders WHERE code = ?', code)).toEqual({ payment_status: 'paid' });
    await html(`/quan-tri/hoan-tien/tao?don=${code}`);
  });
});

describe('danh sách: tìm, lọc, phân trang, xuất', () => {
  it('đơn lẻ: phân trang không lặp không sót; số trên tab khớp với từ khoá; xuất đúng bộ lọc', async () => {
    for (let i = 0; i < 28; i++) await mk();
    const n = (await one<{ n: number }>("SELECT COUNT(*) AS n FROM orders WHERE customer_type = 'retail'"))!.n;
    const codes = async (p: string) => [...(await html(p)).matchAll(/<td class="c-code"><a href="\/quan-tri\/don-hang\/([^"]+)"/g)].map((m) => m[1]!);
    const seen = [...await codes('/quan-tri/don-le'), ...await codes('/quan-tri/don-le?page=2')];
    expect(seen).toHaveLength(Math.min(n, 50)); expect(new Set(seen).size).toBe(seen.length); expect(seen).toHaveLength(n);
    const page = await html(`/quan-tri/don-le?q=${seen[0]}&status=completed`);
    expect(page).toContain('0 đơn khớp bộ lọc'); expect(page).toContain('Tất cả <b>1</b>');
    const print = await html(`/quan-tri/don-le/xuat?dang=in&q=${seen[0]}`);
    expect(print).toContain(seen[0]); expect(print).not.toContain(seen[1]);
    const x = await call('/quan-tri/don-le/xuat?dang=excel', { headers: { cookie: ck.chu!.cookie } });
    expect(x.headers.get('content-type')).toContain('spreadsheetml'); expect(new Uint8Array(await x.arrayBuffer()).slice(0, 2)).toEqual(new Uint8Array([0x50, 0x4b]));
    expect((await call('/quan-tri/don-le/xuat', { headers: { cookie: ck.sales!.cookie } })).status).toBe(403);
    for (const p of ['don-dai-ly', 'don-hang']) await html(`/quan-tri/${p}/xuat?dang=in`);
    expect(await one("SELECT COUNT(*) > 3 AS ok FROM audit_logs WHERE action = 'export.list'")).toEqual({ ok: 1 });
  });

  it('hoàn tiền: tab, tìm theo mã đơn và SĐT, lọc ngày, phân trang, xuất', async () => {
    const code = await mk(); const o = (await one<{ id: string; customer_phone: string }>('SELECT id, customer_phone FROM orders WHERE code = ?', code))!;
    await env.DB.batch(Array.from({ length: 33 }, (_, i) => env.DB.prepare('INSERT INTO refund_requests (id, order_id, amount, reason, created_at) VALUES (?, ?, ?, ?, ?)').bind(`rq${i}`, o.id, 1000 + i, `Lý do số ${i}.`, now - i * 86_400_000)));
    await env.DB.prepare("UPDATE refund_requests SET status = 'rejected', resolved_at = ? WHERE id = 'rq0'").bind(now).run();
    const reasons = (h: string) => new Set([...h.matchAll(/Lý do số (\d+)\./g)].map((m) => m[1]));
    const p1 = reasons(await html(`/quan-tri/hoan-tien?q=${code}`)); const p2 = reasons(await html(`/quan-tri/hoan-tien?q=${o.customer_phone}&page=2`));
    expect([p1.size, p2.size, new Set([...p1, ...p2]).size]).toEqual([30, 2, 32]);
    expect(reasons(await html('/quan-tri/hoan-tien?tab=rejected'))).toEqual(new Set(['0']));
    const d = new Date(now - 5 * 86_400_000 + 7 * 3600_000).toISOString().slice(0, 10);
    expect(reasons(await html(`/quan-tri/hoan-tien?from=${d}&to=${d}`))).toEqual(new Set(['5']));
    expect(await html('/quan-tri/hoan-tien?q=khong-co')).toContain('Không tìm thấy yêu cầu nào');
    expect(await html('/quan-tri/hoan-tien?tab=done')).toContain('Khách trả hàng');
    expect(reasons(await html(`/quan-tri/hoan-tien/xuat?dang=in&q=${code}`)).size).toBe(32);
  });

  it('đặt trước: tab lịch sử, tìm, xuất', async () => {
    await env.DB.batch([['p1', 'An', 'new'], ['p2', 'Bình', 'ordered'], ['p3', 'Chi', 'closed'], ['p4', 'Dũng', 'contacted']].map(([id, name, st]) =>
      env.DB.prepare("INSERT INTO preorder_requests (id, variant_id, product_slug, product_name, sku, unit_price, quantity, name, phone, status, created_at, updated_at) VALUES (?, 'sfv', 'may-sf', 'Máy SF', 'SF-1', 1000, 2, ?, '0900000001', ?, ?, ?)").bind(id, `Khách đặt ${name}`, st, now, now)));
    const names = async (p: string) => [...new Set([...(await html(p)).matchAll(/Khách đặt (\p{L}+)/gu)].map((m) => m[1]))].sort();
    expect(await names('/quan-tri/dat-truoc')).toEqual(['An', 'Dũng']);
    expect(await names('/quan-tri/dat-truoc?tab=ordered')).toEqual(['Bình']);
    expect(await names('/quan-tri/dat-truoc?tab=closed')).toEqual(['Chi']);
    expect(await names('/quan-tri/dat-truoc?q=SF-1')).toEqual(['An', 'Dũng']);
    expect(await names('/quan-tri/dat-truoc?q=An')).toEqual(['An']);
    expect(await names('/quan-tri/dat-truoc/xuat?dang=in&tab=ordered')).toEqual(['Bình']);
  });
});

describe('khuyến mãi và mã giảm giá', () => {
  const form = { name: 'Nháp thử', kind: 'percent', value_percent: '10', customer_type: 'retail' };
  it('mới tạo thì đang tắt, chọn Bật ngay mới chạy; không chọn sẵn phạm vi', async () => {
    expect(await html('/quan-tri/khuyen-mai/moi')).not.toMatch(/name="scope" value="all" checked/);
    expect((await post('/quan-tri/khuyen-mai', form)).status).toBe(422);
    expect((await post('/quan-tri/khuyen-mai', { ...form, scope: 'all' })).status).toBe(303);
    expect((await post('/quan-tri/khuyen-mai', { ...form, name: 'Chạy luôn', scope: 'product', product: 'sfp', active: '1' })).status).toBe(303);
    const list = await listPromotions(env.DB);
    expect(list.map((p) => [p.name, p.is_active]).sort()).toEqual([['Chạy luôn', 1], ['Nháp thử', 0]]);
    const running = list.find((p) => p.name === 'Chạy luôn')!;
    await savePromotion(env.DB, 'x', { ...form, name: 'Chạy luôn', scope: 'all' }, running.id);
    expect((await listPromotions(env.DB)).find((p) => p.id === running.id)!.is_active).toBe(1); // sửa không tự tắt
    const off = await html('/quan-tri/khuyen-mai?tt=off&q=nhap');
    expect(off).toContain('Nháp thử'); expect(off).not.toContain('Chạy luôn');
    expect(off).toMatch(/data-confirm="Xoá chương trình Nháp thử\?/);
    expect((await post(`/quan-tri/khuyen-mai/${list.find((p) => p.name === 'Nháp thử')!.id}/xoa`)).status).toBe(303);
    await post(`/quan-tri/khuyen-mai/${running.id}/tat`);
    for (const p of ['khuyen-mai', 'ma-giam-gia']) await html(`/quan-tri/${p}/xuat?dang=in`);
  });
  it('kiểm tra mã ngay cả khi đơn chưa có sản phẩm', async () => {
    await createCoupon(env.DB, 'x', { code: 'NHAP10', kind: 'percent', value: '10', min_subtotal: '500000' });
    const check = async (code: string) => (await (await post('/quan-tri/don-hang/tao/kiem-ma', { couponCode: code, loai: 'le' })).json<{ data: { ok: boolean; message: string } }>()).data;
    expect(await check('KHONGCO')).toMatchObject({ ok: false });
    expect(await check('nhap10')).toMatchObject({ ok: false }); // còn tắt
    await post(`/quan-tri/ma-giam-gia/${(await listCoupons(env.DB)).find((c) => c.code === 'NHAP10')!.id}/bat`);
    const ok = await check('nhap10'); expect(ok.ok).toBe(true); expect(ok.message).toContain('500.000');
  });
});
