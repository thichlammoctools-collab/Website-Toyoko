import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { hashPassword } from '../src/lib/password';
import { createOrder } from '../src/data/orders';
import { buildReport, reportRange } from '../src/data/reports';
import { buildDashboard } from '../src/data/dashboard';
import { bucketize, niceTop } from '../src/admin/report-views';
import { buildReportDoc, REPORT_TYPES } from '../src/data/report-export';
import { buildXlsx, sumOf } from '../src/lib/xlsx';

const now = Date.now();
const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
const addr = { recipientName: 'A', phone: '0938895934', provinceCode: 'hcm' as const, ward: 'P10', street: '1 Bình Thới' };
let ownerCk = ''; let whCk = '';
const sess = async (e: string, p: string, ip: string) => `qp_admin=${await login(env.DB, e, p, ip, 't')}`;

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO categories (id, slug, name, created_at, updated_at) VALUES ('ch','khoan-h','K',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO warehouses (id, code, name, is_default, created_at) VALUES ('wh1','KHOH','Kho',1,?)").bind(now),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('ph1','khoan-h1','Máy khoan H1','ch',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, allow_backorder, created_at, updated_at) VALUES ('vh1','ph1','H1',500000,1,?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO inventory (variant_id, warehouse_id, on_hand, reserved, updated_at) VALUES ('vh1','wh1',2,0,?)").bind(now),
  ]);
  await createFirstOwner(env.DB, { email: 'chu@toyoko.vn', name: 'Chủ', password: 'mat-khau-dai-123' });
  await env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('h1','kho@toyoko.vn','Kho',?,'role_warehouse',?,?)").bind(await hashPassword('mat-khau-kho-456'), now, now).run();
  ownerCk = await sess('chu@toyoko.vn', 'mat-khau-dai-123', '8.8.8.1');
  whCk = await sess('kho@toyoko.vn', 'mat-khau-kho-456', '8.8.8.2');
});

