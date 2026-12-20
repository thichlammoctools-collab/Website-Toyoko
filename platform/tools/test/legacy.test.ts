import { describe, expect, it } from 'vitest';
import { dedupeBySku, parseDescription, slugify, toSql, transform, warrantyMonths, type LegacyProduct } from '../src/legacy';

const P = (o: Partial<LegacyProduct>): LegacyProduct => ({ id: '1', slug: 's', name: 'Máy', category: 'Máy khoan', price: 100, unit: 'Bộ', description: '', images: [], visible: true, sku: 'X', ...o });

describe('chuyển dữ liệu cũ', () => {
  it('slug tiếng Việt', () => {
    expect(slugify('Máy cân mực laser')).toBe('may-can-muc-laser');
    expect(slugify('Pin & sạc')).toBe('pin-sac');
    expect(slugify('Đèn dùng pin')).toBe('den-dung-pin');
  });
  it('tách thông số, gộp dòng tiếp nối, bỏ khoảng trắng đặc biệt', () => {
    const { specs } = parseDescription('Lực siết\t50Nm\nTốc độ\tI: 0 - 800\n                II: 0 - 2100\nPhụ kiện\u00a0\t2 pin\u00a0');
    expect(specs).toEqual([
      { name: 'Lực siết', value: '50Nm' },
      { name: 'Tốc độ', value: 'I: 0 - 800\nII: 0 - 2100' },
      { name: 'Phụ kiện', value: '2 pin' },
    ]);
  });
  it('đọc thời hạn bảo hành', () => {
    expect(warrantyMonths([{ name: 'Bảo hành', value: '12 tháng' }])).toBe(12);
    expect(warrantyMonths([{ name: 'Bảo hành', value: '1 năm' }])).toBe(12);
    expect(warrantyMonths([])).toBe(6);
  });
  it('gộp SKU trùng, ưu tiên bản đang hiển thị', () => {
    const old = P({ slug: 'cu', visible: false, sku: 'T0150G' });
    const neu = P({ slug: 'moi', visible: true, sku: 't0150g' });
    const r = dedupeBySku([neu, old]);
    expect(r.kept.map((p) => p.slug)).toEqual(['moi']);
    expect(r.replaced[0]!.from.slug).toBe('cu');
  });
  it('sinh chuyển hướng cho slug cũ và SQL an toàn với dấu nháy', () => {
    const t = transform({ products: [P({ slug: 'cu', visible: false }), P({ slug: 'moi', name: "Máy 1/4'' AE", images: ['/images/products/a.webp'] })], posts: [], site: {} }, 1000);
    expect(t.redirects.map((r) => r.from_path).sort()).toEqual(['/product/cu', '/product/moi']);
    expect(t.products[0]).toMatchObject({ brand: 'AE', status: 'active' });
    expect(t.variants[0]).toMatchObject({ unit: 'bộ', price_retail: 100 });
    expect(t.imageKeys).toEqual([{ legacyPath: '/images/products/a.webp', r2Key: 'products/a.webp' }]);
    expect(toSql(t)).toContain("'Máy 1/4'''' AE'");
  });
});
