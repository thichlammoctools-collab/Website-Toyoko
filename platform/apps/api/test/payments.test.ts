import { beforeAll, describe, expect, it, vi } from 'vitest';
import { env } from 'cloudflare:workers';
import { createOrder, transitionOrder } from '../src/data/orders';
import { completeRefund, handlePayosWebhook } from '../src/data/payments';
import { hmacHex, signString, type PayosConfig } from '../src/lib/payos';

const cfg: PayosConfig = { clientId: 'cid', apiKey: 'key', checksumKey: 'checksum-secret' };
const now = Date.now();
const address = { recipientName: 'Nguyễn Văn A', phone: '0938895934', provinceCode: 'hcm' as const, ward: 'Phường 10', street: '234 Bình Thới' };
const input = (n: number, over: Record<string, unknown> = {}) => ({
  items: [{ variantId: 'vp1', quantity: 1 }], customer: { name: 'Khách', phone: '09388959' + (10 + n) },
  shippingAddress: address, shippingOption: { carrier: 'store' as const }, paymentMethod: 'payos' as const, ...over,
});
const gw = { payos: cfg, origin: 'https://shop.test' };

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO categories (id, slug, name, created_at, updated_at) VALUES ('cp','khoan-p','Khoan',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO warehouses (id, code, name, is_default, created_at) VALUES ('wp','KHOP','Kho',1,?)").bind(now),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('pp1','khoan-p1','Máy P','cp',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, allow_backorder, created_at, updated_at) VALUES ('vp1','pp1','P1',1000000,0,?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO inventory (variant_id, warehouse_id, on_hand, reserved, updated_at) VALUES ('vp1','wp',50,0,?)").bind(now),
  ]);
});

const mockPayos = (ok = true) => vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
  new Response(JSON.stringify(ok ? { code: '00', desc: 'success', data: { checkoutUrl: 'https://pay.payos.vn/web/abc', qrCode: 'QR', paymentLinkId: 'abc' } } : { code: '231', desc: 'lỗi' }), { status: ok ? 200 : 400 }));

async function signed(data: Record<string, unknown>, key = cfg.checksumKey) {
  return { code: '00', success: true, data, signature: await hmacHex(key, signString(data)) };
}
async function newPayosOrder(n: number) {
  const spy = mockPayos();
  const o = await createOrder(env.DB, input(n), 'web', now, gw);
  spy.mockRestore();
  const p = (await env.DB.prepare('SELECT id, provider_ref, amount FROM payments WHERE order_id = (SELECT id FROM orders WHERE code = ?)').bind(o.code).first<{ id: string; provider_ref: string; amount: number }>())!;
  return { o, p };
}
const hook = (p: { provider_ref: string; amount: number }, over: Record<string, unknown> = {}) =>
  ({ orderCode: Number(p.provider_ref), amount: p.amount, reference: 'REF' + p.provider_ref, paymentLinkId: 'abc', code: '00', desc: 'success', ...over });

describe('PayOS: tạo link thanh toán', () => {
  it('tạo đơn chờ thanh toán kèm link; lưu mã giao dịch', async () => {
    const { o, p } = await newPayosOrder(1);
    expect(o.status).toBe('pending_payment');
    expect(o.checkoutUrl).toBe('https://pay.payos.vn/web/abc');
    expect(Number(p.provider_ref)).toBeGreaterThan(1e12);
  });
  it('cổng lỗi: đơn bị huỷ và trả hàng giữ, khách nhận thông báo lỗi', async () => {
    const before = (await env.DB.prepare("SELECT reserved FROM inventory WHERE variant_id = 'vp1'").first<{ reserved: number }>())!.reserved;
    const spy = mockPayos(false);
    await expect(createOrder(env.DB, input(2), 'web', now, gw)).rejects.toMatchObject({ code: 'payment_gateway_error' });
    spy.mockRestore();
    expect((await env.DB.prepare("SELECT reserved FROM inventory WHERE variant_id = 'vp1'").first<{ reserved: number }>())!.reserved).toBe(before);
  });
  it('không cấu hình PayOS thì từ chối', async () => {
    await expect(createOrder(env.DB, input(3), 'web', now)).rejects.toMatchObject({ code: 'payment_method_unavailable' });
  });
});

