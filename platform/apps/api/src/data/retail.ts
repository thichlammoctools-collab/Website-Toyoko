import { DELIVERED, NET, SOLD } from './revenue';
import { DAY, VN_OFFSET, vnDay, vnDayStart } from '../lib/vn-time';

const PERIODS = [7, 30, 90] as const;
/** Đã qua bước xác nhận. Đơn nhân viên tạo vào thẳng trạng thái đã xác nhận nên không có confirmed_at, phải xét cả trạng thái. */
const CONFIRMED = "(o.confirmed_at IS NOT NULL OR o.status IN ('confirmed','packing','shipped','delivered','completed','returning','returned'))";
/** Khách trả hàng, hoặc đơn đã giao mà hoàn lại toàn bộ tiền hàng. */
const RETURNED = `(o.status IN ('returning','returned') OR (${DELIVERED} AND NOT (${SOLD})))`;
/** Khách chỉ có đơn thử thì không phải khách mới. */
const REAL_CUSTOMER = `(NOT EXISTS (SELECT 1 FROM orders x WHERE x.customer_phone = c.phone AND x.test_at IS NOT NULL)
          OR EXISTS (SELECT 1 FROM orders x WHERE x.customer_phone = c.phone AND x.test_at IS NULL))`;

export interface RetailKpi { revenue: number; orders: number; avgOrder: number }
export interface Retail {
  days: number; from: number; to: number;
  cur: RetailKpi; prev: RetailKpi;
  funnel: { created: number; confirmed: number; delivered: number; cancelled: number; returned: number; cancelRate: number };
  byDay: { day: string; revenue: number; orders: number }[];
  byPayment: { method: string; orders: number; revenue: number }[];
  byProvince: { province: string; orders: number; revenue: number }[];
  top: { sku: string; name: string; quantity: number; revenue: number }[];
  customers: { newCustomers: number; repeat: number; buyers: number };
  coupons: { code: string; uses: number; discount: number }[];
}

/**
 * Dashboard bán lẻ: chỉ tính đơn của khách lẻ (không tính đại lý). Kỳ gồm cả hôm nay, tính theo ngày giao giờ Việt Nam;
 * doanh thu là tiền hàng đã trừ tiền hoàn (xem revenue.ts). Kỳ trước dài bằng kỳ này, liền ngay phía trước.
 */
