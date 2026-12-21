/** Trạng thái thanh toán của đơn, tách hẳn khỏi trạng thái giao hàng (orders.status). Dùng chung cho quản trị và trang khách. */
export type PayState = 'unpaid' | 'partial' | 'paid' | 'credit' | 'partially_refunded' | 'refunded';

export const PAY_STATE_LABEL: Record<PayState, string> = {
  unpaid: 'Chưa thanh toán', partial: 'Đã thu một phần', paid: 'Đã thanh toán', credit: 'Ghi nợ', partially_refunded: 'Hoàn một phần', refunded: 'Đã hoàn tiền',
};

/** `paid` là tổng tiền đã thu (PAID_SUM): đơn thu một phần vẫn lưu payment_status = 'unpaid'. Đơn công nợ trả đủ thì tự thành 'paid' (syncCreditStatus). */
export function payStateOf(o: { on_credit: number; payment_status: string; paid: number }): PayState {
  if (o.on_credit) return o.payment_status === 'paid' ? 'paid' : 'credit';
  return o.payment_status === 'unpaid' && o.paid > 0 ? 'partial' : (o.payment_status as PayState);
}

/** Bộ lọc danh sách đơn. "Chưa thanh toán" bỏ đơn đã huỷ hoặc đã hoàn hàng vì không còn tiền phải thu. */
export const PAY_FILTERS = ['unpaid', 'partial', 'paid', 'credit', 'refund'] as const;
export type PayFilter = (typeof PAY_FILTERS)[number];
export const PAY_FILTER_LABEL: Record<PayFilter, string> = { unpaid: 'Chưa thanh toán', partial: 'Đã thu một phần', paid: 'Đã thanh toán', credit: 'Ghi nợ', refund: 'Có hoàn tiền' };
export const payFilterSql = (f: PayFilter, paidSum: string): string => ({
  unpaid: `o.on_credit = 0 AND o.payment_status = 'unpaid' AND ${paidSum} = 0 AND o.status NOT IN ('cancelled','returned')`,
  partial: `o.on_credit = 0 AND o.payment_status = 'unpaid' AND ${paidSum} > 0`,
  paid: "o.payment_status = 'paid'",
  credit: "o.on_credit = 1 AND o.payment_status != 'paid' AND o.status NOT IN ('cancelled','returned')",
  refund: "o.payment_status IN ('partially_refunded','refunded')",
})[f];
