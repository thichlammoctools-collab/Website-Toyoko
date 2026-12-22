/**
 * Trạng thái đơn hàng và các bước chuyển hợp lệ.
 * Mọi thay đổi trạng thái đơn phải đi qua `assertTransition` / `canTransition`.
 */
export const ORDER_STATUSES = [
  'pending_payment', // chờ thanh toán (PayOS/VNPay/MoMo)
  'pending_confirm', // chờ xác nhận (đã trả tiền hoặc COD)
  'confirmed', // đã xác nhận
  'packing', // đang đóng gói
  'handed_over', // đã giao cho hãng vận chuyển
  'shipping', // đang giao
  'delivered', // đã giao
  'completed', // hoàn tất (hết thời gian đổi trả)
  'returning', // hoàn hàng (giao thất bại, đang trả về)
  'returned', // đã nhận lại hàng hoàn
  'cancelled', // đã huỷ
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  pending_payment: 'Mới đặt',
  pending_confirm: 'Chờ xác nhận',
  confirmed: 'Đã xác nhận',
  packing: 'Đang đóng gói',
  handed_over: 'Đã giao cho hãng',
  shipping: 'Đang giao',
  delivered: 'Đã giao',
  completed: 'Hoàn tất',
  returning: 'Đang hoàn hàng',
  returned: 'Đã nhận hàng hoàn',
  cancelled: 'Đã huỷ',
};

const TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending_payment: ['pending_confirm', 'cancelled'],
  pending_confirm: ['confirmed', 'cancelled'],
  confirmed: ['packing', 'cancelled'],
  packing: ['handed_over', 'cancelled'],
  handed_over: ['shipping', 'delivered', 'returning'],
  shipping: ['delivered', 'returning'],
  delivered: ['completed'],
  completed: [],
  returning: ['returned'],
  returned: [],
  cancelled: [],
};

/** Trạng thái mà hàng đã rời kho (đã trừ tồn thực). */
export const STOCK_DEDUCTED: ReadonlySet<OrderStatus> = new Set([
  'handed_over',
  'shipping',
  'delivered',
  'completed',
  'returning',
]);

/** Hàng đang luân chuyển: đã rời kho nhưng chưa tới tay khách, hoặc đang trên đường hoàn về. */
export const STOCK_IN_TRANSIT = ['handed_over', 'shipping', 'returning'] as const satisfies readonly OrderStatus[];

/** Trạng thái đang giữ hàng cho đơn (tính vào "đang giữ"). */
export const STOCK_RESERVED: ReadonlySet<OrderStatus> = new Set([
  'pending_payment',
  'pending_confirm',
  'confirmed',
  'packing',
]);

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export class InvalidTransitionError extends Error {
  constructor(public from: OrderStatus, public to: OrderStatus) {
    super(`Không thể chuyển đơn từ "${ORDER_STATUS_LABEL[from]}" sang "${ORDER_STATUS_LABEL[to]}"`);
    this.name = 'InvalidTransitionError';
  }
}

export function assertTransition(from: OrderStatus, to: OrderStatus): void {
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
}

/** Việc kho cần làm khi chuyển trạng thái. */
export type StockEffect = 'none' | 'release' | 'deduct' | 'restock';

export function stockEffect(from: OrderStatus, to: OrderStatus): StockEffect {
  if (STOCK_RESERVED.has(from) && to === 'cancelled') return 'release';
  if (STOCK_RESERVED.has(from) && STOCK_DEDUCTED.has(to)) return 'deduct';
  if (from === 'returning' && to === 'returned') return 'restock';
  return 'none';
}
