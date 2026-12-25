/** Nhân viên, vai trò và ảnh đại diện. */
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { AppEnv } from '../env';
import { type OpenForm, RolesPage, StaffPage } from './staff-views';
import { changeOwnPassword, confirmOwnerChange, createRole, createStaff, deleteRole, listRoles, listStaff, resetStaffPassword, setStaffActive, setStaffRole, updateRole } from '../data/admin-staff';
import { requireStaff } from './auth';
import { flashOf, OWNER, qOf, str, strs } from './request';
import { ApiError } from '../lib/errors';
import { checkAvatarFile, deleteStaffAvatar, getAvatarStaff, readAvatar, setStaffAvatar } from '../data/staff-avatar';
import { checkOwnPassword, disableTwoFactor, enableTwoFactor, pendingSecret, startTwoFactor, twoFactorOn } from '../data/two-factor';
import { TwoFactorCodesPage, TwoFactorSetupPage } from './two-factor-views';
import { setStaffLevel } from '../data/staff-level';
import type { Flash } from './views';
import { AvatarPage } from './avatar-views';

export const staffRoutes = new Hono<AppEnv>();

const staffPage = async (c: Context<AppEnv>, flash?: { ok?: string; err?: string }, status: 200 | 409 | 422 = 200, open?: OpenForm) => {
  const [rows, roles] = await Promise.all([listStaff(c.env.DB), listRoles(c.env.DB)]);
  return c.html(<StaffPage staff={c.get('staff')} rows={rows} roles={roles} flash={flash} open={open} f={open ? {} : { q: qOf(c), role: c.req.query('vai-tro') || undefined, state: c.req.query('loc') || undefined }} />, status);
};
const rolesPage = async (c: Context<AppEnv>, flash?: { ok?: string; err?: string }, status: 200 | 409 | 422 = 200, open?: OpenForm) => {
  const [roles, people] = await Promise.all([listRoles(c.env.DB), listStaff(c.env.DB)]);
  return c.html(<RolesPage staff={c.get('staff')} roles={roles} people={people} flash={flash} open={open} />, status);
};

const run = (base: string, render: typeof staffPage, path: string, ok: string, fn: (c: Context<AppEnv>, f: Record<string, string | File | (string | File)[]>) => Promise<void>) =>
  staffRoutes.post(path, requireStaff(OWNER), async (c) => {
    const f = await c.req.parseBody({ all: true });
    try { await fn(c, f); return c.redirect(`${base}?ok=${encodeURIComponent(ok)}`, 303); }
    catch (e) {
      // Mở lại đúng pop up vừa gửi và giữ những gì đã gõ.
      if (e instanceof ApiError) return render(c, { err: e.message }, e.status === 409 ? 409 : 422, { id: c.req.param('id') ?? 'new', values: f });
      throw e;
    }
  });

