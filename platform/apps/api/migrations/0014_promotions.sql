-- Chương trình khuyến mãi: tự giảm giá bán trong thời gian đặt trước, khách không cần nhập mã.
CREATE TABLE promotions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('percent','amount')),
  value INTEGER NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('all','category','product')),
  customer_type TEXT CHECK (customer_type IN ('retail','dealer')), -- NULL = mọi khách
  allow_coupon INTEGER NOT NULL DEFAULT 1,
  starts_at INTEGER, ends_at INTEGER,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE promotion_targets (
  promotion_id TEXT NOT NULL REFERENCES promotions(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL, -- categories.id hoặc products.id tuỳ promotions.scope
  PRIMARY KEY (promotion_id, target_id)
);
-- Ghi lại trên từng dòng hàng để biết chương trình bán được bao nhiêu.
ALTER TABLE order_items ADD COLUMN promotion_id TEXT;
ALTER TABLE order_items ADD COLUMN list_price INTEGER;
CREATE INDEX idx_order_items_promotion ON order_items(promotion_id) WHERE promotion_id IS NOT NULL;
