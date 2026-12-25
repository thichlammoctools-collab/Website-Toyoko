import { beforeAll, describe, expect, it, vi } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { createStaff } from '../src/data/admin-staff';
import { recordDebtPayment, voidDebtPayment } from '../src/data/groups';
import { vnMonth } from '../src/lib/vn-time';
import { recordOrderPayment, voidOrderPayment } from '../src/data/order-payments';
import type { PayInput } from '../src/data/receipts';
import { completeRefund, handlePayosWebhook } from '../src/data/payments';
import { hmacHex, signString } from '../src/lib/payos';
import { eventText, levelText, sendBonusPushes, subscribe } from '../src/data/bonus-push';
import { bonusBoard, monthStart, myBonus, planMonths, resultOf, bonusEvents, savePlan, share, shareLeft, shiftMonth, type Plan } from '../src/data/bonus';
import { staffCancel, staffPacked } from '../src/data/admin-orders';
import { createShipment, markDelivered, markReturned, markReturning } from '../src/data/shipments';
import { assignDealers, setRetailSale } from '../src/data/sales-assign';
import { allowedEndpoint, b64u, encrypt, unb64u } from '../src/lib/webpush';

const PW = 'mat-khau-dai-123'; const DAY = 86_400_000;
const now = Date.now(); const month = vnMonth(now);
const app = (exports as { default: Fetcher }).default;
const id: Record<string, string> = {}; const ck: Record<string, string> = {};
const get = (path: string, who: string) => app.fetch(`https://shop.test${path}`, { redirect: 'manual', headers: ck[who] ? { cookie: ck[who]! } : {} });
const post = async (path: string, who: string, fields: Record<string, string>) => {
  const csrf = /name="_csrf" value="([^"]+)"/.exec(await (await get('/quan-tri/tong-quan', who)).text())![1]!;
  return app.fetch(`https://shop.test${path}`, { method: 'POST', redirect: 'manual', headers: { cookie: ck[who]!, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: csrf, ...fields }).toString() });
};
let n = 0;
/** Đơn 1.000.000đ tiền hàng + 30.000đ ship. */
const order = async (o: { dealer?: string; credit?: boolean; delivered?: boolean; goods?: number; ship?: number } = {}) => {
  const code = `SB${++n}`; const ship = o.ship ?? 30_000; const goods = o.goods ?? 1_000_000;
  await env.DB.prepare(`INSERT INTO orders (id, code, channel, status, payment_method, subtotal, shipping_fee, total, customer_name, customer_phone, customer_email, customer_type, on_credit, debt_days, debt_mode, shipping_address, delivered_at, created_at, updated_at)
    VALUES (?1, ?1, 'web', ?2, 'cod', ?3, ?4, ?5, 'Khách lẻ', '0938895799', ?6, ?7, ?8, 30, 'per_order', '{}', ?9, ?10, ?10)`)
    .bind(code, o.delivered ? 'delivered' : 'confirmed', goods, ship, goods + ship, o.dealer ? `${o.dealer.toUpperCase()}@kh.vn` : null, o.dealer ? 'dealer' : 'retail', o.credit ? 1 : 0, o.delivered ? now - DAY : null, now + n).run();
  return code;
};
const pay = (code: string, amount: number, at: number) => recordOrderPayment(env.DB, code, id.chu!, { requestId: crypto.randomUUID(), lines: [{ method: 'cash', amount, reference: null, file: null }], total: amount, paidAt: at, note: null } as unknown as PayInput, undefined, at);
const credits = async (code: string) => (await env.DB.prepare('SELECT staff_id, kind, amount FROM sales_credits WHERE order_id = ? ORDER BY rowid').bind(code).all<{ staff_id: string; kind: string; amount: number }>()).results.map((r) => [Object.keys(id).find((k) => id[k] === r.staff_id) ?? null, r.kind, r.amount]);
const plan = (o: Record<string, string> = {}) => ({ month, basis: 'sales', base_salary: '8.000.000', min_from: '2.000.000', min_rate: '1', hit_from: '3.000.000', hit_rate: '1,5', over_from: '5.000.000', over_rate: '2', ...o });

