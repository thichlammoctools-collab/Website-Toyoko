import { beforeAll, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import { createOrder, transitionOrder } from '../src/data/orders';
import { dispatchDue, enqueueFromEvents, getNotifyEmails, setNotifyEmails } from '../src/data/notifications';
import type { Env } from '../src/env';

const now = Date.now();
const cfg = { ...env, EMAIL: { send: async (m: any) => { calls.push({ url: 'cf-email', body: { ...m, to: [m.to] } }); return { messageId: 'x' }; } }, MAIL_FROM: 'shop@toyoko.vn', TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: '1' } as Env;
const address = { recipientName: 'A', phone: '0938895934', provinceCode: 'hcm' as const, ward: 'P10', street: '1 Bình Thới' };
let n = 0;
const mk = (email?: string) => createOrder(env.DB, { items: [{ variantId: 'vn1', quantity: 1 }], customer: { name: 'Khách', phone: '09388959' + (10 + ++n), email }, shippingAddress: address, shippingOption: { carrier: 'store' }, paymentMethod: 'cod' });
const calls: { url: string; body: any }[] = [];
const fakeFetch = (fail = false) => (async (url: string, init: RequestInit) => { calls.push({ url, body: JSON.parse(String(init.body)) }); return new Response('{}', { status: fail ? 500 : 200 }); }) as unknown as typeof fetch;

beforeAll(async () => {
  await setNotifyEmails(env.DB, 'x', 'Chu@toyoko.vn; chu@toyoko.vn');
  await env.DB.batch([
    env.DB.prepare("INSERT OR IGNORE INTO categories (id, slug, name, created_at, updated_at) VALUES ('cn','khoan-n','K',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO warehouses (id, code, name, is_default, created_at) VALUES ('wn','KHON','Kho',1,?)").bind(now),
    env.DB.prepare("INSERT OR IGNORE INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('pn1','khoan-n1','Máy khoan N1','cn',?,?)").bind(now, now),
    env.DB.prepare("INSERT OR IGNORE INTO product_variants (id, product_id, sku, price_retail, allow_backorder, created_at, updated_at) VALUES ('vn1','pn1','N1',1000000,1,?,?)").bind(now, now),
  ]);
});

describe('thông báo đơn hàng', () => {
  it('admin đặt email nhận trong cài đặt: chuẩn hoá, bỏ trùng, từ chối email sai', async () => {
    expect(await getNotifyEmails(env.DB)).toEqual(['chu@toyoko.vn']);
    await expect(setNotifyEmails(env.DB, 'x', 'khong-phai-email')).rejects.toMatchObject({ code: 'bad_email' });
    expect(await getNotifyEmails(env.DB)).toEqual(['chu@toyoko.vn']);
  });
  it('không cấu hình thì không xếp hàng gì cả', async () => {
    await mk('a@x.vn');
    expect(await enqueueFromEvents(env.DB, env, Date.now())).toBe(0);
  });
  it('đơn mới: khách nhận email xác nhận, admin nhận Telegram và email; chạy lại không gửi trùng', async () => {
    const o = await mk('khach@x.vn');
    await enqueueFromEvents(env.DB, cfg);
    calls.length = 0;
    const r = await dispatchDue(env.DB, cfg, Date.now(), fakeFetch());
    expect(r.failed).toBe(0);
    const mails = calls.filter((c) => c.url === 'cf-email').map((c) => c.body);
    const toCustomer = mails.find((m) => m.to[0] === 'khach@x.vn');
    expect(toCustomer.subject).toContain(o.code);
    expect(toCustomer.text).toContain('Máy khoan N1');
    expect(mails.some((m) => m.to[0] === 'chu@toyoko.vn' && m.subject.includes('Đơn mới'))).toBe(true);
    expect(calls.some((c) => c.url.includes('telegram') && c.body.text.includes(o.code))).toBe(true);
    await enqueueFromEvents(env.DB, cfg);
    calls.length = 0;
    expect((await dispatchDue(env.DB, cfg, Date.now(), fakeFetch())).sent).toBe(0);
  });
  it('đơn không có email: chỉ admin được báo', async () => {
    const o = await mk();
    await enqueueFromEvents(env.DB, cfg);
    const rows = await env.DB.prepare("SELECT audience FROM notifications WHERE order_id = ? AND recipient != 'marker'").bind((await env.DB.prepare('SELECT id FROM orders WHERE code = ?').bind(o.code).first<{ id: string }>())!.id).all<{ audience: string }>();
    expect(rows.results.every((x) => x.audience === 'admin')).toBe(true);
  });
  it('đổi trạng thái: admin được báo, khách nhận email khi xác nhận', async () => {
    const o = await mk('doi@x.vn');
    const row = (await env.DB.prepare('SELECT id, status FROM orders WHERE code = ?').bind(o.code).first<{ id: string; status: any }>())!;
    await enqueueFromEvents(env.DB, cfg);
    await dispatchDue(env.DB, cfg, Date.now(), fakeFetch());
    await transitionOrder(env.DB, row, 'confirmed', { type: 'staff', id: 's' });
    await enqueueFromEvents(env.DB, cfg);
    calls.length = 0;
    await dispatchDue(env.DB, cfg, Date.now(), fakeFetch());
    expect(calls.some((c) => c.url === 'cf-email' && c.body.to[0] === 'doi@x.vn' && c.body.subject.includes('Đã xác nhận'))).toBe(true);
    expect(calls.some((c) => c.url.includes('telegram') && c.body.text.includes('Chờ xác nhận → Đã xác nhận'))).toBe(true);
  });
  it('gửi lỗi thì thử lại sau, quá 5 lần thì đánh dấu thất bại', async () => {
    const o = await mk('loi@x.vn');
    await enqueueFromEvents(env.DB, cfg);
    let t = Date.now() + 1000;
    for (let i = 0; i < 6; i++) { await dispatchDue(env.DB, cfg, t, fakeFetch(true)); t += 3 * 3600_000; }
    const failed = await env.DB.prepare("SELECT COUNT(*) AS c FROM notifications n JOIN orders o ON o.id = n.order_id WHERE o.code = ? AND n.status = 'failed'").bind(o.code).first<{ c: number }>();
    expect(failed!.c).toBeGreaterThan(0);
  });
});
