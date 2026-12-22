import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { hashPassword } from '../src/lib/password';
import { saveGroup } from '../src/data/groups';
import { dealerBoard, dealerDetail, rankFor, salesOf } from '../src/data/dealer-stats';

const now = Date.now(); const DAY = 86_400_000;
const web = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
let staffId = ''; let tok = '';
async function addOrder(code: string, email: string, subtotal: number, ship: number, status: string, deliveredAt: number | null) {
  await env.DB.prepare(`INSERT INTO orders (id, code, channel, status, payment_method, subtotal, total, shipping_fee, customer_name, customer_phone, customer_email, shipping_address, customer_type, delivered_at, created_at, updated_at)
    VALUES (?, ?, 'web', ?, 'cod', ?, ?, ?, 'K', '0938895960', ?, '{}', 'dealer', ?, ?, ?)`).bind(code, code, status, subtotal, subtotal + ship, ship, email, deliveredAt, now, now).run();
}

beforeAll(async () => {
  await createFirstOwner(env.DB, { email: 'chu-rk@toyoko.vn', name: 'Chủ', password: 'mat-khau-dai-123' });
  staffId = (await env.DB.prepare('SELECT id FROM staff WHERE email = ?').bind('chu-rk@toyoko.vn').first<{ id: string }>())!.id;
  await saveGroup(env.DB, staffId, null, { name: 'Hạng Bạc', discount_percent: '5', rank_min_sales: '1000000', is_active: 'on' });
  await saveGroup(env.DB, staffId, null, { name: 'Hạng Vàng', discount_percent: '10', rank_min_sales: '5000000', is_active: 'on' });
  await saveGroup(env.DB, staffId, null, { name: 'Nhóm đặc biệt', discount_percent: '15', is_active: 'on' }); // không xét hạng
  await env.DB.prepare("INSERT INTO customer_accounts (id, email, name, type, created_at) VALUES ('rk1','a@rank.test','Đại lý A','dealer',?), ('rk2','b@rank.test','Đại lý B','dealer',?), ('rk3','c@rank.test','Đại lý C','dealer',?)").bind(now, now, now).run();
  await addOrder('RK1', 'a@rank.test', 3_000_000, 50_000, 'completed', now - 10 * DAY);
  await addOrder('RK2', 'a@rank.test', 2_500_000, 30_000, 'delivered', now - 100 * DAY);
  await addOrder('RK3', 'a@rank.test', 9_000_000, 0, 'delivered', now - 366 * DAY); // ngoài 365 ngày
  await addOrder('RK4', 'a@rank.test', 700_000, 0, 'cancelled', null); // không tính
  await addOrder('RK5', 'a@rank.test', 400_000, 0, 'returned', now - 5 * DAY); // hoàn hàng không tính
  await addOrder('RK6', 'b@rank.test', 1_200_000, 40_000, 'delivered', now - 3 * DAY);
  tok = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
  await env.DB.prepare("INSERT INTO sessions (id, subject_type, subject_id, device, ip, expires_at, created_at) VALUES (?, 'customer', 'rk1', 't', '1.1.1.1', ?, ?)").bind(await sha(tok), now + 3600_000, now).run();
});

