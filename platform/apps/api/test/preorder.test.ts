import { beforeAll, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import app from '../src/index';
import { createFirstOwner, login } from '../src/admin/auth';
import { submitPreorder, preorderTarget } from '../src/data/preorders';
import type { Env } from '../src/env';

const now = Date.now();
const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
const call = (path: string, init?: RequestInit) => app.fetch(new Request(`http://localhost${path}`, init), env as Env, ctx);
const post = (body: Record<string, string>, ip = '7.7.7.1', slug = 'may-dat-truoc') =>
  call(`/dat-truoc/${slug}`, { method: 'POST', body: new URLSearchParams(body), headers: { 'cf-connecting-ip': ip } });
const rows = async (phone: string) => (await env.DB.prepare('SELECT * FROM preorder_requests WHERE phone = ?').bind(phone).all<Record<string, unknown>>()).results;

beforeAll(async () => {
  const product = (id: string, slug: string, name: string) => env.DB.prepare("INSERT INTO products (id, slug, name, status, created_at, updated_at) VALUES (?,?,?,'active',?,?)").bind(id, slug, name, now, now);
  const variant = (id: string, p: string, sku: string, price: number, backorder: number) => env.DB.prepare('INSERT INTO product_variants (id, product_id, sku, price_retail, is_default, allow_backorder, created_at, updated_at) VALUES (?,?,?,?,1,?,?,?)').bind(id, p, sku, price, backorder, now, now);
  await env.DB.batch([
    product('po1', 'may-dat-truoc', 'Máy Đặt Trước – 850W'), variant('pv1', 'po1', 'DT-1', 1200000, 1),
    product('po2', 'may-het-hang', 'Máy Hết Hàng'), variant('pv2', 'po2', 'DT-2', 500000, 0),
    product('po3', 'may-chua-gia', 'Máy Chưa Giá'), variant('pv3', 'po3', 'DT-3', 0, 1),
    env.DB.prepare("UPDATE product_variants SET stock_status = CASE allow_backorder WHEN 1 THEN 'backorder' ELSE 'out_of_stock' END WHERE id IN ('pv1','pv2','pv3')"),
  ]);
});

describe('đặt trước', () => {
  it('trang sản phẩm hết hàng còn nhận đặt thì nút chính mở form đặt trước, hết hẳn thì không', async () => {
    const html = await (await call('/san-pham/may-dat-truoc')).text();
    expect(html).toContain('action="/dat-truoc/may-dat-truoc"');
    expect(html).toContain('Đặt trước ngay'); expect(html).toContain('Nhận đặt trước');
    const out = await (await call('/san-pham/may-het-hang')).text();
    expect(out).not.toContain('/dat-truoc/'); expect(out).toContain('Tạm hết hàng');
  });

  it('form tính tiền theo số lượng, không cho lập chỉ mục; sản phẩm không nhận đặt thì về trang sản phẩm', async () => {
    const r = await call('/dat-truoc/may-dat-truoc?sku=DT-1&sl=3');
    const html = await r.text();
    expect(r.status).toBe(200); expect(html).toContain('3.600.000đ'); expect(html).toContain('noindex');
    expect(await (await call('/dat-truoc/may-dat-truoc?sl=-5')).text()).toContain('1.200.000đ');
    for (const slug of ['may-het-hang', 'may-chua-gia']) expect((await call(`/dat-truoc/${slug}`)).headers.get('location')).toBe(`/san-pham/${slug}`);
    expect((await call('/dat-truoc/khong-co')).status).toBe(404);
    expect((await call('/dat-truoc/da-nhan/khong-co')).status).toBe(404);
  });

  it('thiếu tên, thiếu số, sai số: báo đúng ô, giữ lại phần đã nhập, không lưu', async () => {
    const noName = await post({ sku: 'DT-1', sl: '2', name: ' ', phone: '0911000001' });
    const a = await noName.text();
    expect(noName.status).toBe(422); expect(a).toContain('Vui lòng nhập họ và tên.'); expect(a).toContain('value="0911000001"'); expect(a).toContain('2.400.000đ');
    expect(await (await post({ sku: 'DT-1', name: 'An', phone: '' })).text()).toContain('Vui lòng nhập số điện thoại.');
    const bad = await (await post({ sku: 'DT-1', name: '<b>An</b>', phone: '12345' })).text();
    expect(bad).toContain('Số điện thoại chưa đúng định dạng'); expect(bad).not.toContain('<b>An</b>');
    expect(await rows('0911000001')).toHaveLength(0);
  });

  it('gửi hợp lệ thì lưu theo giá máy chủ, trang xác nhận không lộ thông tin khách, bấm hai lần không trùng', async () => {
    const body = { sku: 'DT-1', sl: '2', name: 'Lê An', phone: '0911 000 002', price: '1' };
    const r = await post(body);
    const to = r.headers.get('location')!;
    expect(r.status).toBe(303); expect(to).toMatch(/^\/dat-truoc\/da-nhan\/[0-9a-f-]{36}$/);
    expect((await post(body)).headers.get('location')).toBe(to);
    const saved = await rows('0911000002');
    expect(saved).toHaveLength(1); expect(saved[0]).toMatchObject({ unit_price: 1200000, quantity: 2, name: 'Lê An', status: 'new', sku: 'DT-1' });
    const html = await (await call(to)).text();
    expect(html).toContain('Đã nhận yêu cầu'); expect(html).not.toContain('Lê An'); expect(html).not.toContain('0911000002');
  });

  it('gửi dồn dập bị chặn', async () => {
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await post({ sku: 'DT-1', name: `K${i}`, phone: '0911000003' }, '7.7.7.9')).status;
    expect(last).toBe(429);
  });

  it('báo cho cửa hàng, nhân viên xử lý được và có nhật ký', async () => {
    const mail = { ...env, EMAIL: { send: async () => ({ messageId: 'x' }) }, MAIL_FROM: 'shop@toyoko.vn' } as Env;
    const t = (await preorderTarget(env.DB, 'may-dat-truoc', undefined))!;
    const id = await submitPreorder(env.DB, mail, t.product, t.variant!, 1, { name: 'Trần Bình', phone: '0911000004' });
    expect((await env.DB.prepare('SELECT COUNT(*) AS n FROM notifications WHERE dedupe_key LIKE ?').bind(`preorder:${id}:%`).first<{ n: number }>())!.n).toBeGreaterThan(0);

    await createFirstOwner(env.DB, { email: 'chu@po.vn', name: 'Chủ', password: 'mat-khau-dai-123' });
    const cookie = `qp_admin=${await login(env.DB, 'chu@po.vn', 'mat-khau-dai-123', '9.9.9.8', 't')}`;
    const list = await (await call('/quan-tri/dat-truoc', { headers: { cookie } })).text();
    expect(list).toContain('Trần Bình'); expect(list).toContain('0911000004');
    expect(await (await call('/quan-tri/tong-quan', { headers: { cookie } })).text()).toContain('Yêu cầu đặt trước');
    const csrf = /name="_csrf" value="([^"]+)"/.exec(list)![1]!;
    const act = (to: string) => call(`/quan-tri/dat-truoc/${id}`, { method: 'POST', redirect: 'manual', headers: { cookie, origin: 'http://localhost' }, body: new URLSearchParams({ _csrf: csrf, to, note: 'Đã gọi' }) });
    expect((await act('ordered')).status).toBe(303);
    expect((await rows('0911000004'))[0]).toMatchObject({ status: 'ordered', note: 'Đã gọi' });
    expect((await act('contacted')).status).toBe(409);
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'preorder.update' AND entity_id = ?").bind(id).first()).toEqual({ n: 1 });
    expect((await call('/quan-tri/dat-truoc', { redirect: 'manual' })).status).toBe(302);
  });
});
