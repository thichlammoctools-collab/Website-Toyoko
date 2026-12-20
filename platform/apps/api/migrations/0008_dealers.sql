-- Phân loại khách lẻ / đại lý. Đại lý do quản trị viên đánh dấu, đặt hàng khi đăng nhập thì tính giá đại lý.
ALTER TABLE customer_accounts ADD COLUMN type TEXT NOT NULL DEFAULT 'retail' CHECK (type IN ('retail','dealer'));
ALTER TABLE customer_accounts ADD COLUMN company_name TEXT;
ALTER TABLE customer_accounts ADD COLUMN tax_code TEXT;
ALTER TABLE orders ADD COLUMN customer_type TEXT NOT NULL DEFAULT 'retail' CHECK (customer_type IN ('retail','dealer'));
CREATE INDEX idx_orders_type ON orders(customer_type, created_at DESC);
