import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
// @ts-expect-error Vite đọc tệp SQL thành chuỗi
import migration from '../migrations/0029_split_permissions.sql?raw';
import { createFirstOwner, login } from '../src/admin/auth';
import { createStaff } from '../src/data/admin-staff';

const PW = 'mat-khau-dai-123';
const get = async (path: string, cookie: string) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', headers: { cookie } });
const addRole = (id: string, perms: string[]) => env.DB.prepare('INSERT INTO roles (id, name, permissions) VALUES (?, ?, ?)').bind(id, id, JSON.stringify(perms)).run();
const permsOf = async (id: string) => JSON.parse((await env.DB.prepare('SELECT permissions FROM roles WHERE id = ?').bind(id).first<{ permissions: string }>())!.permissions) as string[];
const signIn = async (who: string, roleId: string, ip: string) => {
  await createStaff(env.DB, 'x', { email: `${who}@q.vn`, name: who, password: PW, roleId });
  return `qp_admin=${await login(env.DB, `${who}@q.vn`, PW, ip, 't')}`;
};

beforeAll(async () => {
  await createFirstOwner(env.DB, { email: 'chu@q.vn', name: 'Chủ', password: PW });
});

describe('4 quyền tách riêng', () => {
  it('vai trò đang có quyền cũ được cấp sẵn quyền mới, vai trò khác giữ nguyên; chạy lại không thêm trùng', async () => {
    await addRole('r_old', ['customers.read', 'customers.write', 'reports.read']);
    await addRole('r_view', ['customers.read']);
    const statements = migration.replace(/^--.*$/gm, '').split(';').map((s: string) => s.trim()).filter(Boolean);
    for (let i = 0; i < 2; i++) for (const s of statements) await env.DB.prepare(s).run();
    expect(await permsOf('r_old')).toEqual(['customers.read', 'customers.write', 'reports.read', 'dealers.approve', 'groups.write', 'reports.export']);
    expect(await permsOf('r_view')).toEqual(['customers.read']);
    expect(await permsOf('role_owner')).toEqual(['*']);
  });

  it('nhật ký và xuất báo cáo đi theo quyền riêng', async () => {
    await addRole('r_audit', ['audit.read']);
    await addRole('r_report', ['reports.read']);
    const audit = await signIn('soi', 'r_audit', '1.1.1.1');
    const report = await signIn('xem', 'r_report', '1.1.1.2');
    expect((await get('/quan-tri/nhat-ky', audit)).status).toBe(200);
    expect((await get('/quan-tri/nhat-ky', report)).status).toBe(403);
    expect((await get('/quan-tri/bao-cao/xuat?loai=tong-hop&dang=excel', report)).status).toBe(403);
    expect(await (await get('/quan-tri/bao-cao', report)).text()).not.toContain('data-dialog="xuat-bao-cao"');
  });
});
