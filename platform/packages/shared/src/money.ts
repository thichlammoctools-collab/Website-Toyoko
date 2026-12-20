/**
 * Tính tiền đơn hàng. Mọi số tiền là số nguyên VNĐ.
 * Máy chủ luôn tính lại bằng hàm này, không tin số tiền từ trình duyệt/app.
 */
export interface QuoteLine {
  variantId: string;
  unitPrice: number; // VNĐ
  quantity: number;
}

export type Coupon =
  | { kind: 'percent'; value: number; maxDiscount?: number; minSubtotal?: number }
  | { kind: 'amount'; value: number; minSubtotal?: number }
  | { kind: 'free_shipping'; minSubtotal?: number };

export interface QuoteInput {
  lines: QuoteLine[];
  shippingFee: number;
  coupon?: Coupon | null;
  /** Miễn phí ship khi tạm tính đạt ngưỡng (0 = tắt). */
  freeShippingThreshold?: number;
}

export interface Quote {
  subtotal: number;
  discount: number;
  shippingFee: number;
  total: number;
  couponApplied: boolean;
}

function assertVnd(n: number, name: string): void {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError(`${name} phải là số nguyên VNĐ không âm`);
}

export function calculateQuote(input: QuoteInput): Quote {
  let subtotal = 0;
  for (const l of input.lines) {
    assertVnd(l.unitPrice, 'unitPrice');
    if (!Number.isSafeInteger(l.quantity) || l.quantity < 1) throw new RangeError('quantity phải ≥ 1');
    subtotal += l.unitPrice * l.quantity;
  }
  assertVnd(input.shippingFee, 'shippingFee');

  let shippingFee = input.shippingFee;
  const threshold = input.freeShippingThreshold ?? 0;
  if (threshold > 0 && subtotal >= threshold) shippingFee = 0;

  let discount = 0;
  let couponApplied = false;
  const c = input.coupon;
  if (c && subtotal >= (c.minSubtotal ?? 0)) {
    couponApplied = true;
    if (c.kind === 'percent') {
      discount = Math.floor((subtotal * Math.min(Math.max(c.value, 0), 100)) / 100);
      if (c.maxDiscount != null) discount = Math.min(discount, c.maxDiscount);
    } else if (c.kind === 'amount') {
      discount = Math.min(c.value, subtotal);
    } else {
      shippingFee = 0;
    }
  }

  return { subtotal, discount, shippingFee, total: subtotal - discount + shippingFee, couponApplied };
}

export function formatVnd(n: number): string {
  return new Intl.NumberFormat('vi-VN').format(n) + 'đ';
}
