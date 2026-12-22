import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { createStaff, listStaff } from '../src/data/admin-staff';
import { setStaffLevel } from '../src/data/staff-level';

const PW = 'mat-khau-dai-123';
const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
const id: Record<string, string> = {}; let owner = ''; let sales = '';
const row = async (who: string) => (await listStaff(env.DB)).find((s) => s.id === id[who])!;
const refresh = async () => { for (const s of await listStaff(env.DB)) id[s.email.split('@')[0]!] = s.id; };
const add = (who: string, level: number, managerId?: string) => createStaff(env.DB, 'x', { email: `${who}@lv.vn`, name: who, password: PW, roleId: 'role_sales', level, managerId }).then(refresh);
const post = async (path: string, cookie: string, data: Record<string, string>) => {
  const csrf = /name="_csrf" value="([^"]+)"/.exec(await (await call('/quan-tri/tai-khoan', { headers: { cookie } })).text())![1]!;
  return call(path, { method: 'POST', headers: { cookie }, body: new URLSearchParams({ _csrf: csrf, ...data }) });
};

beforeAll(async () => {
  await createFirstOwner(env.DB, { email: 'chu@lv.vn', name: 'Chủ', password: PW });
  await refresh();
  await add('quanly', 2, id.chu); await add('nhanvien', 4, id.quanly);
  owner = `qp_admin=${await login(env.DB, 'chu@lv.vn', PW, '6.6.6.6', 't')}`;
  sales = `qp_admin=${await login(env.DB, 'nhanvien@lv.vn', PW, '6.6.6.7', 't')}`;
});

describe('phân cấp nhân sự', () => {
  it('chủ đầu tiên ở cấp 1, không chọn gì thì là cấp nhân viên', async () => {
    expect((await row('chu')).level).toBe(1);
    await createStaff(env.DB, 'x', { email: 'macdinh@lv.vn', name: 'Mặc định', password: PW, roleId: 'role_sales' });
    await refresh();
    expect(await row('macdinh')).toMatchObject({ level: 4, manager_id: null });
  });

  it('quản lý phải ở cấp cao hơn; không tự quản lý; không để cấp dưới bằng cấp', async () => {
    await expect(setStaffLevel(env.DB, 'x', id.nhanvien!, 2, id.quanly!)).rejects.toThrow('phải cao hơn');
    await expect(setStaffLevel(env.DB, 'x', id.quanly!, 2, id.quanly!)).rejects.toThrow('tự quản lý');
    await expect(setStaffLevel(env.DB, 'x', id.quanly!, 4, id.chu!)).rejects.toThrow('nhanvien');
    await expect(setStaffLevel(env.DB, 'x', id.quanly!, 9, '')).rejects.toThrow('chọn cấp bậc');
    await expect(setStaffLevel(env.DB, 'x', id.quanly!, 2, 'khong-co')).rejects.toThrow('Không tìm thấy');
    await expect(add('sai', 2, id.quanly)).rejects.toThrow('phải cao hơn');
    expect(await row('quanly')).toMatchObject({ level: 2, manager_id: id.chu });
  });

  it('chủ cửa hàng đổi cấp trên trang Nhân viên; nhân viên khác không đổi được', async () => {
    expect((await post(`/quan-tri/nhan-vien/${id.nhanvien}/cap-bac`, sales, { level: '1', managerId: '' })).status).toBe(403);
    expect((await post(`/quan-tri/nhan-vien/${id.nhanvien}/cap-bac`, owner, { level: '3', managerId: id.quanly! })).status).toBe(303);
    expect(await row('nhanvien')).toMatchObject({ level: 3, manager_id: id.quanly });
    expect((await post(`/quan-tri/nhan-vien/${id.quanly}/cap-bac`, owner, { level: '5', managerId: '' })).status).toBe(409);
    const html = await (await call('/quan-tri/nhan-vien', { headers: { cookie: owner } })).text();
    expect(html.indexOf('Giám đốc <small>')).toBeLessThan(html.indexOf('Trưởng nhóm <small>'));
    expect(html).toContain('Cấp dưới: nhanvien');
    // Cấp không đổi quyền: phiên đăng nhập của nhân viên vẫn còn và vẫn bị chặn như cũ.
    expect((await call('/quan-tri/nhan-vien', { headers: { cookie: sales } })).status).toBe(403);
    expect(await (await call('/quan-tri/tai-khoan', { headers: { cookie: sales } })).text()).toContain('Quản lý trực tiếp: quanly');
  });
});
