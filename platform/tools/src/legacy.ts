/**
 * Chuyển dữ liệu website cũ (KV: products, posts, site) sang lược đồ D1 mới.
 * Hàm thuần, không gọi mạng: dễ test, chạy lại được nhiều lần cho cùng kết quả.
 */
export interface LegacyProduct {
  id: string; slug: string; name: string; category: string; price: number; unit: string;
  description: string; images: string[]; visible: boolean; sku: string;
}
export interface LegacyPost { id: string; slug: string; title: string; date: string; excerpt?: string; content: string; image?: string }

export function slugify(s: string): string {
  return s
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function parseDescription(desc: string): { specs: { name: string; value: string }[]; text: string } {
  const specs: { name: string; value: string }[] = [];
  const text: string[] = [];
  for (const raw of (desc || '').replace(/\u00a0/g, ' ').split('\n')) {
    const line = raw.trimEnd();
    if (!line.trim()) continue;
    const tab = line.indexOf('\t');
    if (tab > 0) {
      specs.push({ name: line.slice(0, tab).trim(), value: line.slice(tab + 1).trim() });
    } else if (specs.length && /^\s/.test(raw)) {
      const last = specs[specs.length - 1]!;
      last.value += '\n' + line.trim();
    } else {
      text.push(line.trim());
    }
  }
  return { specs, text: text.join('\n') };
}

export function warrantyMonths(specs: { name: string; value: string }[], fallback = 6): number {
  const s = specs.find((x) => /bảo hành/i.test(x.name));
  const m = s?.value.match(/(\d+)\s*(tháng|năm)/i);
  if (!m) return fallback;
  return /năm/i.test(m[2]!) ? Number(m[1]) * 12 : Number(m[1]);
}

const imageKey = (path: string) => 'products/' + (path.split('/').pop() ?? '').replace(/\.[^.]+$/, '') + '.webp';

/** Chọn bản giữ lại cho mỗi SKU: ưu tiên bản đang hiển thị, sau đó bản xuất hiện sau cùng. */
export function dedupeBySku(products: LegacyProduct[]): { kept: LegacyProduct[]; replaced: { from: LegacyProduct; to: LegacyProduct }[] } {
  const groups = new Map<string, LegacyProduct[]>();
  products.forEach((p) => {
    const key = (p.sku || '').trim().toUpperCase() || `__slug:${p.slug}`;
    groups.set(key, [...(groups.get(key) ?? []), p]);
  });
  const kept: LegacyProduct[] = [];
  const replaced: { from: LegacyProduct; to: LegacyProduct }[] = [];
  for (const list of groups.values()) {
    const visible = list.filter((p) => p.visible);
    const winner = (visible.length ? visible : list)[(visible.length ? visible : list).length - 1]!;
    kept.push(winner);
    for (const p of list) if (p !== winner && p.slug !== winner.slug) replaced.push({ from: p, to: winner });
  }
  return { kept, replaced };
}

export interface Transformed {
  categories: Record<string, unknown>[];
  products: Record<string, unknown>[];
  variants: Record<string, unknown>[];
  specs: Record<string, unknown>[];
  images: Record<string, unknown>[];
  redirects: Record<string, unknown>[];
  posts: Record<string, unknown>[];
  settings: Record<string, unknown>[];
  warehouses: Record<string, unknown>[];
  imageKeys: { legacyPath: string; r2Key: string }[];
}

export function transform(input: { products: LegacyProduct[]; posts: LegacyPost[]; site: Record<string, unknown> }, now = Date.now()): Transformed {
  const { kept, replaced } = dedupeBySku(input.products);
  const catNames = [...new Set(kept.map((p) => p.category.trim() || 'Khác'))];
  const siteOrder = (input.site.productCategories as string[] | undefined) ?? [];
  const categories = catNames.map((name) => ({
    id: `cat_${slugify(name)}`, slug: slugify(name), name,
    sort_order: siteOrder.indexOf(name) >= 0 ? siteOrder.indexOf(name) : 100,
    is_visible: 1, created_at: now, updated_at: now,
  }));

  const products: Record<string, unknown>[] = [];
  const variants: Record<string, unknown>[] = [];
  const specs: Record<string, unknown>[] = [];
  const images: Record<string, unknown>[] = [];
  const imageKeys = new Map<string, string>();

  kept.forEach((p, idx) => {
    const pid = `prd_${p.slug}`;
    const { specs: sp, text } = parseDescription(p.description);
    const created = now - (kept.length - idx) * 1000; // giữ thứ tự cũ: sản phẩm sau = mới hơn
    products.push({
      id: pid, slug: p.slug, name: p.name.trim(), brand: /\bAE\b/.test(p.name) ? 'AE' : 'Toyoko',
      category_id: `cat_${slugify(p.category.trim() || 'Khác')}`,
      short_description: text || null, warranty_months: warrantyMonths(sp),
      status: p.visible ? 'active' : 'hidden', legacy_id: p.id, created_at: created, updated_at: now,
    });
    const sku = (p.sku || '').trim() || p.slug.toUpperCase();
    variants.push({
      id: `var_${slugify(sku)}`, product_id: pid, sku, unit: (p.unit || 'cái').toLowerCase(),
      price_retail: Math.round(Number(p.price) || 0), is_default: 1, created_at: now, updated_at: now,
    });
    sp.forEach((s, i) => specs.push({ id: `spc_${p.slug}_${i}`, product_id: pid, name: s.name, value: s.value, sort_order: i }));
    p.images.forEach((path, i) => {
      const key = imageKey(path);
      imageKeys.set(path, key);
      images.push({ id: `img_${p.slug}_${i}`, product_id: pid, r2_key: key, alt: p.name.trim(), sort_order: i });
    });
  });

  const redirects = [
    ...kept.map((p) => ({ from_path: `/product/${p.slug}`, to_path: `/san-pham/${p.slug}`, status_code: 301, created_at: now })),
    ...replaced.map(({ from, to }) => ({ from_path: `/product/${from.slug}`, to_path: `/san-pham/${to.slug}`, status_code: 301, created_at: now })),
  ];

  const posts = input.posts.map((p) => {
    const t = Date.parse(p.date) || now;
    return {
      id: `pst_${p.slug}`, slug: p.slug, title: p.title, excerpt: p.excerpt ?? null, content_md: p.content,
      kind: /tuyển dụng/i.test(p.title) ? 'recruitment' : 'news', status: 'published', published_at: t, created_at: t, updated_at: now,
    };
  });

  for (const v of [input.site.hero, input.site.about] as { image?: string }[]) {
    if (v?.image?.startsWith('/images/')) imageKeys.set(v.image, v.image.startsWith('/images/products/') ? imageKey(v.image) : 'site/' + v.image.split('/').pop());
  }

  return {
    categories, products, variants, specs, images, redirects, posts,
    settings: [{ key: 'site', value: JSON.stringify(input.site), updated_at: now }],
    warehouses: [{ id: 'wh_q11', code: 'KHO-Q11', name: 'Kho 234 Bình Thới, Q.11', is_default: 1, is_active: 1, created_at: now }],
    imageKeys: [...imageKeys].map(([legacyPath, r2Key]) => ({ legacyPath, r2Key })),
  };
}

function sqlValue(v: unknown): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'boolean') return v ? '1' : '0';
  return `'${String(v).replace(/'/g, "''")}'`;
}

export function toSql(t: Transformed): string {
  const order: [keyof Transformed, string][] = [
    ['warehouses', 'warehouses'], ['categories', 'categories'], ['products', 'products'], ['variants', 'product_variants'],
    ['specs', 'product_specs'], ['images', 'product_images'], ['redirects', 'redirects'], ['posts', 'posts'], ['settings', 'settings'],
  ];
  const out = ['-- Sinh tự động bởi tools/src/legacy.ts. Chạy lại được (INSERT OR REPLACE).'];
  for (const [k, table] of order) {
    for (const row of t[k] as Record<string, unknown>[]) {
      const cols = Object.keys(row);
      out.push(`INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((c) => sqlValue(row[c])).join(', ')});`);
    }
  }
  return out.join('\n') + '\n';
}
