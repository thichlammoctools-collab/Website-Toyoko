import type { runningPromotions } from '../data/promotions';

export const dayMonth = (ms: number) => {
  const d = new Date(ms + 7 * 3600_000); // giờ Việt Nam
  return `${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
};

/** Dải báo chương trình đang chạy ở đầu mọi trang (trừ thanh toán). */
export function PromoStrip({ promos }: { promos: Awaited<ReturnType<typeof runningPromotions>> }) {
  const p = promos[0]!;
  return (
    <a href="/khuyen-mai" style="display:block;background:#fff1f1;color:#b00000;text-decoration:none;font-weight:600;font-size:.92rem;padding:11px 16px;text-align:center">
      {promos.length > 1 ? `${promos.length} chương trình khuyến mãi đang diễn ra` : `${p.name}${p.ends_at ? `, đến hết ${dayMonth(p.ends_at)}` : ''}`} · Xem ngay ›
    </a>
  );
}

/** Tên chương trình ngay dưới giá trên trang sản phẩm. */
export const PromoNote = ({ p }: { p: { name: string; ends_at: number | null } }) => (
  <p style="margin:8px 0;color:#b00000;font-weight:600;font-size:.92rem">{p.name}{p.ends_at ? `, đến hết ${dayMonth(p.ends_at)}` : ''}</p>
);
