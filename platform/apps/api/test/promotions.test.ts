import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { createCoupon, deleteCoupon, listCoupons, updateCoupon } from '../src/data/coupons';
import { getProduct, listProducts } from '../src/data/catalog';
import { createOrder } from '../src/data/orders';
import { quoteCart } from '../src/data/cart-quote';
import { deletePromotion, listPromotions, savePromotion, setPromotionActive } from '../src/data/promotions';
import { checkoutSchema, productListQuerySchema } from '@toyoko/shared';

const now = Date.now();
const db = env.DB;
const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
const q = (o = {}) => productListQuerySchema.parse(o);
const quote = (variantId: string, o: { dealer?: boolean; couponCode?: string } = {}) => quoteCart(db, { items: [{ variantId, quantity: 2 }], ...o });
const order = (variantId: string, phone: string) => checkoutSchema.parse({ items: [{ variantId, quantity: 2 }], customer: { name: 'Khách Thử', phone }, shippingAddress: { recipientName: 'Khách Thử', phone, provinceCode: 'hcm', district: 'Quận 1', ward: 'Bến Nghé', street: '1 Lê Lợi' }, paymentMethod: 'cod' });
const base = { active: '1', kind: 'percent', value_percent: '10', scope: 'product', allow_coupon: '1' };
let ck = '';

beforeAll(async () => {
  const p = (id: string, cat: string) => db.prepare('INSERT INTO products (id, slug, name, category_id, created_at, updated_at) VALUES (?1, ?1, ?1, ?2, ?3, ?3)').bind(id, cat, now);
  const v = (id: string, prod: string, price: number, dealer: number | null = null, compare: number | null = null) =>
    db.prepare('INSERT INTO product_variants (id, product_id, sku, price_retail, price_dealer, price_compare, allow_backorder, created_at, updated_at) VALUES (?1, ?2, ?1, ?3, ?4, ?5, 1, ?6, ?6)').bind(id, prod, price, dealer, compare, now);
  await db.batch([
    db.prepare("INSERT INTO categories (id, slug, name, created_at, updated_at) VALUES ('kc1','kc1','Khoan KM',?1,?1),('kc2','kc2','Mài KM',?1,?1)").bind(now),
    p('kp1', 'kc1'), p('kp2', 'kc2'), p('kp3', 'kc2'), p('kp4', 'kc2'),
    v('kv1', 'kp1', 1_000_000, 800_000), v('kv2', 'kp2', 500_000, null, 600_000), v('kv3a', 'kp3', 100_000), v('kv3b', 'kp3', 130_000), v('kv4', 'kp4', 200_000),
  ]);
  await createFirstOwner(db, { email: 'chu@toyoko.vn', name: 'Chủ', password: 'mat-khau-dai-123' });
  ck = `qp_admin=${await login(db, 'chu@toyoko.vn', 'mat-khau-dai-123', '6.6.6.1', 't')}`;
});

