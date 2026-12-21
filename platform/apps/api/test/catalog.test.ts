import { describe, expect, it, beforeAll } from 'vitest';
import { env, exports } from 'cloudflare:workers';

const api = (path: string, init?: RequestInit) => (exports as { default: Fetcher }).default.fetch(`https://test.local/api/v1${path}`, init);
const now = Date.now();

beforeAll(async () => {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO categories (id, slug, name, created_at, updated_at) VALUES ('c1','may-khoan','Máy khoan',?,?)").bind(now, now),
    env.DB.prepare("INSERT INTO warehouses (id, code, name, is_default, created_at) VALUES ('w1','KHO-Q11','Kho Quận 11',1,?)").bind(now),
    env.DB.prepare("INSERT INTO products (id, slug, name, category_id, created_at, updated_at) VALUES ('p1','may-khoan-pin-t0121f','Máy khoan pin M21V 58Nm Toyoko T0121F','c1',?,?)").bind(now, now),
    env.DB.prepare("INSERT INTO products (id, slug, name, category_id, status, created_at, updated_at) VALUES ('p2','an-di','Sản phẩm ẩn','c1','hidden',?,?)").bind(now, now),
    env.DB.prepare("INSERT INTO product_variants (id, product_id, sku, name, price_retail, is_default, created_at, updated_at) VALUES ('v1','p1','T0121G','2 pin + sạc',1386000,1,?,?)").bind(now, now),
    env.DB.prepare("INSERT INTO product_variants (id, product_id, sku, price_retail, created_at, updated_at) VALUES ('v2','p2','HIDDEN1',100000,?,?)").bind(now, now),
    env.DB.prepare("INSERT INTO inventory (variant_id, warehouse_id, on_hand, reserved, updated_at) VALUES ('v1','w1',10,3,?)").bind(now),
    env.DB.prepare("INSERT INTO product_specs (id, product_id, name, value, sort_order) VALUES ('s1','p1','Lực siết','58 Nm',1)"),
  ]);
});

describe('API danh mục', () => {
  it('health kiểm tra được D1', async () => {
    const res = await api('/health');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true });
  });

  it('liệt kê sản phẩm đang bán, ẩn sản phẩm bị ẩn, tính tồn khả dụng', async () => {
    const res = await api('/catalog/products?category=may-khoan');
    const body = (await res.json()) as { data: { slug: string; available: number; price_min: number }[]; meta: { total: number } };
    expect(body.meta.total).toBe(1);
    expect(body.data[0]).toMatchObject({ slug: 'may-khoan-pin-t0121f', available: 7, price_min: 1386000, in_stock: true, variant_id: 'v1', variant_sku: 'T0121G' });
  });

  it('tìm theo SKU', async () => {
    const body = (await (await api('/catalog/products?q=T0121')).json()) as { meta: { total: number } };
    expect(body.meta.total).toBe(1);
  });

  it('chi tiết sản phẩm có biến thể và thông số, không lộ legacy_id', async () => {
    const body = (await (await api('/catalog/products/may-khoan-pin-t0121f')).json()) as { data: Record<string, unknown> & { variants: unknown[]; specs: unknown[] } };
    expect(body.data.variants).toHaveLength(1);
    expect(body.data.specs).toEqual([{ name: 'Lực siết', value: '58 Nm' }]);
    expect(body.data).not.toHaveProperty('legacy_id');
  });

  it('404 cho sản phẩm ẩn hoặc không tồn tại', async () => {
    expect((await api('/catalog/products/an-di')).status).toBe(404);
    expect((await api('/catalog/products/khong-co')).status).toBe(404);
  });

  it('422 khi tham số sai', async () => {
    const res = await api('/catalog/products?limit=1000');
    expect(res.status).toBe(422);
  });
});

describe('nội dung và ảnh', () => {
  it('bài viết, cấu hình, chuyển hướng', async () => {
    const t = Date.now();
    await env.DB.batch([
      env.DB.prepare("INSERT INTO posts (id, slug, title, content_md, published_at, created_at, updated_at) VALUES ('po1','tuyen-dung','Tuyển dụng','# Nội dung',?,?,?)").bind(t, t, t),
      env.DB.prepare("INSERT INTO settings (key, value, updated_at) VALUES ('site', '{\"hero\":{\"titlePrefix\":\"TOYOKO\"}}', ?)").bind(t),
      env.DB.prepare("INSERT INTO redirects (from_path, to_path, created_at) VALUES ('/product/cu','/san-pham/moi',?)").bind(t),
    ]);
    expect(((await (await api('/content/posts')).json()) as { data: unknown[] }).data).toHaveLength(1);
    expect(await (await api('/content/site')).json()).toEqual({ data: { hero: { titlePrefix: 'TOYOKO' } } });
    expect(await (await api('/content/redirect?path=/product/cu')).json()).toEqual({ data: { to_path: '/san-pham/moi', status_code: 301 } });
  });

  it('phục vụ ảnh từ R2 với cache dài, 404 khi thiếu', async () => {
    await env.MEDIA.put('products/a.webp', new Uint8Array([1, 2, 3]));
    const res = await (exports as { default: Fetcher }).default.fetch('https://test.local/media/products/a.webp');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/webp');
    expect(res.headers.get('cache-control')).toContain('immutable');
    await res.arrayBuffer();
    const again = await (exports as { default: Fetcher }).default.fetch('https://test.local/media/products/a.webp');
    expect(again.status).toBe(200); // lần 2 lấy từ cache, không lỗi header bất biến
    expect((await (exports as { default: Fetcher }).default.fetch('https://test.local/media/products/khong.webp')).status).toBe(404);
    expect((await (exports as { default: Fetcher }).default.fetch('https://test.local/media/secret/x.webp')).status).toBe(404);
  });
});