staffRoutes.get('/nhan-vien', requireStaff(OWNER), (c) => staffPage(c, flashOf(c)));
run('/quan-tri/nhan-vien', staffPage, '/nhan-vien', 'Đã tạo tài khoản nhân viên', async (c, f) => {
  const me = c.get('staff').id; await confirmOwnerChange(c.env.DB, me, { roleId: str(f.roleId) }, str(f.confirm)); const hasImage = await checkAvatarFile(f.image);
  const id = await createStaff(c.env.DB, me, { email: str(f.email), name: str(f.name), password: str(f.password), roleId: str(f.roleId), level: f.level, managerId: str(f.managerId) });
  if (!hasImage) return;
  try { await setStaffAvatar(c.env.DB, c.env.MEDIA, me, id, f.image, c.env.IMAGES); }
  catch (e) { console.error(e); throw new ApiError(422, 'avatar_failed', 'Đã tạo tài khoản nhưng chưa lưu được ảnh. Bấm Sửa ở nhân viên đó để thêm ảnh.'); }
});
// Pop up sửa lưu vai trò, cấp bậc và người quản lý một lần. Cấp bậc làm trước vì dễ bị từ chối hơn.
run('/quan-tri/nhan-vien', staffPage, '/nhan-vien/:id', 'Đã lưu thay đổi', async (c, f) => {
  const me = c.get('staff').id; const id = c.req.param('id')!;
  if (str(f.roleId)) await confirmOwnerChange(c.env.DB, me, { roleId: str(f.roleId), staffId: id }, str(f.confirm));
  await setStaffLevel(c.env.DB, me, id, f.level, str(f.managerId));
  if (str(f.roleId)) await setStaffRole(c.env.DB, me, id, str(f.roleId));
});
run('/quan-tri/nhan-vien', staffPage, '/nhan-vien/:id/cap-bac', 'Đã lưu cấp bậc', (c, f) => setStaffLevel(c.env.DB, c.get('staff').id, c.req.param('id')!, f.level, str(f.managerId)));
run('/quan-tri/nhan-vien', staffPage, '/nhan-vien/:id/vai-tro', 'Đã đổi vai trò', async (c, f) => { const id = c.req.param('id')!; await confirmOwnerChange(c.env.DB, c.get('staff').id, { roleId: str(f.roleId), staffId: id }, str(f.confirm)); await setStaffRole(c.env.DB, c.get('staff').id, id, str(f.roleId)); });
run('/quan-tri/nhan-vien', staffPage, '/nhan-vien/:id/khoa', 'Đã khoá tài khoản', (c) => setStaffActive(c.env.DB, c.get('staff').id, c.req.param('id')!, false));
run('/quan-tri/nhan-vien', staffPage, '/nhan-vien/:id/mo-khoa', 'Đã mở khoá tài khoản', (c) => setStaffActive(c.env.DB, c.get('staff').id, c.req.param('id')!, true));
run('/quan-tri/nhan-vien', staffPage, '/nhan-vien/:id/mat-khau', 'Đã đặt lại mật khẩu', async (c, f) => { const id = c.req.param('id')!; await confirmOwnerChange(c.env.DB, c.get('staff').id, { staffId: id }, str(f.confirm)); await resetStaffPassword(c.env.DB, c.get('staff').id, id, str(f.password)); });
run('/quan-tri/nhan-vien', staffPage, '/nhan-vien/:id/tat-hai-lop', 'Đã tắt xác thực hai lớp', async (c, f) => { await checkOwnPassword(c.env.DB, c.get('staff').id, str(f.confirm)); await disableTwoFactor(c.env.DB, c.get('staff').id, c.req.param('id')!); });

