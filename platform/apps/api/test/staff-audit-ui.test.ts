import { env } from 'cloudflare:test';
import { exports } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import { changesOf, objectName } from '../src/admin/audit-format';
import { createFirstOwner, login } from '../src/admin/auth';
import { createStaff } from '../src/data/admin-staff';
import { listAudit } from '../src/data/audit-log';

const web = (path: string, init: RequestInit = {}) => (exports as unknown as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
let cookie = ''; let csrf = ''; let ownerId = ''; let staffId = '';
const post = (path: string, body: Record<string, string>) => web(path, { method: 'POST', headers: { cookie, 'content-type': 'application/x-www-form-urlencoded', origin: 'https://shop.test' }, body: new URLSearchParams({ _csrf: csrf, ...body }).toString() });

beforeAll(async () => {
  await createFirstOwner(env.DB, { email: 'chu-ui@toyoko.vn', name: 'Chủ UI', password: 'mat-khau-dai-123' });
  ownerId = (await env.DB.prepare("SELECT id FROM staff WHERE email = 'chu-ui@toyoko.vn'").first<{ id: string }>())!.id;
  await createStaff(env.DB, ownerId, { email: 'nv-ui@toyoko.vn', name: 'Người Thử', password: 'mat-khau-dai-123', roleId: 'role_sales', level: 4, managerId: '' });
  staffId = (await env.DB.prepare("SELECT id FROM staff WHERE email = 'nv-ui@toyoko.vn'").first<{ id: string }>())!.id;
  cookie = `qp_admin=${await login(env.DB, 'chu-ui@toyoko.vn', 'mat-khau-dai-123', '7.7.8.1', 't')}`;
  csrf = /name="_csrf" value="([^"]+)"/.exec(await (await web('/quan-tri/nhan-vien', { headers: { cookie } })).text())![1]!;
});

describe('nhân viên, vai trò, nhật ký', () => {
  it('pop up sửa lưu cả vai trò và cấp bậc; lỗi thì mở lại đúng pop up', async () => {
    const bad = await post(`/quan-tri/nhan-vien/${staffId}`, { roleId: 'role_warehouse', level: '2', managerId: staffId });
    expect(bad.status).toBe(422);
    expect(await bad.text()).toMatch(new RegExp(`id="staff-${staffId}"[^>]*open`));
    expect((await post(`/quan-tri/nhan-vien/${staffId}`, { roleId: 'role_warehouse', level: '2', managerId: ownerId })).status).toBe(303);
    expect(await env.DB.prepare('SELECT role_id, level, manager_id FROM staff WHERE id = ?').bind(staffId).first()).toEqual({ role_id: 'role_warehouse', level: 2, manager_id: ownerId });
    const dup = await (await post('/quan-tri/nhan-vien', { name: 'Gõ Dở', email: 'nv-ui@toyoko.vn', password: 'mat-khau-dai-123', roleId: 'role_sales', level: '4' })).text();
    expect(dup).toMatch(/id="staff-new"[^>]*open/); expect(dup).toContain('value="Gõ Dở"');
  });

  it('lọc nhật ký theo tên đối tượng, loại, người làm, ngày', async () => {
    expect((await listAudit(env.DB, { q: 'Người Thử', page: 1 })).total).toBeGreaterThan(0);
    expect((await listAudit(env.DB, { type: 'staff', staff: ownerId, page: 1 })).total).toBeGreaterThan(0);
    expect((await listAudit(env.DB, { type: 'product', staff: ownerId, page: 1 })).total).toBe(0);
    expect((await listAudit(env.DB, { from: '2999-01-01', page: 1 })).total).toBe(0);
    const { rows, names } = await listAudit(env.DB, { q: 'staff.role', page: 1 });
    expect(objectName(rows[0]!, names)).toBe('Người Thử');
    expect(changesOf(rows[0]!, names)).toEqual([{ label: 'Vai trò', before: 'Nhân viên bán hàng', after: names.role_warehouse }]);
    const html = await (await web('/quan-tri/nhat-ky?type=staff', { headers: { cookie } })).text();
    expect(html).toContain('Đổi vai trò'); expect(html).toContain('Hôm nay');
  });

  it('chỉ nêu mục đã đổi, kể cả khi phần sau ghi tên rút gọn', () => {
    const row = { id: 'a', action: 'group.update', entity_type: 'customer_group', entity_id: 'g', created_at: 0, staff_name: null,
      before_json: JSON.stringify({ id: 'g', name: 'Cấp 1', discount_percent: 5, debt_days: 0, is_active: 1 }),
      after_json: JSON.stringify({ name: 'Cấp 1', discount: 7, days: 0, active: 1 }) };
    expect(changesOf(row, {})).toEqual([{ label: 'Chiết khấu (%)', before: '5', after: '7' }]);
  });
});
