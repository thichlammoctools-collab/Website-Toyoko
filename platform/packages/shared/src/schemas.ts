import { z } from 'zod';
import { normalizeVnPhone } from './phone';
import { PROVINCE_CODES } from './provinces';

export const vnPhone = z
  .string()
  .transform((v, ctx) => {
    const p = normalizeVnPhone(v);
    if (!p) {
      ctx.addIssue({ code: 'custom', message: 'Số điện thoại không hợp lệ' });
      return z.NEVER;
    }
    return p;
  });

export const addressSchema = z.object({
  recipientName: z.string().trim().min(2, 'Nhập họ tên người nhận').max(100),
  phone: vnPhone,
  provinceCode: z.enum(PROVINCE_CODES, { error: 'Chọn tỉnh/thành' }),
  ward: z.string().trim().min(2, 'Nhập phường/xã').max(100),
  street: z.string().trim().min(3, 'Nhập số nhà, tên đường').max(255),
});
export type AddressInput = z.infer<typeof addressSchema>;

export const PAYMENT_METHODS = ['cod', 'payos', 'vnpay', 'momo', 'bank_transfer'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const checkoutSchema = z.object({
  items: z
    .array(z.object({ variantId: z.string().min(1), quantity: z.number().int().min(1).max(999) }))
    .min(1, 'Giỏ hàng trống')
    .max(100),
  customer: z.object({
    name: z.string().trim().min(2).max(100),
    phone: vnPhone,
    email: z.email().optional(),
  }),
  shippingAddress: addressSchema,
  shippingOption: z.object({ carrier: z.enum(['ghn', 'ghtk', 'viettelpost', 'store']), serviceId: z.string().optional() }).default({ carrier: 'store' }),
  /** Khách tới cửa hàng nhận: không tính phí giao. Máy chủ tự điền địa chỉ và kiểm tra cửa hàng có bật hay không. */
  pickup: z.boolean().optional(),
  paymentMethod: z.enum(PAYMENT_METHODS),
  couponCode: z.string().trim().toUpperCase().max(50).optional(),
  note: z.string().max(500).optional(),
  /** Đại lý thuộc nhóm có công nợ: ghi nợ thay vì thanh toán ngay (máy chủ kiểm tra lại quyền và hạn mức). */
  onCredit: z.boolean().optional(),
  /** Khoá chống đặt trùng: trình duyệt tạo 1 lần cho mỗi lần thanh toán, gửi lại cùng khoá thì trả về đúng đơn đã tạo. */
  idempotencyKey: z.string().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/).optional(),
  invoice: z
    .object({ companyName: z.string().max(255), taxCode: z.string().regex(/^\d{10}(-\d{3})?$/, 'Mã số thuế không hợp lệ'), address: z.string().max(255), email: z.email().optional() })
    .optional(),
});
export type CheckoutInput = z.infer<typeof checkoutSchema>;

export const quoteSchema = z.object({
  items: z.array(z.object({ variantId: z.string().min(1), quantity: z.number().int().min(1).max(999) })).min(1, 'Giỏ hàng trống').max(100),
  provinceCode: z.enum(PROVINCE_CODES).optional(),
  couponCode: z.string().trim().toUpperCase().max(50).optional(),
  phone: z.string().optional(),
  pickup: z.boolean().optional(),
});
export type QuoteRequest = z.infer<typeof quoteSchema>;

export const productListQuerySchema = z.object({
  category: z.string().optional(),
  brand: z.string().optional(),
  q: z.string().trim().max(100).optional(),
  minPrice: z.coerce.number().int().min(0).optional(),
  maxPrice: z.coerce.number().int().min(0).optional(),
  sort: z.enum(['newest', 'price_asc', 'price_desc', 'name']).default('newest'),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(24),
});
export type ProductListQuery = z.infer<typeof productListQuerySchema>;
