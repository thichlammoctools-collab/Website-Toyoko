import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { activateWarranty } from '../src/data/admin-extra';

const now = Date.now();
const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
const pj = (path: string, body: unknown) => call('/api/v1' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
let ownerCk = '';
async function formPost(path: string, ck: string, fields: Record<string, string>) {
  const html = await (await call('/quan-tri/don-hang', { headers: { cookie: ck } })).text();
  const csrf = /name="_csrf" value="([^"]+)"/.exec(html)![1]!;
  return call(path, { method: 'POST', headers: { cookie: ck, 'content-type': 'application/x-www-form-urlencoded', origin: 'https://shop.test' }, body: new URLSearchParams({ _csrf: csrf, ...fields }).toString() });
}

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO categories (id, slug, name, created_at, updated_at) VALUES ('ci','khoan-i','K',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, warranty_months, created_at, updated_at) VALUES ('pi1','khoan-i1','Máy khoan I1','ci',12,?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, created_at, updated_at) VALUES ('vi1','pi1','I1',100000,?,?)").bind(now, now),
  ]);
  await createFirstOwner(env.DB, { email: 'chu@toyoko.vn', name: 'Chủ', password: 'mat-khau-dai-123' });
  ownerCk = `qp_admin=${await login(env.DB, 'chu@toyoko.vn', 'mat-khau-dai-123', '9.9.9.1', 't')}`;
  await activateWarranty(env.DB, 'x', { serial: 'SN-I-0001', sku: 'I1', phone: '0938895934' });
  await activateWarranty(env.DB, 'x', { serial: 'SN-I-OLD', sku: 'I1', phone: '0938895934' }, now - 400 * 86_400_000);
});

describe('khách tra cứu và gửi yêu cầu bảo hành', () => {
  it('tra đúng serial + số điện thoại; sai một trong hai thì cùng một thông báo không lộ thông tin', async () => {
    const ok = await pj('/warranty/lookup', { serial: 'sn-i-0001', phone: '0938 895 934' });
    expect(ok.status).toBe(200);
    const d = (await ok.json() as { data: { product: string; active: boolean } }).data;
    expect(d).toMatchObject({ product: 'Máy khoan I1', active: true });
    const wrongPhone = await pj('/warranty/lookup', { serial: 'SN-I-0001', phone: '0912345678' });
    const noSerial = await pj('/warranty/lookup', { serial: 'KHONG-CO', phone: '0938895934' });
    expect(wrongPhone.status).toBe(404);
    expect(await wrongPhone.text()).toBe(await noSerial.text());
  });
  it('gửi yêu cầu: hợp lệ một lần; trùng khi còn đang xử lý; hết hạn bị từ chối; mô tả quá ngắn bị từ chối', async () => {
    expect((await pj('/warranty/claims', { serial: 'SN-I-0001', phone: '0938895934', description: 'ngắn' })).status).toBe(422);
    expect((await pj('/warranty/claims', { serial: 'SN-I-0001', phone: '0938895934', description: 'Máy không lên nguồn khi bấm công tắc' })).status).toBe(201);
    expect((await pj('/warranty/claims', { serial: 'SN-I-0001', phone: '0938895934', description: 'Gửi lại lần nữa cùng lỗi trên' })).status).toBe(409);
    expect((await pj('/warranty/claims', { serial: 'SN-I-OLD', phone: '0938895934', description: 'Máy hỏng sau khi hết hạn bảo hành' })).status).toBe(409);
    expect((await pj('/warranty/claims', { serial: 'SN-I-0001', phone: '0900000000', description: 'Thử bằng số điện thoại người khác' })).status).toBe(404);
  });
  it('nhân viên xử lý: nhận sửa → xong; không nhảy trạng thái; cần nhập kết quả', async () => {
    const page = await (await call('/quan-tri/bao-hanh/yeu-cau', { headers: { cookie: ownerCk } })).text();
    expect(page).toContain('Máy không lên nguồn');
    const id = /yeu-cau\/([0-9a-f-]{36})/.exec(page)![1]!;
    expect((await formPost(`/quan-tri/bao-hanh/yeu-cau/${id}`, ownerCk, { to: 'done', resolution: 'x' })).status).toBe(409);
    expect((await formPost(`/quan-tri/bao-hanh/yeu-cau/${id}`, ownerCk, { to: 'repairing', resolution: '' })).status).toBe(303);
    expect((await formPost(`/quan-tri/bao-hanh/yeu-cau/${id}`, ownerCk, { to: 'done', resolution: '' })).status).toBe(422);
    expect((await formPost(`/quan-tri/bao-hanh/yeu-cau/${id}`, ownerCk, { to: 'done', resolution: 'Đã thay công tắc' })).status).toBe(303);
    const after = await (await pj('/warranty/lookup', { serial: 'SN-I-0001', phone: '0938895934' })).json() as { data: { claims: { status: string; resolution: string }[] } };
    expect(after.data.claims[0]).toMatchObject({ status: 'done', resolution: 'Đã thay công tắc' });
  });
  it('trang /bao-hanh có biểu mẫu tra cứu', async () => {
    const html = await (await call('/bao-hanh')).text();
    expect(html).toContain('data-warranty-form');
  });
});
