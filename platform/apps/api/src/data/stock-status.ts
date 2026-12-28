import { ApiError } from '../lib/errors';

/** Tình trạng hàng cửa hàng tự đặt cho từng phiên bản. */
export const STOCK_STATUS = { in_stock: 'Còn hàng', backorder: 'Hàng đặt', out_of_stock: 'Tạm hết hàng' } as const;
export type StockStatus = keyof typeof STOCK_STATUS;
/** Tình trạng khách và Google nhìn thấy, sau khi đối chiếu với tồn kho đã nhập. */
export type StockState = 'in stock' | 'backorder' | 'out of stock';

export function parseStockStatus(v: unknown): StockStatus {
  const s = String(v ?? 'in_stock');
  if (!Object.hasOwn(STOCK_STATUS, s)) throw new ApiError(422, 'bad_stock_status', 'Tình trạng hàng không hợp lệ');
  return s as StockStatus;
}

// Các mảnh SQL dưới đây dùng chung cho trang khách, giỏ hàng, đại lý và đơn nhân viên tạo; `v` là bí danh của product_variants.
const TRACKED = 'EXISTS (SELECT 1 FROM inventory si WHERE si.variant_id = v.id)';
const LEFT = '(SELECT SUM(si.on_hand - si.reserved) FROM inventory si WHERE si.variant_id = v.id)';

/** Số còn bán được; NULL khi chưa nhập tồn kho. Đặt "Tạm hết hàng" thì mã đã nhập tồn cũng coi như còn 0. */
export const availableSql = `(CASE WHEN v.stock_status = 'out_of_stock' AND ${TRACKED} THEN 0 ELSE ${LEFT} END)`;

/** 1 nếu nhận đơn không giới hạn theo tồn kho: "Hàng đặt", "Còn hàng" mà chưa nhập tồn, hoặc cho đặt khi bán hết số tồn. */
export const backorderSql = `(CASE v.stock_status WHEN 'backorder' THEN 1 WHEN 'out_of_stock' THEN 0 ELSE (v.allow_backorder = 1 OR NOT ${TRACKED}) END)`;

/** "Còn hàng" chỉ giữ khi chưa nhập tồn hoặc còn tồn; đã nhập tồn mà bán hết thì tự chuyển sang hàng đặt hoặc tạm hết. */
export const stockStateSql = `(CASE v.stock_status WHEN 'backorder' THEN 'backorder' WHEN 'out_of_stock' THEN 'out of stock'
  ELSE CASE WHEN NOT ${TRACKED} OR ${LEFT} > 0 THEN 'in stock' WHEN v.allow_backorder = 1 THEN 'backorder' ELSE 'out of stock' END END)`;