beforeAll(async () => {
  await createFirstOwner(env.DB, { email: 'chu@sb.vn', name: 'Chủ', password: PW });
  for (const [k, name, role] of [['ha', 'Thu Hà', 'role_sales'], ['bao', 'Quốc Bảo', 'role_sales'], ['kho', 'Thủ kho', 'role_warehouse']] as const) id[k] = await createStaff(env.DB, 'x', { email: `${k}@sb.vn`, name, password: PW, roleId: role });
  id.chu = (await env.DB.prepare("SELECT id FROM staff WHERE email = 'chu@sb.vn'").first<{ id: string }>())!.id;
  for (const k of ['chu', 'ha', 'bao', 'kho']) ck[k] = `qp_admin=${await login(env.DB, `${k}@sb.vn`, PW, '8.8.8.8', 't')}`;
  await env.DB.batch(['d1', 'd2', 'd3', 'd4', 'd5'].map((d) => env.DB.prepare("INSERT INTO customer_accounts (id, email, name, type, created_at) VALUES (?, ?, ?, 'dealer', 1)").bind(d, `${d}@kh.vn`, `Đại lý ${d}`)));
  await assignDealers(env.DB, id.chu!, ['d1', 'd2', 'd3', 'd5'], id.ha!);
  await setRetailSale(env.DB, id.chu!, id.bao!);
});

describe('mức thưởng', () => {
  const p: Plan = { month, basis: 'sales', base_salary: 0, min_from: 150, min_rate: 100, hit_from: 250, hit_rate: 150, over_from: 350, over_rate: 200 };
  it('đạt mức nào thì % của mức đó áp dụng cho toàn bộ doanh thu', () => {
    expect([-5, 0, 149, 150, 249, 250, 350].map((r) => resultOf(p, r).level)).toEqual(['none', 'none', 'none', 'min', 'min', 'hit', 'over']);
    const big = { ...p, min_from: 150e6, hit_from: 250e6, over_from: 350e6 };
    expect(resultOf(big, 268_500_000)).toMatchObject({ rate: 150, bonus: 4_027_500, next: { level: 'over', missing: 81_500_000 } });
    expect(resultOf(big, 149_999_999)).toMatchObject({ bonus: 0, next: { missing: 1 } });
    expect(resultOf(big, 400e6)).toMatchObject({ bonus: 8_000_000, next: null });
    expect(resultOf({ ...p, min_from: 0 }, 0).level).toBe('none');
  });
  it('tháng tính theo giờ Việt Nam và qua năm đúng', () => {
    expect([shiftMonth('2026-12', 1), shiftMonth('2027-01', -1)]).toEqual(['2027-01', '2026-12']);
    expect([vnMonth(monthStart('2027-01')), vnMonth(monthStart('2027-01') - 1)]).toEqual(['2027-01', '2026-12']);
  });
});