describe('chương trình khuyến mãi: giá', () => {
  it('giá trên web, trang sản phẩm và giỏ hàng khớp nhau; hết hạn hoặc tắt thì về giá cũ', async () => {
    const id = await savePromotion(db, 'x', { ...base, name: 'Khoan giảm 10%', scope: 'category', category: 'kc1', customer_type: 'retail' });
    const card = (await listProducts(db, q({ category: 'kc1' }))).data[0]!;
    expect(card).toMatchObject({ price_min: 900_000, price_compare: 1_000_000, variant_id: 'kv1' });
    expect((await getProduct(db, 'kp1'))!.variants[0]).toMatchObject({ price_retail: 900_000, price_compare: 1_000_000, promotion: { name: 'Khoan giảm 10%' } });
    expect((await quote('kv1')).quote.subtotal).toBe(1_800_000);
    expect((await quote('kv2')).quote.subtotal).toBe(1_000_000); // ngoài danh mục
    expect((await quote('kv1', { dealer: true })).quote.subtotal).toBe(1_600_000); // chỉ dành cho khách lẻ
    const html = await (await call('/khuyen-mai')).text();
    expect(html).toContain('/san-pham/kp1'); expect(html).not.toContain('/san-pham/kp2');
    expect(await (await call('/san-pham/kp1')).text()).toContain('Khoan giảm 10%</p>');

    await setPromotionActive(db, 'x', id, false);
    expect((await quote('kv1')).quote.subtotal).toBe(2_000_000);
    await savePromotion(db, 'x', { ...base, name: 'Đã qua', scope: 'category', category: 'kc1', starts: '2026-01-01', ends: '2026-01-31' }, id);
    await setPromotionActive(db, 'x', id, true);
    expect((await listProducts(db, q({ category: 'kc1' }))).data[0]).toMatchObject({ price_min: 1_000_000, price_compare: null });
    await deletePromotion(db, 'x', id);
  });

  it('nhiều chương trình thì lấy mức giảm cao nhất; đại lý giảm trên giá đại lý; giữ giá gạch đã nhập', async () => {
    const a = await savePromotion(db, 'x', { ...base, name: 'Mười phần trăm', product: ['kp1', 'kp2'] });
    const b = await savePromotion(db, 'x', { ...base, name: 'Bớt 150k', kind: 'amount', value_amount: '150.000', product: 'kp1' });
    expect((await quote('kv1')).lines[0]).toMatchObject({ unitPrice: 850_000, listPrice: 1_000_000, promotion: { id: b } });
    expect((await quote('kv1', { dealer: true })).lines[0]!.unitPrice).toBe(650_000);
    expect((await listProducts(db, q({ category: 'kc2' }))).data.find((x) => x.id === 'kp2')).toMatchObject({ price_min: 450_000, price_compare: 600_000 });
    await deletePromotion(db, 'x', a); await deletePromotion(db, 'x', b);
  });

  it('giảm số tiền không làm giá về 0; thẻ sản phẩm dùng đúng phiên bản rẻ nhất', async () => {
    const id = await savePromotion(db, 'x', { ...base, name: 'Bớt 110k', kind: 'amount', value_amount: '110000', product: 'kp3' });
    expect((await quote('kv3a')).lines[0]).toMatchObject({ unitPrice: 100_000, promotion: null });
    expect((await listProducts(db, q({ category: 'kc2' }))).data.find((x) => x.id === 'kp3')).toMatchObject({ price_min: 20_000, variant_id: 'kv3b' });
    expect((await listProducts(db, q(), { onSale: true })).total).toBe(1);
    await deletePromotion(db, 'x', id);
  });

  it('đặt hàng ghi chương trình vào đơn; có đơn rồi thì không xoá được', async () => {
    const id = await savePromotion(db, 'x', { ...base, name: 'Có đơn', product: 'kp4' });
    const o = await createOrder(db, order('kv4', '0901234567'));
    expect(await db.prepare('SELECT unit_price, list_price, promotion_id FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.code = ?').bind(o.code).first()).toEqual({ unit_price: 180_000, list_price: 200_000, promotion_id: id });
    expect((await listPromotions(db)).find((p) => p.id === id)).toMatchObject({ sold: 2, revenue: 360_000, target_name: 'kp4' });
    await expect(deletePromotion(db, 'x', id)).rejects.toMatchObject({ code: 'in_use' });
    expect((await quote('kv4')).lines[0]!.unitPrice).toBe(180_000); // vẫn còn nguyên phạm vi áp dụng
    await setPromotionActive(db, 'x', id, false);
  });

  it('không cho dùng chung với mã giảm giá khi chủ shop không cho phép', async () => {
    await createCoupon(db, 'x', { code: 'CHUNG10', active: '1', kind: 'percent', value: '10' });
    const id = await savePromotion(db, 'x', { ...base, name: 'Giá sốc', product: 'kp1', allow_coupon: '' });
    const c = await quote('kv1', { couponCode: 'CHUNG10' });
    expect(c.coupon).toMatchObject({ applied: false }); expect(c.coupon!.message).toContain('Giá sốc'); expect(c.quote.discount).toBe(0);
    await savePromotion(db, 'x', { ...base, name: 'Giá sốc', product: 'kp1' }, id);
    expect((await quote('kv1', { couponCode: 'CHUNG10' })).quote.discount).toBe(180_000);
    await deletePromotion(db, 'x', id);
  });

  it('từ chối dữ liệu sai', async () => {
    const bad = (o: object, code: string) => expect(savePromotion(db, 'x', { ...base, name: 'Thử', product: 'kp1', ...o })).rejects.toMatchObject({ code });
    await bad({ name: '' }, 'bad_name'); await bad({ product: 'khong-co' }, 'no_target'); await bad({ scope: 'x' }, 'bad_scope');
    await bad({ starts: '2027-02-10', ends: '2027-02-01' }, 'bad_date');
    await expect(savePromotion(db, 'x', { ...base, name: 'Thử', product: 'kp1', value_percent: '95' })).rejects.toBeTruthy();
  });
});

