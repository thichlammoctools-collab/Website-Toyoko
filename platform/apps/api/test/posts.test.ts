import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { createFirstOwner, login } from '../src/admin/auth';
import { createRole, createStaff, listRoles } from '../src/data/admin-staff';
import { safeHref, sanitizePostHtml } from '../src/lib/post-html';

const now = Date.now();
const PW = 'mat-khau-dai-123';
const call = (path: string, init: RequestInit = {}) => (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`, { redirect: 'manual', ...init });
const html = async (path: string, ck = '') => (await call(path, { headers: { cookie: ck } })).text();
let owner = ''; let kho = ''; let csrf = '';
const send = (path: string, f: Record<string, string | string[]>, ck = owner) => {
  const b = new URLSearchParams({ _csrf: csrf });
  for (const [k, v] of Object.entries(f)) for (const x of [v].flat()) b.append(k, x);
  return call(`/quan-tri/bai-viet${path}`, { method: 'POST', headers: { cookie: ck, origin: 'https://shop.test', 'content-type': 'application/x-www-form-urlencoded' }, body: b.toString() });
};
const create = async (f: Record<string, string | string[]>) => { const r = await send('/moi', { content_html: '<p>Nội dung bài.</p>', mode: 'now', ...f }); expect(r.status, await r.clone().text().then((t) => /class="err"[^>]*>([^<]*)/.exec(t)?.[1])).toBe(303); return /bai-viet\/([^?]+)/.exec(r.headers.get('location')!)![1]!; };
const vnInput = (ms: number) => new Date(ms + 7 * 3_600_000).toISOString().slice(0, 16);

beforeAll(async () => {
  await createFirstOwner(env.DB, { email: 'chu@post.vn', name: 'Chủ', password: PW });
  await createRole(env.DB, 'x', 'Viết bài', ['posts.write']);
  await createStaff(env.DB, 'x', { email: 'kho@post.vn', name: 'Kho', password: PW, roleId: 'role_warehouse' });
  expect((await listRoles(env.DB)).find((r) => r.name === 'Viết bài')!.permissions).toEqual(['posts.write']);
  owner = `qp_admin=${await login(env.DB, 'chu@post.vn', PW, '6.6.6.1', 't')}`;
  kho = `qp_admin=${await login(env.DB, 'kho@post.vn', PW, '6.6.6.2', 't')}`;
  csrf = /name="_csrf" value="([^"]+)"/.exec(await html('/quan-tri/tong-quan', owner))![1]!;
  for (const n of ['1', '2']) await env.DB.batch([
    env.DB.prepare("INSERT INTO products (id, slug, name, status, created_at, updated_at) VALUES (?,?,?,'active',?,?)").bind(`p${n}`, `may-${n}`, `Máy khoan số ${n}`, now, now),
    env.DB.prepare('INSERT INTO product_variants (id, product_id, sku, price_retail, created_at, updated_at) VALUES (?,?,?,100000,?,?)').bind(`v${n}`, `p${n}`, `PST${n}`, now, now),
  ]);
});

describe('lọc nội dung bài viết', () => {
  it('bỏ mã độc, giữ định dạng', () => {
    expect(sanitizePostHtml('<h1 style="x">A</h1><p onclick="x()">b <b>c</b><script>alert(1)</script></p>')).toBe('<h2>A</h2><p>b <strong>c</strong></p>');
    for (const bad of ['<a href="javascript:alert(1)">x</a>', '<a href="&#106;avascript:alert(1)">x</a>', '<a href=" java\nscript:x">x</a>', '<a href="//evil.test">x</a>', '<a href="/\\evil.test">x</a>', '<a href="data:text/html,x">x</a>']) expect(sanitizePostHtml(bad), bad).toBe('x');
    expect(sanitizePostHtml('<img src="https://evil.test/a.png" onerror="x"><svg onload=x><p>a')).toBe('');
    expect(sanitizePostHtml('<img src="/media/posts/a.webp" alt="a &quot;b&quot; <c" onerror="x" width="800" height="x">')).toBe('<img src="/media/posts/a.webp" alt="a &quot;b&quot; &lt;c" width="800" loading="lazy" decoding="async">');
    expect(sanitizePostHtml('<a href="https://x.vn/?a=1&amp;b=%22" onmouseover="x">x</a>')).toBe('<a href="https://x.vn/?a=1&amp;b=%22" target="_blank" rel="noopener">x</a>');
  });
  it('thẻ luôn đóng đủ, chạy lại không đổi', () => {
    const once = sanitizePostHtml('</div></article><p>a<h2>b</p><ul><li>c<blockquote>d <b>đ<div>e</div>5 < 6');
    for (const t of ['p', 'h2', 'ul', 'li', 'blockquote', 'strong']) expect(once.split(`<${t}>`).length, t).toBe(once.split(`</${t}>`).length);
    expect(once).toContain('5 &lt; 6'); expect(sanitizePostHtml(once)).toBe(once);
    expect(sanitizePostHtml('<p><br></p><p>a</p><p> </p><h2></h2>')).toBe('<p>a</p>');
  });
  it('link về chính website thành link trong', () => {
    expect(safeHref('https://quangphugroup.com/san-pham/a')).toBe('/san-pham/a'); expect(safeHref('https://quangphugroup.com')).toBe('/');
    expect(safeHref('https://quangphugroup.com.evil.test/a')).toBe('https://quangphugroup.com.evil.test/a'); expect(safeHref('')).toBeNull();
  });
});

describe('bài viết', () => {
  it('chưa có bài: trang trống không cho Google lập chỉ mục, menu có Tin tức, trang chủ chưa có khối tin', async () => {
    const page = await html('/tin-tuc');
    expect(page).toContain('Chưa có bài viết nào'); expect(page).toContain('noindex'); const home = await html('/'); expect(home).toContain('href="/tin-tuc"'); expect(home).not.toContain('sec-news');
    expect((await call('/kien-thuc')).headers.get('location')).toBe('/tin-tuc');
  });

  it('chỉ người có quyền mới vào được', async () => {
    expect((await call('/quan-tri/bai-viet', { headers: { cookie: kho } })).status).toBe(403);
    expect((await call('/quan-tri/bai-viet/moi', { headers: { cookie: kho } })).status).toBe(403);
    expect((await call('/quan-tri/bai-viet')).status).toBe(302);
    expect((await send('/moi', { title: 'Không được phép', mode: 'now' }, kho)).status).toBe(403);
    expect(await html('/quan-tri/tong-quan', kho)).not.toContain('/quan-tri/bai-viet');
  });

  it('đăng bài: trang đọc, dữ liệu Article, sản phẩm liên quan, chia sẻ, danh mục, sitemap', async () => {
    expect((await send('/danh-muc', { name: 'Kinh nghiệm chọn máy', slug: '', description: 'Mẹo chọn máy' })).status).toBe(303);
    const cat = (await env.DB.prepare('SELECT id FROM post_categories').first<{ id: string }>())!.id;
    const id = await create({ title: 'Cách chọn máy khoan pin', category_id: cat, product: ['p2', 'p1'], excerpt: 'Chọn đúng máy & đúng pin', content_html: '<h2>Điện áp</h2><p>Chọn 12V hay 21V</p>', meta_title: 'Chọn máy khoan 2027' });
    const r = await call('/tin-tuc/cach-chon-may-khoan-pin'); const page = await r.text();
    expect(r.status).toBe(200);
    expect(page).toContain('<title>Chọn máy khoan 2027</title>'); expect(page).toContain('property="og:type" content="article"'); expect(page).toContain('<h2 id="muc-dien-ap">Điện áp</h2>');
    const ld = [...page.matchAll(/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]!));
    expect(ld.find((x) => x['@type'] === 'Article')).toMatchObject({ headline: 'Cách chọn máy khoan pin', articleSection: 'Kinh nghiệm chọn máy', description: 'Chọn đúng máy & đúng pin', author: { '@type': 'Organization' } });
    expect(page.indexOf('Máy khoan số 2')).toBeLessThan(page.indexOf('Máy khoan số 1')); expect(page).toContain('sharer.php?u=https%3A%2F%2Fshop.test%2Ftin-tuc%2Fcach-chon-may-khoan-pin'); expect(page).toContain('data-share="zalo"');
    expect(await html('/')).toContain('sec-news');
    expect(await html('/tin-tuc/danh-muc/kinh-nghiem-chon-may')).toContain('Cách chọn máy khoan pin');
    const map = await html('/sitemap.xml');
    for (const u of ['/tin-tuc', '/tin-tuc/cach-chon-may-khoan-pin', '/tin-tuc/danh-muc/kinh-nghiem-chon-may']) expect(map).toContain(`<loc>https://shop.test${u}</loc>`);
    // Đổi đường dẫn: link cũ chuyển sang link mới, ngày đăng giữ nguyên
    const first = await env.DB.prepare('SELECT published_at FROM posts WHERE id = ?').bind(id).first();
    expect((await send(`/${id}`, { title: 'Cách chọn máy khoan pin', slug: 'chon-may-khoan', content_html: '<p>Mới</p>', mode: 'now' })).status).toBe(303);
    const old = await call('/tin-tuc/cach-chon-may-khoan-pin'); expect([old.status, old.headers.get('location')]).toEqual([301, '/tin-tuc/chon-may-khoan']);
    expect(await env.DB.prepare('SELECT published_at FROM posts WHERE id = ?').bind(id).first()).toEqual(first);
    const log = await html('/quan-tri/nhat-ky?type=post', owner);
    expect(log).toContain('Sửa bài viết'); expect(log).toContain('Cách chọn máy khoan pin');
  });

  it('cột điều hướng: danh mục, bài khác, mục lục nhảy đúng đề mục kể cả khi trùng tên', async () => {
    const cat = (await env.DB.prepare('SELECT id FROM post_categories').first<{ id: string }>())!.id;
    await create({ title: 'Bài có mục lục', category_id: cat, content_html: '<h2>Chọn <strong>pin</strong> & sạc</h2><p>a</p><h2>Lưu ý</h2><p>b</p><h2>Lưu ý</h2><p>c</p>' });
    const page = await html('/tin-tuc/bai-co-muc-luc'); const side = /<aside class="post-side"[\s\S]*?<\/aside>/.exec(page)![0];
    for (const id of ['muc-chon-pin-sac', 'muc-luu-y', 'muc-luu-y-2']) { expect(page.split(`id="${id}"`).length, id).toBe(2); expect(side).toContain(`href="#${id}"`); }
    expect(side).toContain('Chọn pin &amp; sạc'); expect(side).toContain('href="/tin-tuc/danh-muc/kinh-nghiem-chon-may" class="on"');
    expect(side).toContain('href="/tin-tuc/chon-may-khoan"'); expect(side).not.toContain('href="/tin-tuc/bai-co-muc-luc"');
    expect(await html('/tin-tuc/chon-may-khoan')).not.toContain('data-toc');
  });

  it('bài nháp và bài hẹn giờ không lộ ra ngoài; tới giờ thì tự hiện', async () => {
    const draft = await create({ title: 'Bài đang viết dở', mode: 'draft' });
    const later = await create({ title: 'Bài hẹn giờ đăng', mode: 'later', publish_at: vnInput(now + 3_600_000) });
    const hidden = async (slug: string) => { expect((await call(`/tin-tuc/${slug}`)).status).toBe(404); expect((await call(`/api/v1/content/posts/${slug}`)).status).toBe(404); for (const u of ['/', '/tin-tuc', '/sitemap.xml', '/api/v1/content/posts', '/tin-tuc/chon-may-khoan']) expect(await html(u), u).not.toContain(slug); };
    await hidden('bai-dang-viet-do'); await hidden('bai-hen-gio-dang');
    const list = await html('/quan-tri/bai-viet?loc=hen-gio', owner);
    expect(list).toContain('Bài hẹn giờ đăng'); expect(list).not.toContain('Bài đang viết dở');
    expect(await html(`/quan-tri/bai-viet/${later}`, owner)).toContain(`value="${vnInput(now + 3_600_000)}"`);
    const preview = await html(`/quan-tri/bai-viet/${draft}/xem`, owner);
    expect(preview).toContain('Bản xem trước'); expect(preview).toContain('noindex');
    await env.DB.prepare('UPDATE posts SET published_at = ? WHERE id = ?').bind(Date.now() - 1000, later).run();
    expect((await call('/tin-tuc/bai-hen-gio-dang')).status).toBe(200); expect(await html('/tin-tuc')).toContain('Bài hẹn giờ đăng');
  });

  it('nhập sai thì báo lỗi và giữ nội dung đang viết', async () => {
    const bad = async (f: Record<string, string | string[]>, msg: string, status = 422) => { const r = await send('/moi', { title: 'Bài thử lỗi', content_html: '<p>Giữ lại đoạn này</p>', mode: 'now', ...f }); const t = await r.text(); expect(r.status).toBe(status); expect(t).toContain(msg); return t; };
    expect(await bad({ mode: 'later', publish_at: vnInput(now - 3_600_000) }, 'phải sau thời điểm hiện tại')).toContain('Giữ lại đoạn này');
    await bad({ mode: 'later' }, 'chọn ngày và giờ'); await bad({ content_html: '<p><br></p>' }, 'chưa có nội dung'); await bad({ slug: 'chon-may-khoan' }, 'đã có bài khác dùng', 409);
    await bad({ product: Array.from({ length: 9 }, (_, i) => `x${i}`) }, 'tối đa 8'); await bad({ cover_key: 'posts/khong-co.webp' }, 'Ảnh đại diện');
  });

  it('tải ảnh lên; xoá bài thì xoá ảnh không còn dùng', async () => {
    const png = new Uint8Array(64); png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const up = async (bytes: Uint8Array<ArrayBuffer>) => { const b = new FormData(); b.append('_csrf', csrf); b.append('image', new File([bytes], 'a.png', { type: 'image/png' })); return call('/quan-tri/bai-viet/anh', { method: 'POST', headers: { cookie: owner, origin: 'https://shop.test' }, body: b }); };
    expect(await (await up(new Uint8Array(20))).json()).toMatchObject({ error: expect.stringContaining('PNG') });
    const [a, b] = [await (await up(png)).json(), await (await up(png)).json()] as { key: string; url: string }[];
    const id = await create({ title: 'Bài có ảnh minh hoạ', cover_key: a!.key, content_html: `<p>Xem ảnh</p><p><img src="${b!.url}" alt="Khoan"></p>` });
    const page = await html('/tin-tuc/bai-co-anh-minh-hoa');
    expect(page).toContain(`content="https://shop.test/media/${a!.key}"`); expect(page).toContain(`<img src="${b!.url}" alt="Khoan"`);
    expect((await send(`/${id}/xoa`, {})).status).toBe(303);
    expect(await env.MEDIA.head(a!.key)).toBeNull(); expect(await env.MEDIA.head(b!.key)).toBeNull(); expect((await call('/tin-tuc/bai-co-anh-minh-hoa')).status).toBe(404);
  });

  it('xoá danh mục bài thì bài vẫn còn', async () => {
    const cat = (await env.DB.prepare('SELECT id FROM post_categories').first<{ id: string }>())!.id;
    await env.DB.prepare('UPDATE posts SET category_id = ?').bind(cat).run();
    expect((await send(`/danh-muc/${cat}/xoa`, {})).status).toBe(303);
    expect((await call('/tin-tuc/chon-may-khoan')).status).toBe(200);
  });
});
