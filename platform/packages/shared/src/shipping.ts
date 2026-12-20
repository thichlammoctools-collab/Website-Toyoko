/** Phí ship giai đoạn đầu: đồng giá theo vùng (HCM / tỉnh khác), miễn phí từ một mức đơn. Hãng vận chuyển tính phí thật ở giai đoạn sau. */
export interface ShippingConfig {
  hcmFee: number;
  otherFee: number;
  /** Miễn phí ship khi tạm tính đạt mức này (0 = không miễn). */
  freeThreshold: number;
}

export const DEFAULT_SHIPPING: ShippingConfig = { hcmFee: 30_000, otherFee: 45_000, freeThreshold: 2_000_000 };

export function shippingFeeFor(provinceCode: string | undefined, cfg: ShippingConfig = DEFAULT_SHIPPING): number {
  if (!provinceCode) return cfg.otherFee;
  return provinceCode === 'hcm' ? cfg.hcmFee : cfg.otherFee;
}
