import { beforeAll, describe, expect, it, vi } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createOrder, transitionOrder } from '../src/data/orders';
import { createShipment, handleGhnWebhook, markCompleted, markDelivered, markReturned, markReturning, markShipping } from '../src/data/shipments';
import { normName, type GhnConfig } from '../src/lib/ghn';

const now = Date.now();
const ghn: GhnConfig = { token: 't', shopId: '1', webhookKey: 'k' };
const staff = { type: 'staff' as const, id: 's1' };
const address = { recipientName: 'Nguyễn Văn A', phone: '0938895934', provinceCode: 'hcm' as const, ward: 'Phường 10', street: '234 Bình Thới' };
let n = 0;
const place = async (variantId: string, quantity: number, paymentMethod: 'cod' | 'bank_transfer' = 'cod') => {
  const o = await createOrder(env.DB, { items: [{ variantId, quantity }], customer: { name: 'Khách', phone: '09388959' + (10 + ++n) }, shippingAddress: address, shippingOption: { carrier: 'store' }, paymentMethod });
  const row = (await env.DB.prepare('SELECT id, status FROM orders WHERE code = ?').bind(o.code).first<{ id: string; status: never }>())!;
  await transitionOrder(env.DB, row, 'confirmed', staff);
  await transitionOrder(env.DB, { id: row.id, status: 'confirmed' }, 'packing', staff);
  return o.code;
};
const inv = (v: string) => env.DB.prepare('SELECT on_hand, reserved FROM inventory WHERE variant_id = ?').bind(v).first<{ on_hand: number; reserved: number }>();
const status = async (code: string) => (await env.DB.prepare('SELECT status FROM orders WHERE code = ?').bind(code).first<{ status: string }>())!.status;

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO categories (id, slug, name, created_at, updated_at) VALUES ('cs','khoan-s','Khoan',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO warehouses (id, code, name, is_default, created_at) VALUES ('ws','KHOS','Kho',1,?)").bind(now),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('ps1','khoan-s1','Máy S1','cs',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, allow_backorder, created_at, updated_at) VALUES ('vs1','ps1','S1',500000,0,?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, allow_backorder, created_at, updated_at) VALUES ('vs2','ps1','S2',300000,1,?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO inventory (variant_id, warehouse_id, on_hand, reserved, updated_at) VALUES ('vs1','ws',100,0,?)").bind(now),
  ]);
});

describe('trừ kho khi giao hàng', () => {
  it('bàn giao hãng: trừ tồn thực và bỏ phần đang giữ; hàng hoàn nhập lại đúng số đã trừ', async () => {
    const before = (await inv('vs1'))!;
    const code = await place('vs1', 3);
    expect(await inv('vs1')).toEqual({ on_hand: before.on_hand, reserved: before.reserved + 3 });
    await createShipment(env.DB, null, code, { carrier: 'store', trackingCode: 'TAY-' + code }, staff);
    expect(await status(code)).toBe('handed_over');
    expect(await inv('vs1')).toEqual({ on_hand: before.on_hand - 3, reserved: before.reserved });
    await markReturning(env.DB, code, staff);
    await markReturned(env.DB, code, staff);
    expect(await inv('vs1')).toEqual(before);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM stock_movements WHERE reason IN ('order_deduct','order_restock') AND ref_id = (SELECT id FROM orders WHERE code = ?)").bind(code).first()).toEqual({ n: 2 });
  });
  it('sản phẩm không theo dõi tồn kho: giao hàng không đụng tới kho', async () => {
    const code = await place('vs2', 2);
    await createShipment(env.DB, null, code, { carrier: 'store' }, staff);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM stock_movements WHERE variant_id = 'vs2'").first()).toEqual({ n: 0 });
  });
  it('2 người cùng bấm giao hàng: chỉ 1 vận đơn, chỉ trừ kho 1 lần', async () => {
    const before = (await inv('vs1'))!;
    const code = await place('vs1', 1);
    const rs = await Promise.allSettled([createShipment(env.DB, null, code, { carrier: 'store' }, staff), createShipment(env.DB, null, code, { carrier: 'store' }, staff)]);
    expect(rs.filter((r) => r.status === 'fulfilled').length).toBe(1);
    expect(await inv('vs1')).toEqual({ on_hand: before.on_hand - 1, reserved: before.reserved });
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM shipments WHERE order_id = (SELECT id FROM orders WHERE code = ?) AND status != 'cancelled'").bind(code).first()).toEqual({ n: 1 });
  });
  it('chỉ giao được khi đơn đang đóng gói', async () => {
    const o = await createOrder(env.DB, { items: [{ variantId: 'vs2', quantity: 1 }], customer: { name: 'K', phone: '0938895999' }, shippingAddress: address, shippingOption: { carrier: 'store' }, paymentMethod: 'cod' });
    await expect(createShipment(env.DB, null, o.code, { carrier: 'store' }, staff)).rejects.toMatchObject({ code: 'bad_state' });
  });
});

describe('giao hàng thành công và COD', () => {
  it('COD giao xong vẫn chưa thanh toán cho tới khi nhân viên ghi nhận tiền; hoàn tất đơn', async () => {
    const code = await place('vs2', 1);
    await createShipment(env.DB, null, code, { carrier: 'store' }, staff);
    await markShipping(env.DB, code, staff);
    await markDelivered(env.DB, code, staff);
    const o = await env.DB.prepare("SELECT status, payment_status, delivered_at, (SELECT status FROM payments WHERE order_id = orders.id) AS pay FROM orders WHERE code = ?").bind(code).first<Record<string, unknown>>();
    expect(o).toMatchObject({ status: 'delivered', payment_status: 'unpaid', pay: 'pending' });
    expect(o!.delivered_at).toBeTruthy();
    await markCompleted(env.DB, code, staff);
    expect(await status(code)).toBe('completed');
    await expect(markDelivered(env.DB, code, staff)).rejects.toMatchObject({ code: 'bad_state' });
  });
});

