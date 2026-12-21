-- Người liên hệ của đại lý và địa chỉ của khách (nhập ở trang quản trị Khách hàng).
ALTER TABLE customer_accounts ADD COLUMN contact_name TEXT;
ALTER TABLE customer_accounts ADD COLUMN contact_phone TEXT;
ALTER TABLE customer_accounts ADD COLUMN address TEXT;
