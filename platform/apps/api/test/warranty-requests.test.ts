import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { hashPassword } from '../src/lib/password';
import { activateWarranty } from '../src/data/admin-extra';
import { approveWarrantyRequest, isGtin, listWarrantyRequests, resolveScan, submitWarrantyRequest } from '../src/data/warranty-requests';

const now = Date.now();
const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
const png = () => new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 1, 2, 3])], 'a.png', { type: 'image/png' });
const media = { bucket: env.MEDIA };
let salesCk = ''; let whCk = '';
async function post(path: string, ck: string, fields: Record<string, string>) {
  const csrf = /name="_csrf" value="([^"]+)"/.exec(await (await call('/quan-tri/don-hang', { headers: { cookie: ck } })).text())![1]!;
  return call(path, { method: 'POST', headers: { cookie: ck, 'content-type': 'application/x-www-form-urlencoded', origin: 'https://shop.test' }, body: new URLSearchParams({ _csrf: csrf, ...fields }).toString() });
}
const send = (f: Record<string, string | File>, ip = '9.9.9.1') => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(f)) fd.set(k, v);
  return call('/bao-hanh/kich-hoat', { method: 'POST', headers: { 'cf-connecting-ip': ip }, body: fd });
};
const idOf = async (serial: string) => (await env.DB.prepare('SELECT id FROM warranty_requests WHERE serial = ? ORDER BY created_at DESC').bind(serial).first<{ id: string }>())!.id;
const lookup = (serial: string, phone: string) => call('/api/v1/warranty/lookup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ serial, phone }) });

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO categories (id, slug, name, created_at, updated_at) VALUES ('cq','khoan-q','Khoan',1,1)"),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, warranty_months, created_at, updated_at) VALUES ('pq','khoan-q1','Máy khoan Q1','cq',12,1,1), ('pq2','khoan-q2','Máy cắt Q2','cq',6,1,1)"),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, barcode, price_retail, created_at, updated_at) VALUES ('vq','pq','Q1-LR','4006381333931',100000,1,1), ('vq2','pq2','Q2-LR',NULL,100000,1,1)"),
    env.DB.prepare("INSERT OR IGNORE INTO customer_accounts (id, email, name, type, company_name, created_at) VALUES ('dlq','dlq@x.test','Q','dealer','Đại lý Q',1)"),
  ]);
  await createFirstOwner(env.DB, { email: 'chu-q@toyoko.vn', name: 'Chủ', password: 'mat-khau-dai-123' });
  const h = await hashPassword('mat-khau-kho-456');
  await env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('q1','ban-q@toyoko.vn','Bán',?1,'role_sales',1,1), ('q2','kho-q@toyoko.vn','Kho',?1,'role_warehouse',1,1)").bind(h).run();
  salesCk = `qp_admin=${await login(env.DB, 'ban-q@toyoko.vn', 'mat-khau-kho-456', '6.6.7.1', 't')}`;
  whCk = `qp_admin=${await login(env.DB, 'kho-q@toyoko.vn', 'mat-khau-kho-456', '6.6.7.2', 't')}`;
});

