import { env } from 'cloudflare:test';
import { exports } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { createFirstOwner, login } from '../src/admin/auth';
import { hashPassword } from '../src/lib/password';
import { markFeedRead, staffFeed } from '../src/data/staff-feed';

const ALL = { pay: true, confirm: true, pack: true, deliver: false, warranty: true, refunds: true, applications: true };
const web = (path: string, init: RequestInit = {}) => (exports as unknown as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
let owner = ''; let stock = ''; let ownerId = '';

beforeAll(async () => {
  const now = Date.now();
  await createFirstOwner(env.DB, { email: 'chu-nf@toyoko.vn', name: 'Chủ', password: 'mat-khau-dai-123' });
  await env.DB.prepare("INSERT INTO roles (id, name, permissions) VALUES ('nfr','Chỉ kho (feed)','[\"inventory.read\"]')").run();
  await env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, level, created_at, updated_at) VALUES ('nfk','kho-nf@toyoko.vn','Kho',?,'nfr',3,?,?)")
    .bind(await hashPassword('mat-khau-kho-789'), now, now).run();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO orders (id, code, channel, status, payment_method, subtotal, total, customer_name, customer_phone, customer_type, shipping_address, created_at, updated_at)
      VALUES ('nf1','NFCODE1','web','pending_confirm','cod',199000,199000,'Chị Lan','0900000001','retail','{}',?,?)`).bind(now - 60_000, now),
    env.DB.prepare("INSERT INTO dealer_applications (id, name, phone, company_name, created_at) VALUES ('nfa','Anh Phát','0900000002','Minh Phát',?)").bind(now - 120_000),
  ]);
  owner = `qp_admin=${await login(env.DB, 'chu-nf@toyoko.vn', 'mat-khau-dai-123', '7.7.7.1', 't')}`;
  stock = `qp_admin=${await login(env.DB, 'kho-nf@toyoko.vn', 'mat-khau-kho-789', '7.7.7.2', 't')}`;
  ownerId = (await env.DB.prepare("SELECT id FROM staff WHERE email = 'chu-nf@toyoko.vn'").first<{ id: string }>())!.id;
});

describe('chuông thông báo', () => {
  it('chỉ liệt kê việc thuộc quyền được xem', async () => {
    const all = await staffFeed(env.DB, ALL, ownerId);
    expect(all.items.map((i) => i.kind)).toEqual(['retail', 'application']);
    expect(all.unread).toBe(2);
    expect((await staffFeed(env.DB, { ...ALL, confirm: false, applications: false }, ownerId)).items).toEqual([]);
    const html = await (await web('/quan-tri/thong-bao/moi', { headers: { cookie: stock } })).text();
    expect(html).toContain('data-unread="0"'); expect(html).not.toContain('NFCODE1');
    const page = await (await web('/quan-tri/thong-bao?tab=email', { headers: { cookie: stock } })).text();
    expect(page).not.toContain('Cài đặt email'); expect(page).not.toContain('NFCODE1');
  });

  it('đánh dấu đã đọc theo từng nhân viên, cần mã CSRF', async () => {
    const html = await (await web('/quan-tri/thong-bao/moi', { headers: { cookie: owner } })).text();
    expect(html).toContain('NFCODE1'); expect(html).toContain('data-unread="2"');
    const post = (body: Record<string, string>) => web('/quan-tri/thong-bao/da-doc', { method: 'POST', headers: { cookie: owner, 'content-type': 'application/x-www-form-urlencoded', origin: 'https://shop.test' }, body: new URLSearchParams(body).toString() });
    expect((await post({})).status).toBe(403);
    expect((await post({ _csrf: /name="_csrf" value="([^"]+)"/.exec(html)![1]! })).status).toBe(303);
    expect((await staffFeed(env.DB, ALL, ownerId)).unread).toBe(0);
    await markFeedRead(env.DB, ownerId, Date.now() - 90_000);
    expect((await staffFeed(env.DB, ALL, ownerId)).unread).toBe(1);
  });
});
