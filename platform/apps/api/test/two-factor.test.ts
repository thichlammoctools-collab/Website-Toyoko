import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { createStaff } from '../src/data/admin-staff';
import { checkSecondFactor, makeTicket, readTicket } from '../src/data/two-factor';
import { codeAt, STEP_MS } from '../src/lib/totp';

const PW = 'mat-khau-dai-123';
const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
const send = (path: string, f: Record<string, string>, cookie = '') => call(path, { method: 'POST', headers: { cookie, origin: 'https://shop.test' }, body: new URLSearchParams(f) });
const one = <T,>(sql: string, ...a: unknown[]) => env.DB.prepare(sql).bind(...a).first<T>();
const idOf = async (who: string) => (await one<{ id: string }>('SELECT id FROM staff WHERE email = ?', `${who}@2fa.vn`))!.id;
const signIn = async (who: string) => {
  const cookie = `qp_admin=${await login(env.DB, `${who}@2fa.vn`, PW, '8.8.1.1', 't')}`;
  const csrf = /name="_csrf" value="([^"]+)"/.exec(await (await call('/quan-tri/tai-khoan', { headers: { cookie } })).text())![1]!;
  return { cookie, post: (path: string, f: Record<string, string>) => send(path, { _csrf: csrf, ...f }, cookie) };
};
const nowStep = () => Math.floor(Date.now() / STEP_MS);
const turnOn = async (who: string) => {
  const me = await signIn(who);
  const setup = await (await me.post('/quan-tri/tai-khoan/hai-lop', { current: PW })).text();
  const secret = /<strong[^>]*>([A-Z2-7 ]{39})<\/strong>/.exec(setup)![1]!.replace(/ /g, '');
  const page = await (await me.post('/quan-tri/tai-khoan/hai-lop/bat', { code: await codeAt(secret, nowStep()) })).text();
  return { me, secret, codes: [...page.matchAll(/<li>([a-z2-9]{5}-[a-z2-9]{5})<\/li>/g)].map((m) => m[1]!) };
};

beforeAll(async () => {
  await createFirstOwner(env.DB, { email: 'chu@2fa.vn', name: 'Chủ', password: PW });
  for (const w of ['an', 'binh', 'cuc', 'dung']) await createStaff(env.DB, 'x', { email: `${w}@2fa.vn`, name: `Nhân viên ${w}`, password: PW, roleId: 'role_sales' });
});

describe('mã 6 số', () => {
  it('đúng bộ số mẫu của RFC 6238', async () => {
    const key = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    for (const [sec, code] of [[59, '287082'], [1111111109, '081804'], [20000000000, '353130']] as const) expect(await codeAt(key, Math.floor(sec / 30))).toBe(code);
  });
});