describe('doanh số và hạng đại lý', () => {
  it('xếp hạng theo ngưỡng cao nhất đạt được và số tiền còn thiếu', () => {
    const g = [{ id: 'b', name: 'Bạc', rank_min_sales: 1000, is_active: 1, discount_percent: 5 }, { id: 'v', name: 'Vàng', rank_min_sales: 5000, is_active: 1, discount_percent: 10 }, { id: 'x', name: 'Tắt', rank_min_sales: 9000, is_active: 0, discount_percent: 20 }];
    expect(rankFor(999, g)).toMatchObject({ current: null, missing: 1 }); expect(rankFor(999, g).next!.name).toBe('Bạc');
    expect(rankFor(1000, g).current!.name).toBe('Bạc'); expect(rankFor(1000, g).missing).toBe(4000);
    expect(rankFor(5000, g).current!.name).toBe('Vàng'); expect(rankFor(5000, g).next).toBeNull();
  });
  it('doanh số 12 tháng: chỉ đơn đã giao trong 365 ngày, không gồm ship, huỷ hoặc hoàn', async () => {
    const s = await salesOf(env.DB, 'a@rank.test', now);
    expect(s.sales).toBe(5_500_000); expect(s.orders).toBe(2);
    expect(s.byMonth.reduce((x, m) => x + m.sales, 0)).toBe(5_500_000);
  });
  it('bảng xếp hạng sắp theo doanh số, đề xuất hạng khác nhóm hiện tại', async () => {
    const b = await dealerBoard(env.DB, now);
    expect(b.map((r) => r.email)).toEqual(['a@rank.test', 'b@rank.test', 'c@rank.test']);
    expect(b[0]!.rank.current!.name).toBe('Hạng Vàng'); expect(b[0]!.suggest!.name).toBe('Hạng Vàng');
    expect(b[1]!.rank.current!.name).toBe('Hạng Bạc'); expect(b[1]!.rank.next!.name).toBe('Hạng Vàng'); expect(b[1]!.rank.missing).toBe(3_800_000);
    expect(b[2]).toMatchObject({ sales: 0, suggest: null, promote: false }); expect(b[0]!.promote).toBe(true);
    const d = await dealerDetail(env.DB, 'rk1', now);
    expect(d!.orders_list.length).toBe(5); expect(d!.orders).toBe(2);
  });
  it('đại lý xem doanh số và hạng của mình; khách lẻ không có', async () => {
    const r = await web('/api/v1/me/dealer', { headers: { authorization: `Bearer ${tok}` } });
    expect(r.status).toBe(200);
    const d = ((await r.json()) as { data: { sales: number; rank: { current: string }; group: unknown } }).data;
    expect(d.sales).toBe(5_500_000); expect(d.rank.current).toBe('Hạng Vàng'); expect(d.group).toBeNull();
    expect((await web('/api/v1/me/dealer')).status).toBe(401);
    await env.DB.prepare("UPDATE customer_accounts SET type = 'retail' WHERE id = 'rk3'").run();
    const t3 = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
    await env.DB.prepare("INSERT INTO sessions (id, subject_type, subject_id, device, ip, expires_at, created_at) VALUES (?, 'customer', 'rk3', 't', '1.1.1.1', ?, ?)").bind(await sha(t3), now + 3600_000, now).run();
    expect((await web('/api/v1/me/dealer', { headers: { authorization: `Bearer ${t3}` } })).status).toBe(404);
  });
  it('quản trị: bảng đại lý, chi tiết, áp dụng hạng và phân quyền', async () => {
    const h = await hashPassword('mat-khau-ban-789');
    await env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('rk-s','ban-rk@toyoko.vn','Bán',?,'role_sales',?,?)").bind(h, now, now).run();
    const ck = async (e: string, p: string, ip: string) => `qp_admin=${await login(env.DB, e, p, ip, 't')}`;
    const owner = await ck('chu-rk@toyoko.vn', 'mat-khau-dai-123', '9.9.9.1'); const sales = await ck('ban-rk@toyoko.vn', 'mat-khau-ban-789', '9.9.9.2');
    const html = await (await web('/quan-tri/dai-ly', { headers: { cookie: owner } })).text();
    expect(html).toContain('a@rank.test'); expect(html).toContain('Lên hạng Vàng');
    expect((await web('/quan-tri/dai-ly/rk1', { headers: { cookie: owner } })).status).toBe(200);
    expect((await web('/quan-tri/dai-ly/khong-co', { headers: { cookie: owner } })).status).toBe(404);
    const csrf = /name="_csrf" value="([^"]+)"/.exec(html)![1]!;
    const gid = (await env.DB.prepare("SELECT id FROM customer_groups WHERE name = 'Hạng Vàng'").first<{ id: string }>())!.id;
    const post = (ckv: string, c: string) => web('/quan-tri/dai-ly/rk1/ap-dung-hang', { method: 'POST', headers: { cookie: ckv, 'content-type': 'application/x-www-form-urlencoded', origin: 'https://shop.test' }, body: new URLSearchParams({ _csrf: c, group_id: gid }).toString() });
    const salesCsrf = /name="_csrf" value="([^"]+)"/.exec(await (await web('/quan-tri/don-hang', { headers: { cookie: sales } })).text())![1]!;
    expect((await post(sales, salesCsrf)).status).toBe(403);
    expect((await post(owner, csrf)).status).toBe(303);
    expect((await env.DB.prepare('SELECT group_id FROM customer_accounts WHERE id = ?').bind('rk1').first<{ group_id: string }>())!.group_id).toBe(gid);
    expect((await dealerBoard(env.DB, now))[0]!.suggest).toBeNull(); // đã đúng hạng
  });
});
