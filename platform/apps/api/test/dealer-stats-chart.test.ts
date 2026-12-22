import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import { chartRange, dealerCharts } from '../src/data/dealer-stats';

const NOW = Date.UTC(2026, 11, 22, 5);

describe('biểu đồ đại lý', () => {
  it('chọn kỳ 3, 6, 12 tháng và khoảng tuỳ chọn', () => {
    expect(chartRange({}, NOW).months).toHaveLength(12);
    expect(chartRange({ ky: '3' }, NOW).months).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(chartRange({ ky: '7' }, NOW).preset).toBe(12);
    const c = chartRange({ tu: '2026-02', den: '2025-11' }, NOW);
    expect([c.preset, c.months[0], c.months.at(-1)]).toEqual([null, '2025-11', '2026-02']);
    expect(chartRange({ tu: '2001-01', den: '2030-01' }, NOW).months).toHaveLength(36);
    expect(c.from).toBe(Date.UTC(2025, 10, 1) - 7 * 3_600_000);
  });

  it('cộng doanh số theo tháng (không ship) và xếp sản phẩm theo tiền hoặc số lượng', async () => {
    const at = (m: number) => Date.UTC(2026, m - 1, 5);
    const order = (id: string, status: string, total: number, ship: number, when: number) => env.DB.prepare(`INSERT INTO orders (id, code, channel, status, payment_method, subtotal, total, shipping_fee, customer_name, customer_phone, customer_email, customer_type, shipping_address, delivered_at, created_at, updated_at) VALUES (?, ?, 'web', ?, 'cod', ?, ?, ?, 'ĐL', '0900000000', 'bieu-do@test.vn', 'dealer', '{}', ?, ?, ?)`).bind(id, id.toUpperCase(), status, total, total, ship, when, when, when);
    const item = (id: string, o: string, sku: string, price: number, qty: number) => env.DB.prepare('INSERT INTO order_items (id, order_id, sku, name, unit_price, quantity) VALUES (?, ?, ?, ?, ?, ?)').bind(id, o, sku, `Máy ${sku}`, price, qty);
    await env.DB.batch([
      order('bd1', 'delivered', 1_030_000, 30_000, at(11)), order('bd2', 'completed', 500_000, 0, at(12)), order('bd3', 'cancelled', 9_000_000, 0, at(12)),
      item('bi1', 'bd1', 'DAT', 900_000, 1), item('bi2', 'bd1', 'RE', 10_000, 10), item('bi3', 'bd2', 'RE', 10_000, 50), item('bi4', 'bd3', 'HUY', 9_000_000, 1),
    ]);
    const range = chartRange({ ky: '3' }, NOW);
    const money = await dealerCharts(env.DB, 'bieu-do@test.vn', range);
    expect(money.months.map((m) => m.sales)).toEqual([0, 1_000_000, 500_000]);
    expect([money.sales, money.orders]).toEqual([1_500_000, 2]);
    expect(money.top.map((p) => p.sku)).toEqual(['DAT', 'RE']);
    expect((await dealerCharts(env.DB, 'bieu-do@test.vn', range, 'so-luong')).top[0]).toMatchObject({ sku: 'RE', quantity: 60, amount: 600_000 });
  });
});
