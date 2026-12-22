import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { login } from '../src/admin/auth';
import { hashPassword } from '../src/lib/password';
import { receiveStock, setStock } from '../src/data/admin-catalog';
import { transitionOrder } from '../src/data/orders';
import { traceBalance, traceDays, traceStock } from '../src/data/stock-trace';
import type { OrderStatus } from '@toyoko/shared';

const day = (d: number, h = 10) => Date.UTC(2026, 11, d, h - 7); // giờ Việt Nam
const get = async (path: string, ck: string) => (exports as { default: Fetcher }).default.fetch(`https://shop.test/quan-tri/ton-kho${path}`, { redirect: 'manual', headers: { cookie: ck } });
const cookies: Record<string, string> = {};
const trace = (f: Partial<Parameters<typeof traceStock>[1]> = {}) => traceStock(env.DB, { page: 1, orders: true, ...f });

async function order(id: string, type: string, name: string, items: [string, number][], address = '{"ward":"P1"}') {
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO orders (id, code, channel, status, payment_method, subtotal, total, customer_name, customer_phone, customer_type, shipping_address, warehouse_id, created_at, updated_at)
      VALUES (?1, ?1, 'admin', 'packing', 'cod', 1, 1, ?2, '0900000000', ?3, ?4, 'kt', 1, 1)`).bind(id, name, type, address),
    ...items.map(([v, n], i) => env.DB.prepare('INSERT INTO order_items (id, order_id, variant_id, sku, name, unit_price, quantity) VALUES (?1, ?2, ?3, ?3, ?3, 1, ?4)').bind(`${id}-${i}`, id, v, n)),
  ]);
}
const move = (id: string, from: OrderStatus, to: OrderStatus, at: number, staff = 'tk') => transitionOrder(env.DB, { id, status: from }, to, { type: 'staff', id: staff }, undefined, at);

beforeAll(async () => {
  const h = await hashPassword('mat-khau-kho-456');
  await env.DB.batch([
    env.DB.prepare("INSERT INTO warehouses (id, code, name, is_default, created_at) VALUES ('kt','KT','Kho T',1,0)"),
    env.DB.prepare("INSERT INTO categories (id, slug, name, created_at, updated_at) VALUES ('ct','ct','CT',1,1)"),
    env.DB.prepare("INSERT INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('pt','pt','Máy khoan T','ct',1,1)"),
    ...['CO', 'KHONG'].map((v) => env.DB.prepare("INSERT INTO product_variants (id, product_id, sku, price_retail, created_at, updated_at) VALUES (?1, 'pt', 'SKU-' || ?1, 1000, 1, 1)").bind(v)),
    env.DB.prepare(`INSERT INTO roles (id, name, permissions) VALUES ('chi-kho', 'Chỉ xem kho', '["inventory.read"]')`),
    env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('tk','tk@t.vn','Thủ kho T',?,'role_warehouse',1,1)").bind(h),
    env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('xem','xem@t.vn','Người xem',?,'chi-kho',1,1)").bind(h),
  ]);
  for (const id of ['tk', 'xem']) cookies[id] = `qp_admin=${await login(env.DB, `${id}@t.vn`, 'mat-khau-kho-456', id === 'tk' ? '7.7.7.1' : '7.7.7.2', 't')}`;

  await setStock(env.DB, 'tk', 'CO', 20, day(10));
  await receiveStock(env.DB, 'tk', 'CO', 10, day(12));
  await order('DON1', 'dealer', 'Đại lý Hoàng Gia', [['CO', 3], ['CO', 1], ['KHONG', 2]]);
  await move('DON1', 'packing', 'handed_over', day(13));
  await env.DB.prepare("INSERT INTO shipments (id, order_id, carrier, tracking_code, created_at, updated_at) VALUES ('s1','DON1','ghn','L7XK2P',1,1)").run();
  await order('DON2', 'retail', 'Phạm Thu Hà', [['CO', 5]], '{"ward":""}');
  await move('DON2', 'packing', 'handed_over', day(14));
  await move('DON1', 'handed_over', 'returning', day(15));
  await move('DON1', 'returning', 'returned', day(16));
  await setStock(env.DB, 'tk', 'CO', 24, day(17));
});

describe('truy vết xuất nhập kho', () => {
  it('mỗi lần thay đổi có số lượng, tồn sau, đơn, người nhận và người thực hiện', async () => {
    const r = await trace({ variantId: 'CO' });
    expect(r.rows.map((x) => [x.kind, x.delta, x.balance, x.order_code, x.staff_name])).toEqual([
      ['kiem-ke', -1, 24, null, 'Thủ kho T'],
      ['hoan', 4, 25, 'DON1', 'Thủ kho T'],
      ['xuat', -5, 21, 'DON2', 'Thủ kho T'],
      ['xuat', -4, 26, 'DON1', 'Thủ kho T'],
      ['nhap', 10, 30, null, 'Thủ kho T'],
      ['kiem-ke', 20, 20, null, 'Thủ kho T'],
    ]);
    expect(r.rows.at(-1)!.first).toBe(1);
    expect(r.rows[3]).toMatchObject({ customer_name: 'Đại lý Hoàng Gia', customer_type: 'dealer', carrier: 'ghn', tracking_code: 'L7XK2P', pickup: 0 });
    expect(r.rows[2]).toMatchObject({ pickup: 1 });
  });

  it('mã chưa nhập tồn vẫn thấy hàng xuất và hàng hoàn, không có tồn sau; nhập tồn về sau không làm mất dòng cũ', async () => {
    const seen = async () => (await trace({ variantId: 'KHONG' })).rows.map((x) => [x.kind, x.delta, x.balance, x.staff_name]);
    const old = [['hoan', 2, null, 'Thủ kho T'], ['xuat', -2, null, 'Thủ kho T']];
    expect(await seen()).toEqual(old);
    expect(await traceBalance(env.DB, 'KHONG', {})).toBeNull();
    await setStock(env.DB, 'tk', 'KHONG', 7, day(18));
    expect(await seen()).toEqual([['kiem-ke', 7, 7, 'Thủ kho T'], ...old]);
    expect(await traceBalance(env.DB, 'KHONG', {})).toMatchObject({ opening: 0, closing: 7 });
  });

  it('dòng cân đối đúng theo ngày Việt Nam', async () => {
    const b = await traceBalance(env.DB, 'CO', { from: '2026-12-12', to: '2026-12-14' });
    expect(b).toEqual({ opening: 20, closing: 21, sums: { nhap: 10, xuat: -9, hoan: 0, 'kiem-ke': 0 } });
    expect(await traceBalance(env.DB, 'CO', {})).toEqual({ opening: 0, closing: 24, sums: { nhap: 10, xuat: -9, hoan: 4, 'kiem-ke': 19 } });
    // 0 giờ 30 sáng ngày 20 giờ Việt Nam vẫn là ngày 19 theo UTC.
    await receiveStock(env.DB, 'tk', 'CO', 1, day(20, 0) + 30 * 60_000);
    expect((await trace({ from: '2026-12-20', to: '2026-12-20' })).total).toBe(1);
    expect((await trace({ from: '2026-12-19', to: '2026-12-19' })).total).toBe(0);
    expect(traceDays('2026-12-20', '2026-12-01')).toEqual({ from: '2026-12-01', to: '2026-12-20' });
    expect(traceDays('hôm qua', '2026-12-01')).toEqual({ from: undefined, to: '2026-12-01' });
  });

  it('tìm theo SKU, mã đơn, tên khách; đếm theo loại; trang vượt quá lùi về trang cuối', async () => {
    expect((await trace({ q: 'Hoàng Gia' })).total).toBe(4);
    expect((await trace({ q: 'DON2' })).rows.map((x) => x.delta)).toEqual([-5]);
    const sku = await trace({ q: 'SKU-CO', kind: 'xuat', page: 9 });
    expect([sku.page, sku.total, sku.counts.all]).toEqual([1, 2, 7]);
  });

  it('trang web: người không có quyền đơn hàng không thấy và không dò được tên khách', async () => {
    const all = await (await get('/truy-vet', cookies.tk!)).text();
    expect(all).toContain('href="/quan-tri/don-hang/DON1"');
    expect(all).toContain('Đại lý · GHN · L7XK2P');
    expect(all).toContain('Khách lẻ · Lấy tại cửa hàng');
    expect(all).toContain('Đếm được 24, thiếu 1');
    const one = await get('/CO?loai=xuat&tu=2026-12-13', cookies.tk!);
    expect(one.status).toBe(200);
    expect(await one.text()).toContain('Tồn đầu<span> 13/12</span>');
    for (const p of ['/truy-vet', '/CO']) {
      const html = await (await get(p, cookies.xem!)).text();
      expect(html).toContain('DON2');
      expect(html).not.toContain('Phạm Thu Hà');
      expect(html).not.toContain('/quan-tri/don-hang/DON2');
      expect(html).not.toContain('data-stock=');
    }
    expect((await trace({ q: 'Phạm', orders: false })).total).toBe(0);
    expect(await (await get('/truy-vet?q=Ph%E1%BA%A1m', cookies.xem!)).text()).toContain('Không có thay đổi nào khớp');
  });
});
