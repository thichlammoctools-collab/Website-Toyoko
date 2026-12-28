import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { quoteCart } from '../src/data/cart-quote';
import { getProduct, listProducts } from '../src/data/catalog';
import { productListQuerySchema } from '@toyoko/shared';

const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
let ck = '';
const page = async () => (await call('/quan-tri/san-pham/ss', { headers: { cookie: ck } })).text();
async function save(extra: [string, string][]) {
  const csrf = /name="_csrf" value="([^"]+)"/.exec(await page())![1]!;
  const body = new URLSearchParams([['_csrf', csrf], ['name', 'Máy SS'], ['status', 'active'], ['warranty_months', '6'], ['short_description', DESC], ['price_ssv', '500000'], ['active_ssv', '1'], ...extra]);
  return call('/quan-tri/san-pham/ss', { method: 'POST', headers: { cookie: ck, origin: 'https://shop.test' }, body });
}
const DESC = 'Thông số kỹ thuật\nCông suất: 900W\nTrọng lượng: 2kg';
const specs = async () => (await getProduct(env.DB, 'may-ss'))!.specs;
const row = (n: string, v: string): [string, string][] => [['spec_name[]', n], ['spec_value[]', v]];
const stock = (n: number | null) => n == null ? env.DB.prepare("DELETE FROM inventory WHERE variant_id = 'ssv'").run()
  : env.DB.prepare("INSERT INTO inventory (variant_id, warehouse_id, on_hand, updated_at) VALUES ('ssv','wss',?1,1) ON CONFLICT DO UPDATE SET on_hand = ?1").bind(n).run();
const quote = (quantity: number) => quoteCart(env.DB, { items: [{ variantId: 'ssv', quantity }] }).then(() => 'ok', (e: { code: string }) => e.code);

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO warehouses (id, code, name, is_default, created_at) VALUES ('wss','KHOSS','Kho',1,1)"),
    env.DB.prepare("INSERT INTO products (id, slug, name, short_description, created_at, updated_at) VALUES ('ss','may-ss','Máy SS',?,1,1)").bind(DESC),
    env.DB.prepare("INSERT INTO product_variants (id, product_id, sku, price_retail, is_default, created_at, updated_at) VALUES ('ssv','ss','SS1',500000,1,1,1)"),
    env.DB.prepare("INSERT INTO product_specs (id, product_id, name, value, sort_order) VALUES ('s0','ss','Thông số','Giá trị',0),('s1','ss','Điện áp','21V',1)"),
  ]);
  await createFirstOwner(env.DB, { email: 'chu@toyoko.vn', name: 'Chủ', password: 'mat-khau-dai-123' });
  ck = `qp_admin=${await login(env.DB, 'chu@toyoko.vn', 'mat-khau-dai-123', '7.7.9.1', 't')}`;
});

describe('tình trạng hàng cửa hàng tự đặt', () => {
  // [lựa chọn, cho đặt khi hết hàng, tồn kho, schema, chữ trên web, đặt 3 cái]
  const cases: [string, boolean, number | null, string, string, string][] = [
    ['in_stock', true, null, 'InStock', 'Còn hàng', 'ok'],
    ['in_stock', false, null, 'InStock', 'Còn hàng', 'ok'],
    ['in_stock', false, 5, 'InStock', 'Còn hàng', 'ok'],
    ['in_stock', false, 2, 'InStock', 'Còn hàng', 'out_of_stock'],
    ['in_stock', true, 0, 'BackOrder', 'Nhận đặt trước', 'ok'],
    ['in_stock', false, 0, 'OutOfStock', 'Tạm hết hàng', 'out_of_stock'],
    ['backorder', false, null, 'BackOrder', 'Nhận đặt trước', 'ok'],
    ['backorder', false, 5, 'BackOrder', 'Nhận đặt trước', 'ok'],
    ['out_of_stock', true, null, 'OutOfStock', 'Tạm hết hàng', 'out_of_stock'],
    ['out_of_stock', true, 5, 'OutOfStock', 'Tạm hết hàng', 'out_of_stock'],
  ];
  it.each(cases)('%s, cho đặt %s, tồn %s: %s', async (status, back, n, schema, label, order) => {
    await stock(n);
    expect((await save([['stock_ssv', status], ...(back ? [['backorder_ssv', '1'] as [string, string]] : [])])).status).toBe(303);
    const h = await (await call('/san-pham/may-ss')).text();
    expect(h).toContain(`"availability":"https://schema.org/${schema}"`);
    expect(/data-stock-status="[^"]*">([^<]+)</.exec(h)?.[1]).toBe(label);
    const card = (await listProducts(env.DB, productListQuerySchema.parse({}))).data[0]!;
    expect([card.in_stock, card.allow_backorder]).toEqual([schema === 'InStock', order === 'ok' && !(n === 5 && status === 'in_stock') ? 1 : 0]);
    expect(await quote(3)).toBe(order);
    expect(await page()).toContain(`<option value="${status}" selected="">`);
  });
  it('giá trị lạ bị từ chối', async () => expect((await save([['stock_ssv', 'x']])).status).toBe(422));
});

describe('bảng thông số', () => {
  it('trang sửa bỏ dòng rác, chỉ ra dòng lấy từ mô tả; không gửi bảng thì giữ nguyên', async () => {
    const h = await page();
    expect(h).toContain('value="Điện áp"'); expect(h).not.toContain('value="Giá trị"');
    expect(h).toContain('2 dòng lấy từ ô Mô tả: Công suất, Trọng lượng');
    await save([]);
    expect(await specs()).toHaveLength(2);
  });
  it('thêm, sửa, đổi thứ tự, xoá; dòng trống bỏ qua; có nhật ký và hiện trên web', async () => {
    expect((await save([['specs', '1'], ...row('Công suất', '1100W'), ...row('Điện áp', '  220V '), ...row('', '')])).status).toBe(303);
    expect(await specs()).toEqual([{ name: 'Công suất', value: '1100W' }, { name: 'Điện áp', value: '220V' }]);
    const web = await (await call('/san-pham/may-ss')).text();
    expect(web).toContain('<dt>Công suất</dt><dd>1100W</dd>'); expect(web).not.toContain('<dd>900W</dd>');
    expect(await (await call('/quan-tri/nhat-ky', { headers: { cookie: ck } })).text()).toContain('Công suất: 1100W; Điện áp: 220V');
    await save([['specs', '1'], ...row('Điện áp', '220V')]);
    expect(await specs()).toEqual([{ name: 'Điện áp', value: '220V' }]);
  });
  it('thiếu một ô thì báo lỗi và không đổi gì; xoá hết được', async () => {
    const r = await save([['specs', '1'], ...row('Tốc độ', '')]);
    expect(r.status).toBe(422); expect(await r.text()).toContain('chưa có giá trị');
    expect(await specs()).toHaveLength(1);
    await save([['specs', '1'], ...row('', '')]);
    expect(await specs()).toEqual([]);
  });
});