describe('GHN', () => {
  const mockGhn = (over: Record<string, unknown> = {}) => vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input); const body = init?.body ? JSON.parse(String(init.body)) : {};
    const ok = (data: unknown) => new Response(JSON.stringify({ code: 200, message: 'Success', data }));
    if (url.endsWith('/master-data/province')) return ok([{ ProvinceID: 202, ProvinceName: 'Hồ Chí Minh' }, { ProvinceID: 201, ProvinceName: 'Hà Nội' }]);
    if (url.endsWith('/master-data/district')) return ok([{ DistrictID: 1452, DistrictName: 'Quận 11' }, { DistrictID: 1442, DistrictName: 'Quận 1' }]);
    if (url.includes('/master-data/ward')) return ok(body.district_id === 1452 ? [{ WardCode: '21101', WardName: 'Phường 10' }] : [{ WardCode: '20101', WardName: 'Phường Bến Nghé' }]);
    if (url.endsWith('/shipping-order/create')) {
      if (over.createFails) return new Response(JSON.stringify({ code: 400, message: 'invalid', code_message_value: 'Sai địa chỉ' }), { status: 400 });
      return ok({ order_code: 'GHN' + body.client_order_code, total_fee: 32000, sent: body });
    }
    if (url.endsWith('/switch-status/cancel')) return ok([{ order_code: 'x', result: true }]);
    return new Response('{}', { status: 404 });
  });

  it('chuẩn hoá tên địa danh', () => { expect(normName('Phường 10')).toBe('10'); expect(normName('Thành phố Hồ Chí Minh')).toBe('ho chi minh'); });

  it('tự tìm quận/phường, tạo vận đơn GHN, lưu mã và phí, thu hộ đúng số tiền COD', async () => {
    const code = await place('vs2', 1);
    const spy = mockGhn();
    await createShipment(env.DB, ghn, code, { carrier: 'ghn' }, staff);
    const create = spy.mock.calls.find((c) => String(c[0]).endsWith('/shipping-order/create'))!;
    spy.mockRestore();
    const sent = JSON.parse(String(create[1]!.body));
    expect(sent).toMatchObject({ to_district_id: 1452, to_ward_code: '21101', cod_amount: 330000, client_order_code: code });
    expect(await env.DB.prepare('SELECT tracking_code, fee, cod_amount, carrier FROM shipments WHERE order_id = (SELECT id FROM orders WHERE code = ?)').bind(code).first()).toEqual({ tracking_code: 'GHN' + code, fee: 32000, cod_amount: 330000, carrier: 'ghn' });
    expect(await status(code)).toBe('handed_over');
  });
  it('GHN từ chối: đơn vẫn đang đóng gói, không có vận đơn', async () => {
    const code = await place('vs2', 1);
    const spy = mockGhn({ createFails: true });
    await expect(createShipment(env.DB, ghn, code, { carrier: 'ghn' }, staff)).rejects.toMatchObject({ code: 'carrier_error' });
    spy.mockRestore();
    expect(await status(code)).toBe('packing');
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM shipments WHERE order_id = (SELECT id FROM orders WHERE code = ?)').bind(code).first()).toEqual({ n: 0 });
  });
  it('địa chỉ không khớp: báo để nhân viên nhập mã tay, và nhập tay thì tạo được', async () => {
    const code = await place('vs2', 1);
    await env.DB.prepare("UPDATE orders SET shipping_address = json_set(shipping_address, '$.ward', 'Khu phố lạ') WHERE code = ?").bind(code).run();
    const spy = mockGhn();
    await expect(createShipment(env.DB, ghn, code, { carrier: 'ghn' }, staff)).rejects.toMatchObject({ code: 'address_unresolved' });
    await createShipment(env.DB, ghn, code, { carrier: 'ghn', ghnDistrictId: 1452, ghnWardCode: '21101' }, staff);
    spy.mockRestore();
    expect(await status(code)).toBe('handed_over');
  });
  it('webhook GHN: cập nhật theo trạng thái, bỏ qua thông báo trùng và mã lạ', async () => {
    const code = await place('vs2', 1);
    const spy = mockGhn();
    await createShipment(env.DB, ghn, code, { carrier: 'ghn' }, staff);
    spy.mockRestore();
    const track = 'GHN' + code;
    expect(await handleGhnWebhook(env.DB, { OrderCode: track, Status: 'picked', Time: '2026-12-20T08:00:00Z' })).toBe('updated');
    expect(await status(code)).toBe('shipping');
    expect(await handleGhnWebhook(env.DB, { OrderCode: track, Status: 'picked', Time: '2026-12-20T08:00:00Z' })).toBe('duplicate');
    expect(await handleGhnWebhook(env.DB, { OrderCode: track, Status: 'delivered', Time: '2026-12-20T10:00:00Z' })).toBe('updated');
    expect(await status(code)).toBe('delivered');
    expect(await handleGhnWebhook(env.DB, { OrderCode: 'KHONGCO', Status: 'delivered' })).toBe('ignored');
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM shipment_events WHERE shipment_id = (SELECT id FROM shipments WHERE tracking_code = ?)').bind(track).first()).toEqual({ n: 2 });
  });
  it('webhook GHN qua HTTP: chưa cấu hình thì 503', async () => {
    const r = await (exports as { default: Fetcher }).default.fetch('https://shop.test/api/v1/webhooks/ghn?key=x', { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } });
    expect(r.status).toBe(503);
  });
});