describe('PayOS: webhook nhận tiền', () => {
  it('chữ ký sai bị từ chối, không đổi gì', async () => {
    const { o, p } = await newPayosOrder(4);
    await expect(handlePayosWebhook(env.DB, cfg, await signed(hook(p), 'khoa-gia'), now)).rejects.toMatchObject({ status: 401 });
    expect(await env.DB.prepare('SELECT status, payment_status FROM orders WHERE code = ?').bind(o.code).first()).toEqual({ status: 'pending_payment', payment_status: 'unpaid' });
  });
  it('tiền về đúng: đơn sang chờ xác nhận; gửi lại cùng giao dịch chỉ xử lý một lần', async () => {
    const { o, p } = await newPayosOrder(5);
    const body = await signed(hook(p));
    expect(await handlePayosWebhook(env.DB, cfg, body, now)).toBe('paid');
    expect(await handlePayosWebhook(env.DB, cfg, body, now)).toBe('duplicate');
    expect(await env.DB.prepare('SELECT status, payment_status FROM orders WHERE code = ?').bind(o.code).first()).toEqual({ status: 'pending_confirm', payment_status: 'paid' });
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM refund_requests WHERE order_id = (SELECT id FROM orders WHERE code = ?)').bind(o.code).first()).toEqual({ n: 0 });
  });
  it('2 thông báo song song cùng giao dịch: chỉ 1 lần tính tiền', async () => {
    const { o, p } = await newPayosOrder(6);
    const body = await signed(hook(p));
    const rs = await Promise.all([handlePayosWebhook(env.DB, cfg, body, now), handlePayosWebhook(env.DB, cfg, body, now)]);
    expect(rs.sort()).toEqual(['duplicate', 'paid']);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM order_events WHERE order_id = (SELECT id FROM orders WHERE code = ?) AND to_status = 'pending_confirm'").bind(o.code).first()).toEqual({ n: 1 });
  });
  it('tiền về sau khi đơn đã huỷ: tạo yêu cầu hoàn tiền, hoàn một lần duy nhất', async () => {
    const { o, p } = await newPayosOrder(7);
    const order = (await env.DB.prepare('SELECT id, status FROM orders WHERE code = ?').bind(o.code).first<{ id: string; status: never }>())!;
    await transitionOrder(env.DB, order, 'cancelled', { type: 'system' }, 'Quá hạn', now);
    expect(await handlePayosWebhook(env.DB, cfg, await signed(hook(p)), now)).toBe('refund_requested');
    const rr = (await env.DB.prepare("SELECT id, amount, status FROM refund_requests WHERE order_id = ?").bind(order.id).first<{ id: string; amount: number; status: string }>())!;
    expect(rr).toMatchObject({ amount: p.amount, status: 'pending' });
    await completeRefund(env.DB, rr.id, { method: 'bank_transfer', note: 'CK lại cho khách' }, now);
    await expect(completeRefund(env.DB, rr.id, { method: 'bank_transfer' }, now)).rejects.toMatchObject({ code: 'refund_not_pending' });
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM refunds WHERE order_id = ?').bind(order.id).first()).toEqual({ n: 1 });
    expect(await env.DB.prepare('SELECT payment_status FROM orders WHERE id = ?').bind(order.id).first()).toEqual({ payment_status: 'refunded' });
  });
  it('sai số tiền: không xác nhận đơn, tạo yêu cầu hoàn đúng số tiền đã nhận', async () => {
    const { o, p } = await newPayosOrder(8);
    expect(await handlePayosWebhook(env.DB, cfg, await signed(hook(p, { amount: p.amount - 1000 })), now)).toBe('refund_requested');
    expect(await env.DB.prepare('SELECT status, payment_status FROM orders WHERE code = ?').bind(o.code).first()).toEqual({ status: 'pending_payment', payment_status: 'unpaid' });
    expect(await env.DB.prepare("SELECT amount FROM refund_requests WHERE order_id = (SELECT id FROM orders WHERE code = ?)").bind(o.code).first()).toEqual({ amount: p.amount - 1000 });
  });
  it('huỷ đơn đã thanh toán (nhân viên) tự tạo yêu cầu hoàn tiền', async () => {
    const { o, p } = await newPayosOrder(9);
    await handlePayosWebhook(env.DB, cfg, await signed(hook(p)), now);
    const order = (await env.DB.prepare('SELECT id, status FROM orders WHERE code = ?').bind(o.code).first<{ id: string; status: never }>())!;
    await transitionOrder(env.DB, order, 'cancelled', { type: 'staff', id: 's1' }, 'Hết hàng', now);
    expect(await env.DB.prepare("SELECT amount, status FROM refund_requests WHERE order_id = ?").bind(order.id).first()).toEqual({ amount: p.amount, status: 'pending' });
  });
  it('giao dịch không thuộc hệ thống (PayOS gửi thử): trả OK, không làm gì', async () => {
    expect(await handlePayosWebhook(env.DB, cfg, await signed({ orderCode: 123, amount: 3000, reference: 'TEST', paymentLinkId: 'x', code: '00', desc: 'success' }), now)).toBe('ignored');
  });
});