describe('đọc mã quét được', () => {
  it('phân biệt serial, sản phẩm, đường dẫn và mã vạch chung', async () => {
    expect(await resolveScan(env.DB, ' q1-lr ')).toEqual({ kind: 'product', sku: 'Q1-LR', name: 'Máy khoan Q1' });
    expect(await resolveScan(env.DB, '4006381333931')).toMatchObject({ kind: 'product', sku: 'Q1-LR' });
    expect(await resolveScan(env.DB, 'sn12345')).toEqual({ kind: 'serial', serial: 'SN12345', sku: null, name: null });
    expect(await resolveScan(env.DB, 'https://quangphugroup.com/bao-hanh/kich-hoat?serial=ab-77&sku=Q2-LR')).toMatchObject({ kind: 'serial', serial: 'AB-77', sku: 'Q2-LR' });
    expect(await resolveScan(env.DB, 'Model Q1; S/N: XY9988')).toMatchObject({ kind: 'serial', serial: 'XY9988' });
    for (const bad of ['5901234123457', 'https://example.com/abc', '', 'xin chào các bạn']) expect((await resolveScan(env.DB, bad)).kind).toBe('unknown');
    expect(isGtin('036000291452')).toBe(true);
    expect(isGtin('5901234123450')).toBe(false);
  });
  it('khách gọi được, trang quản trị cần quyền', async () => {
    expect(((await (await call('/api/v1/warranty/scan?code=Q2-LR')).json()) as { data: { sku: string } }).data.sku).toBe('Q2-LR');
    expect((await call('/quan-tri/bao-hanh/doc-ma?code=Q2-LR')).status).toBe(302);
    expect((await call('/quan-tri/bao-hanh/doc-ma?code=Q2-LR', { headers: { cookie: salesCk } })).status).toBe(200);
    expect((await call('/quan-tri/bao-hanh/doc-ma?code=Q2-LR', { headers: { cookie: whCk } })).status).toBe(403);
  });
});

