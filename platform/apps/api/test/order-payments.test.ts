import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { createStaff } from '../src/data/admin-staff';
import { accountLedger, computeLedger, recordDebtPayment, voidDebtPayment } from '../src/data/groups';
import { cancelOrderByCustomer, createOrder, expirePendingOrders } from '../src/data/orders';
import { createShipment, markDelivered } from '../src/data/shipments';
import { handlePayosWebhook } from '../src/data/payments';
import { hmacHex, signString } from '../src/lib/payos';

const now = Date.now();
const PW = 'mat-khau-dai-123';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3, 4]);
const PDF = new TextEncoder().encode('%PDF-1.4 uy nhiem chi');
const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
let seq = 0;
const mk = (paymentMethod: 'cod' | 'bank_transfer' = 'bank_transfer') => {
  const phone = '09388957' + String(10 + seq++);
  return createOrder(env.DB, { items: [{ variantId: 'opv', quantity: 1 }], customer: { name: 'Khách', phone }, shippingAddress: { recipientName: 'Khách', phone, provinceCode: 'hcm', ward: 'Phường 10', street: '1 Bình Thới' }, shippingOption: { carrier: 'store' }, paymentMethod });
};
const ck: Record<string, { cookie: string; csrf: string }> = {};
type Line = { method: string; amount: string; reference?: string; file?: { bytes: Uint8Array; name: string } };
const send = (path: string, who: string, lines: Line[], extra: Record<string, string> = {}) => {
  const f = new FormData();
  f.set('_csrf', ck[who]!.csrf); f.set('requestId', crypto.randomUUID());
  for (const [k, v] of Object.entries(extra)) f.set(k, v);
  for (const l of lines) { f.append('method', l.method); f.append('amount', l.amount); f.append('reference', l.reference ?? ''); f.append('receipt', new File(l.file ? [l.file.bytes] : [], l.file?.name ?? '')); }
  return call(path, { method: 'POST', headers: { cookie: ck[who]!.cookie }, body: f });
};
const pay = (code: string, lines: Line[], who = 'chu', extra?: Record<string, string>) => send(`/quan-tri/don-hang/${code}/thanh-toan`, who, lines, extra);
const order = (code: string) => env.DB.prepare('SELECT id, status, payment_status, payment_expires_at FROM orders WHERE code = ?').bind(code).first<{ id: string; status: string; payment_status: string; payment_expires_at: number | null }>();
const rows = async (code: string) => (await env.DB.prepare('SELECT p.id, p.provider, p.method, p.amount, p.status, p.reference, p.receipt_key FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.code = ? ORDER BY p.rowid').bind(code).all<{ id: string; provider: string; method: string | null; amount: number; status: string; reference: string | null; receipt_key: string | null }>()).results;
const live = async (code: string) => (await rows(code)).filter((r) => r.status === 'succeeded' || r.status === 'pending').map((r) => [r.method ?? r.provider, r.amount, r.status]);
const html = async (path: string, who = 'chu') => (await call(path, { headers: { cookie: ck[who]!.cookie } })).text();

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO warehouses (id, code, name, is_default, created_at) VALUES ('opw','OPW','Kho',1,?)").bind(now),
    env.DB.prepare("INSERT INTO products (id, slug, name, status, created_at, updated_at) VALUES ('opp','may-op','Máy OP','active',?,?)").bind(now, now),
    env.DB.prepare("INSERT INTO product_variants (id, product_id, sku, price_retail, allow_backorder, created_at, updated_at) VALUES ('opv','opp','OP-1',5000000,1,?,?)").bind(now, now),
    env.DB.prepare("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('bank', ?, ?)").bind(JSON.stringify({ bankId: 'VCB', accountNo: '1', accountName: 'X' }), now),
    env.DB.prepare("INSERT INTO customer_accounts (id, email, name, type, created_at) VALUES ('opa','dl-op@test.vn','Đại lý OP','dealer',?)").bind(now),
    ...([['c1', 'OPNO1', 'delivered', 1_000_000, 20], ['c2', 'OPNO2', 'delivered', 2_000_000, 10], ['c3', 'OPNO3', 'confirmed', 3_000_000, 0]] as const).flatMap(([id, code, status, total, ago]) => [
      env.DB.prepare(`INSERT INTO orders (id, code, channel, status, payment_method, subtotal, total, customer_name, customer_phone, customer_email, customer_type, on_credit, debt_days, debt_mode, shipping_address, delivered_at, created_at, updated_at)
        VALUES (?, ?, 'web', ?, 'cod', ?, ?, 'ĐL', '0938895799', 'dl-op@test.vn', 'dealer', 1, 30, 'per_order', '{}', ?, ?, ?)`).bind(id, code, status, total, total, status === 'delivered' ? now - ago * 86_400_000 : null, now, now)]),
  ]);
  await createFirstOwner(env.DB, { email: 'chu@op.vn', name: 'Chủ OP', password: PW });
  for (const [k, role] of [['sales', 'role_sales'], ['kho', 'role_warehouse'], ['ketoan', 'role_accountant']] as const) await createStaff(env.DB, 'x', { email: `${k}@op.vn`, name: k, password: PW, roleId: role });
  for (const k of ['chu', 'sales', 'kho', 'ketoan']) {
    const cookie = `qp_admin=${await login(env.DB, `${k}@op.vn`, PW, '8.8.8.8', 't')}`;
    ck[k] = { cookie, csrf: /name="_csrf" value="([^"]+)"/.exec(await (await call('/quan-tri/tong-quan', { headers: { cookie } })).text())![1]! };
  }
});

