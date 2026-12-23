import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { hashPassword } from '../src/lib/password';
import { accountLedger, activeTerms, assignGroup, computeLedger, debtSummary, dueAt, recordDebtPayment, saveGroup } from '../src/data/groups';
import { dayRange } from '../src/lib/vn-time';

const now = Date.now();
const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test/api/v1${path}`, init);
const post = (path: string, body: unknown, token?: string) => call(path, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const tokenFor = async (accountId: string) => {
  const t = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, '0')).join('');
  await env.DB.prepare("INSERT INTO sessions (id, subject_type, subject_id, device, ip, expires_at, created_at) VALUES (?, 'customer', ?, 't', '1.1.1.1', ?, ?)").bind(await sha(t), accountId, now + 3600_000, now).run();
  return t;
};
const addr = { recipientName: 'Người nhận B', phone: '0938895951', provinceCode: 'hcm' as const, ward: 'P10', street: '1 Bình Thới' };
const order = (phone: string, onCredit?: boolean, qty = 1) => ({ items: [{ variantId: 'vg1', quantity: qty }], customer: { name: 'Đại lý B', phone }, shippingAddress: { ...addr, phone }, shippingOption: { carrier: 'store' }, paymentMethod: 'cod', onCredit });
let staffId = ''; let tok = ''; let groupId = '';

describe('quy tắc thời gian', () => {
  it('hạn nợ theo đơn: cuối ngày thứ N kể từ ngày giao (giờ VN)', () => {
    const delivered = Date.parse('2026-12-20T16:30:00Z'); // 23:30 ngày 20/12 giờ VN
    expect(dueAt(delivered, 30, 'per_order')).toBe(Date.parse('2027-01-19T16:59:59.999Z')); // hết ngày 19/01/2027 giờ VN
    expect(dueAt(delivered, 0, 'per_order')).toBe(Date.parse('2026-12-20T16:59:59.999Z'));
  });
  it('hạn nợ theo tháng: chốt cuối tháng giờ VN rồi cộng N ngày', () => {
    const d = Date.parse('2026-12-31T17:30:00Z'); // 00:30 ngày 01/01/2027 giờ VN → thuộc tháng 1
    expect(dueAt(d, 0, 'monthly')).toBe(Date.parse('2027-01-31T16:59:59.999Z'));
    expect(dueAt(d, 15, 'monthly')).toBe(Date.parse('2027-02-15T16:59:59.999Z'));
    expect(dueAt(Date.parse('2026-12-31T16:00:00Z'), 0, 'monthly')).toBe(Date.parse('2026-12-31T16:59:59.999Z')); // 23:00 ngày 31/12
  });
  it('trả tiền được trừ vào đơn hạn sớm nhất; quá hạn tính đúng', () => {
    const o = (code: string, total: number, at: string) => ({ code, total, delivered_at: Date.parse(at), debt_days: 10, debt_mode: 'per_order' as const });
    const l = computeLedger([o('B', 500, '2026-12-05T03:00:00Z'), o('A', 300, '2026-11-01T03:00:00Z')], 400, Date.parse('2026-12-20T03:00:00Z'));
    expect(l.lines.map((x) => [x.code, x.remaining])).toEqual([['A', 0], ['B', 400]]);
    expect(l.owed).toBe(400); expect(l.overdue).toBe(400); // B hạn 15/12 đã qua
  });
  it('dayRange: ngày kết thúc gồm cả ngày đó', () => {
    const r = dayRange('2026-12-20')!;
    expect(r.start).toBe(Date.parse('2026-12-19T17:00:00Z')); expect(r.end).toBe(Date.parse('2026-12-20T16:59:59.999Z'));
    expect(dayRange('20/12/2026')).toBeNull();
  });
});

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO categories (id, slug, name, created_at, updated_at) VALUES ('cgp','khoan-gp','K',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO warehouses (id, code, name, is_default, created_at) VALUES ('wgp','KHOGP','Kho',1,?)").bind(now),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('pgp1','khoan-gp1','Máy khoan GP1','cgp',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, price_dealer, allow_backorder, created_at, updated_at) VALUES ('vg1','pgp1','GP1',100000,NULL,1,?,?)").bind(now, now),
    env.DB.prepare("INSERT INTO customer_accounts (id, email, name, type, created_at) VALUES ('gp1','daily-b@dealer.test','Đại lý B','dealer',?), ('gp2','le-b@retail.test','Lẻ B','retail',?)").bind(now, now),
  ]);
  const owner = await createFirstOwner(env.DB, { email: 'chu-gp@toyoko.vn', name: 'Chủ', password: 'mat-khau-dai-123' });
  staffId = (await env.DB.prepare('SELECT id FROM staff WHERE email = ?').bind('chu-gp@toyoko.vn').first<{ id: string }>())!.id; void owner;
  await saveGroup(env.DB, staffId, null, { name: 'Đại lý bạc', discount_percent: '10', debt_days: '30', debt_mode: 'per_order', credit_limit: '250000', is_active: 'on' });
  groupId = (await env.DB.prepare("SELECT id FROM customer_groups WHERE name = 'Đại lý bạc'").first<{ id: string }>())!.id;
  tok = await tokenFor('gp1');
});

describe('nhóm khách, chiết khấu, công nợ', () => {
  it('tên nhóm trùng và dữ liệu sai bị từ chối', async () => {
    await expect(saveGroup(env.DB, staffId, null, { name: 'Đại lý bạc', discount_percent: '5' })).rejects.toThrow();
    await expect(saveGroup(env.DB, staffId, null, { name: 'Nhóm X', discount_percent: '80' })).rejects.toThrow();
    await expect(saveGroup(env.DB, staffId, null, { name: 'Nhóm Y', debt_days: '-1' })).rejects.toThrow();
  });
  it('nhóm có hiệu lực đúng ngày bắt đầu và kết thúc (giờ VN)', async () => {
    await assignGroup(env.DB, staffId, 'gp1', { group_id: groupId, starts_on: '2026-12-01', ends_on: '2026-12-31' });
    expect(await activeTerms(env.DB, 'gp1', Date.parse('2026-11-30T16:59:59.999Z'))).toBeNull(); // 23:59 ngày 30/11
    expect((await activeTerms(env.DB, 'gp1', Date.parse('2026-11-30T17:00:00Z')))!.name).toBe('Đại lý bạc'); // 00:00 ngày 01/12
    expect((await activeTerms(env.DB, 'gp1', Date.parse('2026-12-31T16:59:59.999Z')))!.discount_percent).toBe(10); // 23:59 ngày 31/12
    expect(await activeTerms(env.DB, 'gp1', Date.parse('2026-12-31T17:00:00Z'))).toBeNull();
    await assignGroup(env.DB, staffId, 'gp1', { group_id: groupId, starts_on: '2020-01-01' }); // không có ngày kết thúc
    expect(await activeTerms(env.DB, 'gp1')).not.toBeNull();
    await expect(assignGroup(env.DB, staffId, 'gp1', { group_id: groupId, starts_on: '2026-12-31', ends_on: '2026-12-01' })).rejects.toThrow();
  });
  it('báo giá có chiết khấu nhóm và thông tin công nợ; khách lẻ không có', async () => {
    const q = await (await post('/cart/quote', { items: [{ variantId: 'vg1', quantity: 2 }] }, tok)).json() as { data: { subtotal: number; discount: number; total: number; credit: { days: number; remaining: number } | null; group: { name: string } } };
    expect(q.data.subtotal).toBe(200000); expect(q.data.discount).toBe(20000); expect(q.data.group.name).toBe('Đại lý bạc');
    expect(q.data.credit).toMatchObject({ days: 30, remaining: 250000 });
    const r = await (await post('/cart/quote', { items: [{ variantId: 'vg1', quantity: 2 }] }, await tokenFor('gp2'))).json() as { data: { discount: number; credit: unknown } };
    expect(r.data.discount).toBe(0); expect(r.data.credit).toBeNull();
  });
  it('nhận số tiền có dấu chấm hàng nghìn, không hiểu nhầm số lẻ', async () => {
    const f = { name: 'Nhóm có dấu chấm', discount_percent: '0', debt_days: '0', credit_limit: '50.000.000', free_ship_threshold: '1.500.000', rank_min_sales: '100.000.000' };
    await saveGroup(env.DB, staffId, null, f);
    const g = await env.DB.prepare('SELECT credit_limit, free_ship_threshold, rank_min_sales FROM customer_groups WHERE name = ?').bind(f.name).first();
    expect(g).toEqual({ credit_limit: 50_000_000, free_ship_threshold: 1_500_000, rank_min_sales: 100_000_000 });
    await env.DB.prepare('DELETE FROM customer_groups WHERE name = ?').bind(f.name).run();
    await expect(saveGroup(env.DB, staffId, null, { ...f, discount_percent: '1.5' })).rejects.toThrow('Chiết khấu');
  });

  it('ghi nợ: chốt điều khoản vào đơn, kiểm hạn mức, không cho khách ngoài nhóm', async () => {
    const ok = await post('/orders', order('0938895951', true, 2), tok); // 200.000 - 10% = 180.000
    expect(ok.status).toBe(201);
    const code = ((await ok.json()) as { data: { code: string; total: number; status: string } }).data;
    const ship = code.total - 180000; expect(ship).toBeGreaterThanOrEqual(0); // 200.000 - 10% = 180.000 cộng phí ship
    expect(code.total).toBe(180000 + ship); expect(code.status).toBe('pending_confirm');
    const row = await env.DB.prepare('SELECT on_credit, group_name, group_discount, debt_days, debt_mode, payment_method, customer_type FROM orders WHERE code = ?').bind(code.code).first();
    expect(row).toEqual({ on_credit: 1, group_name: 'Đại lý bạc', group_discount: 20000, debt_days: 30, debt_mode: 'per_order', payment_method: 'cod', customer_type: 'dealer' });
    const over = await post('/orders', order('0938895952', true, 1), tok); // đơn thứ hai cộng đơn đầu vượt 250.000
    expect(over.status).toBe(422); expect(((await over.json()) as { error: { code: string } }).error.code).toBe('credit_limit');
    const lt = await post('/orders', order('0938895953', true), await tokenFor('gp2'));
    expect(lt.status).toBe(422);
    expect((await post('/orders', order('0938895954', true))).status).toBe(422);
    // đổi nhóm sau đó không đổi đơn đã đặt
    await saveGroup(env.DB, staffId, groupId, { name: 'Đại lý bạc', discount_percent: '30', debt_days: '5', debt_mode: 'monthly', credit_limit: '0', is_active: 'on' });
    expect((await env.DB.prepare('SELECT debt_days, group_discount FROM orders WHERE code = ?').bind(code.code).first())).toEqual({ debt_days: 30, group_discount: 20000 });
    // giao hàng → xuất hiện trong công nợ với hạn theo điều khoản đã chốt
    const delivered = Date.now() - 40 * 86_400_000;
    await env.DB.prepare("UPDATE orders SET status = 'delivered', delivered_at = ? WHERE code = ?").bind(delivered, code.code).run();
    const led = await accountLedger(env.DB, 'gp1');
    expect(led.ledger.owed).toBe(code.total); expect(led.ledger.overdue).toBe(code.total); // quá hạn 10 ngày
    const admin = async (path: string) => (await (exports as { default: Fetcher }).default.fetch(`https://shop.test/quan-tri/cong-no${path}`, { headers: { cookie: `qp_admin=${await login(env.DB, 'chu-gp@toyoko.vn', 'mat-khau-dai-123', '8.8.8.9', 't')}` } })).text();
    expect(await admin('?loc=qua-han')).toContain('Trễ ');
    expect(await admin('?q=khong-ton-tai')).toContain('Không có khách phù hợp');
    expect(await admin('/gp1?thu=all')).toContain(`name="amount" inputmode="numeric" autocomplete="off" value="${code.total.toLocaleString('vi-VN')}"`);
    expect(await admin('/gp1')).toContain('name="amount" inputmode="numeric" autocomplete="off" value="" required');
    expect((await debtSummary(env.DB)).map((r) => r.email)).toContain('daily-b@dealer.test');
    await expect(recordDebtPayment(env.DB, staffId, 'gp1', { amount: 999999, method: 'cash' })).rejects.toThrow();
    await expect(recordDebtPayment(env.DB, staffId, 'gp1', { amount: 0, method: 'cash' })).rejects.toThrow();
    await recordDebtPayment(env.DB, staffId, 'gp1', { amount: 100000, method: 'bank_transfer', note: 'CK lần 1' });
    expect((await accountLedger(env.DB, 'gp1')).ledger.owed).toBe(code.total - 100000);
    await recordDebtPayment(env.DB, staffId, 'gp1', { amount: code.total - 100000, method: 'cash' });
    expect((await accountLedger(env.DB, 'gp1')).ledger.owed).toBe(0);
    expect((await debtSummary(env.DB)).map((r) => r.email)).not.toContain('daily-b@dealer.test');
  });
  it('trang quản trị: nhóm, công nợ và phân quyền', async () => {
    const h = await hashPassword('mat-khau-ban-789');
    await env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('gp-s','ban-gp@toyoko.vn','Bán',?,'role_sales',?,?)").bind(h, now, now).run();
    const web = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
    const ck = async (e: string, p: string, ip: string) => `qp_admin=${await login(env.DB, e, p, ip, 't')}`;
    const owner = await ck('chu-gp@toyoko.vn', 'mat-khau-dai-123', '8.8.8.1'); const sales = await ck('ban-gp@toyoko.vn', 'mat-khau-ban-789', '8.8.8.2');
    expect(await (await web('/quan-tri/nhom-khach', { headers: { cookie: owner } })).text()).toContain('Đại lý bạc');
    const page = await (await web('/quan-tri/nhom-khach', { headers: { cookie: owner } })).text();
    expect(page).toContain('data-dialog="group-new"'); // nút tạo nhóm ở đầu trang
    expect(await (await web('/quan-tri/nhom-khach?q=khong-co-nhom-nay', { headers: { cookie: owner } })).text()).toContain('Không có nhóm phù hợp');
    // Trùng tên: pop up mở lại, giữ nội dung đã gõ
    const token = /name="_csrf" value="([^"]+)"/.exec(page)![1]!;
    const dup = await web('/quan-tri/nhom-khach', { method: 'POST', headers: { cookie: owner, 'content-type': 'application/x-www-form-urlencoded', origin: 'https://shop.test' }, body: new URLSearchParams({ _csrf: token, name: 'Đại lý bạc', note: 'ghi chu giu lai' }).toString() });
    expect(dup.status).toBe(409);
    expect(await dup.text()).toContain('value="ghi chu giu lai"');
    expect((await web('/quan-tri/cong-no', { headers: { cookie: owner } })).status).toBe(200);
    expect((await web('/quan-tri/cong-no/gp1', { headers: { cookie: owner } })).status).toBe(200);
    expect((await web('/quan-tri/cong-no', { headers: { cookie: sales } })).status).toBe(403); // bán hàng không xem công nợ
    expect((await web('/quan-tri/nhom-khach', { headers: { cookie: sales } })).status).toBe(200);
    const csrf = /name="_csrf" value="([^"]+)"/.exec(await (await web('/quan-tri/nhom-khach', { headers: { cookie: sales } })).text())?.[1] ?? /name="_csrf" value="([^"]+)"/.exec(await (await web('/quan-tri/don-hang', { headers: { cookie: sales } })).text())![1]!;
    const res = await web('/quan-tri/nhom-khach', { method: 'POST', headers: { cookie: sales, 'content-type': 'application/x-www-form-urlencoded', origin: 'https://shop.test' }, body: new URLSearchParams({ _csrf: csrf, name: 'Trái phép' }).toString() });
    expect(res.status).toBe(403);
  });
});
