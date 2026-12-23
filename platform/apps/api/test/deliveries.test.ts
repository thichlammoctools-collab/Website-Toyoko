import { env, exports } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { createFirstOwner, login } from '../src/admin/auth';
import { createStaff } from '../src/data/admin-staff';
import { setCourier } from '../src/data/courier';
import { myDeliveries } from '../src/data/deliveries';
import { createShipment } from '../src/data/shipments';

const PW = 'mat-khau-dai-123'; const now = Date.now();
const app = (exports as { default: Fetcher }).default;
const id: Record<string, string> = {}; const ck: Record<string, string> = {};
const get = (path: string, who: string) => app.fetch(`https://shop.test/quan-tri${path}`, { redirect: 'manual', headers: { cookie: ck[who]! } });
const page = async (path: string, who: string) => (await get(path, who)).text();
const post = async (path: string, who: string, fields: Record<string, string> = {}) => {
  const csrf = /name="_csrf" value="([^"]+)"/.exec(await page('/tong-quan', who))![1]!;
  return app.fetch(`https://shop.test/quan-tri${path}`, { method: 'POST', redirect: 'manual', headers: { cookie: ck[who]!, origin: 'https://shop.test', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: csrf, ...fields }).toString() });
};
const status = async (code: string) => (await env.DB.prepare('SELECT status FROM orders WHERE code = ?').bind(code).first<{ status: string }>())!.status;
/** Đơn 500.000đ đã đóng gói, bàn giao cho `to`. */
const handOver = async (code: string, to: string, credit = 0) => {
  await env.DB.prepare(`INSERT INTO orders (id, code, channel, status, payment_method, subtotal, total, customer_name, customer_phone, customer_type, on_credit, shipping_address, created_at, updated_at)
    VALUES (?1, ?1, 'web', 'packing', 'cod', 500000, 500000, 'Người đặt', '0900000001', 'retail', ?2, ?3, ?4, ?4)`).bind(code, credit, JSON.stringify({ recipientName: `Nhận ${code}`, phone: '0938895970', street: '1 Lê Lợi', ward: 'Bến Thành', provinceName: 'TP.HCM' }), now).run();
  await createShipment(env.DB, null, code, { carrier: 'store', courier: { staffId: id[to]!, name: to, phone: null }, requireCourier: true }, { type: 'staff', id: id.chu! });
};

beforeAll(async () => {
  await createFirstOwner(env.DB, { email: 'chu@dl.vn', name: 'Chủ', password: PW });
  id.chu = (await env.DB.prepare("SELECT id FROM staff WHERE email = 'chu@dl.vn'").first<{ id: string }>())!.id;
  for (const [k, role] of [['tu', 'role_delivery'], ['nam', 'role_delivery'], ['kho', 'role_warehouse']] as const) id[k] = await createStaff(env.DB, 'x', { email: `${k}@dl.vn`, name: `Anh ${k}`, password: PW, roleId: role });
  for (const k of ['tu', 'nam', 'kho']) ck[k] = `qp_admin=${await login(env.DB, `${k}@dl.vn`, PW, '6.6.6.6', 't')}`;
  await handOver('GIAO001', 'tu'); await handOver('GIAO002', 'tu', 1); await handOver('GIAO003', 'nam');
});

describe('vai trò giao hàng', () => {
  it('chỉ thấy đơn của mình, đúng tiền cần thu, không vào được trang đơn', async () => {
    const html = await page('/don-toi-giao', 'tu');
    expect(html).toContain('Nhận GIAO001'); expect(html).toContain('GIAO002'); expect(html).not.toContain('GIAO003');
    expect(html).toContain('Thu của khách 500.000'); expect(html).toContain('Không phải thu tiền'); // đơn công nợ
    for (const p of ['/don-hang', '/don-le', '/dat-truoc', '/ton-kho', '/khach-hang', '/cong-no', '/don-hang/GIAO001/in']) expect(`${p} ${(await get(p, 'tu')).status}`).toBe(`${p} 403`);
    expect((await get('/don-toi-giao', 'kho')).status).toBe(403);
    const home = await page('/tong-quan', 'tu');
    expect(home).toContain('Đơn tôi cần giao'); expect(home).not.toContain('Chờ xác nhận');
    expect(await page('/thong-bao/moi', 'tu')).not.toContain('GIAO003');
    expect(await page('/thong-bao/moi', 'tu')).toContain('GIAO001');
  });

  it('quét mã QR trên phiếu thì tới trang Đơn tôi giao; đơn của người khác thì báo rõ', async () => {
    expect((await get('/don-hang/GIAO001', 'tu')).headers.get('location')).toBe('/quan-tri/don-toi-giao?don=GIAO001');
    const other = await page('/don-toi-giao?don=GIAO003', 'tu');
    expect(other).toContain('không được giao cho bạn'); expect(other).not.toContain('Nhận GIAO003');
  });

  it('không thao tác được trên đơn của người khác', async () => {
    for (const a of ['dang-giao', 'da-giao', 'hoan-hang']) expect((await post(`/don-toi-giao/GIAO003/${a}`, 'tu', { reason: 'khách hẹn lại' })).status).toBe(403);
    expect((await post('/don-hang/GIAO003/da-giao', 'tu')).status).toBe(403);
    expect(await status('GIAO003')).toBe('handed_over');
  });

  it('giao xong được tính cho người giao; giao thất bại phải có lý do', async () => {
    expect((await post('/don-toi-giao/GIAO001/dang-giao', 'tu')).status).toBe(303);
    expect((await post('/don-toi-giao/GIAO001/da-giao', 'tu')).status).toBe(303);
    expect(await status('GIAO001')).toBe('delivered');
    expect(await env.DB.prepare("SELECT staff_id, amount FROM work_credits WHERE order_id = 'GIAO001' AND work = 'delivery'").first()).toEqual({ staff_id: id.tu, amount: 1 });
    expect((await post('/don-toi-giao/GIAO001/da-giao', 'tu')).status).toBe(409);
    expect((await post('/don-toi-giao/GIAO002/hoan-hang', 'tu', { reason: ' ' })).status).toBe(422);
    expect((await post('/don-toi-giao/GIAO002/hoan-hang', 'tu', { reason: 'không nghe máy' })).status).toBe(303);
    expect(await env.DB.prepare("SELECT reason FROM order_events WHERE order_id = 'GIAO002' AND to_status = 'returning'").first()).toEqual({ reason: 'Giao thất bại: không nghe máy' });
  });

  it('đổi người giao thì đơn chuyển hẳn sang người mới', async () => {
    await setCourier(env.DB, 'GIAO003', { staffId: id.tu!, name: 'Anh tu', phone: null }, id.chu!, now + 5000);
    expect((await myDeliveries(env.DB, id.nam!)).length).toBe(0);
    expect((await myDeliveries(env.DB, id.tu!)).map((d) => [d.code, d.assigned_at])).toEqual([['GIAO003', now + 5000]]);
    expect((await post('/don-toi-giao/GIAO003/da-giao', 'nam')).status).toBe(403);
  });
});
