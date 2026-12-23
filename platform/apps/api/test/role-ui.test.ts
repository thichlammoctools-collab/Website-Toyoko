import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { createRole, createStaff, listRoles } from '../src/data/admin-staff';

const PW = 'mat-khau-dai-123';
const now = Date.now();
const get = (path: string, cookie: string) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', headers: { cookie } });
const page = async (path: string, cookie: string) => (await get(path, cookie)).text();
const hrefs = (html: string) => [...new Set([...html.matchAll(/href="(\/quan-tri\/[^"]*)"/g)].map((m) => m[1]!.replaceAll('&amp;', '&')))].filter((h) => !h.endsWith('.webmanifest'));
const ck: Record<string, string> = {};
const roleId = async (name: string) => (await listRoles(env.DB)).find((r) => r.name === name)!.id;

beforeAll(async () => {
  await createFirstOwner(env.DB, { email: 'chu@role.vn', name: 'Chủ', password: PW });
  await createRole(env.DB, 'x', 'Chỉ xem kho', ['inventory.read']);
  await createRole(env.DB, 'x', 'Chăm sóc đại lý', ['customers.read']);
  await createRole(env.DB, 'x', 'Thu nợ', ['debts.write']);
  for (const [key, role] of [['sales', 'role_sales'], ['warehouse', 'role_warehouse'], ['accountant', 'role_accountant'], ['stock', await roleId('Chỉ xem kho')], ['dealercare', await roleId('Chăm sóc đại lý')], ['debt', await roleId('Thu nợ')]] as const)
    await createStaff(env.DB, 'x', { email: `${key}@role.vn`, name: key, password: PW, roleId: role });
  for (const key of ['chu', 'sales', 'warehouse', 'accountant', 'stock', 'dealercare', 'debt']) ck[key] = `qp_admin=${await login(env.DB, `${key}@role.vn`, PW, '9.9.9.9', 't')}`;
  await env.DB.batch([
    env.DB.prepare("INSERT INTO products (id, slug, name, status, created_at, updated_at) VALUES ('rp','may-role','Máy Role','active',?,?)").bind(now, now),
    env.DB.prepare("INSERT INTO product_variants (id, product_id, sku, price_retail, price_dealer, created_at, updated_at) VALUES ('rv','rp','ROLE-1',1000000,777000,?,?)").bind(now, now),
    env.DB.prepare("INSERT INTO customer_accounts (id, email, name, type, created_at) VALUES ('ra','dl@role.vn','Đại lý Role','dealer',?)").bind(now),
    ...([['r1', 'ROLE1', 'confirmed'], ['r2', 'ROLE2', 'packing'], ['r3', 'ROLE3', 'delivered']] as const).map(([id, code, status]) =>
      env.DB.prepare(`INSERT INTO orders (id, code, channel, status, payment_method, subtotal, total, customer_name, customer_phone, customer_email, customer_type, on_credit, debt_days, debt_mode, shipping_address, delivered_at, created_at, updated_at)
        VALUES (?, ?, 'web', ?, 'cod', 500000, 500000, 'Khách', '0938895970', 'dl@role.vn', 'dealer', ?, 30, 'per_order', '{}', ?, ?, ?)`).bind(id, code, status, status === 'delivered' ? 1 : 0, status === 'delivered' ? now - 1000 : null, now, now)),
    env.DB.prepare("INSERT INTO payments (id, order_id, provider, amount, status, provider_ref, created_at) VALUES ('rpay','r1','bank_transfer',500000,'succeeded','FT-ROLE',?)").bind(now),
    env.DB.prepare("INSERT INTO refund_requests (id, order_id, payment_id, amount, reason, created_at) VALUES ('rr','r1','rpay',500000,'Khách đổi ý',?)").bind(now),
  ]);
});

describe('giao diện theo vai trò', () => {
  it('mọi liên kết nhân viên nhìn thấy đều mở được', async () => {
    for (const [who, cookie] of Object.entries(ck)) {
      const seen = new Set<string>(); const queue = ['/quan-tri/tong-quan'];
      while (queue.length) {
        const url = queue.shift()!;
        if (seen.has(url)) continue;
        seen.add(url);
        const r = await get(url, cookie);
        expect(`${who} ${url} ${r.status}`).toBe(`${who} ${url} 200`);
        queue.push(...hrefs(await r.text()));
      }
      expect(seen.size).toBeGreaterThan(1);
    }
  }, 30_000); // mở hơn 600 trang nên lâu hơn mức chờ mặc định 5 giây

  it('menu có phần trên cho công việc, phần dưới cho cài đặt và đăng xuất', async () => {
    const split = async (who: string) => { const h = await page('/quan-tri/tong-quan', ck[who]!); const i = h.indexOf('class="ad-acct"'); expect(i).toBeGreaterThan(0); return [h.slice(h.indexOf('class="ad-side"'), i), h.slice(i, h.indexOf('</aside>'))] as const; };
    const [top, bottom] = await split('chu');
    expect(top).toContain('/quan-tri/don-le'); expect(top).toContain('/quan-tri/danh-muc"'); expect(top).not.toContain('/quan-tri/nhan-vien'); expect(top).not.toContain('Đăng xuất');
    for (const x of ['nhom-khach', 'thong-bao', 'nhan-vien', 'phan-quyen', 'nhat-ky', 'dang-xuat']) expect(bottom).toContain(`/quan-tri/${x}"`);
    const [, stock] = await split('stock');
    expect(stock).toContain('Đăng xuất'); expect(stock).not.toContain('Cài đặt');
  });

  it('trang bị chặn vẫn có menu và nói rõ vai trò', async () => {
    const r = await get('/quan-tri/don-hang', ck.stock!);
    const html = await r.text();
    expect(r.status).toBe(403);
    expect(html).toContain('Vai trò Chỉ xem kho chưa được mở phần này');
    expect(html).toContain('/quan-tri/ton-kho');
    const missing = await get('/quan-tri/khong-co', ck.stock!);
    expect(missing.status).toBe(404); expect(await missing.text()).toContain('Về Tổng quan');
  });

  it('kho không thấy giao dịch tiền, hoàn tiền, giá đại lý; bán hàng thì thấy', async () => {
    expect((await get('/quan-tri/hoan-tien', ck.warehouse!)).status).toBe(403);
    const order = await page('/quan-tri/don-hang/ROLE1', ck.warehouse!);
    expect(order).not.toContain('FT-ROLE'); expect(order).not.toContain('Khách đổi ý'); expect(order).toContain('Bắt đầu đóng gói');
    expect(await page('/quan-tri/don-hang/ROLE1', ck.sales!)).toContain('FT-ROLE');
    expect(await page('/quan-tri/san-pham/rp', ck.warehouse!)).not.toContain('777.000');
    const product = await page('/quan-tri/san-pham/rp', ck.sales!);
    expect(product).toContain('777.000'); expect(product).not.toContain('name="meta_title"');
    expect(await page('/quan-tri/san-pham/rp', ck.chu!)).toContain('name="meta_title"');
  });

  it('chỉ người được xem công nợ mới thấy số nợ của đại lý', async () => {
    expect(await page('/quan-tri/dai-ly/ra', ck.sales!)).not.toContain('Đang nợ');
    expect(await page('/quan-tri/dai-ly/ra', ck.chu!)).toContain('Đang nợ');
    expect(await page('/quan-tri/dai-ly', ck.sales!)).not.toMatch(/Còn nợ|Không nợ|cong-no/);
    expect(await page('/quan-tri/dai-ly', ck.chu!)).toContain('Còn nợ');
  });

  it('nhập số hóa đơn từ trang đại lý, hiện ở đơn, công nợ và ô tìm đơn', async () => {
    const list = await page('/quan-tri/dai-ly/ra', ck.chu!);
    expect(list).toContain('data-dialog="invoice-ROLE3"');
    expect(await page('/quan-tri/dai-ly/ra', ck.dealercare!)).not.toContain('data-dialog="invoice-');
    const send = async (who: string, f: Record<string, string>) => {
      const csrf = /name="_csrf" value="([^"]+)"/.exec(await page('/quan-tri/tong-quan', ck[who]!))![1]!;
      return (exports as { default: Fetcher }).default.fetch('https://shop.test/quan-tri/don-hang/ROLE3/hoa-don', { method: 'POST', redirect: 'manual', headers: { cookie: ck[who]!, origin: 'https://shop.test', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ _csrf: csrf, ...f }).toString() });
    };
    const inv = { invoice_no: '1C26TQP-00000123', invoice_date: '2026-01-05' };
    expect((await send('warehouse', inv)).status).toBe(403);
    expect((await send('accountant', { ...inv, ve: 'cong-no/ra' })).headers.get('location')).toMatch(/^\/quan-tri\/cong-no\/ra\?ok=/);
    expect((await send('chu', { ...inv, ve: '//evil.test' })).headers.get('location')).toMatch(/^\/quan-tri\/don-hang\/ROLE3\?ok=/);
    expect((await send('chu', { ...inv, invoice_date: '2999-01-01' })).headers.get('location')).toContain('?err=');
    for (const [u, who] of [['/quan-tri/dai-ly/ra', 'chu'], ['/quan-tri/cong-no/ra', 'accountant'], ['/quan-tri/don-hang/ROLE3', 'accountant']] as const) expect(await page(u, ck[who]!)).toContain('1C26TQP-00000123');
    const found = await page('/quan-tri/don-hang?q=00000123', ck.chu!);
    expect(found).toContain('ROLE3'); expect(found).not.toContain('ROLE1');
    await send('chu', { invoice_no: '' });
    expect(await env.DB.prepare("SELECT invoice_no, invoice_date FROM orders WHERE code = 'ROLE3'").first()).toEqual({ invoice_no: null, invoice_date: null });
  });

  it('kế toán ghi nhận trả nợ và duyệt hoàn tiền được, nhưng không xử lý đơn', async () => {
    const debt = await page('/quan-tri/cong-no/ra', ck.accountant!);
    expect(debt).toContain('Ghi nhận thanh toán');
    expect(await page('/quan-tri/hoan-tien', ck.accountant!)).toContain('/quan-tri/hoan-tien/rr/hoan-xong');
    expect(await page('/quan-tri/don-hang/ROLE1', ck.accountant!)).not.toContain('Huỷ đơn');
    const csrf = /name="_csrf" value="([^"]+)"/.exec(debt)![1]!;
    const r = await (exports as { default: Fetcher }).default.fetch('https://shop.test/quan-tri/cong-no/ra/thanh-toan', { method: 'POST', redirect: 'manual', headers: { cookie: ck.accountant! }, body: new URLSearchParams({ _csrf: csrf, amount: '200000', method: 'cash' }) });
    expect(r.status).toBe(303);
    expect(await page('/quan-tri/cong-no/ra', ck.accountant!)).toContain('300.000');
  });

  it('Tổng quan và chuông chỉ nhắc việc vai trò đó làm được', async () => {
    const todo = async (who: string) => { const h = await page('/quan-tri/tong-quan', ck[who]!); return ['Chờ xác nhận', 'Cần đóng gói', 'Yêu cầu đặt trước', 'Mới đặt, chờ tiền về', 'Yêu cầu hoàn tiền', 'Yêu cầu bảo hành', 'Sắp hết hàng'].filter((x) => h.includes(`<span>${x}</span>`)); };
    expect(await todo('sales')).toEqual(['Chờ xác nhận', 'Yêu cầu đặt trước', 'Mới đặt, chờ tiền về', 'Yêu cầu bảo hành']);
    expect(await todo('warehouse')).toEqual(['Cần đóng gói', 'Sắp hết hàng']);
    expect(await todo('accountant')).toEqual(['Mới đặt, chờ tiền về', 'Yêu cầu hoàn tiền']);
    expect(await todo('stock')).toEqual([]);
    const bell = (who: string) => page('/quan-tri/thong-bao/moi', ck[who]!);
    expect(await bell('warehouse')).toContain('ROLE1'); // đã xác nhận, chờ đóng gói
    expect(await bell('sales')).not.toContain('ROLE1');
    expect(await bell('accountant')).toContain('Yêu cầu hoàn tiền'); expect(await bell('sales')).not.toContain('Yêu cầu hoàn tiền');
  });

  it('menu: Phân công sale chỉ cho người được phân công, kế toán ghi nhận tiền và hoàn tiền ngay trên đơn', async () => {
    expect(await page('/quan-tri/tong-quan', ck.sales!)).not.toContain('phan-cong-sale'); expect((await get('/quan-tri/phan-cong-sale', ck.sales!)).status).toBe(403);
    const owner = await page('/quan-tri/tong-quan', ck.chu!);
    expect(owner).toContain('phan-cong-sale'); expect(owner).toMatch(/Nhân sự<\/div><a href="\/quan-tri\/luong-thuong-sale"/);
    await env.DB.prepare(`INSERT INTO orders (id, code, channel, status, payment_method, subtotal, total, customer_name, customer_phone, shipping_address, created_at, updated_at) VALUES ('r4', 'ROLE4', 'web', 'confirmed', 'bank_transfer', 300000, 300000, 'Khách', '0938895970', '{}', ?, ?)`).bind(now, now).run();
    const html = await page('/quan-tri/don-hang/ROLE4', ck.accountant!);
    expect(html).toContain('data-dialog="pay"'); expect(html).not.toContain('Huỷ đơn');
    const csrf = /name="_csrf" value="([^"]+)"/.exec(html)![1]!;
    const pay = (who: string, path: string, body: Record<string, string>) => (exports as { default: Fetcher }).default.fetch(`https://shop.test/quan-tri/don-hang/ROLE4/${path}`, { method: 'POST', redirect: 'manual', headers: { cookie: ck[who]! }, body: new URLSearchParams({ _csrf: csrf, ...body }) });
    expect((await pay('accountant', 'da-nhan-tien', {})).status).toBe(303);
    expect(await page('/quan-tri/don-hang/ROLE4', ck.accountant!)).toContain('/quan-tri/hoan-tien/tao?don=ROLE4');
    expect((await pay('accountant', 'xac-nhan', {})).status).toBe(403);
    expect(await page('/quan-tri/don-hang/ROLE4', ck.warehouse!)).not.toContain('data-dialog="pay"');
  });

  it('ô Cần đóng gói mở đúng cả đơn đã xác nhận và đang đóng gói', async () => {
    const html = await page('/quan-tri/don-hang?status=confirmed,packing', ck.warehouse!);
    expect(html).toContain('ROLE1'); expect(html).toContain('ROLE2'); expect(html).not.toContain('ROLE3');
  });

  it('cấp quyền thao tác thì tự có quyền xem đi kèm', async () => {
    await createRole(env.DB, 'x', 'Kho và bảo hành', ['inventory.write', 'warranty.write']);
    expect((await listRoles(env.DB)).find((r) => r.name === 'Kho và bảo hành')!.permissions.sort()).toEqual(['inventory.read', 'inventory.write', 'warranty.read', 'warranty.write']);
  });
});
