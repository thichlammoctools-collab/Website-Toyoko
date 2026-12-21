import { beforeEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:workers';
import app from '../src/index';
import { submitDealerApplication } from '../src/data/dealer-applications';
import { setNotifyEmails } from '../src/data/notifications';
import type { Env } from '../src/env';

const mailEnv = { ...env, EMAIL: { send: async () => ({ messageId: 'x' }) }, MAIL_FROM: 'shop@toyoko.vn' } as Env;
const notified = async (id: string) => (await env.DB.prepare("SELECT recipient FROM notifications WHERE dedupe_key LIKE ? ORDER BY recipient").bind(`dealer:${id}:%`).all<{ recipient: string }>()).results.map((r) => r.recipient);
const post = (body: Record<string, string>, ip: string) =>
  app.fetch(new Request('http://localhost/dai-ly', { method: 'POST', body: new URLSearchParams(body), headers: { 'cf-connecting-ip': ip } }), env as Env, { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext);

describe('đăng ký đại lý', () => {
  beforeEach(async () => { await setNotifyEmails(env.DB, 'x', ''); });

  it('chưa cài email nhận thì báo về địa chỉ mặc định, đã cài thì chỉ báo các email đã cài', async () => {
    expect(await notified(await submitDealerApplication(env.DB, mailEnv, { name: 'A', phone: '0912345678' }))).toEqual(['info@quangphugroup.com']);
    await setNotifyEmails(env.DB, 'x', 'a@x.vn, b@x.vn');
    expect(await notified(await submitDealerApplication(env.DB, mailEnv, { name: 'B', phone: '0912345678' }))).toEqual(['a@x.vn', 'b@x.vn']);
  });

  it('chưa bật kênh nào thì vẫn lưu đăng ký, không xếp thông báo', async () => {
    const id = await submitDealerApplication(env.DB, env as Env, { name: 'C', phone: '0912 345 678', company: 'Cửa hàng C' });
    expect(await notified(id)).toEqual([]);
    expect(await env.DB.prepare('SELECT name, company_name, status FROM dealer_applications WHERE id = ?').bind(id).first()).toEqual({ name: 'C', company_name: 'Cửa hàng C', status: 'new' });
  });

  it('gửi form: hợp lệ thì báo thành công, thiếu tên hoặc sai số thì báo lỗi, gửi dồn dập bị chặn', async () => {
    expect((await post({ name: 'D', phone: '0912345678' }, '1.1.1.1')).headers.get('location')).toBe('/dai-ly?ok=1');
    expect((await post({ name: 'D', phone: '028 3868 1234' }, '1.1.1.1')).headers.get('location')).toBe('/dai-ly?ok=1');
    expect((await post({ name: '', phone: '0912345678' }, '1.1.1.2')).headers.get('location')).toBe('/dai-ly?err=1');
    expect((await post({ name: 'D', phone: '.........' }, '1.1.1.2')).headers.get('location')).toBe('/dai-ly?err=1');
    let last = '';
    for (let i = 0; i < 6; i++) last = (await post({ name: 'E', phone: '0912345678' }, '1.1.1.3')).headers.get('location')!;
    expect(last).toBe('/dai-ly?err=nhieu');
  });
});
