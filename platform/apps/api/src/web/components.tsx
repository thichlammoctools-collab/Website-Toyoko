import type { ProductCard as Card } from '../data/catalog';
import { mediaUrl, vnd } from './format';

export function ProductCard({ p, eager, priority, heading = 'h3' }: { p: Card; eager?: boolean; priority?: boolean; heading?: 'h2' | 'h3' }) {
  const off = p.price_compare && p.price_compare > p.price_min ? Math.round((1 - p.price_min / p.price_compare) * 100) : 0;
  const canQuickAdd = (p.in_stock || p.allow_backorder === 1) && p.price_min > 0 && !!p.variant_id;
  const cartItem = canQuickAdd
    ? JSON.stringify({ variantId: p.variant_id, slug: p.slug, name: p.name, sku: p.variant_sku, price: p.price_min, image: mediaUrl(p.image_key), maxQty: p.allow_backorder === 1 ? 99 : Math.max(1, Math.min(99, p.available)) })
    : '';
  return (
    <article class="card">
      <a href={`/san-pham/${p.slug}`} class="card-img">
        <img src={mediaUrl(p.image_key)} alt={p.name} loading={eager ? 'eager' : 'lazy'} fetchpriority={priority ? 'high' : undefined} decoding="async" width="400" height="400" />
        {off > 0 && <span class="badge">-{off}%</span>}
      </a>
      <div class="card-body">
        {p.category_name && <div class="card-cat">{p.category_name}</div>}
        {heading === 'h2'
          ? <h2 class="card-title"><a href={`/san-pham/${p.slug}`}>{p.name}</a></h2>
          : <h3 class="card-title"><a href={`/san-pham/${p.slug}`}>{p.name}</a></h3>}
        <div class="card-price">
          <strong>{vnd(p.price_min)}</strong>
          {off > 0 && <s>{vnd(p.price_compare!)}</s>}
        </div>
        {p.in_stock
          ? <div class="stock in">Còn hàng</div>
          : p.allow_backorder === 1
            ? <div class="stock in">Nhận đặt hàng trước</div>
            : <div class="stock oos">Tạm hết hàng</div>}
        {canQuickAdd && <button type="button" class="btn btn-ghost btn-block card-add" data-add-to-cart={cartItem}>Thêm vào giỏ</button>}
      </div>
    </article>
  );
}

export function Grid({ products, eagerFirst = 0, heading = 'h3' }: { products: Card[]; eagerFirst?: number; heading?: 'h2' | 'h3' }) {
  if (!products.length) return <p class="empty">Chưa có sản phẩm phù hợp.</p>;
  return <div class="grid">{products.map((p, i) => <ProductCard p={p} eager={i < eagerFirst} priority={eagerFirst > 0 && i === 0} heading={heading} />)}</div>;
}

export function Breadcrumbs({ items }: { items: { name: string; href?: string }[] }) {
  return (
    <nav class="crumbs" aria-label="Đường dẫn">
      <ol>
        {items.map((it, i) => (
          <li>{it.href && i < items.length - 1 ? <a href={it.href}>{it.name}</a> : <span aria-current="page">{it.name}</span>}</li>
        ))}
      </ol>
    </nav>
  );
}

export const breadcrumbLd = (origin: string, items: { name: string; href?: string }[]) => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.name, item: it.href ? origin + it.href : undefined })),
});

export function Pagination({ page, pages, base }: { page: number; pages: number; base: (p: number) => string }) {
  if (pages <= 1) return null;
  const nums = [...new Set([1, page - 1, page, page + 1, pages])].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);
  return (
    <nav class="pager" aria-label="Phân trang">
      {page > 1 && <a href={base(page - 1)} rel="prev">‹ Trước</a>}
      {nums.map((n) => (n === page ? <span aria-current="page">{n}</span> : <a href={base(n)}>{n}</a>))}
      {page < pages && <a href={base(page + 1)} rel="next">Sau ›</a>}
    </nav>
  );
}