describe('xác thực hai lớp', () => {
  it('sai mật khẩu hoặc sai mã thì không bật', async () => {
    const me = await signIn('an');
    expect((await me.post('/quan-tri/tai-khoan/hai-lop', { current: 'sai' })).status).toBe(422);
    expect((await me.post('/quan-tri/tai-khoan/hai-lop', { current: PW })).status).toBe(200);
    expect((await me.post('/quan-tri/tai-khoan/hai-lop/bat', { code: 'abcdef' })).status).toBe(422);
    expect((await one<{ totp_on_at: number | null }>('SELECT totp_on_at FROM staff WHERE id = ?', await idOf('an')))!.totp_on_at).toBeNull();
    expect(await login(env.DB, 'an@2fa.vn', PW, '8.8.1.2', 't')).toBeTruthy(); // đang cài dở vẫn đăng nhập như cũ
  });

  it('bật rồi thì đăng nhập cần thêm mã; mỗi mã dùng một lần', async () => {
    const other = await signIn('binh');
    const { me, secret, codes } = await turnOn('binh'); const id = await idOf('binh');
    expect(codes).toHaveLength(8);
    expect((await call('/quan-tri/tai-khoan', { headers: { cookie: me.cookie } })).status).toBe(200);
    expect((await call('/quan-tri/tai-khoan', { headers: { cookie: other.cookie } })).status).toBe(302); // thiết bị khác bị đăng xuất
    const row = (await one<{ totp_secret: string; totp_recovery: string }>('SELECT totp_secret, totp_recovery FROM staff WHERE id = ?', id))!;
    expect(row.totp_secret).not.toContain(secret); expect(row.totp_recovery).not.toContain(codes[0]!);

    const r = await send('/quan-tri/dang-nhap?ve=%2Fquan-tri%2Fdoanh-thu-cua-toi', { email: 'binh@2fa.vn', password: PW });
    expect(r.headers.get('location')).toBe('/quan-tri/dang-nhap/ma?ve=%2Fquan-tri%2Fdoanh-thu-cua-toi');
    expect(r.headers.get('set-cookie')).not.toContain('qp_admin=');
    const ticket = r.headers.get('set-cookie')!.split(';')[0]!;
    const enter = (code: string) => send('/quan-tri/dang-nhap/ma?ve=%2Fquan-tri%2Fdoanh-thu-cua-toi', { code }, ticket);
    expect((await enter(await codeAt(secret, nowStep() - 1))).status).toBe(401); // mã cũ hơn mã đã dùng lúc bật
    const next = await codeAt(secret, nowStep() + 1);
    const ok = await enter(next);
    expect([ok.status, ok.headers.get('location')]).toEqual([303, '/quan-tri/doanh-thu-cua-toi']);
    expect(ok.headers.get('set-cookie')).toContain('qp_admin=');
    expect((await enter(next)).status).toBe(401);
    expect((await enter(codes[0]!.replace('-', '').toUpperCase())).status).toBe(303);
    expect((await enter(codes[0]!)).status).toBe(401);
    // Vé giả, vé hết hạn và không có vé đều phải đăng nhập lại
    expect((await send('/quan-tri/dang-nhap/ma', { code: codes[1]! })).status).toBe(401);
    expect((await send('/quan-tri/dang-nhap/ma', { code: codes[1]! }, ticket.slice(0, -4) + '0000')).status).toBe(401);
    expect(await readTicket(env.DB, await makeTicket(env.DB, id), Date.now() + 301_000)).toBeNull();
  });

  it('API nhân viên cũng đòi mã', async () => {
    const { codes } = await turnOn('cuc');
    const api = (f: object) => call('/api/v1/staff/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'cuc@2fa.vn', password: PW, ...f }) });
    const r = await api({}); expect(r.status).toBe(401); expect(await r.text()).toContain('code_required');
    expect((await api({ code: '000000x' })).status).toBe(401);
    expect((await api({ code: codes[0] })).status).toBe(200);
  });

  it('nhập sai nhiều lần thì bị chặn, kể cả khi mã sau đó đúng', async () => {
    const { codes } = await turnOn('dung'); const id = await idOf('dung');
    for (let i = 0; i < 20; i++) expect(await checkSecondFactor(env.DB, env.SETTINGS_KEY, id, 'sai-ma-du-phong')).toBe(false);
    await expect(checkSecondFactor(env.DB, env.SETTINGS_KEY, id, codes[0]!)).rejects.toMatchObject({ status: 429 });
  });

  it('chủ cửa hàng tắt giúp khi nhân viên mất điện thoại, phải nhập mật khẩu của mình', async () => {
    const chu = await signIn('chu'); const id = await idOf('dung'); const path = `/quan-tri/nhan-vien/${id}/tat-hai-lop`;
    expect((await chu.post(path, {})).status).toBe(422);
    expect((await (await signIn('an')).post(path, { confirm: PW })).status).toBe(403);
    expect((await chu.post(path, { confirm: PW })).status).toBe(303);
    expect(await login(env.DB, 'dung@2fa.vn', PW, '8.8.1.3', 't')).toBeTruthy();
    expect((await one<{ n: number }>("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'staff.2fa_off' AND entity_id = ?", id))!.n).toBe(1);
  });
});

describe('quyền Chủ cửa hàng', () => {
  it('tạo, nâng quyền và đặt lại mật khẩu của chủ khác đều cần mật khẩu của người làm', async () => {
    const chu = await signIn('chu'); const role = (await one<{ role_id: string }>('SELECT role_id FROM staff WHERE id = ?', await idOf('chu')))!.role_id;
    const page = await (await call('/quan-tri/nhan-vien', { headers: { cookie: chu.cookie } })).text();
    expect(page).toMatch(new RegExp(`<option value="${role}"[^>]*data-owner="1"`)); expect(page).not.toMatch(/value="role_sales"[^>]*data-owner="false"/);
    const make = (f: object) => chu.post('/quan-tri/nhan-vien', { email: 'chu2@2fa.vn', name: 'Chủ hai', password: PW, roleId: role, ...f });
    expect((await make({})).status).toBe(422);
    expect((await make({ confirm: 'sai' })).status).toBe(422);
    expect(await one('SELECT id FROM staff WHERE email = ?', 'chu2@2fa.vn')).toBeNull();
    expect((await make({ confirm: PW })).status).toBe(303);
    const up = `/quan-tri/nhan-vien/${await idOf('an')}/vai-tro`;
    expect((await chu.post(up, { roleId: role })).status).toBe(422);
    expect((await chu.post(up, { roleId: 'role_warehouse' })).status).toBe(303); // vai trò thường không hỏi
    expect((await chu.post(up, { roleId: role, confirm: PW })).status).toBe(303);
    const pw = `/quan-tri/nhan-vien/${await idOf('chu2')}/mat-khau`;
    expect((await chu.post(pw, { password: 'mat-khau-moi-789' })).status).toBe(422);
    expect((await chu.post(pw, { password: 'mat-khau-moi-789', confirm: PW })).status).toBe(303);
  });
});
