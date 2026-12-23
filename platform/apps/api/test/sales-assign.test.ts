import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { changesOf } from '../src/admin/audit-format';
import { createFirstOwner, login } from '../src/admin/auth';
import { createRole, createStaff, listRoles, setStaffActive } from '../src/data/admin-staff';
import { listAudit } from '../src/data/audit-log';
import { setAccountType } from '../src/data/dealers';
import { dealerBoard, filterDealers } from '../src/data/dealer-stats';
import { assignDealers, getRetailSale, listSaleOptions, loadBySale, needsSale, setRetailSale } from '../src/data/sales-assign';

const PW = 'mat-khau-dai-123';
const PATH = '/quan-tri/phan-cong-sale';
const app = (exports as { default: Fetcher }).default;
const id: Record<string, string> = {}; const ck: Record<string, string> = {};
const get = (path: string, who: string) => app.fetch(`https://shop.test${path}`, { redirect: 'manual', headers: { cookie: ck[who]! } });
const csrfOf = async (who: string) => /name="_csrf" value="([^"]+)"/.exec(await (await get('/quan-tri/tong-quan', who)).text())![1]!;
const post = async (path: string, who: string, fields: [string, string][]) => app.fetch(`https://shop.test${path}`, { method: 'POST', redirect: 'manual', headers: { cookie: ck[who]!, origin: 'https://shop.test', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams([['_csrf', await csrfOf(who)], ...fields]).toString() });
const dealer = async (d: string) => (await dealerBoard(env.DB)).find((r) => r.id === d)!;

beforeAll(async () => {
  await createFirstOwner(env.DB, { email: 'chu@pc.vn', name: 'Chủ', password: PW });
  await createRole(env.DB, 'x', 'Trưởng phòng', ['sales.assign']);
  const lead = (await listRoles(env.DB)).find((r) => r.name === 'Trưởng phòng')!;
  expect(lead.permissions).toContain('customers.read');
  for (const [key, name, role] of [['ha', 'Thu Hà', 'role_sales'], ['bao', 'Quốc Bảo', 'role_sales'], ['kho', 'Thủ kho', 'role_warehouse'], ['lead', 'Trưởng', lead.id]] as const) id[key] = await createStaff(env.DB, 'x', { email: `${key}@pc.vn`, name, password: PW, roleId: role });
  id.chu = (await env.DB.prepare("SELECT id FROM staff WHERE email = 'chu@pc.vn'").first<{ id: string }>())!.id;
  for (const key of ['chu', 'ha', 'kho', 'lead']) ck[key] = `qp_admin=${await login(env.DB, `${key}@pc.vn`, PW, '8.8.8.8', 't')}`;
  await env.DB.batch((['d1', 'd2', 'd3', 'le'] as const).map((x) => env.DB.prepare('INSERT INTO customer_accounts (id, email, name, type, created_at) VALUES (?, ?, ?, ?, 1)').bind(x, `${x}@kh.vn`, `Tên ${x}`, x === 'le' ? 'retail' : 'dealer')));
});

describe('phân công sale', () => {
  it('chỉ giao cho người đang hoạt động và xem được khách hàng', async () => {
    expect((await listSaleOptions(env.DB)).map((s) => s.name).sort()).toEqual(['Chủ', 'Quốc Bảo', 'Thu Hà', 'Trưởng']);
    await expect(assignDealers(env.DB, id.chu!, ['d1'], id.kho!)).rejects.toMatchObject({ code: 'bad_sale' });
    await expect(setRetailSale(env.DB, id.chu!, id.kho!)).rejects.toMatchObject({ code: 'bad_sale' });
    await expect(assignDealers(env.DB, id.chu!, [], id.ha!)).rejects.toMatchObject({ code: 'no_dealer' });
    // Có khách lẻ lẫn vào thì không đại lý nào bị đổi.
    await expect(assignDealers(env.DB, id.chu!, ['d1', 'le'], id.ha!)).rejects.toMatchObject({ code: 'not_dealer' });
    expect((await dealer('d1')).sales_staff_id).toBeNull();
  });

  it('giao nhiều đại lý một lần, giữ bộ lọc, chỉ ghi nhật ký cái thực sự đổi', async () => {
    const r = await post(PATH, 'chu', [['id', 'd1'], ['id', 'd2'], ['staff', id.ha!], ['ve', 'sale=none&q=kh&ok=x']]);
    expect(r.status).toBe(303);
    const to = new URL(r.headers.get('location')!, 'https://shop.test').searchParams;
    expect([to.get('sale'), to.get('q'), to.get('ok')]).toEqual(['none', 'kh', 'Đã giao 2 đại lý cho Thu Hà']);
    expect(await assignDealers(env.DB, id.chu!, ['d1', 'd2', 'd3'], id.ha!)).toEqual({ sale: 'Thu Hà', changed: 1 });
    await assignDealers(env.DB, id.chu!, ['d2'], id.bao!);
    await assignDealers(env.DB, id.chu!, ['d3'], '');
    const { rows, names } = await listAudit(env.DB, { q: 'account.sale', page: 1 });
    expect(rows).toHaveLength(5);
    expect(rows.map((x) => changesOf(x, names)[0])).toContainEqual({ label: 'Sale phụ trách', before: 'Thu Hà', after: 'Quốc Bảo' });
    const all = await dealerBoard(env.DB);
    expect(filterDealers(all, { sale: id.bao }).map((x) => x.id)).toEqual(['d2']);
    expect(filterDealers(all, { sale: 'none' }).map((x) => x.id)).toEqual(['d3']);
    expect(loadBySale(all, new Map([['d1', 500]])).map((l) => [l.name, l.dealers, l.overdue])).toEqual([['Quốc Bảo', 1, 0], ['Thu Hà', 1, 500]]);
  });

  it('kênh bán lẻ có một sale, đổi và bỏ được', async () => {
    expect((await post(`${PATH}/ban-le`, 'lead', [['staff', id.ha!]])).status).toBe(303);
    expect(await getRetailSale(env.DB)).toMatchObject({ id: id.ha, is_active: 1 });
    await setRetailSale(env.DB, id.chu!, id.bao!, 1000);
    await setRetailSale(env.DB, id.chu!, id.bao!, 2000);
    expect(await getRetailSale(env.DB)).toMatchObject({ name: 'Quốc Bảo', since: 1000 });
    await setRetailSale(env.DB, id.chu!, '');
    expect(await getRetailSale(env.DB)).toBeNull();
    expect((await listAudit(env.DB, { q: 'settings.retail', page: 1 })).rows).toHaveLength(3);
  });

  it('sale xem được nhưng không tự đổi; kho không vào được', async () => {
    const html = await (await get(PATH, 'ha')).text();
    expect(html).toContain('Quốc Bảo'); expect(html).not.toContain('id="sa-many"'); expect(html).not.toContain('data-dialog="retail-sale"');
    // Không có quyền xem báo cáo, công nợ thì không lộ số tiền đó.
    expect(html).not.toContain('Doanh thu bán lẻ'); expect(html).not.toContain('Còn nợ');
    expect((await post(PATH, 'ha', [['id', 'd1'], ['staff', id.bao!]])).status).toBe(403);
    expect((await post(`${PATH}/ban-le`, 'ha', [['staff', id.ha!]])).status).toBe(403);
    expect((await get(PATH, 'kho')).status).toBe(403);
    expect(await (await get(PATH, 'chu')).text()).toContain('id="sa-many"');
  });

  it('khoá tài khoản sale thì đại lý hiện là cần giao lại', async () => {
    await setStaffActive(env.DB, id.chu!, id.bao!, false);
    const d = await dealer('d2');
    expect([d.sales_name, needsSale(d)]).toEqual(['Quốc Bảo', true]);
    expect(filterDealers(await dealerBoard(env.DB), { sale: 'none' }).map((x) => x.id).sort()).toEqual(['d2', 'd3']);
    expect(await (await get(PATH, 'chu')).text()).toContain('không còn nhận việc');
  });

  it('trang đại lý có cột và ô lọc sale; chuyển về khách lẻ thì bỏ sale riêng', async () => {
    const html = await (await get(`/quan-tri/dai-ly?sale=${id.ha}`, 'chu')).text();
    expect(html).toContain('/quan-tri/dai-ly/d1'); expect(html).not.toContain('/quan-tri/dai-ly/d3"');
    expect(await (await get('/quan-tri/dai-ly/d1', 'chu')).text()).toContain('Thu Hà');
    await setAccountType(env.DB, id.chu!, 'd1', { type: 'retail', group_id: '' });
    await setAccountType(env.DB, id.chu!, 'd1', { type: 'dealer' });
    expect((await dealer('d1')).sales_staff_id).toBeNull();
    const { rows, names } = await listAudit(env.DB, { q: 'account.type', page: 1 });
    expect(rows.flatMap((x) => changesOf(x, names))).toContainEqual({ label: 'Sale phụ trách', before: 'Thu Hà', after: '—' });
  });
});
