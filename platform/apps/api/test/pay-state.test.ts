import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { listMyOrders } from '../src/data/customer-portal';
import { listOrders } from '../src/data/admin-orders';
import { getOrderView } from '../src/data/order-lookup';
import { payStateOf, type PayFilter } from '../src/data/pay-state';

const PHONE = '0938895911';
const order = (code: string, o: { status?: string; pay?: string; credit?: number; paid?: number } = {}) => env.DB.batch([
  env.DB.prepare(`INSERT INTO orders (id, code, channel, status, payment_method, payment_status, subtotal, total, customer_name, customer_phone, shipping_address, on_credit, created_at, updated_at)
    VALUES (?1, ?1, 'web', ?2, 'cod', ?3, 100, 100, 'Khách', '${PHONE}', '{}', ?4, 1, 1)`).bind(code, o.status ?? 'delivered', o.pay ?? 'unpaid', o.credit ?? 0),
  ...(o.paid ? [env.DB.prepare("INSERT INTO payments (id, order_id, provider, amount, status, created_at) VALUES (?1, ?1, 'cod', ?2, 'succeeded', 1)").bind(code, o.paid)] : []),
]);
const codes = async (pay: PayFilter, status?: string) => (await listOrders(env.DB, { q: 'PST', pay, status, page: 1 })).rows.map((r) => r.code).sort();

beforeAll(async () => {
  await order('PST1'); await order('PST2', { paid: 40 }); await order('PST3', { pay: 'paid', paid: 100, status: 'packing' });
  await order('PST4', { credit: 1 }); await order('PST7', { credit: 1, pay: 'paid' }); await order('PST5', { status: 'cancelled' }); await order('PST6', { pay: 'refunded', paid: 100, status: 'returned' });
});

describe('trạng thái thanh toán tách khỏi trạng thái giao hàng', () => {
  it('lọc danh sách đơn theo thanh toán, kết hợp được với giao hàng', async () => {
    expect(await codes('unpaid')).toEqual(['PST1']); // không gồm đơn đã huỷ
    expect(await codes('partial')).toEqual(['PST2']);
    expect(await codes('paid')).toEqual(['PST3', 'PST7']);
    expect(await codes('credit')).toEqual(['PST4']);
    expect(await codes('refund')).toEqual(['PST6']);
    expect(await codes('paid', 'delivered')).toEqual(['PST7']);
    expect((await listOrders(env.DB, { q: 'PST', pay: 'partial', page: 1 })).total).toBe(1);
  });
  it('khách thấy hai trạng thái riêng', async () => {
    expect(await getOrderView(env.DB, 'PST2', PHONE)).toMatchObject({ status_label: 'Đã giao', payment_label: 'Đã thu một phần' });
    expect(await getOrderView(env.DB, 'PST3', PHONE)).toMatchObject({ status_label: 'Đang đóng gói', payment_label: 'Đã thanh toán' });
  });
  it('danh sách đơn trong tài khoản có cả hai nhãn', async () => {
    await env.DB.prepare("UPDATE orders SET customer_email = 'khach@pst.test' WHERE code = 'PST4'").run();
    const [o] = (await listMyOrders(env.DB, { id: 'chua-co', email: 'khach@pst.test', name: null, type: 'retail' })).rows;
    expect(o).toMatchObject({ code: 'PST4', status_label: 'Đã giao', payment_label: 'Ghi nợ' });
    expect(o).not.toHaveProperty('paid');
  });
  it('đơn công nợ là ghi nợ cho tới khi trả đủ', () => {
    expect(payStateOf({ on_credit: 1, payment_status: 'unpaid', paid: 0 })).toBe('credit');
    expect(payStateOf({ on_credit: 1, payment_status: 'paid', paid: 0 })).toBe('paid');
  });
});