describe('báo cáo', () => {
  it('chỉ tính đơn đã giao; có top sản phẩm, theo ngày và cảnh báo sắp hết hàng', async () => {
    const mk = (n: number) => createOrder(env.DB, { items: [{ variantId: 'vh1', quantity: 1 }], customer: { name: 'K', phone: '09388959' + (40 + n) }, shippingAddress: addr, shippingOption: { carrier: 'store' }, paymentMethod: 'cod' });
    const a = await mk(1); const b = await mk(2);
    await env.DB.prepare("UPDATE orders SET status = 'delivered', delivered_at = ? WHERE code = ?").bind(now, a.code).run();
    const before = await buildReport(env.DB);
    expect(before.totals.orders).toBeGreaterThanOrEqual(1);
    expect(before.top.find((t) => t.sku === 'H1')?.quantity).toBeGreaterThanOrEqual(1);
    expect(before.byDay.at(-1)!.revenue).toBeGreaterThan(0);
    expect(before.lowStock.some((l) => l.sku === 'H1')).toBe(true);
    await env.DB.prepare("UPDATE orders SET status = 'delivered', delivered_at = ? WHERE code = ?").bind(now, b.code).run();
    expect((await buildReport(env.DB)).totals.orders).toBe(before.totals.orders + 1);
  });
  it('ngày sai thì dùng mặc định; trang chỉ cho người có quyền xem báo cáo', async () => {
    expect((await buildReport(env.DB, 'abc', 'xyz')).byDay.length).toBeGreaterThanOrEqual(0);
    const html = await (await call('/quan-tri/bao-cao', { headers: { cookie: ownerCk } })).text();
    expect(html).toContain('Báo cáo bán hàng');
    expect(html).toContain('Máy khoan H1');
    expect((await call('/quan-tri/bao-cao', { headers: { cookie: whCk } })).status).toBe(403);
  });

  // Các đơn mẫu đặt ở tháng 3/2024 để không lẫn với đơn của ca kiểm thử khác.
  const vn = (iso: string) => Date.parse(`${iso}+07:00`);
  const order = (id: string, o: { status?: string; at: string; sub: number; discount?: number; ship?: number; pay?: string; type?: string; sku?: string; name?: string; qty?: number }) => {
    const at = vn(o.at); const total = o.sub - (o.discount ?? 0) + (o.ship ?? 0); const st = o.status ?? 'delivered';
    return env.DB.batch([
      env.DB.prepare(`INSERT INTO orders (id, code, channel, status, payment_method, subtotal, discount, shipping_fee, total, customer_name, customer_phone, shipping_address, customer_type, delivered_at, cancelled_at, created_at, updated_at)
        VALUES (?, ?, 'web', ?, ?, ?, ?, ?, ?, 'K', '0900000000', '{}', ?, ?, ?, ?, ?)`).bind(id, id, st, o.pay ?? 'cod', o.sub, o.discount ?? 0, o.ship ?? 0, total, o.type ?? 'retail', st === 'cancelled' ? null : at, st === 'cancelled' ? at : null, at, at),
      env.DB.prepare('INSERT INTO order_items (id, order_id, sku, name, unit_price, quantity) VALUES (?, ?, ?, ?, ?, ?)').bind(`i-${id}`, id, o.sku ?? 'RA', o.name ?? 'Máy A', o.sub / (o.qty ?? 1), o.qty ?? 1),
    ]);
  };

  it('số liệu khớp từng đồng với đơn mẫu: phí ship, giảm giá, ranh giới ngày, kỳ trước, hoàn tiền', async () => {
    await order('R1', { at: '2024-03-10T00:00:00', sub: 1_000_000, discount: 100_000, ship: 30_000 });
    await order('R2', { at: '2024-03-12T23:59:59', sub: 600_000, ship: 20_000, qty: 2, name: 'Máy A tên mới', pay: 'bank_transfer', type: 'dealer', status: 'completed' });
    await order('R3', { at: '2024-03-13T00:00:00', sub: 9_000_000 }); // sang ngày sau, ngoài kỳ
    await order('R4', { at: '2024-03-09T23:59:59', sub: 500_000, ship: 10_000 }); // kỳ trước
    await order('R5', { at: '2024-03-11T10:00:00', sub: 7_000_000, status: 'cancelled' });
    await order('R6', { at: '2024-03-11T10:00:00', sub: 8_000_000, status: 'returned' });
    await env.DB.batch(['R1', 'R6'].map((id) => env.DB.prepare("INSERT INTO refunds (id, order_id, amount, method, created_at) VALUES (?, ?, 50000, 'cash', ?)").bind(`f-${id}`, id, vn('2024-03-11T12:00:00'))));
    const r = await buildReport(env.DB, '2024-03-10', '2024-03-12');
    expect(r.totals).toEqual({ orders: 2, revenue: 1_450_000, gross: 1_500_000, refundedOrders: 0, avgOrder: 725_000, subtotal: 1_600_000, discount: 100_000, shipping: 50_000, collected: 1_550_000, cancelled: 1, refunded: 50_000 });
    expect(r.prev).toMatchObject({ orders: 1, revenue: 500_000 });
    expect([r.prevFrom, r.prevTo]).toEqual(['2024-03-07', '2024-03-09']);
    expect(r.byDay).toEqual([{ day: '2024-03-10', orders: 1, revenue: 850_000 }, { day: '2024-03-11', orders: 0, revenue: 0 }, { day: '2024-03-12', orders: 1, revenue: 600_000 }]);
    expect(r.top).toEqual([{ sku: 'RA', name: 'Máy A tên mới', quantity: 3, revenue: 1_600_000 }]);
    for (const g of [r.byDay, r.byPayment, r.byType]) expect((g as { revenue: number }[]).reduce((s, x) => s + x.revenue, 0)).toBe(r.totals.revenue);
  });

  it('doanh thu hôm nay bằng số ở trang Tổng quan', async () => {
    await env.DB.prepare("UPDATE orders SET shipping_fee = 25000, total = total + 25000 WHERE status = 'delivered' AND delivered_at = ?").bind(now).run();
    const day = new Date(now + 7 * 3600_000).toISOString().slice(0, 10);
    const d = await buildDashboard(env.DB, { orders: false, reports: true, inventory: false, warranty: false, refunds: false, debts: false, customers: false }, now);
    const r = await buildReport(env.DB, day, day, now);
    expect(r.totals.revenue).toBeGreaterThan(0);
    expect(r.totals.revenue).toBe(d.sales!.today);
  });

  it('khoảng ngày chọn sai được chỉnh lại và báo rõ', async () => {
    const at = vn('2024-05-20T00:30:00');
    const range = (a?: string, b?: string) => { const x = reportRange(a, b, at); return [new Date(x.from + 7 * 3600_000).toISOString().slice(0, 10), new Date(x.to + 7 * 3600_000).toISOString().slice(0, 10), x.notice != null]; };
    expect(range()).toEqual(['2024-04-21', '2024-05-20', false]);
    expect(range('2024-05-10', '2024-05-01')).toEqual(['2024-05-01', '2024-05-10', true]);
    expect(range('2024-05-10', '2024-06-30')).toEqual(['2024-05-10', '2024-05-20', true]);
    expect(range('2022-01-01', '2024-05-20')).toEqual(['2023-05-21', '2024-05-20', true]);
    expect(range('2024-02-31', '2024-05-20')).toEqual(['2024-04-21', '2024-05-20', false]);
  });

  it('gộp tuần và tháng không làm mất tiền; đỉnh trục luôn đủ cao', () => {
    const days = (n: number) => Array.from({ length: n }, (_, i) => ({ day: new Date(Date.UTC(2024, 0, 3 + i)).toISOString().slice(0, 10), orders: 1, revenue: 10 }));
    for (const [n, unit] of [[31, 'ngày'], [90, 'tuần'], [366, 'tháng']] as const) {
      const b = bucketize(days(n));
      expect(b.unit).toBe(unit);
      expect(b.rows.reduce((s, x) => s + x.revenue, 0)).toBe(n * 10);
    }
    for (const v of [1, 999, 1_500_000, 7_100_000, 10_000_000, 95_000_000]) { expect(niceTop(v)).toBeGreaterThanOrEqual(v); expect(niceTop(v)).toBeLessThan(v * 2.01); }
  });

  it('trang báo cáo trống có hướng dẫn thay vì bảng rỗng', async () => {
    const html = await (await call('/quan-tri/bao-cao?from=2023-01-01&to=2023-01-02', { headers: { cookie: ownerCk } })).text();
    expect(html).toContain('Chưa có đơn nào giao trong khoảng này');
    expect(html).not.toContain('Bán chạy nhất');
  });

  const doc = (type: (typeof REPORT_TYPES)[number]['key']) => buildReportDoc(env.DB, type, '2024-03-10', '2024-03-12');
  const sum = async (type: Parameters<typeof doc>[0], label: string) => { const t = (await doc(type)).sheets[0]!.tables[0]!; return sumOf(t, t.cols.findIndex((c) => c.label === label)); };

  it('các file xuất ra cộng khớp với số trên trang báo cáo', async () => {
    const r = await buildReport(env.DB, '2024-03-10', '2024-03-12');
    expect(r.totals.orders).toBe(2);
    for (const type of ['theo-ngay', 'khach-hang'] as const) expect(await sum(type, 'Doanh thu')).toBe(r.totals.revenue);
    expect(await sum('don-hang', 'Doanh thu gộp')).toBe(r.totals.gross);
    expect(await sum('don-hang', 'Đã hoàn')).toBe(r.totals.refunded);
    expect(await sum('don-hang', 'Doanh thu thuần')).toBe(r.totals.revenue);
    for (const type of ['theo-ngay', 'khach-hang'] as const) expect(await sum(type, 'Số đơn')).toBe(r.totals.orders);
    expect(await sum('don-hang', 'Giảm giá')).toBe(r.totals.discount);
    expect(await sum('don-hang', 'Khách trả')).toBe(r.totals.collected);
    expect(await sum('san-pham', 'Tiền hàng')).toBe(r.totals.subtotal);
    // Gồm cả tiền hoàn của đơn trả hàng R6, trang báo cáo thì chỉ tính đơn đã giao.
    expect(await sum('hoan-tien', 'Số tiền')).toBe(100_000);
  });

  it('tải được Excel và mở được bản in cho đủ mọi loại, có ghi nhật ký', async () => {
    for (const t of REPORT_TYPES) {
      const url = `/quan-tri/bao-cao/xuat?loai=${t.key}&from=2024-03-10&to=2024-03-12`;
      const x = await call(`${url}&dang=excel`, { headers: { cookie: ownerCk } });
      expect(x.status).toBe(200);
      expect(x.headers.get('content-disposition')).toMatch(/filename="bao-cao-[a-z0-9-]+\.xlsx"/);
      expect([...new Uint8Array(await x.arrayBuffer()).slice(0, 4)]).toEqual([0x50, 0x4b, 3, 4]);
      const p = await call(`${url}&dang=in`, { headers: { cookie: ownerCk } });
      expect(p.status).toBe(200);
      expect(await p.text()).toContain('data-print');
    }
    const logs = await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'export.report'").first<{ n: number }>();
    expect(logs!.n).toBe(REPORT_TYPES.length * 2);
  });

  it('chỉ thấy và chỉ xuất được loại báo cáo trong quyền của mình', async () => {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO roles (id, name, permissions) VALUES ('r-bc', 'Chỉ xem báo cáo', '[\"reports.read\",\"reports.export\"]')"),
      env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('h2','bc@toyoko.vn','BC',?,'r-bc',?,?)").bind(await hashPassword('mat-khau-bc-789'), now, now),
    ]);
    const cookie = await sess('bc@toyoko.vn', 'mat-khau-bc-789', '8.8.8.3');
    const html = await (await call('/quan-tri/bao-cao', { headers: { cookie } })).text();
    expect(html).toContain('value="tong-hop"');
    for (const k of ['don-hang', 'khach-hang', 'hoan-tien', 'cong-no', 'ton-kho']) {
      expect(html).not.toContain(`value="${k}"`);
      expect((await call(`/quan-tri/bao-cao/xuat?loai=${k}&dang=excel`, { headers: { cookie } })).status).toBe(403);
    }
    expect((await call('/quan-tri/bao-cao/xuat?loai=tong-hop&dang=excel', { headers: { cookie } })).status).toBe(200);
    expect((await call('/quan-tri/bao-cao/xuat?loai=tong-hop', { headers: { cookie: whCk } })).status).toBe(403);
    expect((await call('/quan-tri/bao-cao/xuat?loai=khong-co', { headers: { cookie: ownerCk } })).status).toBe(422);
  });

  it('ô chữ trong Excel không thành công thức và không làm hỏng file', async () => {
    const f = await buildXlsx([{ name: 'A', tables: [{ cols: [{ label: 'Tên', kind: 'text' }, { label: 'Tiền', kind: 'num', sum: true }], rows: [['=1+1 <b>&\u0001', 5], ['x', 7]] }] }], ['Thử']);
    // Giải nén trang tính đầu tiên: phần tử thứ sáu trong file zip.
    const v = new DataView(f.buffer); let at = 0; let xml = '';
    while (v.getUint32(at, true) === 0x04034b50) {
      const size = v.getUint32(at + 18, true); const nameLen = v.getUint16(at + 26, true); const name = new TextDecoder().decode(f.slice(at + 30, at + 30 + nameLen)); const start = at + 30 + nameLen;
      if (name.endsWith('sheet1.xml')) xml = await new Response(new Response(f.slice(start, start + size)).body!.pipeThrough(new DecompressionStream('deflate-raw'))).text();
      at = start + size;
    }
    expect(xml).toContain('t="inlineStr"><is><t xml:space="preserve">=1+1 &lt;b&gt;&amp;</t>');
    expect(xml).toMatch(/<f>SUM\(B4:B5\)<\/f><v>12<\/v>/);
  });
});
