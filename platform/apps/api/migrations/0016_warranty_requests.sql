-- Khách tự kích hoạt bảo hành (quét mã): vào hàng chờ, nhân viên duyệt rồi mới thành phiếu bảo hành.
-- Bảng riêng để yêu cầu chưa duyệt không chiếm serial của người mua thật.
CREATE TABLE warranty_requests (
  id TEXT PRIMARY KEY,
  serial TEXT NOT NULL,
  variant_id TEXT NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
  phone TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('online','dealer','store')),
  shop_name TEXT, -- nơi mua do khách ghi, nhân viên chọn đại lý tương ứng khi duyệt
  images TEXT,    -- JSON mảng khoá R2 warranty/*
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reject_reason TEXT,
  staff_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_warranty_requests_status ON warranty_requests(status, created_at);
CREATE UNIQUE INDEX idx_warranty_requests_pending ON warranty_requests(serial, phone) WHERE status = 'pending';