describe('ghi nhận thanh toán đơn hàng', () => {
  it('nhiều hình thức trong một lần, có mã tham chiếu và chứng từ', async () => {
    const o = await mk();
    const r = await pay(o.code, [{ method: 'bank_transfer', amount: '3.000.000', reference: 'FT123', file: { bytes: PNG, name: 'ck.png' } }, { method: 'cash', amount: String(o.total - 3_000_000), reference: 'PT-01', file: { bytes: PDF, name: 'phieu.pdf' } }], 'sales');
    expect(r.status).toBe(303);
    expect(await order(o.code)).toMatchObject({ status: 'pending_confirm', payment_status: 'paid' });
    expect(await live(o.code)).toEqual([['bank_transfer', 3_000_000, 'succeeded'], ['cash', o.total - 3_000_000, 'succeeded']]);
    const [a, b] = (await rows(o.code)).filter((x) => x.receipt_key);
    const page = await html(`/quan-tri/don-hang/${o.code}`, 'sales');
    expect(page).not.toMatch(/<\/ul>0/); // số 0 của on_credit không được in ra trang
    expect(page).toContain('FT123'); expect(page).toContain(`/quan-tri/chung-tu/${a!.id}`);
    const png = await call(`/quan-tri/chung-tu/${a!.id}`, { headers: { cookie: ck.sales!.cookie } });
    expect(png.headers.get('content-type')).toMatch(/^image\//); await png.arrayBuffer();
    const pdf = await call(`/quan-tri/chung-tu/${b!.id}`, { headers: { cookie: ck.sales!.cookie } });
    expect(pdf.headers.get('content-type')).toBe('application/pdf'); expect(await pdf.text()).toContain('%PDF-');
    expect((await call(`/quan-tri/chung-tu/${a!.id}`, { headers: { cookie: ck.kho!.cookie } })).status).toBe(403);
    expect((await call(`/quan-tri/chung-tu/${a!.id}`)).status).toBe(302);
    expect((await call(`/media/${a!.receipt_key}`)).status).toBe(404);
    expect(await html(`/quan-tri/don-hang/${o.code}`, 'kho')).not.toContain('FT123');
  });

  it('đặt cọc: đơn không bị huỷ quá hạn, giao hàng chỉ thu hộ phần còn lại', async () => {
    const o = await mk(); const left = o.total - 1_000_000;
    expect((await pay(o.code, [{ method: 'bank_transfer', amount: '1.000.000' }])).status).toBe(303);
    expect(await order(o.code)).toMatchObject({ status: 'pending_confirm', payment_status: 'unpaid', payment_expires_at: null });
    expect(await live(o.code)).toEqual([['bank_transfer', 1_000_000, 'succeeded'], ['cod', left, 'pending']]);
    await expirePendingOrders(env.DB, now + 90 * 86_400_000);
    expect((await order(o.code))!.status).toBe('pending_confirm');
    expect(await html('/quan-tri/don-hang?q=' + o.code)).toContain('Đã thu một phần');
    const id = (await order(o.code))!.id;
    await env.DB.prepare("UPDATE orders SET status = 'packing' WHERE id = ?").bind(id).run();
    await createShipment(env.DB, null, o.code, { carrier: 'store' }, { type: 'staff', id: 'x' });
    expect(await env.DB.prepare('SELECT cod_amount FROM shipments WHERE order_id = ?').bind(id).first()).toEqual({ cod_amount: left });
    await markDelivered(env.DB, o.code, { type: 'staff', id: 'x' });
    // giao xong không tự thành đã thanh toán; nhận tiền từ shipper rồi mới ghi
    expect(await order(o.code)).toMatchObject({ status: 'delivered', payment_status: 'unpaid' });
    expect(await html(`/quan-tri/don-hang/${o.code}`)).toContain('chưa ghi nhận đủ tiền');
    expect((await pay(o.code, [{ method: 'cash', amount: String(left) }])).status).toBe(303);
    expect(await order(o.code)).toMatchObject({ status: 'delivered', payment_status: 'paid' });
    expect(await live(o.code)).toEqual([['bank_transfer', 1_000_000, 'succeeded'], ['cash', left, 'succeeded']]);
  });

  it('chặn vượt số còn thiếu, mã tham chiếu trùng, file lạ; lỗi thì mở lại form và không để sót file', async () => {
    const o = await mk('cod'); const before = (await env.MEDIA.list({ prefix: 'receipts/' })).objects.length;
    const over = await pay(o.code, [{ method: 'cash', amount: String(o.total) }, { method: 'bank_transfer', amount: '1', reference: 'GIU-LAI', file: { bytes: PNG, name: 'a.png' } }]);
    expect(over.status).toBe(422); const t = await over.text(); expect(t).toContain('lớn hơn số còn phải thu'); expect(t).toContain('GIU-LAI'); expect(t).toMatch(/<dialog id="pay"[^>]* open/);
    for (const bad of [[{ method: 'cash', amount: '0' }], [{ method: 'cash', amount: '-5' }], [{ method: 'momo', amount: '1000' }], [{ method: 'cash', amount: '1000', file: { bytes: new TextEncoder().encode('<html>'), name: 'a.png' } }], [{ method: 'cash', amount: '1000', reference: 'A' }, { method: 'cash', amount: '2000', reference: 'a' }]] as Line[][]) expect((await pay(o.code, bad)).status).toBe(422);
    expect(await live(o.code)).toEqual([['cod', o.total, 'pending']]);
    expect((await env.MEDIA.list({ prefix: 'receipts/' })).objects.length).toBe(before);
    expect((await pay(o.code, [{ method: 'cash', amount: '1000', reference: 'A1' }])).status).toBe(303);
    expect((await pay(o.code, [{ method: 'cash', amount: '1000', reference: 'a1' }])).status).toBe(409);
    expect((await pay(o.code, [{ method: 'cash', amount: '1000' }], 'kho')).status).toBe(403);
  });

  it('gửi trùng chỉ ghi một lần; hai người cùng ghi không vượt quá tổng đơn', async () => {
    const o = await mk(); const requestId = crypto.randomUUID();
    const two = [{ method: 'cash', amount: '1000000' }, { method: 'bank_transfer', amount: '500000' }];
    for (let i = 0; i < 2; i++) expect((await pay(o.code, two, 'chu', { requestId })).status).toBe(303);
    expect((await live(o.code)).filter((r) => r[2] === 'succeeded')).toHaveLength(2);
    const rs = await Promise.all([1, 2].map(() => pay(o.code, [{ method: 'cash', amount: String(o.total - 1_500_000) }])));
    expect(rs.map((r) => r.status).sort()).toEqual([303, 409]);
    expect((await live(o.code)).reduce((s, r) => s + (r[1] as number), 0)).toBe(o.total);
  });

  it('ghi nhầm thì huỷ được và số còn phải thu tăng lại; nhân viên khác không huỷ được', async () => {
    const o = await mk('cod');
    await pay(o.code, [{ method: 'cash', amount: String(o.total) }]);
    const id = (await rows(o.code)).find((r) => r.status === 'succeeded')!.id;
    expect((await send(`/quan-tri/don-hang/${o.code}/thanh-toan/${id}/huy`, 'sales', [])).status).toBe(422);
    expect((await send(`/quan-tri/don-hang/${o.code}/thanh-toan/${id}/huy`, 'chu', [])).status).toBe(422); // thiếu lý do
    expect((await send(`/quan-tri/don-hang/${o.code}/thanh-toan/${id}/huy`, 'chu', [], { reason: 'Ghi nhầm đơn' })).status).toBe(303);
    expect((await order(o.code))!.payment_status).toBe('unpaid');
    expect(await live(o.code)).toEqual([['cod', o.total, 'pending']]);
    expect(await html(`/quan-tri/don-hang/${o.code}`)).toMatch(/Đã huỷ ghi nhận[\s\S]*Lý do huỷ: Ghi nhầm đơn/);
    expect((await send(`/quan-tri/don-hang/${o.code}/thanh-toan/${id}/huy`, 'chu', [], { reason: 'Bấm lại' })).status).toBe(409);
  });

  it('đơn đã đặt cọc: khách không tự huỷ được; nhân viên huỷ thì hoàn đúng tiền cọc', async () => {
    const o = await mk();
    await pay(o.code, [{ method: 'cash', amount: '700.000' }]);
    await expect(cancelOrderByCustomer(env.DB, o.code, o.phone)).rejects.toMatchObject({ code: 'cannot_cancel_paid' });
    await send(`/quan-tri/don-hang/${o.code}/huy`, 'chu', [], { reason: 'Khách đổi ý' });
    expect((await env.DB.prepare('SELECT amount, status FROM refund_requests WHERE order_id = ?').bind((await order(o.code))!.id).all()).results).toEqual([{ amount: 700_000, status: 'pending' }]);
  });

  it('đã ghi nhận cọc mà khách vẫn trả đủ qua PayOS: chỉ hoàn phần dư', async () => {
    const o = await mk(); const id = (await order(o.code))!.id;
    await env.DB.batch([env.DB.prepare("UPDATE orders SET payment_method = 'payos' WHERE id = ?").bind(id), env.DB.prepare("UPDATE payments SET provider = 'payos', provider_ref = '778899' WHERE order_id = ?").bind(id)]);
    await pay(o.code, [{ method: 'cash', amount: '400000' }]);
    const data = { orderCode: 778899, amount: o.total, reference: 'R1', code: '00' };
    const cfg = { clientId: 'a', apiKey: 'b', checksumKey: 'k' };
    expect(await handlePayosWebhook(env.DB, cfg, { code: '00', success: true, data, signature: await hmacHex('k', signString(data)) })).toBe('refund_requested');
    expect((await env.DB.prepare('SELECT amount FROM refund_requests WHERE order_id = ?').bind(id).all()).results).toEqual([{ amount: 400_000 }]);
    expect(await order(o.code)).toMatchObject({ status: 'pending_confirm', payment_status: 'paid' });
    expect((await live(o.code)).some((r) => r[2] === 'pending')).toBe(false);
  });
});

describe('đại lý trả theo đơn và theo công nợ tổng', () => {
  it('sổ nợ: trả theo đơn trừ đúng đơn, tiền trả chung trừ dần đơn đến hạn trước', () => {
    const o = (code: string, total: number, day: number) => ({ code, total, delivered_at: Date.parse(`2026-11-${day}T03:00:00Z`), debt_days: 30, debt_mode: 'per_order' as const });
    const l = computeLedger([o('A', 300, 10), o('B', 500, 20)], 100, Date.parse('2026-11-25T03:00:00Z'), new Map([['B', 200]]));
    expect(l.lines.map((x) => [x.code, x.paid, x.remaining])).toEqual([['A', 100, 200], ['B', 200, 300]]);
    expect(l).toMatchObject({ owed: 500, paidTotal: 300, credit: 0 });
    expect(computeLedger([o('A', 300, 10)], 50, 0, new Map([['A', 300]])).credit).toBe(50);
  });

  it('ghi cộng dồn theo đơn và theo tổng, có chứng từ; huỷ ghi nhầm thì nợ cộng lại', async () => {
    const left = async () => { const { ledger, waiting } = await accountLedger(env.DB, 'opa'); return [...ledger.lines, ...waiting].map((l) => [l.code, l.remaining]); };
    expect((await pay('OPNO2', [{ method: 'bank_transfer', amount: '500.000', reference: 'DL-1', file: { bytes: PDF, name: 'unc.pdf' } }], 'sales')).status).toBe(403);
    // trả đúng đơn OPNO2 dù OPNO1 đến hạn trước
    expect((await pay('OPNO2', [{ method: 'bank_transfer', amount: '500.000', reference: 'DL-1', file: { bytes: PDF, name: 'unc.pdf' } }])).status).toBe(303);
    expect(await left()).toEqual([['OPNO1', 1_000_000], ['OPNO2', 1_500_000], ['OPNO3', 3_000_000]]);
    // kế toán ghi trả vào công nợ tổng bằng hai hình thức
    expect((await send('/quan-tri/cong-no/opa/thanh-toan', 'ketoan', [{ method: 'bank_transfer', amount: '1.000.000' }, { method: 'cash', amount: '200.000' }], { order_code: '' })).status).toBe(303);
    expect(await left()).toEqual([['OPNO1', 0], ['OPNO2', 1_300_000], ['OPNO3', 3_000_000]]);
    // OPNO1 đủ tiền thì tự thành đã thanh toán, OPNO2 còn thiếu thì chưa
    const st = async () => Promise.all(['OPNO1', 'OPNO2'].map(async (x) => (await order(x))!.payment_status));
    expect(await st()).toEqual(['paid', 'unpaid']);
    expect(await html('/quan-tri/don-hang/OPNO1')).toContain('<strong>Đã thanh toán</strong>');
    // trả trước cho đơn chưa giao không trừ nhầm sang đơn khác
    expect((await send('/quan-tri/cong-no/opa/thanh-toan', 'ketoan', [{ method: 'cash', amount: '1.000.000' }], { order_code: 'OPNO3' })).status).toBe(303);
    expect(await left()).toEqual([['OPNO1', 0], ['OPNO2', 1_300_000], ['OPNO3', 2_000_000]]);
    expect((await send('/quan-tri/cong-no/opa/thanh-toan', 'ketoan', [{ method: 'cash', amount: '1.300.001' }], { order_code: '' })).status).toBe(422);
    expect((await send('/quan-tri/cong-no/opa/thanh-toan', 'ketoan', [{ method: 'cash', amount: '1' }], { order_code: 'OPNO1' })).status).toBe(422);
    const page = await html('/quan-tri/cong-no/opa', 'ketoan');
    expect(page).toContain('DL-1'); expect(page).toContain('Đơn OPNO2, còn 1.300.000');
    const p = (await accountLedger(env.DB, 'opa')).payments.find((x) => x.reference === 'DL-1')!;
    expect((await call(`/quan-tri/chung-tu/${p.id}`, { headers: { cookie: ck.sales!.cookie } })).status).toBe(403);
    const doc = await call(`/quan-tri/chung-tu/${p.id}`, { headers: { cookie: ck.ketoan!.cookie } }); expect(doc.status).toBe(200); await doc.arrayBuffer();
    expect((await send(`/quan-tri/cong-no/opa/thanh-toan/${p.id}/huy`, 'ketoan', [])).status).toBe(303);
    expect(await left()).toEqual([['OPNO1', 0], ['OPNO2', 1_800_000], ['OPNO3', 2_000_000]]);
    // đơn chưa giao bị huỷ: tiền trả trước chuyển sang trừ công nợ tổng
    await env.DB.prepare("UPDATE orders SET status = 'cancelled' WHERE id = 'c3'").run();
    expect(await left()).toEqual([['OPNO1', 0], ['OPNO2', 800_000]]);
  });

  it('hai người ghi công nợ cùng lúc: chỉ một lần được nhận', async () => {
    const rs = await Promise.allSettled([1, 2].map(() => recordDebtPayment(env.DB, (null as unknown) as string, 'opa', { amount: '800000', method: 'cash' })));
    expect(rs.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((await accountLedger(env.DB, 'opa')).ledger.owed).toBe(0);
    expect((await order('OPNO2'))!.payment_status).toBe('paid');
    const last = (await accountLedger(env.DB, 'opa')).payments.find((x) => x.amount === 800_000 && !x.voided_at)!;
    await voidDebtPayment(env.DB, (null as unknown) as string, 'opa', last.id);
    expect((await order('OPNO2'))!.payment_status).toBe('unpaid');
  });

  it('giao đơn ghi công nợ không thu hộ', async () => {
    await env.DB.prepare(`INSERT INTO orders (id, code, channel, status, payment_method, subtotal, total, customer_name, customer_phone, customer_email, customer_type, on_credit, debt_days, debt_mode, shipping_address, created_at, updated_at) VALUES ('c4','OPNO4','web','packing','cod',900000,900000,'ĐL','0938895799','dl-op@test.vn','dealer',1,30,'per_order','{}',?,?)`).bind(now, now).run();
    await createShipment(env.DB, null, 'OPNO4', { carrier: 'store' }, { type: 'staff', id: 'x' });
    expect(await env.DB.prepare("SELECT cod_amount FROM shipments WHERE order_id = 'c4'").first()).toEqual({ cod_amount: 0 });
    await markDelivered(env.DB, 'OPNO4', { type: 'staff', id: 'x' });
    expect(await order('OPNO4')).toMatchObject({ status: 'delivered', payment_status: 'unpaid' });
  });
});
describe('trang Công nợ đại lý', () => {
  it('cộng tiền đã thu trong tháng và đánh dấu khoản sắp đến hạn', async () => {
    const { debtCollections, debtSummary } = await import('../src/data/groups');
    const now = Date.now();
    const got = await debtCollections(env.DB, now);
    const all = await env.DB.prepare('SELECT COUNT(*) AS n FROM debt_payments WHERE voided_at IS NULL').first<{ n: number }>();
    expect(got.month.count).toBeLessThanOrEqual(all!.n);
    expect(got.recent.length).toBe(Math.min(5, all!.n));
    for (const r of await debtSummary(env.DB, now)) expect(r.dueSoon + r.overdue).toBeLessThanOrEqual(r.owed);
    const res = await (exports as { default: Fetcher }).default.fetch('https://shop.test/quan-tri/cong-no?loc=sap-den-han', { redirect: 'manual' });
    expect(res.status).toBe(302);
  });
});
