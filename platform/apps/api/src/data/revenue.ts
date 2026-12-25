/** Cách tính doanh thu dùng chung cho Tổng quan, Báo cáo, Bán lẻ và Đại lý. Mọi biểu thức đều tính cho đơn `o`. */
import { REFUND_EFFECT } from './sales-credits';

/** Tiền hàng sau giảm giá, không gồm phí giao: doanh thu gộp của đơn. */
export const GROSS = '(o.total - o.shipping_fee)';
/** Đơn đã giao hoặc hoàn tất, không phải đơn thử. */
export const DELIVERED = "o.test_at IS NULL AND o.status IN ('delivered','completed')";
/** Đơn đã giao và chưa bị hoàn hết tiền hàng. Đơn hoàn toàn bộ coi như không bán được. */
export const SOLD = `${DELIVERED} AND (${REFUND_EFFECT} = 0 OR ${REFUND_EFFECT} < ${GROSS})`;
/** Doanh thu thuần của đơn: tiền hàng trừ tiền đã hoàn cho khách, tính vào ngày giao của đơn. */
export const NET = `MAX(0, ${GROSS} - ${REFUND_EFFECT})`;
