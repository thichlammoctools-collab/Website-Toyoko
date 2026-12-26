import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { hashPassword } from '../src/lib/password';
import { parseVideoLink, resolveVideoLink } from '../src/lib/video-link';
import { getProduct } from '../src/data/catalog';
import { deleteProduct } from '../src/data/admin-catalog';

const now = Date.now();
const YT = 'dQw4w9WgXcQ'; const TT = '6718335390845095173';
const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
let ownerCk = ''; let whCk = '';
async function post(path: string, fields: Record<string, string>, ck = ownerCk) {
  const html = await (await call('/quan-tri/don-hang', { headers: { cookie: ck } })).text();
  const csrf = /name="_csrf" value="([^"]+)"/.exec(html)![1]!;
  return call(path, { method: 'POST', headers: { cookie: ck, 'content-type': 'application/x-www-form-urlencoded', origin: 'https://shop.test' }, body: new URLSearchParams({ _csrf: csrf, ...fields }).toString() });
}
/** Giả lập YouTube và link rút gọn của TikTok. */
const mockNet = (youtube: () => Response = () => Response.json({ title: 'Khoan <thử> bê tông', author_name: 'Thợ Nam', width: 200, height: 113 })) =>
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (u) => {
    const url = new URL(String(u));
    if (url.hostname === 'vt.tiktok.com') return new Response(null, { status: 301, headers: { location: url.pathname === '/xau/' ? 'https://evil.test/video/6718335390845095173' : `https://www.tiktok.com/@tho.nam/video/${TT}?_r=1` } });
    if (url.hostname === 'www.youtube.com' && url.pathname === '/oembed') return youtube();
    throw new Error(`không được gọi ${url}`);
  });
const videos = async (slug = 'may-video') => (await getProduct(env.DB, slug))!.videos;

beforeAll(async () => {
  for (const n of ['1', '2']) await env.DB.batch([
    env.DB.prepare("INSERT INTO products (id, slug, name, status, created_at, updated_at) VALUES (?,?,'Máy có video','active',?,?)").bind(`pv${n}`, n === '1' ? 'may-video' : 'may-video-2', now, now),
    env.DB.prepare('INSERT INTO product_variants (id, product_id, sku, price_retail, created_at, updated_at) VALUES (?,?,?,100000,?,?)').bind(`vv${n}`, `pv${n}`, `VID${n}`, now, now),
  ]);
  await createFirstOwner(env.DB, { email: 'chu@toyoko.vn', name: 'Chủ', password: 'mat-khau-dai-123' });
  await env.DB.prepare("INSERT INTO staff (id, email, name, password_hash, role_id, created_at, updated_at) VALUES ('w1','kho@toyoko.vn','Kho',?,'role_warehouse',?,?)").bind(await hashPassword('mat-khau-kho-456'), now, now).run();
  ownerCk = `qp_admin=${await login(env.DB, 'chu@toyoko.vn', 'mat-khau-dai-123', '7.7.7.1', 't')}`;
  whCk = `qp_admin=${await login(env.DB, 'kho@toyoko.vn', 'mat-khau-kho-456', '7.7.7.2', 't')}`;
});
afterEach(() => vi.restoreAllMocks());

describe('đọc link video', () => {
  it('nhận các dạng link YouTube', () => {
    for (const s of [`https://www.youtube.com/watch?app=desktop&v=${YT}&t=10s`, `https://youtu.be/${YT}?si=abc`, `m.youtube.com/watch?v=${YT}`, `https://www.youtube.com/live/${YT}`]) expect(parseVideoLink(s), s).toMatchObject({ provider: 'youtube', videoId: YT, vertical: false });
    expect(parseVideoLink(`https://youtube.com/shorts/${YT}?feature=share`)).toMatchObject({ videoId: YT, vertical: true });
  });
  it('nhận link TikTok và bỏ phần theo dõi', () => {
    expect(parseVideoLink(`https://www.tiktok.com/@tho.nam/video/${TT}?is_from_webapp=1`)).toMatchObject({ provider: 'tiktok', videoId: TT, author: '@tho.nam', url: `https://www.tiktok.com/@tho.nam/video/${TT}` });
  });
  it('từ chối link lạ', () => {
    for (const s of ['javascript:alert(1)', 'https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ', `https://eviltiktok.com/@a/video/${TT}`, 'https://www.youtube.com/@kenh', 'https://www.tiktok.com/@tho.nam', 'abc']) expect(parseVideoLink(s), s).toBeNull();
  });
  it('mở link rút gọn, không đi theo chuyển hướng ra ngoài TikTok', async () => {
    const spy = mockNet();
    expect(await resolveVideoLink('https://vt.tiktok.com/ZSabc/')).toMatchObject({ videoId: TT, author: '@tho.nam' });
    expect(await resolveVideoLink('https://vt.tiktok.com/xau/')).toBeNull();
    expect(await resolveVideoLink('https://example.com/x')).toBeNull();
    expect(spy).toHaveBeenCalledTimes(2);
  });
});

