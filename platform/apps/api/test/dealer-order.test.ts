import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { loginWithGoogle } from '../src/data/accounts';
import { savePromotion } from '../src/data/promotions';

const DB = env.DB;
const call = async (method: string, path: string, token?: string, body?: unknown) => {
  const r = await (exports as { default: Fetcher }).default.fetch(`https://shop.test/api/v1${path}`, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: r.status, ...(await r.json() as { data: any; error?: { code: string } }) };
};
const order = (variantId: string, quantity: number) => ({
  items: [{ variantId, quantity }], customer: { name: 'Đại lý DH', phone: '0938895071' },
  shippingAddress: { recipientName: 'Đại lý DH', phone: '0938895071', provinceCode: 'hcm', ward: 'Phường 10', street: '1 Bình Thới' }, paymentMethod: 'cod',
});
let dealer = ''; let retail = '';

beforeAll(async () => {
  const v = (id: string, back: number, dealerPrice: number | null) => DB.prepare('INSERT INTO product_variants (id, product_id, sku, price_retail, price_dealer, allow_backorder, created_at, updated_at) VALUES (?1, ?2, ?1, 1000000, ?3, ?4, 1, 1)').bind(id, id === 'dhkm' ? 'pdh2' : 'pdh1', dealerPrice, back);
  await DB.batch([
    DB.prepare("INSERT INTO categories (id, slug, name, created_at, updated_at) VALUES ('cdh','cdh','Khoan DH',1,1)"),
    DB.prepare("INSERT INTO warehouses (id, code, name, is_default, created_at) VALUES ('wdh','KHODH','Kho',1,1)"),
    DB.prepare("INSERT INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('pdh1','pdh1','Máy DH 1','cdh',1,1),('pdh2','pdh2','Máy DH 2','cdh',1,1)"),
    v('dhkho', 0, 800000), v('dhcho', 1, 800000), v('dhtrong', 1, null), v('dhhet', 0, null), v('dhkm', 1, 800000),
    DB.prepare("UPDATE product_variants SET stock_status = 'out_of_stock' WHERE id = 'dhhet'"),
    DB.prepare("INSERT INTO inventory (variant_id, warehouse_id, on_hand, reserved, updated_at) VALUES ('dhkho','wdh',5,1,1),('dhcho','wdh',3,5,1)"),
    DB.prepare("INSERT INTO customer_groups (id, name, discount_percent, debt_days, debt_mode, credit_limit, is_active, created_at) VALUES ('gdh','Vàng DH',5,30,'per_order',0,1,1)"),
  ]);
  dealer = (await loginWithGoogle(DB, { sub: 'g-dh', email: 'daily@dh.test', name: null }, '', '')).token;
  retail = (await loginWithGoogle(DB, { sub: 'g-le', email: 'le@dh.test', name: null }, '', '')).token;
  await DB.prepare("UPDATE customer_accounts SET type = 'dealer', group_id = 'gdh' WHERE email = 'daily@dh.test'").run();
  await savePromotion(DB, 'x', { active: '1', name: 'Riêng đại lý', kind: 'percent', value_percent: '10', scope: 'product', product: 'pdh2', customer_type: 'dealer' });
  await savePromotion(DB, 'x', { active: '1', name: 'Riêng khách lẻ', kind: 'percent', value_percent: '50', scope: 'product', product: 'pdh1', customer_type: 'retail' });
});

describe('đại lý đặt hàng', () => {
  it('bảng hàng chỉ dành cho đại lý', async () => {
    expect((await call('GET', '/me/dealer/catalog')).status).toBe(401);
    expect((await call('GET', '/me/dealer/catalog', retail)).status).toBe(404);
  });

  it('giá đại lý, khuyến mãi riêng, tồn kho và nhóm khớp với báo giá', async () => {
    const d = (await call('GET', '/me/dealer/catalog', dealer)).data;
    const by = Object.fromEntries(d.items.map((i: { id: string }) => [i.id, i]));
    expect(d.group).toEqual({ name: 'Vàng DH', discount: 5 });
    expect(d.credit).toMatchObject({ days: 30, remaining: null });
    expect(d.promotions).toEqual([{ name: 'Riêng đại lý', ends_at: null }]);
    expect(by.dhkho).toMatchObject({ retail: 1_000_000, list: 800_000, price: 800_000, promotion: null, stock: 4, backorder: false });
    expect(by.dhkm).toMatchObject({ list: 800_000, price: 720_000, promotion: 'Riêng đại lý', stock: null });
    expect(by.dhcho.stock).toBe(0); // giữ chỗ nhiều hơn tồn
    expect(by.dhtrong).toMatchObject({ price: 1_000_000, stock: null });
    expect(by.dhhet.stock).toBe(0);
    const q = (await call('POST', '/cart/quote', dealer, { items: [{ variantId: 'dhkm', quantity: 2 }] })).data;
    expect(q).toMatchObject({ subtotal: 1_440_000, discount: 72_000 });
  });

  it('báo đủ hay thiếu từng dòng trong một lần, kèm số mua được', async () => {
    const q = await call('POST', '/cart/quote', dealer, { items: [{ variantId: 'dhkho', quantity: 10 }, { variantId: 'dhcho', quantity: 2 }, { variantId: 'dhtrong', quantity: 9 }] });
    expect(q.status).toBe(200);
    expect(q.data.stock).toEqual([
      { variantId: 'dhkho', requested: 10, available: 4, enough: false, backorder: false },
      { variantId: 'dhcho', requested: 2, available: 0, enough: false, backorder: true },
      { variantId: 'dhtrong', requested: 9, available: null, enough: true, backorder: true },
    ]);
  });

  it('khách lẻ không nhận số tồn, vẫn bị chặn khi thiếu hàng', async () => {
    expect((await call('POST', '/cart/quote', retail, { items: [{ variantId: 'dhcho', quantity: 2 }] })).data.stock).toBeNull();
    expect((await call('POST', '/cart/quote', retail, { items: [{ variantId: 'dhkho', quantity: 10 }] })).error?.code).toBe('out_of_stock');
  });

  it('đặt quá số tồn bị chặn; đặt đúng số đề xuất thì được và ghi công nợ được', async () => {
    expect((await call('POST', '/orders', dealer, order('dhkho', 5))).error?.code).toBe('out_of_stock');
    const o = await call('POST', '/orders', dealer, { ...order('dhkho', 4), onCredit: true });
    expect(o.status).toBe(201);
    expect(await DB.prepare('SELECT customer_type, on_credit, subtotal, group_discount FROM orders WHERE code = ?').bind(o.data.code).first()).toEqual({ customer_type: 'dealer', on_credit: 1, subtotal: 3_200_000, group_discount: 160_000 });
    expect((await call('POST', '/cart/quote', dealer, { items: [{ variantId: 'dhkho', quantity: 1 }] })).data.stock[0]).toMatchObject({ available: 0, enough: false });
  });
});
