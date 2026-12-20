import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { hashPassword } from '../src/lib/password';
import { buildDashboard, vnMonthStart } from '../src/data/dashboard';

const DAY = 86_400_000; const VN = 7 * 3_600_000;
// 15:00 giờ VN ngày 20/12/2026 (08:00 UTC)
const NOW = Date.parse('2026-12-20T08:00:00Z');
const web = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
const all = { orders: true, reports: true, inventory: true, warranty: true, refunds: true, debts: true, customers: true };
let n = 0;
async function order(status: string, subtotal: number, ship: number, deliveredAt: number | null, createdAt: number) {
  const id = `dsh${++n}`;
  await env.DB.prepare(`INSERT INTO orders (id, code, channel, status, payment_method, subtotal, total, shipping_fee, customer_name, customer_phone, shipping_address, delivered_at, created_at, updated_at)
    VALUES (?, ?, 'web', ?, 'cod', ?, ?, ?, 'Khách', '0938895970', '{}', ?, ?, ?)`).bind(id, id.toUpperCase(), status, subtotal, subtotal + ship, ship, deliveredAt, createdAt, createdAt).run();
}

beforeAll(async () => {
  await createFirstOwner(env.DB, { email: 'chu-ds@toyoko.vn', name: 'Chủ', password: 'mat-khau-dai-123' });
  const today0 = Date.parse('2026-12-19T17:00:00Z'); // 00:00 ngày 20/12 giờ VN
  await order('delivered', 1_000_000, 30_000, NOW - 3600_000, NOW - 2 * DAY);       // hôm nay
  await order('completed', 500_000, 0, today0 - 1000, NOW - 3 * DAY);               // 23:59:59 hôm qua
  await order('delivered', 2_000_000, 0, Date.parse('2026-12-05T05:00:00Z'), NOW - 20 * DAY); // tháng này
  await order('delivered', 4_000_000, 0, Date.parse('2026-11-10T05:00:00Z'), NOW - 40 * DAY); // tháng trước, trước cùng kỳ? (10/11 ≤ 20/11 → trong cùng kỳ)
  await order('delivered', 3_000_000, 0, Date.parse('2026-11-28T05:00:00Z'), NOW - 22 * DAY); // tháng trước, sau cùng kỳ
  await order('cancelled', 9_000_000, 0, null, NOW - 1 * DAY);
  await order('pending_confirm', 100_000, 0, null, NOW - 1000);
  await order('pending_confirm', 100_000, 0, null, NOW - 2000);
  await order('packing', 100_000, 0, null, NOW - 3000);
});

describe('tổng quan quản trị', () => {
  it('mốc đầu tháng theo giờ Việt Nam', () => {
    expect(vnMonthStart(Date.parse('2026-12-31T17:30:00Z'))).toBe(Date.parse('2026-12-31T17:00:00Z')); // đã sang 01/01/2027 giờ VN
    expect(vnMonthStart(NOW)).toBe(Date.parse('2026-11-30T17:00:00Z'));
    expect(vnMonthStart(NOW, -1)).toBe(Date.parse('2026-10-31T17:00:00Z'));
  });
  it('doanh thu hôm nay, hôm qua, tháng này, tháng trước và cùng kỳ', async () => {
    const d = await buildDashboard(env.DB, all, NOW);
    expect(d.sales!.today).toBe(1_000_000); expect(d.sales!.yesterday).toBe(500_000); // không gồm phí ship
    expect(d.sales!.month).toBe(3_500_000); expect(d.sales!.lastMonth).toBe(7_000_000);
    expect(d.sales!.lastMonthSamePeriod).toBe(4_000_000); // 01/11 đến cùng thời điểm 20/11 15:00
    expect(d.sales!.days).toHaveLength(14); expect(d.sales!.days[13]!.day).toBe('2026-12-20'); expect(d.sales!.days[13]!.revenue).toBe(1_000_000);
    expect(d.sales!.days[12]!.revenue).toBe(500_000);
    expect(Array.isArray(d.sales!.top)).toBe(true);
  });
  it('việc cần xử lý và đơn mới đếm đúng, chỉ gồm khối được phép xem', async () => {
    const d = await buildDashboard(env.DB, all, NOW);
    expect(d.todo!.pendingConfirm).toBe(2); expect(d.todo!.packing).toBe(1);
    expect(d.orders!.latest.length).toBeGreaterThan(0); expect(d.orders!.latest.length).toBeLessThanOrEqual(8);
    const limited = await buildDashboard(env.DB, { ...all, reports: false, debts: false, customers: false, orders: false }, NOW);
    expect(limited.sales).toBeUndefined(); expect(limited.debts).toBeUndefined(); expect(limited.dealers).toBeUndefined(); expect(limited.orders).toBeUndefined();
    expect(limited.todo!.pendingConfirm).toBe(0);
  });
  it('trang Tổng quan: là trang chủ quản trị, hiển thị theo quyền', async () => {
    const h = await hashPassword('mat-khau-kho-456');
    await env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('ds-w','kho-ds@toyoko.vn','Kho',?,'role_warehouse',?,?)").bind(h, NOW, NOW).run();
    const ck = async (e: string, p: string, ip: string) => `qp_admin=${await login(env.DB, e, p, ip, 't')}`;
    const owner = await ck('chu-ds@toyoko.vn', 'mat-khau-dai-123', '5.5.5.1'); const wh = await ck('kho-ds@toyoko.vn', 'mat-khau-kho-456', '5.5.5.2');
    expect((await web('/quan-tri', { headers: { cookie: owner } })).headers.get('location')).toBe('/quan-tri/tong-quan');
    const html = await (await web('/quan-tri/tong-quan', { headers: { cookie: owner } })).text();
    expect(html).toContain('Doanh thu hôm nay'); expect(html).toContain('Việc cần xử lý'); expect(html).toContain('Công nợ phải thu');
    const wHtml = await (await web('/quan-tri/tong-quan', { headers: { cookie: wh } })).text();
    expect(wHtml).not.toContain('Doanh thu hôm nay'); expect(wHtml).not.toContain('Công nợ phải thu');
    expect((await web('/quan-tri/tong-quan')).status).toBe(302); // chưa đăng nhập
  });
});