describe('doanh thu của sale', () => {
  it('thu một phần tính phần đã thu, phí ship không tính, khách lẻ về sale bán lẻ', async () => {
    const a = await order({ dealer: 'd1' });
    await pay(a, 400_000, now + 1); await pay(a, 630_000, now + 2);
    expect(await credits(a)).toEqual([['ha', 'payment', 400_000], ['ha', 'payment', 600_000]]);
    const b = await order(); await pay(b, 1_030_000, now + 3);
    expect(await credits(b)).toEqual([['bao', 'payment', 1_000_000]]);
  });
  it('huỷ khoản ghi nhầm trừ đúng sale đã được tính, dù đã đổi sale', async () => {
    const a = await order({ dealer: 'd2' });
    await pay(a, 500_000, now + 10);
    await assignDealers(env.DB, id.chu!, ['d2'], id.bao!);
    await pay(a, 530_000, now + 11);
    const first = await env.DB.prepare('SELECT id FROM payments WHERE order_id = ? AND created_at = ?').bind(a, now + 10).first<{ id: string }>();
    await voidOrderPayment(env.DB, a, first!.id, { id: id.chu!, canApprove: true }, 'Ghi nhầm', now + 12);
    // Còn 530.000đ, đều là tiền hàng: Bảo được 500.000 lúc thu, phần trừ rơi vào Hà.
    expect(await credits(a)).toEqual([['ha', 'payment', 500_000], ['bao', 'payment', 500_000], ['ha', 'void', -470_000]]);
  });
  it('hoàn tiền trừ doanh thu; hoàn khoản trả trùng thì không', async () => {
    const a = await order({ dealer: 'd1' }); await pay(a, 1_030_000, now + 20);
    const refund = async (amount: number, reason: string, at: number) => {
      const rid = crypto.randomUUID();
      await env.DB.prepare("INSERT INTO refund_requests (id, order_id, amount, reason, created_at) VALUES (?, ?, ?, ?, ?)").bind(rid, a, amount, reason, at).run();
      await completeRefund(env.DB, rid, { staffId: id.chu!, method: 'cash' }, at);
    };
    await refund(1_030_000, 'Khách thanh toán trùng cho cùng một đơn', now + 21);
    expect(await credits(a)).toHaveLength(1);
    await refund(200_000, 'Khách đổi ý', now + 22);
    expect((await credits(a)).at(-1)).toEqual(['ha', 'refund', -200_000]);
    await refund(830_000, 'Khách trả hàng', now + 23);
    expect((await credits(a)).reduce((s, r) => s + (r[2] as number), 0)).toBe(0);
  });
  it('khách chuyển khoản qua PayOS cũng được tính, báo lại lần hai không tính thêm', async () => {
    const a = await order(); const key = 'k-sb';
    await env.DB.prepare("INSERT INTO payments (id, order_id, provider, amount, status, provider_ref, created_at) VALUES ('sbp', ?, 'payos', 1030000, 'pending', '778899', ?)").bind(a, now).run();
    const data = { orderCode: 778899, amount: 1_030_000, code: '00', desc: 'success', reference: 'R1' };
    const body = { code: '00', desc: 'success', success: true, data, signature: await hmacHex(key, signString(data)) };
    for (let i = 0; i < 2; i++) await handlePayosWebhook(env.DB, { clientId: 'c', apiKey: 'a', checksumKey: key } as never, body as never);
    expect(await credits(a)).toEqual([['bao', 'payment', 1_000_000]]);
  });
  it('đơn công nợ chỉ tính khi đại lý trả tiền; gửi lại không tính hai lần; huỷ thì trừ', async () => {
    const a = await order({ dealer: 'd3', credit: true, delivered: true });
    expect(await credits(a)).toEqual([]);
    const requestId = crypto.randomUUID();
    const form = { requestId, amount: '700000', method: 'cash' };
    await recordDebtPayment(env.DB, id.chu!, 'd3', form, undefined, now + 30);
    await recordDebtPayment(env.DB, id.chu!, 'd3', form, undefined, now + 31).catch(() => {});
    const sum = async () => (await env.DB.prepare("SELECT COUNT(*) AS n, SUM(amount) AS s FROM sales_credits WHERE account_id = 'd3'").first<{ n: number; s: number }>())!;
    expect(await sum()).toEqual({ n: 1, s: 700_000 });
    await recordDebtPayment(env.DB, id.chu!, 'd3', { requestId: crypto.randomUUID(), amount: '330000', method: 'cash' }, undefined, now + 32);
    expect(await sum()).toEqual({ n: 2, s: 1_000_000 });
    const last = await env.DB.prepare("SELECT id FROM debt_payments WHERE account_id = 'd3' AND created_at = ?").bind(now + 32).first<{ id: string }>();
    await voidDebtPayment(env.DB, id.chu!, 'd3', last!.id, now + 33);
    expect(await sum()).toEqual({ n: 3, s: 700_000 });
  });
  it('chưa có sale phụ trách thì ghi là chưa thuộc ai', async () => {
    const a = await order({ dealer: 'd4' }); await pay(a, 1_030_000, now + 40);
    expect(await credits(a)).toEqual([[null, 'payment', 1_000_000]]);
    expect((await bonusBoard(env.DB, month)).unassigned).toBe(1_000_000);
  });
});