describe('mã giảm giá: sửa, xoá, đối tượng', () => {
  it('mã cho đại lý không dùng được cho khách lẻ; sửa được; chưa dùng thì xoá được', async () => {
    await createCoupon(db, 'x', { code: 'DAILY5', active: '1', kind: 'percent', value: '5', customer_type: 'dealer' });
    expect((await quote('kv1', { couponCode: 'DAILY5' })).coupon).toMatchObject({ applied: false });
    expect((await quote('kv1', { couponCode: 'DAILY5', dealer: true })).quote.discount).toBe(80_000);
    const id = (await listCoupons(db)).find((c) => c.code === 'DAILY5')!.id;
    await updateCoupon(db, 'x', id, { kind: 'amount', value: '30.000' });
    expect((await quote('kv1', { couponCode: 'DAILY5' })).quote.discount).toBe(30_000);
    await createOrder(db, { ...order('kv1', '0901234568'), couponCode: 'DAILY5' });
    await expect(deleteCoupon(db, 'x', id)).rejects.toMatchObject({ code: 'in_use' });
    await createCoupon(db, 'x', { code: 'CHUADUNG', kind: 'free_shipping' });
    const un = (await listCoupons(db)).find((c) => c.code === 'CHUADUNG')!.id;
    await deleteCoupon(db, 'x', un);
    expect((await listCoupons(db)).some((c) => c.id === un)).toBe(false);
  });
});

describe('trang quản trị khuyến mãi', () => {
  it('mở được các trang, tạo chương trình qua biểu mẫu, nhập sai thì giữ lại nội dung', async () => {
    const get = async (p: string) => { const r = await call(p, { headers: { cookie: ck } }); expect(r.status).toBe(200); return r.text(); };
    await get('/quan-tri/ma-giam-gia'); await get('/quan-tri/ma-giam-gia/moi'); await get('/quan-tri/khuyen-mai');
    const csrf = /name="_csrf" value="([^"]+)"/.exec(await get('/quan-tri/khuyen-mai/moi'))![1]!;
    const post = (f: [string, string][]) => call('/quan-tri/khuyen-mai', { method: 'POST', headers: { cookie: ck, 'content-type': 'application/x-www-form-urlencoded', origin: 'https://shop.test' }, body: new URLSearchParams([['_csrf', csrf], ...f]).toString() });
    const f: [string, string][] = [['name', 'Tết sum vầy'], ['kind', 'percent'], ['value_percent', '15'], ['scope', 'product'], ['product', 'kp1'], ['product', 'kp2'], ['customer_type', '']];
    const bad = await post(f.map(([k, v]) => [k, k === 'value_percent' ? '' : v]));
    expect(bad.status).toBe(422); expect(await bad.text()).toContain('value="Tết sum vầy"');
    expect((await post(f)).status).toBe(303);
    const row = (await listPromotions(db)).find((p) => p.name === 'Tết sum vầy')!;
    expect(row).toMatchObject({ targets: 2, value: 15, allow_coupon: 0 });
    expect(await get(`/quan-tri/khuyen-mai/${row.id}`)).toContain('Tết sum vầy');
    await deletePromotion(db, 'x', row.id);
    expect((await call('/quan-tri/khuyen-mai')).status).toBe(302);
  });
});
