import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { hashPassword } from '../src/lib/password';
import { buildRetail } from '../src/data/retail';
import { DAY } from '../src/lib/vn-time';

const NOW = Date.parse('2026-12-20T08:00:00Z'); // 15:00 ngày 20/12 giờ VN
const TO = Date.parse('2026-12-20T17:00:00Z'); // hết ngày 20/12 giờ VN
const FROM7 = TO - 7 * DAY; // 00:00 ngày 14/12 giờ VN
const web = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
let n = 0;
async function order(o: { type?: string; status: string; sub: number; ship?: number; at: number | null; created?: number; phone?: string; pay?: string; coupon?: string; discount?: number; province?: string; confirmed?: boolean }) {
  const id = `rt${++n}`;
  await env.DB.prepare(`INSERT INTO orders (id, code, channel, status, payment_method, subtotal, discount, total, shipping_fee, coupon_code, customer_name, customer_phone, shipping_address, customer_type, delivered_at, confirmed_at, created_at, updated_at)
    VALUES (?, ?, 'web', ?, ?, ?, ?, ?, ?, ?, 'K', ?, ?, ?, ?, ?, ?, ?)`).bind(id, id.toUpperCase(), o.status, o.pay ?? 'cod', o.sub, o.discount ?? 0, o.sub - (o.discount ?? 0) + (o.ship ?? 0), o.ship ?? 0, o.coupon ?? null, o.phone ?? '0938895981', JSON.stringify({ provinceName: o.province ?? 'TP. Hồ Chí Minh' }), o.type ?? 'retail', o.at, o.confirmed ? 1 : null, o.created ?? (o.at ?? NOW) - DAY, NOW).run();
}

beforeAll(async () => {
  await createFirstOwner(env.DB, { email: 'chu-bl@toyoko.vn', name: 'Chủ', password: 'mat-khau-dai-123' });
  await order({ status: 'delivered', sub: 1_000_000, ship: 30_000, at: NOW - 3600_000, confirmed: true, coupon: 'GIAM10', discount: 100_000, phone: '0938895981' });
  await order({ status: 'completed', sub: 500_000, at: FROM7, confirmed: true, pay: 'bank_transfer', province: 'Hà Nội', phone: '0938895981', created: FROM7 - 3600_000 }); // đúng 00:00 đầu kỳ: tính; khách có 2 đơn
  await order({ status: 'delivered', sub: 700_000, at: FROM7 - 1, confirmed: true, province: 'Hà Nội', phone: '0938895982' }); // 1ms trước kỳ 7 ngày: thuộc kỳ trước
  await order({ status: 'delivered', sub: 8_000_000, at: NOW - 3600_000, type: 'dealer', phone: '0938895983' }); // đại lý: không tính
  await order({ status: 'cancelled', sub: 300_000, at: null, created: NOW - 2 * DAY });
  await order({ status: 'returned', sub: 200_000, at: NOW - 2 * DAY, created: NOW - 3 * DAY, confirmed: true, phone: '0938895984' });
  await env.DB.prepare("INSERT INTO customers (id, phone, name, type, created_at, updated_at) VALUES ('rtc1','0938895991','Mới','retail',?,?), ('rtc2','0938895992','Cũ','retail',?,?), ('rtc3','0938895993','ĐL','dealer',?,?)").bind(NOW - DAY, NOW, NOW - 100 * DAY, NOW, NOW - DAY, NOW).run();
});

describe('dashboard bán lẻ', () => {
  it('chỉ tính khách lẻ, đúng biên đầu kỳ, kỳ trước liền kề', async () => {
    const r = await buildRetail(env.DB, 7, NOW);
    expect(r.cur).toEqual({ revenue: 1_400_000, orders: 2, avgOrder: 700_000 }); // đã trừ giảm giá, không gồm ship, đại lý, đơn hoàn
    expect(r.prev.revenue).toBe(700_000); expect(r.prev.orders).toBe(1);
    expect(r.from).toBe(FROM7); expect(r.to).toBe(TO);
    expect(r.byDay).toHaveLength(7); expect(r.byDay[6]!.day).toBe('2026-12-20'); expect(r.byDay[6]!.revenue).toBe(900_000); expect(r.byDay[0]!.day).toBe('2026-12-14'); expect(r.byDay[0]!.revenue).toBe(500_000);
  });
  it('phễu, thanh toán, tỉnh, khách, mã giảm giá, kỳ không hợp lệ về 30 ngày', async () => {
    const r = await buildRetail(env.DB, 7, NOW);
    expect(r.funnel).toMatchObject({ created: 3, confirmed: 2, delivered: 1, cancelled: 1, returned: 1, cancelRate: 33.3 }); // đơn đại lý và đơn tạo trước kỳ không tính
    expect(r.byPayment.map((p) => p.method).sort()).toEqual(['bank_transfer', 'cod']);
    expect(r.byProvince.map((p) => p.province).sort()).toEqual(['Hà Nội', 'TP. Hồ Chí Minh']);
    expect(r.customers).toEqual({ newCustomers: 1, repeat: 1, buyers: 1 });
    expect(r.coupons).toEqual([{ code: 'GIAM10', uses: 1, discount: 100_000 }]);
    expect((await buildRetail(env.DB, 999, NOW)).days).toBe(30);
  });
  it('trang Bán lẻ: cần quyền xem báo cáo', async () => {
    const h = await hashPassword('mat-khau-kho-456');
    await env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('rt-w','kho-bl@toyoko.vn','Kho',?,'role_warehouse',?,?)").bind(h, NOW, NOW).run();
    const ck = async (e: string, p: string, ip: string) => `qp_admin=${await login(env.DB, e, p, ip, 't')}`;
    const owner = await ck('chu-bl@toyoko.vn', 'mat-khau-dai-123', '4.4.4.1'); const wh = await ck('kho-bl@toyoko.vn', 'mat-khau-kho-456', '4.4.4.2');
    const html = await (await web('/quan-tri/ban-le?ngay=90', { headers: { cookie: owner } })).text();
    expect(html).toContain('<h1>Bán lẻ'); expect(html).toContain('Tỷ lệ huỷ');
    expect((await web('/quan-tri/ban-le', { headers: { cookie: wh } })).status).toBe(403);
  });
});