describe('thiết lập và trang xem', () => {
  it('chỉ người có quyền mở được, số nhập sai bị chặn và giữ lại chữ đã gõ', async () => {
    expect((await get('/quan-tri/luong-thuong-sale', 'ha')).status).toBe(403);
    expect((await get(`/quan-tri/luong-thuong-sale/${id.bao}`, 'ha')).status).toBe(403);
    expect((await post(`/quan-tri/luong-thuong-sale/${id.ha}`, 'ha', plan())).status).toBe(403);
    const wrong: Record<string, string>[] = [{ hit_from: '1.000.000' }, { over_rate: '0,5' }, { min_rate: '101' }, { base_salary: '8 triệu' }, { month: '2020-01' }];
    for (const bad of wrong) await expect(savePlan(env.DB, id.chu!, id.ha!, plan(bad))).rejects.toMatchObject({ status: 422 });
    const r = await post(`/quan-tri/luong-thuong-sale/${id.ha}`, 'chu', plan({ hit_from: '1.500.000' }));
    expect(r.status).toBe(422); const html = await r.text();
    expect(html).toContain('phải tăng dần'); expect(html).toContain('value="1.500.000"');
  });
  it('thiết lập giữ cho các tháng sau, tháng trước không đổi', async () => {
    expect((await post(`/quan-tri/luong-thuong-sale/${id.ha}`, 'chu', plan())).status).toBe(303);
    const next = planMonths()[2]!;
    await savePlan(env.DB, id.chu!, id.ha!, plan({ month: next, base_salary: '9.000.000' }));
    expect((await myBonus(env.DB, id.ha!, month)).plan!.base_salary).toBe(8_000_000);
    expect((await myBonus(env.DB, id.ha!, shiftMonth(next, 5))).plan!.base_salary).toBe(9_000_000);
    expect((await myBonus(env.DB, id.ha!, shiftMonth(month, -1))).plan).toBeNull();
  });
  it('sale chỉ thấy số của mình; bảng chung cộng đủ mọi sale', async () => {
    const mine = await myBonus(env.DB, id.ha!, month);
    expect(mine.value).toBe(mine.events.reduce((s, e) => s + e.amount, 0));
    const html = await (await get('/quan-tri/doanh-thu-cua-toi', 'ha')).text();
    expect(html).toContain('Đại lý d1'); expect(html).not.toContain('Khách lẻ</b>');
    expect(await (await get('/quan-tri/tong-quan', 'ha')).text()).toContain('/quan-tri/doanh-thu-cua-toi');
    expect(await (await get('/quan-tri/tong-quan', 'kho')).text()).toContain('Thưởng của tôi');
    const b = await bonusBoard(env.DB, month);
    expect(b.rows.map((r) => r.name).sort()).toEqual(['Quốc Bảo', 'Thu Hà', 'Thủ kho']);
    expect(b.store).toBe((await env.DB.prepare('SELECT SUM(amount) AS n FROM sales_credits').first<{ n: number }>())!.n);
    expect((await get(`/quan-tri/luong-thuong-sale/${id.ha}`, 'chu')).status).toBe(200);
    const x = await get('/quan-tri/luong-thuong-sale/xuat', 'chu'); expect(x.headers.get('content-disposition')).toContain('luong-thuong-'); await x.arrayBuffer();
  });
});

