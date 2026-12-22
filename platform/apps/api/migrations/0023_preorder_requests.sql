-- Yêu cầu đặt trước từ trang /dat-truoc: khách để lại tên và số điện thoại, nhân viên gọi lại. Chưa phải đơn hàng.
-- Tên, giá, mã hàng được chép lại lúc gửi nên không khoá ngoại: xoá sản phẩm vẫn giữ được yêu cầu.
CREATE TABLE preorder_requests (
  id TEXT PRIMARY KEY,
  variant_id TEXT NOT NULL,
  product_slug TEXT NOT NULL,
  product_name TEXT NOT NULL,
  sku TEXT NOT NULL,
  image_key TEXT,
  unit_price INTEGER NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','ordered','closed')),
  note TEXT,
  handled_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_preorder_requests_status ON preorder_requests(status, created_at DESC);
CREATE INDEX idx_preorder_requests_phone ON preorder_requests(phone, created_at DESC);
