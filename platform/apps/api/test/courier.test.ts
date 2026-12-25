import { env } from 'cloudflare:test';
import { beforeAll, describe, expect, it } from 'vitest';
import { changesOf } from '../src/admin/audit-format';
import { createFirstOwner } from '../src/admin/auth';
import { listAudit } from '../src/data/audit-log';
import { myDeliveries } from '../src/data/deliveries';
import { parseCourier, setCourier } from '../src/data/courier';
import { createShipment, getShipments, markDelivered, suggestDeliverTo } from '../src/data/shipments';

let ownerId = '';
const order = (id: string, ward: string) => env.DB.prepare(`INSERT INTO orders (id, code, channel, status, payment_method, subtotal, total, customer_name, customer_phone, customer_type, shipping_address, created_at, updated_at)
  VALUES (?, ?, 'web', 'packing', 'cod', 1000, 1000, 'Khách', '0900000001', 'retail', ?, ?, ?)`).bind(id, id.toUpperCase(), JSON.stringify({ street: '1 A', ward, provinceName: 'TP.HCM' }), Date.now(), Date.now()).run();

beforeAll(async () => {
  await createFirstOwner(env.DB, { email: 'chu-giao@toyoko.vn', name: 'Chủ Giao', password: 'mat-khau-dai-123' });
  ownerId = (await env.DB.prepare("SELECT id FROM staff WHERE email = 'chu-giao@toyoko.vn'").first<{ id: string }>())!.id;
  await order('cr1', 'Bình Thới'); await order('cr2', ''); await order('cr3', '');
});

describe('người giao hàng', () => {
  const actor = () => ({ type: 'staff' as const, id: ownerId });

  it('đơn tự giao phải có người giao, đơn nhận tại cửa hàng thì không', async () => {
    await expect(createShipment(env.DB, null, 'CR1', { carrier: 'store', requireCourier: true }, actor())).rejects.toMatchObject({ code: 'need_courier' });
    await createShipment(env.DB, null, 'CR2', { carrier: 'store', requireCourier: true }, actor());
    await createShipment(env.DB, null, 'CR1', { carrier: 'store', requireCourier: true, courier: await parseCourier(env.DB, { courier: ownerId }) }, actor());
    expect((await getShipments(env.DB, 'cr1'))[0]).toMatchObject({ courier_staff_id: ownerId, courier_name: 'Chủ Giao' });
  });

  it('đơn nhận tại cửa hàng đổi sang tự giao: cần địa chỉ và người giao', async () => {
    const courier = await parseCourier(env.DB, { courier: ownerId });
    const to = { provinceCode: 'hcm', ward: 'Phường 10', street: '234 Bình Thới' };
    const send = (x: object) => createShipment(env.DB, null, 'CR3', { carrier: 'store', requireCourier: true, courier, deliverTo: to, ...x }, actor());
    await expect(send({ deliverTo: { ...to, ward: '' } })).rejects.toMatchObject({ code: 'bad_address' });
    await expect(send({ courier: null })).rejects.toMatchObject({ code: 'need_courier' });
    await send({});
    const o = await env.DB.prepare("SELECT status, shipping_address FROM orders WHERE id = 'cr3'").first<{ status: string; shipping_address: string }>();
    expect(o!.status).toBe('handed_over');
    expect(JSON.parse(o!.shipping_address)).toMatchObject({ ...to, provinceName: 'TP. Hồ Chí Minh' });
    expect((await getShipments(env.DB, 'cr3'))[0]).toMatchObject({ courier_staff_id: ownerId });
    expect((await myDeliveries(env.DB, ownerId)).find((d) => d.code === 'CR3')?.address).toBe('234 Bình Thới, Phường 10, TP. Hồ Chí Minh');
  });

  it('điền sẵn địa chỉ đã đăng ký của đại lý', async () => {
    await env.DB.prepare("INSERT INTO customer_accounts (id, email, name, type, address, created_at) VALUES ('crd', 'dl-cr@test.vn', 'ĐL', 'dealer', '234 Bình Thới, Phường 10, TP.HCM', 1)").run();
    expect(await suggestDeliverTo(env.DB, { customer_type: 'dealer', customer_email: 'dl-cr@test.vn', customer_phone: '0' })).toEqual({ provinceCode: 'hcm', ward: 'Phường 10', street: '234 Bình Thới' });
  });

  it('đổi người giao có ghi nhật ký; giao xong thì khoá', async () => {
    await expect(parseCourier(env.DB, { courierType: 'ext', courierName: 'Anh Tư', courierPhone: '123' })).rejects.toMatchObject({ code: 'bad_courier' });
    await setCourier(env.DB, 'CR1', await parseCourier(env.DB, { courierType: 'ext', courierName: 'Anh Tư', courierPhone: '0909 888 777' }), ownerId);
    expect((await getShipments(env.DB, 'cr1'))[0]).toMatchObject({ courier_staff_id: null, courier_name: 'Anh Tư', courier_phone: '0909888777' });
    const { rows, names } = await listAudit(env.DB, { q: 'shipment.courier', page: 1 });
    expect(changesOf(rows[0]!, names)).toEqual([{ label: 'Người giao', before: 'Chủ Giao', after: 'Anh Tư · 0909888777' }]);
    await markDelivered(env.DB, 'CR1', actor());
    await expect(setCourier(env.DB, 'CR1', { staffId: null, name: 'Khác', phone: '0909888777' }, ownerId)).rejects.toMatchObject({ code: 'bad_state' });
  });
});
