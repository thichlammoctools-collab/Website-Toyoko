import type { ProductCard as Card } from '../data/catalog';
import { Icon } from './icons';
import { useSelling } from './selling';
import { mediaUrl, vnd } from './format';

/** Tên sản phẩm có dạng "Tên và mã – thông số (đi kèm)": thẻ hiện tên ở trên, thông số ở dòng nhỏ bên dưới. */
export function splitName(name: string): { title: string; spec: string } {
  const at = name.indexOf(' – ');
  if (at < 0) return { title: name, spec: '' };
  // Dấu phẩy trong số thập phân ("1,2m") không có dấu cách theo sau nên không bị tách.
  const spec = name.slice(at + 3).replace(/\s*\(([^)]*)\)\s*$/, ', $1').replace(/^, /, '').split(/, /).join(' · ');
  return { title: name.slice(0, at), spec: spec.charAt(0).toUpperCase() + spec.slice(1) };
}

function ProductCard({ p, eager, priority, heading = 'h3' }: { p: Card; eager?: boolean; priority?: boolean; heading?: 'h2' | 'h3' }) {
  const off = p.price_compare && p.price_compare > p.price_min ? Math.round((1 - p.price_min / p.price_compare) * 100) : 0;
  const { title, spec } = splitName(p.name);
  const selling = useSelling();
  const canQuickAdd = selling.cart && (p.in_stock || (p.allow_backorder === 1 && selling.preorder)) && p.price_min > 0 && !!p.variant_id;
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
          ? <h2 class="card-title"><a href={`/san-pham/${p.slug}`}>{title}</a></h2>
          : <h3 class="card-title"><a href={`/san-pham/${p.slug}`}>{title}</a></h3>}
        {spec && <p class="card-spec">{spec}</p>}
        <div class="card-price">
          <strong>{vnd(p.price_min)}</strong>
          {off > 0 && <s>{vnd(p.price_compare!)}</s>}
          {p.in_stock
            ? <span class="stock in">Còn hàng</span>
            : p.allow_backorder === 1
              ? <span class={selling.preorder ? 'stock in' : 'stock oos'}>{selling.preorder ? 'Nhận đặt trước' : 'Liên hệ đặt hàng'}</span>
              : <span class="stock oos">Tạm hết hàng</span>}
        </div>
        {canQuickAdd && (
          <div class="card-buy">
            <button type="button" class="btn btn-ghost card-add" data-add-to-cart={cartItem} aria-label={`Thêm vào giỏ: ${p.name}`} title="Thêm vào giỏ"><Icon name="cartAdd" /></button>
            <button type="button" class="btn btn-primary card-now" data-buy-now={cartItem} aria-label={`Mua ngay: ${p.name}`}>Mua ngay</button>
          </div>
        )}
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
