-- Trang tài khoản của khách: đơn, sản phẩm bảo hành gắn với tài khoản và địa chỉ giao hàng mặc định.
-- Đơn đặt khi đã đăng nhập, hoặc đơn cũ khách tự thêm bằng mã đơn + số điện thoại.
ALTER TABLE orders ADD COLUMN account_id TEXT REFERENCES customer_accounts(id);
CREATE INDEX idx_orders_account ON orders(account_id, created_at DESC);
CREATE INDEX idx_orders_email ON orders(lower(customer_email));
-- phone, ship_address do khách tự nhập (contact_phone, address là của nhân viên nhập cho đại lý).
ALTER TABLE customer_accounts ADD COLUMN phone TEXT;
ALTER TABLE customer_accounts ADD COLUMN ship_address TEXT; -- JSON {provinceCode, ward, street}
-- Một sản phẩm có thể nằm trong nhiều tài khoản (vợ chồng, thợ trong cùng xưởng): ai có serial + số điện thoại đều thêm được.
CREATE TABLE account_warranties (
  account_id TEXT NOT NULL REFERENCES customer_accounts(id) ON DELETE CASCADE,
  warranty_id TEXT NOT NULL REFERENCES warranties(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, warranty_id)
);
ALTER TABLE warranty_requests ADD COLUMN account_id TEXT REFERENCES customer_accounts(id);
CREATE INDEX idx_warranty_requests_account ON warranty_requests(account_id);
