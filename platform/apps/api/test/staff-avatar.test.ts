import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { createStaff, listStaff } from '../src/data/admin-staff';

const PW = 'mat-khau-dai-123';
const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
const png = () => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 1, 2, 3]);
let owner = ''; let sales = ''; const id: Record<string, string> = {};
const row = async (who: string) => (await listStaff(env.DB)).find((s) => s.id === id[who])!;
const send = async (path: string, cookie: string, file?: File, csrf?: string) => {
  const page = await (await call('/quan-tri/tai-khoan', { headers: { cookie } })).text();
  const f = new FormData(); f.set('_csrf', csrf ?? /name="_csrf" value="([^"]+)"/.exec(page)![1]!);
  if (file) f.set('image', file);
  return call(path, { method: 'POST', headers: { cookie }, body: f });
};

beforeAll(async () => {
  await createFirstOwner(env.DB, { email: 'chu@av.vn', name: 'Chủ', password: PW });
  await createStaff(env.DB, 'x', { email: 'ban@av.vn', name: 'Ánh', password: PW, roleId: 'role_sales' });
  for (const s of await listStaff(env.DB)) id[s.email.split('@')[0]!] = s.id;
  owner = `qp_admin=${await login(env.DB, 'chu@av.vn', PW, '7.7.7.7', 't')}`;
  sales = `qp_admin=${await login(env.DB, 'ban@av.vn', PW, '7.7.7.8', 't')}`;
});

describe('ảnh đại diện nhân viên', () => {
  it('nhân viên tự tải, đổi và xoá ảnh của mình; ảnh cũ được dọn', async () => {
    expect((await send('/quan-tri/tai-khoan/anh', sales, new File([png()], 'a.png'))).status).toBe(303);
    const first = (await row('ban')).avatar_key!;
    const url = `/quan-tri/anh-nhan-vien/${first.slice(6)}`;
    expect(await (await call('/quan-tri/tong-quan', { headers: { cookie: sales } })).text()).toContain(url);
    const img = await call(url, { headers: { cookie: sales } });
    expect(img.status).toBe(200); expect(img.headers.get('content-type')).toBe('image/png'); expect(img.headers.get('cache-control')).toContain('private');
    await img.arrayBuffer();
    await send('/quan-tri/tai-khoan/anh', sales, new File([png()], 'b.png'));
    const second = (await row('ban')).avatar_key!;
    expect(second).not.toBe(first);
    expect(await env.MEDIA.head(first)).toBeNull(); expect(await env.MEDIA.head(second)).not.toBeNull();
    expect((await send('/quan-tri/tai-khoan/anh/xoa', sales)).status).toBe(303);
    expect((await row('ban')).avatar_key).toBeNull(); expect(await env.MEDIA.head(second)).toBeNull();
  });

  it('chủ cửa hàng đổi được ảnh nhân viên, nhân viên không đổi được ảnh người khác', async () => {
    expect((await send(`/quan-tri/nhan-vien/${id.ban}/anh`, owner, new File([png()], 'a.png'))).status).toBe(303);
    expect((await row('ban')).avatar_key).not.toBeNull();
    expect((await send(`/quan-tri/nhan-vien/${id.chu}/anh`, sales, new File([png()], 'a.png'))).status).toBe(403);
    expect((await send(`/quan-tri/nhan-vien/${id.chu}/anh/xoa`, sales)).status).toBe(403);
    expect((await row('chu')).avatar_key).toBeNull();
  });

  it('ảnh không công khai; từ chối tệp không phải ảnh, thiếu tệp, quá lớn và sai mã CSRF', async () => {
    const key = (await row('ban')).avatar_key!;
    expect((await call(`/quan-tri/anh-nhan-vien/${key.slice(6)}`)).status).toBe(302);
    expect((await call(`/media/${key}`)).status).toBe(404);
    const bad = await send('/quan-tri/tai-khoan/anh', sales, new File(['<svg onload=alert(1)>'], 'x.png', { type: 'image/png' }));
    expect(bad.status).toBe(422); expect(await bad.text()).toContain('Chỉ nhận ảnh PNG, JPG hoặc WebP');
    expect((await send('/quan-tri/tai-khoan/anh', sales)).status).toBe(422);
    const big = new Uint8Array(5 * 1024 * 1024 + 1); big.set(png());
    expect((await send('/quan-tri/tai-khoan/anh', sales, new File([big], 'big.png'))).status).toBe(422);
    expect((await send('/quan-tri/tai-khoan/anh', sales, new File([png()], 'a.png'), 'sai')).status).toBe(403);
    expect((await row('ban')).avatar_key).toBe(key);
  });
});

describe('ảnh lúc thêm nhân viên', () => {
  const create = async (email: string, file?: File) => {
    const page = await (await call('/quan-tri/nhan-vien', { headers: { cookie: owner } })).text();
    const f = new FormData(); f.set('_csrf', /name="_csrf" value="([^"]+)"/.exec(page)![1]!);
    f.set('name', 'Bình'); f.set('email', email); f.set('password', PW); f.set('roleId', 'role_sales');
    if (file) f.set('image', file);
    return call('/quan-tri/nhan-vien', { method: 'POST', headers: { cookie: owner }, body: f });
  };
  const find = async (email: string) => (await listStaff(env.DB)).find((s) => s.email === email);

  it('có ảnh thì lưu cùng tài khoản, không chọn thì vẫn tạo được', async () => {
    expect((await create('co@av.vn', new File([png()], 'a.png'))).status).toBe(303);
    const key = (await find('co@av.vn'))!.avatar_key!;
    expect(await env.MEDIA.head(key)).not.toBeNull();
    expect((await create('khong@av.vn')).status).toBe(303);
    expect((await find('khong@av.vn'))!.avatar_key).toBeNull();
  });

  it('tệp không phải ảnh thì báo lỗi và không tạo tài khoản', async () => {
    const res = await create('sai@av.vn', new File(['xin chào'], 'a.txt'));
    expect(res.status).toBe(422);
    expect(await res.text()).toContain('Chỉ nhận ảnh');
    expect(await find('sai@av.vn')).toBeUndefined();
  });
});
