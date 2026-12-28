import { beforeAll, describe, expect, it } from 'vitest';
import { env, exports } from 'cloudflare:workers';
import { updateProductImageAlt } from '../src/data/product-images';
import { autoDescription, stockState } from '../src/web/seo';

const html = async (path: string) => (await (exports as { default: Fetcher }).default.fetch(`https://shop.test${path}`)).text();
const meta = (h: string, name: string) => new RegExp(`<meta (?:name|property)="${name}" content="([^"]*)"`).exec(h)?.[1];
const PHONE = '0938 895 934';
const now = Date.now();

beforeAll(async () => {
  const product = (id: string, short: string | null, backorder: number, price = 500000) => [
    env.DB.prepare("INSERT INTO products (id, slug, name, short_description, warranty_months, created_at, updated_at) VALUES (?1, ?1, 'Máy ' || ?1, ?2, 6, ?3, ?3)").bind(id, short, now),
    env.DB.prepare("INSERT INTO product_variants (id, product_id, sku, price_retail, is_default, allow_backorder, created_at, updated_at) VALUES ('v-' || ?1, ?1, 'SKU-' || ?1, ?4, 1, ?2, ?3, ?3)").bind(id, backorder, now, price),
  ];
  await env.DB.batch([
    ...product('seo-dat', 'Thông số sản phẩm:\nCông suất: 1100W', 1), ...product('seo-con', null, 1), ...product('seo-het', null, 0), ...product('seo-gia', null, 1, 0),
    env.DB.prepare("UPDATE product_variants SET stock_status = CASE id WHEN 'v-seo-dat' THEN 'backorder' ELSE 'out_of_stock' END WHERE id IN ('v-seo-dat','v-seo-het')"),
    env.DB.prepare("INSERT INTO warehouses (id, code, name, is_default, created_at) VALUES ('wseo','KHOSEO','Kho',1,1)"),
    env.DB.prepare("INSERT INTO inventory (variant_id, warehouse_id, on_hand, updated_at) VALUES ('v-seo-con','wseo',5,1)"),
    env.DB.prepare("INSERT INTO product_images (id, product_id, r2_key, alt, sort_order) VALUES ('im-seo','seo-dat','products/a.webp','Tên cũ',0)"),
  ]);
});

describe('mô tả tìm kiếm tự tạo', () => {
  it('mô tả mở đầu bằng thông số thì dùng mẫu tên, bảo hành, hotline', async () => {
    const h = await html('/san-pham/seo-dat');
    const want = `Máy seo-dat. Bảo hành 6 tháng, giao hàng toàn quốc. Hotline ${PHONE}`;
    for (const n of ['description', 'og:description', 'twitter:description']) expect(meta(h, n)).toBe(want);
    expect(h).not.toContain('"description":"Thông số');
  });
  it('có đoạn giới thiệu thì dùng đoạn đó; tên dài vẫn còn hotline; mảnh chữ sót coi như trống', () => {
    const p = (name: string, short_description: string | null) => autoDescription({ name, short_description, warranty_months: 6 }, PHONE);
    expect(p('A', 'Kéo cắt cành mạnh mẽ, đỡ tốn sức khi làm vườn.\nThông số kỹ thuật\nPin: 21V')).toBe('Kéo cắt cành mạnh mẽ, đỡ tốn sức khi làm vườn.');
    expect(p('Máy A', 'Chế độ')).toContain('Máy A. Bảo hành 6 tháng');
    const long = p('Máy bắt vít dùng pin '.repeat(10), null);
    expect(long.length).toBeLessThanOrEqual(160); expect(long.endsWith(PHONE)).toBe(true);
  });
});

describe('tình trạng hàng cho Google', () => {
  it('còn hàng là InStock, hàng đặt là BackOrder, hết hẳn là OutOfStock', async () => {
    for (const [slug, schema, og] of [['seo-con', 'InStock', 'in stock'], ['seo-dat', 'BackOrder', 'backorder'], ['seo-het', 'OutOfStock', 'out of stock']] as const) {
      const h = await html(`/san-pham/${slug}`);
      expect(h).toContain(`"availability":"https://schema.org/${schema}"`); expect(meta(h, 'product:availability')).toBe(og);
    }
    expect(stockState(undefined)).toBe('out of stock');
  });
  it('sản phẩm chưa có giá thì không có offers', async () => expect(await html('/san-pham/seo-gia')).not.toContain('"offers"'));
});

describe('mô tả ảnh', () => {
  it('để trống hoặc trùng tên thì theo tên hiện tại, kể cả sau khi đổi tên', async () => {
    await updateProductImageAlt(env.DB, 'o', 'seo-dat', 'im-seo', 'Máy seo-dat');
    expect(await env.DB.prepare("SELECT alt FROM product_images WHERE id = 'im-seo'").first('alt')).toBeNull();
    await env.DB.prepare("UPDATE products SET name = 'Máy đổi tên 1100W' WHERE id = 'seo-dat'").run();
    const h = await html('/san-pham/seo-dat');
    expect(h).toContain('alt="Máy đổi tên 1100W"'); expect(meta(h, 'og:image:alt')).toBe('Máy đổi tên 1100W');
  });
});