describe('báo ngay khi có tiền', () => {
  it('chuông của sale có khoản thu, thưởng dự kiến và lúc lên mức', async () => {
    const a = await order({ dealer: 'd5', goods: 4_000_000, ship: 0 }); const before = (await myBonus(env.DB, id.ha!, month)).value;
    await pay(a, 4_000_000, now + 50);
    const e = (await bonusEvents(env.DB, id.ha!, monthStart(month))).at(-1)!;
    const bonus = Math.round((before + 4_000_000) * 0.02);
    expect(e).toMatchObject({ value: before + 4_000_000, levelUp: true, result: { level: 'over', bonus } });
    expect(eventText(e).title).toBe('Đại lý d5 đã thanh toán: +4.000.000đ'); expect(levelText(e).title).toContain('Bạn đã vượt mục tiêu');
    const bell = await (await get('/quan-tri/thong-bao/moi', 'ha')).text();
    expect(bell).toContain('Đại lý d5 đã thanh toán'); expect(bell).toContain('Thưởng dự kiến tháng'); expect(bell).toContain('/quan-tri/doanh-thu-cua-toi');
    expect(await (await get('/quan-tri/thong-bao/moi', 'bao')).text()).not.toContain('Đại lý d5');
  });

  it('mã hoá đúng bộ số mẫu của RFC 8291', async () => {
    const pub = unb64u('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
    const jwk = { kty: 'EC', crv: 'P-256', x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33)), d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' };
    const keys = { privateKey: await crypto.subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']), publicKey: await crypto.subtle.importKey('raw', pub, { name: 'ECDH', namedCurve: 'P-256' }, true, []) } as CryptoKeyPair;
    const out = await encrypt({ endpoint: '', p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' }, 'When I grow up, I want to be a watermelon', { keys, salt: unb64u('DGv6ra1nlYgDCS1FRnbzlw') });
    expect(b64u(out)).toBe('DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  });

  it('chỉ gửi tới máy chủ thông báo của trình duyệt', () => {
    expect(['https://fcm.googleapis.com/fcm/send/x', 'https://web.push.apple.com/x', 'https://updates.push.services.mozilla.com/x'].every(allowedEndpoint)).toBe(true);
    expect(['http://fcm.googleapis.com/x', 'https://evil.com/fcm.googleapis.com', 'https://fcm.googleapis.com.evil.com/x', 'https://fcm.googleapis.com:8080/x', 'https://127.0.0.1/', 'x'].some(allowedEndpoint)).toBe(false);
  });

  it('mỗi khoản báo một lần, đúng máy của sale đó, máy đã gỡ thì xoá; đăng xuất thì ngừng', async () => {
    const k = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
    const keys = { p256dh: b64u((await crypto.subtle.exportKey('raw', k.publicKey)) as ArrayBuffer), auth: b64u(crypto.getRandomValues(new Uint8Array(16))) };
    const to = (x: string) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/${x}`, ...keys });
    expect((await post('/quan-tri/doanh-thu-cua-toi/bat-thong-bao', 'ha', to('ha'))).status).toBe(200);
    expect((await post('/quan-tri/doanh-thu-cua-toi/bat-thong-bao', 'ha', { ...to('x'), endpoint: 'https://evil.com/x' })).status).toBe(422);
    await subscribe(env.DB, { id: id.ha!, sessionId: 's2' }, to('gone')); await subscribe(env.DB, { id: id.bao!, sessionId: 's3' }, to('bao'));
    await env.DB.prepare('UPDATE sales_credits SET pushed_at = 1').run();
    const a = await order({ dealer: 'd1' }); await pay(a, 1_030_000, now + 60);
    const hit: string[] = [];
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (u, init) => { hit.push(String(u).split('/').at(-1)!); expect(new Headers(init!.headers).get('authorization')).toMatch(/^vapid t=.+, k=.+/); return new Response(null, { status: String(u).endsWith('gone') ? 410 : 201 }); });
    try {
      expect((await post('/quan-tri/doanh-thu-cua-toi/thu-thong-bao', 'ha', { endpoint: to('bao').endpoint })).status).toBe(422); expect(hit).toEqual([]);
      expect((await post('/quan-tri/doanh-thu-cua-toi/thu-thong-bao', 'ha', { endpoint: to('ha').endpoint })).status).toBe(200); expect(hit.splice(0)).toEqual(['ha']);
      expect(await sendBonusPushes(env, now + 61)).toBe(1); expect(await sendBonusPushes(env, now + 62)).toBe(0); } finally { spy.mockRestore(); }
    expect(hit.sort()).toEqual(['gone', 'ha']);
    const left = async () => (await env.DB.prepare('SELECT endpoint FROM push_subscriptions ORDER BY endpoint').all<{ endpoint: string }>()).results.map((r) => r.endpoint.split('/').at(-1));
    expect(await left()).toEqual(['bao', 'ha']);
    await post('/quan-tri/dang-xuat', 'ha', {});
    expect(await left()).toEqual(['bao']);
  });
});

describe('giao hàng, kho và văn phòng', () => {
  const T = now + 100_000; const owner = () => ({ type: 'staff' as const, id: id.chu! });
  const pack = (code: string, who = 'kho', at = T) => staffPacked(env.DB, code, id[who]!, ['1', '1', '1'], at);
  const ship = (code: string, who: string | null, at = T) => createShipment(env.DB, null, code, { carrier: 'store', courier: { staffId: who && id[who]!, name: 'Người giao', phone: null } }, owner(), at);
  const work = async (code: string) => (await env.DB.prepare('SELECT staff_id, work, amount FROM work_credits WHERE order_id = ? ORDER BY rowid').bind(code).all<{ staff_id: string; work: string; amount: number }>()).results.map((r) => `${Object.keys(id).find((k) => id[k] === r.staff_id)} ${r.work} ${r.amount}`);
  const refundAll = async (code: string, amount: number, at: number) => {
    const rid = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO refund_requests (id, order_id, amount, reason, created_at) VALUES (?, ?, ?, ?, ?)').bind(rid, code, amount, 'Khách trả hàng', at).run();
    await completeRefund(env.DB, rid, { staffId: id.chu!, method: 'cash' }, at);
  };
  const steps = { min_from: '1', hit_from: '2', over_from: '3', min_rate: '10.000', hit_rate: '12.000', over_rate: '15.000' };

  beforeAll(async () => {
    await env.DB.batch([['role_giao', 'Giao hàng nội thành', '["orders.read"]'], ['role_mkt', 'Marketing', '["products.read"]']].map((r) => env.DB.prepare('INSERT INTO roles (id, name, permissions) VALUES (?, ?, ?)').bind(...r)));
    for (const [k, name, role] of [['giao', 'Minh Khang', 'role_giao'], ['mkt', 'Gia Hân', 'role_mkt']] as const) { id[k] = await createStaff(env.DB, 'x', { email: `${k}@sb.vn`, name, password: PW, roleId: role }); ck[k] = `qp_admin=${await login(env.DB, `${k}@sb.vn`, PW, '8.8.8.8', 't')}`; }
  });

  it('đếm cho người đóng gói và người đi giao, đơn huỷ hoặc hoàn về thì trừ đúng một lần', async () => {
    const a = await order(); await pack(a); await expect(pack(a)).rejects.toMatchObject({ code: 'already_packed' });
    await ship(a, 'giao'); await markDelivered(env.DB, a, owner());
    expect(await work(a)).toEqual(['kho packing 1', 'giao delivery 1']);
    const b = await order(); await pack(b); await staffCancel(env.DB, b, id.chu!, 'Khách đổi ý');
    expect(await work(b)).toEqual(['kho packing 1', 'kho packing -1']);
    const c = await order(); await pack(c); await ship(c, 'giao'); await markReturning(env.DB, c, owner()); await markReturned(env.DB, c, owner());
    expect(await work(c)).toEqual(['kho packing 1', 'kho packing -1']);
    const d = await order(); await pack(d); await ship(d, null); await markDelivered(env.DB, d, owner());
    expect(await work(d)).toEqual(['kho packing 1']);
  });
  it('khách trả hàng sau khi nhận: hoàn hết tiền mới trừ, hoàn một phần thì không', async () => {
    const a = await order(); await pack(a); await ship(a, 'giao'); await markDelivered(env.DB, a, owner()); await pay(a, 1_030_000, T + 5);
    await refundAll(a, 100_000, T + 6); expect(await work(a)).toHaveLength(2);
    await refundAll(a, 930_000, T + 7); expect((await work(a)).slice(2).sort()).toEqual(['giao delivery -1', 'kho packing -1']);
  });
  it('mức thưởng theo đơn và theo cửa hàng', () => {
    const p: Plan = { month, basis: 'delivery', base_salary: 0, min_from: 60, min_rate: 10_000, hit_from: 90, hit_rate: 12_000, over_from: 120, over_rate: 15_000 };
    expect(resultOf(p, 96)).toMatchObject({ level: 'hit', bonus: 1_152_000, next: { missing: 24, rate: 15_000 } });
    expect(resultOf(p, 59).bonus).toBe(0);
    const s: Plan = { ...p, basis: 'store', min_from: 450e6, min_rate: 500_000, hit_from: 600e6, hit_rate: 1_000_000, over_from: 750e6, over_rate: 1_500_000 };
    expect(resultOf(s, 679.1e6)).toMatchObject({ level: 'hit', bonus: 1_000_000 });
    expect([share(s, 599_999_999), share(s, 679.1e6), shareLeft(s, 70.9e6)]).toEqual([99, 113, 12]);
  });
  it('số nhập theo đúng đơn vị của cách tính', async () => {
    const bad: [Record<string, string>, string][] = [[{ hit_from: '250.000.000' }, 'nhập số đơn'], [{ min_rate: '1,5' }, 'nhập số tiền'], [{ basis: 'la' }, 'cách tính']];
    for (const [f, why] of bad) await expect(savePlan(env.DB, id.chu!, id.giao!, plan({ basis: 'delivery', ...steps, ...f }))).rejects.toThrow(why);
    expect((await post(`/quan-tri/luong-thuong-sale/${id.giao}`, 'chu', plan({ basis: 'delivery', ...steps, loai: 'delivery' }))).headers.get('location')).toContain('loai=delivery');
    await savePlan(env.DB, id.chu!, id.kho!, plan({ basis: 'packing', ...steps }));
    await savePlan(env.DB, id.chu!, id.mkt!, plan({ basis: 'store', min_from: '1.000.000', hit_from: '900.000.000', over_from: '1.000.000.000', min_rate: '500.000', hit_rate: '1.000.000', over_rate: '1.500.000' }));
    expect(await (await get('/quan-tri/nhat-ky', 'chu')).text()).toContain('Cách tính thưởng');
  });
  it('mỗi người thấy kết quả của mình; văn phòng không thấy doanh thu bằng tiền', async () => {
    expect(await myBonus(env.DB, id.giao!, month)).toMatchObject({ basis: 'delivery', value: 1, result: { level: 'min', bonus: 10_000 } });
    const kho = await myBonus(env.DB, id.kho!, month); expect(kho).toMatchObject({ basis: 'packing', value: 2, result: { bonus: 24_000 } });
    const giao = await (await get('/quan-tri/doanh-thu-cua-toi', 'giao')).text();
    expect(giao).toContain('Thưởng của tôi'); expect(giao).toContain('Còn 1 đơn nữa'); expect(giao).toContain('−1 đơn'); expect(giao).toContain('mọi nhân viên đều xem được');
    const total = (await bonusBoard(env.DB, month)).store; const mkt = await (await get('/quan-tri/doanh-thu-cua-toi', 'mkt')).text();
    expect(mkt).toContain('Cửa hàng đạt so với mục tiêu'); expect(mkt).toContain('500.000đ');
    for (const secret of [total.toLocaleString('vi-VN'), '900.000.000', '1.000.000.000', 'Khách lẻ</b>']) expect(mkt).not.toContain(secret);
    expect((await get('/quan-tri/luong-thuong-sale', 'mkt')).status).toBe(403);
    const b = await bonusBoard(env.DB, month);
    expect(b.rows.map((r) => [r.name, r.basis]).slice(0, 4)).toEqual([['Thu Hà', 'sales'], ['Minh Khang', 'delivery'], ['Thủ kho', 'packing'], ['Gia Hân', 'store']]);
    expect(b.rows.find((r) => r.id === id.mkt)!.value).toBe(b.store);
    const only = await (await get('/quan-tri/luong-thuong-sale?loai=packing', 'chu')).text();
    expect(only).toContain('data-dialog="plan-' + id.kho); expect(only).not.toContain('data-dialog="plan-' + id.giao);
  });
  it('báo cho người giao khi đơn xong, báo văn phòng khi cửa hàng lên mức, không báo người vừa tự bấm đóng gói', async () => {
    await savePlan(env.DB, id.chu!, id.mkt!, plan({ basis: 'store', min_from: '1', min_rate: '0', hit_from: String((await bonusBoard(env.DB, month)).store + 500_000), over_from: '90.000.000.000', hit_rate: '1.000.000', over_rate: '1.500.000' }));
    const k = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
    const keys = { p256dh: b64u((await crypto.subtle.exportKey('raw', k.publicKey)) as ArrayBuffer), auth: b64u(crypto.getRandomValues(new Uint8Array(16))) };
    await env.DB.prepare('DELETE FROM push_subscriptions').run();
    for (const x of ['giao', 'kho', 'mkt']) await subscribe(env.DB, { id: id[x]!, sessionId: `s-${x}` }, { endpoint: `https://fcm.googleapis.com/fcm/send/${x}`, ...keys });
    await env.DB.batch(['sales_credits', 'work_credits'].map((t) => env.DB.prepare(`UPDATE ${t} SET pushed_at = 1`)));
    await savePlan(env.DB, id.chu!, id.kho!, plan({ basis: 'packing', ...steps, over_from: '50' }));
    const hit: string[] = [];
    const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (u) => { hit.push(String(u).split('/').at(-1)!); return new Response(null, { status: 201 }); });
    try {
      const a = await order(); await pack(a, 'kho', T + 20); await ship(a, 'giao', T + 21); await markDelivered(env.DB, a, owner());
      await sendBonusPushes(env, T + 30); expect(hit).toEqual(['giao']);
      await pay(a, 1_030_000, T + 40); await sendBonusPushes(env, T + 41); expect(hit).toEqual(['giao', 'mkt']);
      await sendBonusPushes(env, T + 42); expect(hit).toHaveLength(2);
    } finally { spy.mockRestore(); }
    const bell = await (await get('/quan-tri/thong-bao/moi', 'mkt')).text();
    expect(bell).toContain('Cửa hàng đã đạt mục tiêu'); expect(bell).not.toContain('Khách lẻ');
    expect(await (await get('/quan-tri/thong-bao/moi', 'giao')).text()).toContain('Đã giao xong đơn của Khách lẻ: +1 đơn');
  });
});