describe('video của sản phẩm', () => {
  it('thêm nhiều link một lần, hiện ở trang sửa và trang khách', async () => {
    mockNet();
    const r = await post('/quan-tri/san-pham/pv1/video', { links: `https://youtu.be/${YT}\nhttps://vt.tiktok.com/ZSabc/\nhttps://www.youtube.com/watch?v=${YT}`, source: 'partner' });
    expect(r.status).toBe(303);
    expect(await videos()).toMatchObject([{ provider: 'youtube', title: 'Khoan <thử> bê tông', author: 'Thợ Nam', source: 'partner', is_vertical: 0 }, { provider: 'tiktok', video_id: TT, is_vertical: 1 }]);
    const page = await (await call('/san-pham/may-video')).text();
    expect(page).toContain('Video thực tế');
    expect(page).toContain(`youtube-nocookie.com/embed/${YT}`);
    expect(page).toContain(`tiktok.com/player/v1/${TT}`);
    expect(page).toContain('Khoan &lt;thử&gt; bê tông');
    expect(await (await call('/quan-tri/san-pham/pv1', { headers: { cookie: ownerCk } })).text()).toContain('2/12');
  });
  it('sửa, đưa lên đầu, xoá; không đụng được video của sản phẩm khác', async () => {
    const [a, b] = await videos();
    expect((await post(`/quan-tri/san-pham/pv1/video/${b!.id}/dau`, {})).status).toBe(303);
    expect((await post(`/quan-tri/san-pham/pv1/video/${b!.id}`, { title: 'Khách khoan thử', source: 'customer' })).status).toBe(303);
    expect(await videos()).toMatchObject([{ id: b!.id, title: 'Khách khoan thử', source: 'customer' }, { id: a!.id }]);
    expect((await post(`/quan-tri/san-pham/pv2/video/${a!.id}/xoa`, {})).status).toBeGreaterThanOrEqual(400);
    expect((await post(`/quan-tri/san-pham/pv1/video/${a!.id}/xoa`, {})).status).toBe(303);
    expect(await videos()).toHaveLength(1);
  });
  it('báo rõ khi link sai, video riêng tư, bị chặn hoặc đã có; không thêm nửa chừng', async () => {
    const add = async (links: string) => (await post('/quan-tri/san-pham/pv2/video', { links, source: 'customer' })).text();
    mockNet();
    expect(await add(`https://youtu.be/${YT}\nhttps://facebook.com/x`)).toContain('Không đọc được link');
    vi.restoreAllMocks(); mockNet(() => new Response('', { status: 404 }));
    expect(await add(`https://youtu.be/${YT}`)).toContain('không còn hoặc đang để riêng tư');
    vi.restoreAllMocks(); mockNet(() => new Response('', { status: 401 }));
    expect(await add(`https://youtu.be/${YT}`)).toContain('không cho phát trên website khác');
    expect(await videos('may-video-2')).toHaveLength(0);
    // YouTube lỗi tạm thời thì vẫn thêm, chỉ thiếu tiêu đề.
    vi.restoreAllMocks(); mockNet(() => new Response('', { status: 503 }));
    await add(`https://youtu.be/${YT}`);
    expect(await videos('may-video-2')).toMatchObject([{ title: null }]);
    expect(await add(`https://youtu.be/${YT}`)).toContain('đã có trong sản phẩm');
  });
  it('giới hạn 12 video, nhân viên không có quyền thì bị chặn', async () => {
    const many = Array.from({ length: 12 }, (_, i) => `https://www.tiktok.com/@a/video/${7000000000 + i}`).join('\n');
    expect(await (await post('/quan-tri/san-pham/pv2/video', { links: many })).text()).toContain('còn thêm được 11');
    expect((await post('/quan-tri/san-pham/pv2/video', { links: many }, whCk)).status).toBe(403);
  });
  it('xoá sản phẩm thì xoá luôn video; sản phẩm không có video thì không hiện mục', async () => {
    await env.DB.prepare("DELETE FROM product_videos WHERE product_id = 'pv1'").run();
    expect(await (await call('/san-pham/may-video')).text()).not.toContain('Video thực tế');
    await deleteProduct(env.DB, env.MEDIA, 'w1', 'pv2');
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM product_videos WHERE product_id = 'pv2'").first('n')).toBe(0);
  });
});