// Ảnh đại diện: ai cũng đổi được ảnh của mình, chủ cửa hàng đổi được ảnh của mọi nhân viên.
const avatarRoutes = (path: string, page: string, perm: string | undefined, idOf: (c: Context<AppEnv>) => string) => {
  const render = async (c: Context<AppEnv>, flash?: Flash, status: 200 | 422 = 200) =>
    c.html(<AvatarPage staff={c.get('staff')} who={await getAvatarStaff(c.env.DB, idOf(c))} twoFactor={await twoFactorOn(c.env.DB, idOf(c))} flash={flash} />, status);
  const act = (p: string, ok: string, fn: (c: Context<AppEnv>, f: Record<string, unknown>) => Promise<void>) =>
    staffRoutes.post(p, requireStaff(perm), async (c) => {
      try { await fn(c, await c.req.parseBody()); return c.redirect(`${page.replace(':id', idOf(c))}?ok=${encodeURIComponent(ok)}`, 303); }
      catch (e) { if (e instanceof ApiError && e.status === 422) return render(c, { err: e.message }, 422); throw e; }
    });
  act(path, 'Đã lưu ảnh đại diện', (c, f) => setStaffAvatar(c.env.DB, c.env.MEDIA, c.get('staff').id, idOf(c), f.image, c.env.IMAGES));
  act(`${path}/xoa`, 'Đã xoá ảnh đại diện', (c) => deleteStaffAvatar(c.env.DB, c.env.MEDIA, c.get('staff').id, idOf(c)));
  return render;
};
const myAvatar = avatarRoutes('/tai-khoan/anh', '/quan-tri/tai-khoan', undefined, (c) => c.get('staff').id);
const staffAvatar = avatarRoutes('/nhan-vien/:id/anh', '/quan-tri/nhan-vien/:id/anh', OWNER, (c) => c.req.param('id')!);
staffRoutes.get('/tai-khoan', requireStaff(), (c) => myAvatar(c, flashOf(c)));
staffRoutes.post('/tai-khoan/mat-khau', requireStaff(), async (c) => {
  const f = await c.req.parseBody();
  try { await changeOwnPassword(c.env.DB, c.get('staff'), { current: str(f.current), password: str(f.password), again: str(f.again) }); }
  catch (e) { if (e instanceof ApiError && e.status === 422) return myAvatar(c, { err: e.message }, 422); throw e; }
  return c.redirect(`/quan-tri/tai-khoan?ok=${encodeURIComponent('Đã đổi mật khẩu')}`, 303);
});
// Bật hai lớp: nhập mật khẩu, quét mã QR, nhập mã đầu tiên rồi mới có hiệu lực.
const TF = '/tai-khoan/hai-lop';
staffRoutes.get(TF, requireStaff(), (c) => c.redirect('/quan-tri/tai-khoan', 302));
staffRoutes.post(TF, requireStaff(), async (c) => {
  try { return c.html(<TwoFactorSetupPage staff={c.get('staff')} secret={await startTwoFactor(c.env.DB, c.env.SETTINGS_KEY, c.get('staff').id, str((await c.req.parseBody()).current))} />); }
  catch (e) { if (e instanceof ApiError) return myAvatar(c, { err: e.message }, 422); throw e; }
});
staffRoutes.post(`${TF}/bat`, requireStaff(), async (c) => {
  const me = c.get('staff');
  try { return c.html(<TwoFactorCodesPage staff={me} codes={await enableTwoFactor(c.env.DB, c.env.SETTINGS_KEY, me, str((await c.req.parseBody()).code))} />); }
  catch (e) {
    if (!(e instanceof ApiError)) throw e;
    const secret = await pendingSecret(c.env.DB, c.env.SETTINGS_KEY, me.id);
    return secret ? c.html(<TwoFactorSetupPage staff={me} secret={secret} flash={{ err: e.message }} />, 422) : myAvatar(c, { err: e.message }, 422);
  }
});
staffRoutes.post(`${TF}/tat`, requireStaff(), async (c) => {
  const id = c.get('staff').id;
  try { await checkOwnPassword(c.env.DB, id, str((await c.req.parseBody()).current)); await disableTwoFactor(c.env.DB, id, id); }
  catch (e) { if (e instanceof ApiError) return myAvatar(c, { err: e.message }, 422); throw e; }
  return c.redirect(`/quan-tri/tai-khoan?ok=${encodeURIComponent('Đã tắt xác thực hai lớp')}`, 303);
});
staffRoutes.get('/nhan-vien/:id/anh', requireStaff(OWNER), (c) => staffAvatar(c, flashOf(c)));
staffRoutes.get('/anh-nhan-vien/:name', requireStaff(), async (c) => { const a = await readAvatar(c.env.MEDIA, c.req.param('name')!); return c.body(a.body, 200, a.headers); });

staffRoutes.get('/phan-quyen', requireStaff(OWNER), (c) => rolesPage(c, flashOf(c)));
run('/quan-tri/phan-quyen', rolesPage, '/phan-quyen', 'Đã tạo vai trò', (c, f) => createRole(c.env.DB, c.get('staff').id, str(f.name), strs(f.perm)));
run('/quan-tri/phan-quyen', rolesPage, '/phan-quyen/:id', 'Đã lưu vai trò', (c, f) => updateRole(c.env.DB, c.get('staff').id, c.req.param('id')!, str(f.name), strs(f.perm)));
run('/quan-tri/phan-quyen', rolesPage, '/phan-quyen/:id/xoa', 'Đã xoá vai trò', (c) => deleteRole(c.env.DB, c.get('staff').id, c.req.param('id')!));