describe('khách tự kích hoạt', () => {
  it('trang điền sẵn từ đường dẫn trong mã QR, thoát ký tự lạ', async () => {
    const html = await (await call('/bao-hanh/kich-hoat?serial=AB-1&sku=%22%3E%3Cb%3E')).text();
    expect(html).toContain('value="AB-1"');
    expect(html).toContain('data-warranty-scan');
    expect(html).not.toContain('"><b>');
  });
  it('gửi xong chờ duyệt, duyệt thì thành phiếu với hạn tính từ lúc gửi', async () => {
    const r = await send({ serial: 'rq-0001', sku: 'Q1-LR', phone: '0912 345 678', source: 'dealer', shop_name: 'Điện máy Q', image1: png(), image2: new File([], '') });
    expect(r.headers.get('location')).toBe('/bao-hanh/kich-hoat?ok=1');
    expect(await env.DB.prepare("SELECT 1 AS x FROM warranties WHERE serial = 'RQ-0001'").first()).toBeNull();
    expect(((await (await lookup('RQ-0001', '0912345678')).json()) as { error: { code: string } }).error.code).toBe('pending');
    expect(((await (await lookup('RQ-0001', '0900000000')).json()) as { error: { code: string } }).error.code).toBe('not_found');

    const id = await idOf('RQ-0001');
    const page = await (await call('/quan-tri/bao-hanh/cho-duyet', { headers: { cookie: salesCk } })).text();
    expect(page).toContain('Điện máy Q');
    const img = await call(`/quan-tri/bao-hanh/cho-duyet/${id}/anh/0`, { headers: { cookie: salesCk } });
    expect(img.status).toBe(200); await img.arrayBuffer();
    expect((await call(`/quan-tri/bao-hanh/cho-duyet/${id}/anh/0`)).status).toBe(302);

    expect((await post(`/quan-tri/bao-hanh/cho-duyet/${id}`, whCk, { to: 'approve', sku: 'Q1-LR', source: 'store' })).status).toBe(403);
    expect((await post(`/quan-tri/bao-hanh/cho-duyet/${id}`, salesCk, { to: 'approve', sku: 'Q1-LR', source: 'dealer', dealer_id: '' })).status).toBe(422);
    expect((await post(`/quan-tri/bao-hanh/cho-duyet/${id}`, salesCk, { to: 'approve', sku: 'Q2-LR', source: 'dealer', dealer_id: 'dlq' })).status).toBe(303);
    const w = await env.DB.prepare("SELECT w.variant_id, w.dealer_id, w.images, w.activated_at - r.created_at AS diff FROM warranties w JOIN warranty_requests r ON r.serial = w.serial WHERE w.serial = 'RQ-0001'").first<{ variant_id: string; dealer_id: string; images: string; diff: number }>();
    expect(w).toMatchObject({ variant_id: 'vq2', dealer_id: 'dlq', diff: 0 });
    expect(JSON.parse(w!.images)).toHaveLength(1);
    expect((await lookup('RQ-0001', '0912345678')).status).toBe(200);
    expect((await post(`/quan-tri/bao-hanh/cho-duyet/${id}`, salesCk, { to: 'approve', sku: 'Q2-LR', source: 'store' })).status).toBe(422);
  });
  it('từ chối thì khách thấy lý do, ảnh bị xoá, gửi lại được', async () => {
    const f = { serial: 'RQ-0002', sku: 'Q1-LR', phone: '0912345678', source: 'store', image1: png() };
    expect((await send(f)).status).toBe(303);
    expect((await send(f)).status).toBe(409);
    const id = await idOf('RQ-0002');
    const key = (JSON.parse((await env.DB.prepare('SELECT images FROM warranty_requests WHERE id = ?').bind(id).first<{ images: string }>())!.images) as string[])[0]!;
    expect((await post(`/quan-tri/bao-hanh/cho-duyet/${id}`, salesCk, { to: 'reject', reason: '' })).status).toBe(422);
    expect((await post(`/quan-tri/bao-hanh/cho-duyet/${id}`, salesCk, { to: 'reject', reason: 'Ảnh mờ, gửi lại' })).status).toBe(303);
    expect(await env.MEDIA.head(key)).toBeNull();
    expect(((await (await lookup('RQ-0002', '0912345678')).json()) as { error: { message: string } }).error.message).toContain('Ảnh mờ');
    expect((await send(f)).status).toBe(303);
  });
  it('nhập sai thì giữ dữ liệu; serial đã kích hoạt thì không nhận', async () => {
    const r = await send({ serial: 'RQ-0003', sku: 'Q1-LR', phone: '0912345678', source: 'dealer', shop_name: '' });
    expect(r.status).toBe(422);
    const html = await r.text();
    expect(html).toContain('Nhập tên cửa hàng'); expect(html).toContain('value="RQ-0003"');
    await activateWarranty(env.DB, 'q1', { serial: 'RQ-0004', sku: 'Q1-LR', phone: '0911111111', source: 'store' });
    expect((await send({ serial: 'RQ-0004', sku: 'Q1-LR', phone: '0912345678', source: 'store' })).status).toBe(409);
  });
  it('hai người gửi cùng serial: duyệt một, yêu cầu còn lại không duyệt được', async () => {
    for (const phone of ['0933333331', '0933333332']) await submitWarrantyRequest(env.DB, media, { serial: 'RQ-0005', sku: 'Q1-LR', phone, source: 'store' });
    const rows = (await listWarrantyRequests(env.DB)).filter((x) => x.serial === 'RQ-0005');
    expect(rows).toHaveLength(2);
    await approveWarrantyRequest(env.DB, 'q1', rows[0]!.id, { sku: 'Q1-LR', source: 'store' });
    await expect(approveWarrantyRequest(env.DB, 'q1', rows[1]!.id, { sku: 'Q1-LR', source: 'store' })).rejects.toMatchObject({ code: 'serial_taken' });
  });
  it('mỗi máy gửi tối đa 10 yêu cầu mỗi giờ, gõ sai không tính', async () => {
    for (let i = 0; i < 3; i++) expect((await send({ serial: 'x', sku: 'Q1-LR', phone: '0912345678' }, '9.9.9.9')).status).toBe(422);
    for (let i = 0; i < 10; i++) expect((await send({ serial: `RL-${1000 + i}`, sku: 'Q1-LR', phone: '0912345678', source: 'store' }, '9.9.9.9')).status).toBe(303);
    expect((await send({ serial: 'RL-2000', sku: 'Q1-LR', phone: '0912345678', source: 'store' }, '9.9.9.9')).status).toBe(429);
  });
});
