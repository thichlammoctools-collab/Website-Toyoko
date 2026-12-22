import { env } from 'cloudflare:test';
import { exports } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { createFirstOwner, login } from '../src/admin/auth';

const web = (path: string, init: RequestInit = {}) => (exports as unknown as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
let cookie = ''; let csrf = '';
const post = (path: string, body: Record<string, string> = {}) => web(path, { method: 'POST', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded', origin: 'https://shop.test' }, body: new URLSearchParams({ _csrf: csrf, ...body }).toString() });
const row = (id: string) => env.DB.prepare('SELECT status, reject_reason, account_id FROM dealer_applications WHERE id = ?').bind(id).first<{ status: string; reject_reason: string | null; account_id: string | null }>();
const account = (email: string) => env.DB.prepare('SELECT type, company_name FROM customer_accounts WHERE email = ?').bind(email).first<{ type: string; company_name: string | null }>();

beforeAll(async () => {
  await createFirstOwner(env.DB, { email: 'chu-da@toyoko.vn', name: 'Chủ', password: 'mat-khau-dai-123' });
  const now = Date.now();
  await env.DB.batch([
    ...['da1', 'da2', 'da3'].map((id, i) => env.DB.prepare('INSERT INTO dealer_applications (id, name, phone, company_name, created_at) VALUES (?, ?, ?, ?, ?)').bind(id, `Người ${i}`, `090000010${i}`, `Cửa hàng ${i}`, now - i)),
    env.DB.prepare("INSERT INTO customer_accounts (id, email, name, type, created_at) VALUES ('le-da','le@da.vn','Khách lẻ','retail',?)").bind(now),
  ]);
  cookie = `qp_admin=${await login(env.DB, 'chu-da@toyoko.vn', 'mat-khau-dai-123', '6.6.6.1', 't')}`;
  csrf = /name="_csrf" value="([^"]+)"/.exec(await (await web('/quan-tri/dang-ky-dai-ly', { headers: { cookie } })).text())![1]!;
});

describe('duyệt đăng ký đại lý', () => {
  it('duyệt tạo đại lý mới, thiếu email thì mở lại pop up', async () => {
    const bad = await post('/quan-tri/dang-ky-dai-ly/da1/duyet', { email: '', company_name: 'Tên đã gõ' });
    expect(bad.status).toBe(422);
    expect(await bad.text()).toContain('value="Tên đã gõ"');
    expect((await row('da1'))!.status).toBe('new');
    expect((await post('/quan-tri/dang-ky-dai-ly/da1/duyet', { email: 'moi@da.vn', company_name: 'Cửa hàng 0', contact_name: 'Người 0', contact_phone: '0900000100' })).status).toBe(303);
    expect((await row('da1'))!.status).toBe('approved');
    expect(await account('moi@da.vn')).toEqual({ type: 'dealer', company_name: 'Cửa hàng 0' });
    // Đã xử lý rồi thì không đổi được nữa
    expect((await post('/quan-tri/dang-ky-dai-ly/da1/tu-choi', { reason: 'đổi ý' })).status).toBe(409);
  });

  it('email đang là khách lẻ thì chuyển thành đại lý', async () => {
    expect((await post('/quan-tri/dang-ky-dai-ly/da2/duyet', { email: 'LE@da.vn', company_name: 'Cửa hàng 1' })).status).toBe(303);
    expect(await account('le@da.vn')).toEqual({ type: 'dealer', company_name: 'Cửa hàng 1' });
    expect((await row('da2'))!.account_id).toBe('le-da');
  });

  it('đánh dấu đã liên hệ, rồi từ chối phải có lý do', async () => {
    expect((await post('/quan-tri/dang-ky-dai-ly/da3/da-lien-he')).status).toBe(303);
    expect((await row('da3'))!.status).toBe('contacted');
    expect((await post('/quan-tri/dang-ky-dai-ly/da3/tu-choi', { reason: ' ' })).status).toBe(422);
    expect((await post('/quan-tri/dang-ky-dai-ly/da3/tu-choi', { reason: 'Đã có đại lý khu vực' })).status).toBe(303);
    expect(await row('da3')).toMatchObject({ status: 'rejected', reject_reason: 'Đã có đại lý khu vực' });
  });
});