export async function buildRetail(db: D1Database, daysIn: number, now = Date.now()): Promise<Retail> {
  const days = (PERIODS as readonly number[]).includes(daysIn) ? daysIn : 30;
  const to = vnDayStart(now) + DAY; // hết hôm nay
  const from = to - days * DAY; const prevFrom = from - days * DAY;
  const kpi = async (a: number, b: number): Promise<RetailKpi> => {
    const r = await db.prepare(`SELECT COALESCE(SUM(${NET}), 0) AS revenue, COUNT(*) AS orders FROM orders o WHERE o.customer_type = 'retail' AND ${SOLD} AND delivered_at >= ? AND delivered_at < ?`).bind(a, b).first<{ revenue: number; orders: number }>();
    return { revenue: r?.revenue ?? 0, orders: r?.orders ?? 0, avgOrder: r?.orders ? Math.round(r.revenue / r.orders) : 0 };
  };
  const [cur, prev, funnel, byDay, pay, prov, top, cust, coup] = await Promise.all([
    kpi(from, to), kpi(prevFrom, from),
    db.prepare(`SELECT COUNT(*) AS created,
        SUM(CASE WHEN ${CONFIRMED} THEN 1 ELSE 0 END) AS confirmed,
        SUM(CASE WHEN ${DELIVERED} THEN 1 ELSE 0 END) AS delivered,
        SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) AS cancelled,
        SUM(CASE WHEN ${RETURNED} THEN 1 ELSE 0 END) AS returned
      FROM orders o WHERE o.customer_type = 'retail' AND test_at IS NULL AND created_at >= ? AND created_at < ?`).bind(from, to).first<{ created: number; confirmed: number | null; delivered: number | null; cancelled: number | null; returned: number | null }>(),
    db.prepare(`SELECT strftime('%Y-%m-%d', (delivered_at + ?) / 1000, 'unixepoch') AS day, COUNT(*) AS orders, SUM(${NET}) AS revenue FROM orders o WHERE o.customer_type = 'retail' AND ${SOLD} AND delivered_at >= ? AND delivered_at < ? GROUP BY day`).bind(VN_OFFSET, from, to).all<{ day: string; orders: number; revenue: number }>(),
    db.prepare(`SELECT payment_method AS method, COUNT(*) AS orders, SUM(${NET}) AS revenue FROM orders o WHERE o.customer_type = 'retail' AND ${SOLD} AND delivered_at >= ? AND delivered_at < ? GROUP BY payment_method ORDER BY revenue DESC`).bind(from, to).all<{ method: string; orders: number; revenue: number }>(),
    db.prepare(`SELECT COALESCE(json_extract(shipping_address, '$.provinceName'), 'Không rõ') AS province, COUNT(*) AS orders, SUM(${NET}) AS revenue FROM orders o WHERE o.customer_type = 'retail' AND ${SOLD} AND delivered_at >= ? AND delivered_at < ? GROUP BY province ORDER BY revenue DESC LIMIT 8`).bind(from, to).all<{ province: string; orders: number; revenue: number }>(),
    db.prepare(`SELECT i.sku, i.name, SUM(i.quantity) AS quantity, SUM(i.quantity * i.unit_price) AS revenue FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.customer_type = 'retail' AND ${SOLD} AND o.delivered_at >= ? AND o.delivered_at < ? GROUP BY i.sku, i.name ORDER BY revenue DESC LIMIT 10`).bind(from, to).all<{ sku: string; name: string; quantity: number; revenue: number }>(),
    db.prepare(`SELECT
        (SELECT COUNT(*) FROM customers c WHERE c.type = 'retail' AND c.created_at >= ? AND c.created_at < ? AND ${REAL_CUSTOMER}) AS newCustomers,
        (SELECT COUNT(*) FROM (SELECT customer_phone FROM orders o WHERE o.customer_type = 'retail' AND ${SOLD} AND delivered_at >= ? AND delivered_at < ? GROUP BY customer_phone HAVING COUNT(*) >= 2)) AS repeat,
        (SELECT COUNT(DISTINCT customer_phone) FROM orders o WHERE o.customer_type = 'retail' AND ${SOLD} AND delivered_at >= ? AND delivered_at < ?) AS buyers`).bind(from, to, from, to, from, to).first<{ newCustomers: number; repeat: number; buyers: number }>(),
    db.prepare(`SELECT coupon_code AS code, COUNT(*) AS uses, SUM(discount) AS discount FROM orders o WHERE o.customer_type = 'retail' AND coupon_code IS NOT NULL AND test_at IS NULL AND status NOT IN ('cancelled') AND created_at >= ? AND created_at < ? GROUP BY coupon_code ORDER BY uses DESC LIMIT 5`).bind(from, to).all<{ code: string; uses: number; discount: number }>(),
  ]);
  const by = new Map(byDay.results.map((d) => [d.day, d]));
  const created = funnel?.created ?? 0; const cancelled = funnel?.cancelled ?? 0;
  return {
    days, from, to, cur, prev,
    funnel: { created, confirmed: funnel?.confirmed ?? 0, delivered: funnel?.delivered ?? 0, cancelled, returned: funnel?.returned ?? 0, cancelRate: created ? Math.round((cancelled / created) * 1000) / 10 : 0 },
    byDay: Array.from({ length: days }, (_, i) => { const d = vnDay(from + i * DAY); return { day: d, revenue: by.get(d)?.revenue ?? 0, orders: by.get(d)?.orders ?? 0 }; }),
    byPayment: pay.results, byProvince: prov.results, top: top.results,
    customers: { newCustomers: cust?.newCustomers ?? 0, repeat: cust?.repeat ?? 0, buyers: cust?.buyers ?? 0 },
    coupons: coup.results,
  };
}
