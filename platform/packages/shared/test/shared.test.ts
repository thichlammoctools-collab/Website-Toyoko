import { describe, expect, it } from 'vitest';
import {
  assertTransition, calculateQuote, canTransition, checkoutSchema, generateOrderCode,
  InvalidTransitionError, normalizeVnPhone, stockEffect,
} from '../src';

describe('trạng thái đơn', () => {
  it('cho phép luồng chuẩn', () => {
    expect(canTransition('pending_payment', 'pending_confirm')).toBe(true);
    expect(canTransition('packing', 'handed_over')).toBe(true);
    expect(canTransition('shipping', 'delivered')).toBe(true);
  });
  it('chặn bước nhảy sai', () => {
    expect(canTransition('pending_confirm', 'delivered')).toBe(false);
    expect(canTransition('delivered', 'cancelled')).toBe(false);
    expect(() => assertTransition('cancelled', 'confirmed')).toThrow(InvalidTransitionError);
  });
  it('tính đúng tác động kho', () => {
    expect(stockEffect('confirmed', 'cancelled')).toBe('release');
    expect(stockEffect('packing', 'handed_over')).toBe('deduct');
    expect(stockEffect('returning', 'returned')).toBe('restock');
    expect(stockEffect('shipping', 'delivered')).toBe('none');
  });
});

describe('tính tiền', () => {
  const lines = [{ variantId: 'a', unitPrice: 1_386_000, quantity: 2 }];
  it('cộng tạm tính và ship', () => {
    expect(calculateQuote({ lines, shippingFee: 35_000 })).toMatchObject({ subtotal: 2_772_000, total: 2_807_000 });
  });
  it('giảm % có trần', () => {
    const q = calculateQuote({ lines, shippingFee: 0, coupon: { kind: 'percent', value: 10, maxDiscount: 200_000 } });
    expect(q.discount).toBe(200_000);
  });
  it('không áp mã khi chưa đủ điều kiện', () => {
    const q = calculateQuote({ lines, shippingFee: 0, coupon: { kind: 'amount', value: 100_000, minSubtotal: 5_000_000 } });
    expect(q.couponApplied).toBe(false);
    expect(q.discount).toBe(0);
  });
  it('miễn ship theo ngưỡng', () => {
    expect(calculateQuote({ lines, shippingFee: 35_000, freeShippingThreshold: 2_000_000 }).shippingFee).toBe(0);
  });
  it('từ chối số tiền lẻ hoặc âm', () => {
    expect(() => calculateQuote({ lines: [{ variantId: 'a', unitPrice: 10.5, quantity: 1 }], shippingFee: 0 })).toThrow();
  });
});

describe('số điện thoại, mã đơn', () => {
  it('chuẩn hoá', () => {
    expect(normalizeVnPhone('+84 938 895 934')).toBe('0938895934');
    expect(normalizeVnPhone('0938.895.934')).toBe('0938895934');
    expect(normalizeVnPhone('0123456789')).toBeNull();
  });
  it('mã đơn theo giờ Việt Nam', () => {
    expect(generateOrderCode(new Date('2026-12-20T18:00:00Z'), () => 0)).toBe('QP2612212222');
  });
});

describe('checkout schema', () => {
  it('chuẩn hoá SĐT và từ chối giỏ trống', () => {
    const base = {
      items: [{ variantId: 'v1', quantity: 1 }],
      customer: { name: 'Nguyễn Văn A', phone: '+84938895934' },
      shippingAddress: { recipientName: 'Nguyễn Văn A', phone: '0938895934', provinceCode: 'hcm', ward: 'Phường 10', street: '234 Bình Thới' },
            paymentMethod: 'cod',
    };
    expect(checkoutSchema.parse(base).customer.phone).toBe('0938895934');
    expect(checkoutSchema.safeParse({ ...base, items: [] }).success).toBe(false);
  });
});

describe('phí ship', () => {
  it('đồng giá theo vùng và có mặc định cho tỉnh khác', async () => {
    const { shippingFeeFor } = await import('../src');
    expect(shippingFeeFor('hcm')).toBe(30_000);
    expect(shippingFeeFor('ha-noi')).toBe(45_000);
    expect(shippingFeeFor(undefined)).toBe(45_000);
  });
  it('checkout chọn cửa hàng giao làm mặc định, từ chối tỉnh lạ', () => {
    const r = checkoutSchema.safeParse({
      items: [{ variantId: 'v', quantity: 1 }], customer: { name: 'An', phone: '0938895934' },
      shippingAddress: { recipientName: 'An', phone: '0938895934', provinceCode: 'xx', ward: 'P1', street: '1 A' }, paymentMethod: 'cod',
    });
    expect(r.success).toBe(false);
  });
});
