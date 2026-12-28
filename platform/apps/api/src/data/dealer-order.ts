import { creditOf } from './admin-order-new';
import { activeTerms } from './groups';
import { runningPromotions, saleSql } from './promotions';
import { availableSql, backorderSql } from './stock-status';

interface DealerItem {
  id: string; sku: string; name: string; slug: string; image: string | null; category: string | null;
  /** Giá bán lẻ, giá đại lý trước khuyến mãi, và giá đại lý đã trừ khuyến mãi (chưa trừ chiết khấu nhóm). */
  retail: number; list: number; price: number; promotion: string | null;
  /** Số còn bán được; null: cửa hàng chưa nhập tồn kho cho mã này. */
  stock: number | null; backorder: boolean;
}

/** Bảng đặt hàng của đại lý: mọi mã đang bán, giá tính cùng cách với quoteCart. */
export async function dealerCatalog(db: D1Database, account: { id: string; email: string }, now = Date.now()) {
  const base = '(CASE WHEN v.price_dealer > 0 THEN v.price_dealer ELSE v.price_retail END)';
  const sale = saleSql({ price: base, productId: 'p.id', categoryId: 'p.category_id', now, type: 'dealer' });
  const [rows, promotions, terms] = await Promise.all([
    db.prepare(`SELECT v.id, v.sku, CASE WHEN v.name IS NULL OR v.name = '' THEN p.name ELSE p.name || ' - ' || v.name END AS name, p.slug, cat.name AS category,
        (SELECT r2_key FROM product_images im WHERE im.product_id = p.id ORDER BY sort_order LIMIT 1) AS image_key,
        v.price_retail AS retail, ${base} AS list, ${sale.off} AS off, ${sale.id} AS promotion_id, ${backorderSql} AS allow_backorder,
        ${availableSql} AS available
      FROM product_variants v JOIN products p ON p.id = v.product_id LEFT JOIN categories cat ON cat.id = p.category_id
      WHERE v.is_active = 1 AND p.status = 'active' ORDER BY cat.sort_order, p.name, v.sort_order LIMIT 2000`)
      .all<{ id: string; sku: string; name: string; slug: string; category: string | null; image_key: string | null; retail: number; list: number; off: number; promotion_id: string | null; allow_backorder: number; available: number | null }>(),
    runningPromotions(db, now, 'dealer'),
    activeTerms(db, account.id),
  ]);
  const promoName = new Map(promotions.map((p) => [p.id, p.name]));
  return {
    group: terms ? { name: terms.name, discount: terms.discount_percent } : null,
    credit: await creditOf(db, account.email, terms),
    promotions: promotions.map((p) => ({ name: p.name, ends_at: p.ends_at })),
    items: rows.results.map(({ image_key, off, promotion_id, allow_backorder, available, ...r }): DealerItem => ({
      ...r, price: r.list - off, image: image_key ? `/media/${image_key}` : null, promotion: promotion_id ? promoName.get(promotion_id) ?? null : null,
      backorder: allow_backorder === 1, stock: stockFor(available, allow_backorder),
    })),
  };
}

/** Mã chưa nhập tồn kho mà không cho đặt trước thì không bán được, coi như còn 0. */
export const stockFor = (available: number | null, backorder: number) => (available == null ? (backorder ? null : 0) : Math.max(available, 0));
