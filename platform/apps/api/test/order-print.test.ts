import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { BinaryBitmap, HybridBinarizer, QRCodeReader, RGBLuminanceSource } from '@zxing/library';
import { createFirstOwner, login } from '../src/admin/auth';
import { orderCodeFromQr, safeReturnPath } from '../src/data/order-link';
import { qrPath } from '../src/lib/qr';

const P = 'mat-khau-dai-123';
const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
let cookie = '';
const page = async (path: string, extra = '') => (await call(path, { headers: { cookie: cookie + extra } })).text();
const address = JSON.stringify({ recipientName: 'Chị Hoa', phone: '0909000111', street: '12 Lê Lợi', ward: 'Phường 1', provinceName: 'TP. Hồ Chí Minh' });

/** Vẽ lại nét vector thành điểm ảnh rồi đọc bằng bộ giải mã, như máy quét thật. */
function decode({ size, d }: { size: number; d: string }) {
  const k = 4; const w = size * k; const px = new Uint8ClampedArray(w * w).fill(255);
  for (const [, x, y, len] of d.matchAll(/M(\d+) (\d+)h(\d+)v1H\d+z/g))
    for (let r = 0; r < k; r++) px.fill(0, (Number(y) * k + r) * w + Number(x) * k, (Number(y) * k + r) * w + (Number(x) + Number(len)) * k);
  return new QRCodeReader().decode(new BinaryBitmap(new HybridBinarizer(new RGBLuminanceSource(px, w, w)))).getText();
}
const qrIn = (html: string) => decode({ size: Number(/viewBox="0 0 (\d+)/.exec(html)![1]), d: /<path d="([^"]+)"/.exec(html)![1]! });

beforeAll(async () => {
  const order = (id: string, code: string, x: Record<string, unknown> = {}) => {
    const r: Record<string, unknown> = { id, code, channel: 'admin', status: 'confirmed', payment_method: 'cod', subtotal: 500000, shipping_fee: 30000, total: 530000, customer_name: 'Chị Hoa', customer_phone: '0909000111', shipping_address: address, created_at: 1, updated_at: 1, ...x };
    return env.DB.prepare(`INSERT INTO orders (${Object.keys(r).join(',')}) VALUES (${Object.keys(r).map(() => '?').join(',')})`).bind(...Object.values(r));
  };
  await env.DB.batch([
    order('p1', 'QP261222AAAA', { customer_note: 'Gọi <b>trước</b>' }),
    order('p2', 'QP261222BBBB', { customer_type: 'dealer', customer_email: 'dl@in.vn', on_credit: 1, debt_days: 30, debt_mode: 'per_order' }),
    order('p3', 'QP261222CCCC', { status: 'handed_over' }),
    order('p4', 'QP261222DDDD', { status: 'cancelled' }),
    env.DB.prepare("INSERT INTO customer_accounts (id, email, name, type, company_name, created_at) VALUES ('pa','dl@in.vn','Hoa','dealer','Cty Hoa Phát Đạt',1)"),
    ...['p1', 'p2', 'p3', 'p4'].map((o) => env.DB.prepare("INSERT INTO order_items (id, order_id, sku, name, unit_price, quantity, note) VALUES (?, ?, 'SKU-IN', 'Máy khoan in', 250000, 2, 'nội bộ thôi')").bind('i' + o, o)),
    env.DB.prepare("INSERT INTO payments (id, order_id, provider, amount, status, created_at) VALUES ('pp1','p1','bank_transfer',200000,'succeeded',1), ('pp3','p3','cod',100000,'succeeded',1)"),
    env.DB.prepare("INSERT INTO shipments (id, order_id, carrier, tracking_code, cod_amount, status, created_at, updated_at) VALUES ('ps3','p3','ghn','GHN123',530000,'created',1,1)"),
  ]);
  await createFirstOwner(env.DB, { email: 'chu@in.vn', name: 'Chủ', password: P });
  cookie = `qp_admin=${await login(env.DB, 'chu@in.vn', P, '7.7.7.7', 't')}`;
});

describe('in đơn hàng', () => {
  it('phiếu có QR mở đúng đơn, đủ hàng và tiền, không lộ ghi chú nội bộ', async () => {
    const html = await page('/quan-tri/don-hang/QP261222AAAA/in?mau=don');
    expect(qrIn(html)).toBe('https://shop.test/quan-tri/don-hang/QP261222AAAA');
    for (const x of ['Máy khoan in', 'SKU-IN', '12 Lê Lợi, Phường 1', '530.000', '200.000', '330.000', 'Gọi &lt;b&gt;trước']) expect(html).toContain(x);
    expect(html).not.toContain('nội bộ thôi');
  });
  it('đơn đại lý ghi công nợ: có tên công ty, không ghi tiền phải thu', async () => {
    const html = await page('/quan-tri/don-hang/QP261222BBBB/in');
    expect(html).toContain('Cty Hoa Phát Đạt'); expect(html).toContain('Công nợ 30 ngày'); expect(html).not.toContain('Còn phải thu');
  });
});

describe('in đơn vận chuyển', () => {
  it('thu hộ đúng phần còn thiếu, QR mở đúng đơn', async () => {
    const html = await page('/quan-tri/don-hang/QP261222AAAA/in?mau=giao');
    expect(qrIn(html)).toBe('https://shop.test/quan-tri/don-hang/QP261222AAAA');
    expect(html).toContain('330.000'); expect(html).toContain('Chị Hoa'); expect(html).not.toContain('530.000');
  });
  it('đơn công nợ và đơn huỷ không thu tiền; GHN theo số đã khai', async () => {
    expect(await page('/quan-tri/don-hang/QP261222BBBB/in?mau=giao')).toContain('Không thu tiền');
    const off = await page('/quan-tri/don-hang/QP261222DDDD/in?mau=giao');
    expect(off).toContain('Không thu tiền'); expect(off).toContain('Đơn này đã huỷ');
    const ghn = await page('/quan-tri/don-hang/QP261222CCCC/in?mau=giao');
    expect(ghn).toContain('GHN123'); expect(ghn).toContain('530.000');
  });
  it('nhớ khổ giấy đã chọn, khổ lạ thì dùng mặc định', async () => {
    const r = await call('/quan-tri/don-hang/QP261222AAAA/in?mau=giao&kho=a6', { headers: { cookie } });
    expect(r.headers.get('set-cookie')).toContain('qp_in_giao=a6');
    expect(await page('/quan-tri/don-hang/QP261222AAAA/in?mau=giao', '; qp_in_giao=a6')).toContain('size:105mm 148mm');
    expect(await page('/quan-tri/don-hang/QP261222AAAA/in?mau=giao&kho=xx')).toContain('size:100mm 150mm');
  });
});

describe('quét mã', () => {
  it('chưa đăng nhập: đăng nhập xong về đúng đơn', async () => {
    const r = await call('/quan-tri/don-hang/QP261222AAAA');
    const to = r.headers.get('location')!;
    expect(to).toBe('/quan-tri/dang-nhap?ve=%2Fquan-tri%2Fdon-hang%2FQP261222AAAA');
    const send = (path: string) => call(path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ email: 'chu@in.vn', password: P }).toString() });
    expect((await send(to)).headers.get('location')).toBe('/quan-tri/don-hang/QP261222AAAA');
    expect((await send('/quan-tri/dang-nhap?ve=https://xau.test')).headers.get('location')).toBe('/quan-tri/tong-quan');
  });
  it('máy quét gõ địa chỉ vào ô tìm thì mở thẳng đơn', async () => {
    const r = await call('/quan-tri/don-le?q=' + encodeURIComponent('https://admin.quangphugroup.com/quan-tri/don-hang/QP261222AAAA'), { headers: { cookie } });
    expect(r.headers.get('location')).toBe('/quan-tri/don-hang/QP261222AAAA');
    expect((await call('/quan-tri/don-le?q=QP261222AAAA', { headers: { cookie } })).status).toBe(200);
  });
  it('chỉ nhận địa chỉ trang đơn', () => {
    expect(orderCodeFromQr('https://a.vn/san-pham/may')).toBeNull();
    expect(safeReturnPath('//xau.test/quan-tri/don-hang/QP261222AAAA')).toBeNull();
    expect(safeReturnPath('/quan-tri/nhan-vien')).toBeNull();
  });
  it('mã QR đọc lại đúng nội dung', () => expect(decode(qrPath('Toyoko 123'))).toBe('Toyoko 123'));
});
